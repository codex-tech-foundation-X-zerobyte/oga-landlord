// Tenancy agreements: fill a lawyer-reviewed template with a lease's details and lay it out as a multi-page PDF.
// Pure functions only (no network, no React), so every rule can be checked offline.
import { Page, PAGE, buildPdfPages, pdfSafe, wrap } from "./pdf";
import { nairaInWords } from "./words";

/** Details the app fills in by itself from the lease, tenant, property and landlord. */
export const AUTO_FIELDS = [
  "agreement_date", "landlord_name", "tenant_name", "tenant_phone", "property_name", "property_address", "unit_label", "state",
  "annual_rent", "annual_rent_words", "payment_frequency", "start_date", "end_date", "caution_amount", "caution_amount_words",
] as const;
/** Details only the person making the agreement can supply. */
export const MANUAL_FIELDS = ["landlord_address", "tenant_address"] as const;
export const MANUAL_LABEL: Record<(typeof MANUAL_FIELDS)[number], string> = { landlord_address: "Landlord's address", tenant_address: "Tenant's address" };
const ALLOWED = new Set<string>([...AUTO_FIELDS, ...MANUAL_FIELDS]);
/** A reviewer's note left in a draft. A template that still contains one is never turned into a document. */
const UNRESOLVED = /\[(?:LAWYER|TODO)[^\]]*\]/i;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-01-12" -> "12th January 2027". Anything that is not a real date returns "". */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return "";
  const suffix = d % 100 >= 11 && d % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[d % 10] ?? "th";
  return `${d}${suffix} ${MONTHS[mo - 1]} ${y}`;
}

const naira = (kobo: number) => (kobo === 0 ? "Nil" : `\u20a6${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`);
const FREQUENCY: Record<string, string> = { annual: "yearly, in advance", biannual: "twice a year (half-yearly)", monthly: "monthly" };

export interface AgreementInput {
  today: string;
  landlordName: string;
  tenantName: string; tenantPhone: string | null;
  propertyName: string; propertyAddress: string; unitLabel: string; state: string;
  rentKobo: number; rentCycle: string; startDate: string; endDate: string; cautionKobo: number;
  manual: Partial<Record<(typeof MANUAL_FIELDS)[number], string>>;
}

/** Everything a template may use, as plain one-line text. An empty value means "not known yet". */
export function agreementValues(i: AgreementInput): Record<string, string> {
  return {
    agreement_date: longDate(i.today),
    landlord_name: i.landlordName, tenant_name: i.tenantName, tenant_phone: i.tenantPhone ?? "",
    property_name: i.propertyName, property_address: i.propertyAddress, unit_label: i.unitLabel, state: i.state,
    annual_rent: naira(i.rentKobo), annual_rent_words: nairaInWords(i.rentKobo), payment_frequency: FREQUENCY[i.rentCycle] ?? "",
    start_date: longDate(i.startDate), end_date: longDate(i.endDate),
    caution_amount: naira(i.cautionKobo), caution_amount_words: nairaInWords(i.cautionKobo),
    landlord_address: i.manual.landlord_address ?? "", tenant_address: i.manual.tenant_address ?? "",
  };
}

/** Details every agreement must contain. A template missing one of these is never published (database rule in migration 0014). */
export const REQUIRED_NAMES = ["landlord_name", "tenant_name", "property_address", "annual_rent", "start_date", "end_date"] as const;
export const KNOWN_NAMES: readonly string[] = [...AUTO_FIELDS, ...MANUAL_FIELDS];

export interface TemplateProblems {
  /** reviewer's notes still in the text: anything that starts like [LAWYER or [TODO (stricter than the runtime check, on purpose) */
  notes: number;
  /** detail names the app does not know */
  unknown: string[];
  /** required details that never appear */
  missing: string[];
}

/** What stops a template being published. The database applies the same rules; this lets the editor show them while typing. */
export function templateProblems(body: string): TemplateProblems {
  const names = placeholdersIn(body);
  return {
    notes: (body.match(/\[\s*(?:LAWYER|TODO)/gi) ?? []).length,
    unknown: names.filter((n) => !ALLOWED.has(n)).sort(),
    missing: REQUIRED_NAMES.filter((n) => !names.includes(n)).sort(),
  };
}

/** The names used in a template, in the order they first appear, without repeats. */
export function placeholdersIn(body: string): string[] {
  const seen: string[] = [];
  for (const m of body.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) if (m[1] && !seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/** Makes a value safe to drop into a template: one line, no control characters, and it can never become a heading. */
function cleanValue(v: string): string {
  return v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[#\s]+/, "");
}

export interface Filled {
  text: string;
  /** names in the template that the app does not know about (a typo in the template) */
  unknown: string[];
  /** names the app knows but has no value for yet */
  missing: string[];
  /** true if a reviewer's note such as [LAWYER ...] is still in the text */
  unresolved: boolean;
}

/** Fills a template in ONE pass, so a value that itself contains {{braces}} is never filled again. */
export function fillTemplate(body: string, values: Record<string, string>): Filled {
  const names = placeholdersIn(body);
  const unknown = names.filter((n) => !ALLOWED.has(n));
  const missing = names.filter((n) => ALLOWED.has(n) && cleanValue(values[n] ?? "") === "");
  const text = body
    .replace(/\r\n/g, "\n")
    .replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_all, name: string) => (ALLOWED.has(name) ? cleanValue(values[name] ?? "") || `[${name} missing]` : `[${name} unknown]`));
  return { text, unknown, missing, unresolved: UNRESOLVED.test(body) };
}

/** A problem that stops a PDF being made, in plain words, or null if it is fine to go ahead. */
export function blockingProblem(f: Filled): string | null {
  if (f.unresolved) return "This template still has a reviewer's note in it, so it can't be used yet.";
  if (f.unknown.length > 0) return `This template uses details the app does not know (${f.unknown.join(", ")}). Please tell us so it can be fixed.`;
  if (f.missing.length > 0) return `Please fill in: ${f.missing.map((m) => (m in MANUAL_LABEL ? MANUAL_LABEL[m as keyof typeof MANUAL_LABEL] : m)).join(", ")}.`;
  return null;
}

export interface Block { kind: "heading" | "para"; text: string }

/** Blank lines separate paragraphs; a line that starts with "# " is a heading. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { blocks.push({ kind: "para", text: para.join("\n") }); para = []; } };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (line.trim() === "") { flush(); continue; }
    if (line.startsWith("# ")) { flush(); blocks.push({ kind: "heading", text: line.slice(2).trim() }); continue; }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

export interface AgreementPdf {
  title: string; text: string; place: string; landlordName: string; tenantName: string;
  templateVersion: number; reviewedOn: string;
}

const M = 56;
const W = PAGE.w - M * 2;
const TOP = PAGE.h - 84;
const BOTTOM = 84;
const INK = "#100e17", MUTED = "#5a576a", BROWN = "#201b3b";

/** Lays the agreement out on A4 pages: title, clauses, a signature block that is never split from the end, page numbers. */
export function buildAgreementPdf(a: AgreementPdf): Uint8Array<ArrayBuffer> {
  const pages: Page[] = [];
  let p = new Page();
  let y = TOP;
  const newPage = () => { p = new Page(); pages.push(p); y = TOP; };
  pages.push(p);

  const titleLines = wrap(pdfSafe(a.title).toUpperCase(), 17, W, true);
  titleLines.forEach((ln, i) => p.text(M, y - i * 22, ln, { size: 17, bold: true, color: BROWN }));
  y -= titleLines.length * 22 + 6;
  p.line(M, y, M + W, y, "#d5d2e2", 1);
  y -= 26;

  const SIGNATURE_H = 190;
  const need = (h: number) => { if (y - h < BOTTOM) newPage(); };
  const blocks = parseBlocks(a.text);
  const paraHeight = (b: Block | undefined) => (b && b.kind === "para" ? wrap(pdfSafe(b.text), 10.5, W).length * 14.5 + 7 : 0);
  blocks.forEach((b, idx) => {
    const next = blocks[idx + 1];
    // The last piece of text always travels with the signature block, so a signature never sits alone on a page,
    // and a heading always travels with the paragraph under it.
    const last = idx === blocks.length - 1;
    const lastParaFollows = next !== undefined && idx === blocks.length - 2 && next.kind === "para";
    if (b.kind === "heading") {
      const lines = wrap(pdfSafe(b.text), 11.5, W, true);
      const own = lines.length * 16 + 10;
      need(lastParaFollows ? own + paraHeight(next) + SIGNATURE_H : own + (next ? 2 * 14.5 : 0) + (last ? SIGNATURE_H : 0));
      y -= 6;
      lines.forEach((ln, i) => p.text(M, y - i * 16, ln, { size: 11.5, bold: true, color: BROWN }));
      y -= lines.length * 16 + 4;
    } else {
      const lines = wrap(pdfSafe(b.text), 10.5, W);
      const prev = blocks[idx - 1];
      // when this last paragraph's heading already sits on the page, there must still be room for the signature below it
      if (last && !(prev && prev.kind === "heading")) need(lines.length * 14.5 + 7 + SIGNATURE_H);
      for (const ln of lines) {
        need(15);
        p.text(M, y, ln, { size: 10.5, color: INK });
        y -= 14.5;
      }
      y -= 7;
    }
  });

  // signature block
  need(SIGNATURE_H);
  y -= 14;
  p.text(M, y, "SIGNED by the parties on the date written at the top of this agreement.", { size: 10, bold: true, color: INK });
  y -= 40;
  const col = (x: number, role: string, name: string) => {
    p.line(x, y, x + 210, y, INK, 0.8);
    p.text(x, y - 14, role, { size: 9, bold: true, color: MUTED });
    wrap(pdfSafe(name), 10.5, 210).slice(0, 2).forEach((ln, i) => p.text(x, y - 28 - i * 13, ln, { size: 10.5, color: INK }));
  };
  col(M, "LANDLORD", a.landlordName);
  col(M + W - 210, "TENANT", a.tenantName);
  y -= 84;
  col(M, "WITNESS FOR LANDLORD (name and signature)", "");
  col(M + W - 210, "WITNESS FOR TENANT (name and signature)", "");

  // header and footer on every page, now that the page count is known
  const total = pages.length;
  pages.forEach((pg, i) => {
    pg.logo(M, PAGE.h - 47, 20);
    pg.text(M + 28, PAGE.h - 40, pdfSafe(a.place), { size: 8.5, color: MUTED });
    pg.text(PAGE.w - M, PAGE.h - 40, "Tenancy agreement", { size: 8.5, color: MUTED, align: "right" });
    pg.line(M, PAGE.h - 48, M + W, PAGE.h - 48, "#dedaef", 0.6);
    pg.line(M, 62, M + W, 62, "#dedaef", 0.6);
    pg.text(M, 46, `Template version ${a.templateVersion}, reviewed ${pdfSafe(a.reviewedOn)}. Made with Oga Landlord.`, { size: 7.5, color: MUTED });
    pg.text(M, 36, "Both parties should read and understand this agreement before signing. It is not a substitute for advice from your own lawyer.", { size: 7.5, color: MUTED });
    pg.text(PAGE.w - M, 46, `Page ${i + 1} of ${total}`, { size: 8.5, color: MUTED, align: "right" });
  });
  return buildPdfPages(pages, `${a.title} - ${a.tenantName}`);
}

/** An optional clause a state's template offers (written by the lawyer, kept with the template, final once published). */
export interface OptionalClause { id: string; title: string; body: string }

export const clauseLetter = (i: number) => String.fromCharCode(65 + (i % 26));

/** The template text with the chosen optional clauses added after the numbered clauses, lettered A, B, C, ahead of the signature block.
 *  The database keeps the same clauses with a saved copy, so the text is made the same way everywhere. */
export function withClauses(body: string, clauses: OptionalClause[]): string {
  if (clauses.length === 0) return body;
  const one = (t: string) => t.replace(/\s+/g, " ").trim();
  return `${body.trimEnd()}\n\n# ADDITIONAL TERMS AGREED BY BOTH PARTIES\n\n${clauses.map((c, i) => `# ${clauseLetter(i)}. ${one(c.title)}\n\n${c.body.trim()}`).join("\n\n")}`;
}

/** A short id for a new clause, made from its title and never one already taken: "No pets!" becomes "no-pets". */
export function clauseId(title: string, taken: string[]): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "clause";
  let id = base.length >= 2 ? base : `${base}-1`, n = 2;
  while (taken.includes(id)) id = `${base.slice(0, 26)}-${n++}`;
  return id;
}
