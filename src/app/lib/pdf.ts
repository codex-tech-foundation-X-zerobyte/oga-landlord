// A small, dependency-free PDF writer for one-page receipts.
// Standard fonts only (Helvetica), so nothing is embedded and nothing is fetched. Those fonts have no naira sign,
// so ₦ is drawn as a bold N with two strokes. Letters outside Latin-1 (such as Yoruba and Igbo marks) lose
// their marks (ọ becomes o) so a name always stays readable. All pure, so it can be checked offline.

import { LOGO_JPEG_BASE64, LOGO_PX } from "./logoData";

const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

export const PAGE = { w: 595, h: 842 } as const;
const NAIRA = "\u20a6";

/** Plain text a standard PDF font can show: marks removed, quotes and dashes simplified, the rest Latin-1 or "?". */
export function pdfSafe(input: string): string {
  const simple = input.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/\u00a0/g, " ");
  const allowed = (c: number) => c === 10 || (c >= 32 && c <= 126) || (c >= 161 && c <= 255);
  let out = "";
  for (const ch of simple.normalize("NFC")) {
    const c = ch.codePointAt(0) ?? 63;
    if (ch === NAIRA || allowed(c)) { out += ch; continue; }
    // not in the font: keep the plain letter under the mark if there is one (ọ becomes o), otherwise a question mark
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    out += base.length === 1 && allowed(base.charCodeAt(0)) ? base : "?";
  }
  return out;
}

function glyph(ch: string, bold: boolean): number {
  const c = ch.charCodeAt(0);
  if (ch === NAIRA) return 790; // the N (722) plus a little space before the digits
  if (c >= 32 && c <= 126) return (bold ? HELV_BOLD : HELV)[c - 32] ?? 556;
  return 556;
}

export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) w += glyph(ch, bold);
  return (w * size) / 1000;
}

/** Breaks text into lines no wider than maxWidth. A single very long word is cut. */
export function wrap(s: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  for (const para of s.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (textWidth(w, size, bold) > maxWidth && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && textWidth(w.slice(0, cut), size, bold) > maxWidth) cut--;
        if (line) { lines.push(line); line = ""; }
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const next = line ? `${line} ${w}` : w;
      if (textWidth(next, size, bold) <= maxWidth) line = next;
      else { lines.push(line); line = w; }
    }
    lines.push(line);
  }
  return lines.length ? lines : [""];
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();
const hex = (h: string) => [1, 3, 5].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");

/** Escapes a string for a PDF literal. Everything outside plain ASCII becomes an octal escape so the file stays ASCII. */
function lit(s: string): string {
  let o = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (ch === "(" || ch === ")" || ch === "\\") o += "\\" + ch;
    else if (c < 32 || c > 126) o += "\\" + c.toString(8).padStart(3, "0");
    else o += ch;
  }
  return `(${o})`;
}

export class Page {
  private ops: string[] = [];
  /** True once the crest has been drawn on this page, so the file carries the picture only when something uses it. */
  usesLogo = false;
  /** Draws the Oga Landlord crest as a square with its lower-left corner at (x, y). */
  logo(x: number, y: number, size: number): void {
    this.usesLogo = true;
    this.ops.push(`q ${n(size)} 0 0 ${n(size)} ${n(x)} ${n(y)} cm /Im1 Do Q`);
  }
  rect(x: number, y: number, w: number, h: number, color: string): void {
    this.ops.push(`${hex(color)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 1): void {
    this.ops.push(`${hex(color)} RG ${n(width)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  }
  /** Draws text with its baseline at y. Returns the width used. ₦ is drawn as N with two strokes. */
  text(x: number, y: number, raw: string, o: { size: number; bold?: boolean; color?: string; align?: "left" | "right" }): number {
    const s = pdfSafe(raw);
    const bold = !!o.bold;
    const w = textWidth(s, o.size, bold);
    let cx = o.align === "right" ? x - w : x;
    const font = bold ? "F2" : "F1";
    const color = hex(o.color ?? "#17120e");
    let chunk = "";
    const flush = () => {
      if (!chunk) return;
      this.ops.push(`BT /${font} ${n(o.size)} Tf ${color} rg ${n(cx)} ${n(y)} Td ${lit(chunk)} Tj ET`);
      cx += textWidth(chunk, o.size, bold);
      chunk = "";
    };
    for (const ch of s) {
      if (ch !== NAIRA) { chunk += ch; continue; }
      flush();
      this.ops.push(`BT /F2 ${n(o.size)} Tf ${color} rg ${n(cx)} ${n(y)} Td (N) Tj ET`);
      const nw = (722 * o.size) / 1000;
      const sw = Math.max(0.6, o.size / 18);
      this.line(cx - o.size * 0.05, y + o.size * 0.26, cx + nw + o.size * 0.05, y + o.size * 0.26, o.color ?? "#17120e", sw);
      this.line(cx - o.size * 0.05, y + o.size * 0.42, cx + nw + o.size * 0.05, y + o.size * 0.42, o.color ?? "#17120e", sw);
      cx += (790 * o.size) / 1000;
    }
    flush();
    return w;
  }
  get content(): string { return this.ops.join("\n"); }
}

/** The crest's JPEG bytes, as a string with one character per byte (the whole file is written byte for byte, see below). */
function logoBinary(): string {
  return atob(LOGO_JPEG_BASE64); // available in every browser and in Node 16 and newer
}

/** Assembles a PDF 1.4 file from one or more pages. */
export function buildPdfPages(pages: Page[], title: string): Uint8Array<ArrayBuffer> {
  if (pages.length === 0) throw new Error("A PDF needs at least one page");
  const withLogo = pages.some((pg) => pg.usesLogo);
  // objects: 1 catalog, 2 page tree, 3 and 4 fonts, 5 info, 6 the crest (only when used), then a page object and a content object for each page
  const first = withLogo ? 7 : 6;
  const kids = pages.map((_, i) => `${first + i * 2} 0 R`).join(" ");
  const logo = withLogo ? logoBinary() : "";
  const objs: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title ${lit(pdfSafe(title))} /Producer (Oga Landlord) >>`,
  ];
  if (withLogo) {
    objs.push(`<< /Type /XObject /Subtype /Image /Width ${LOGO_PX} /Height ${LOGO_PX} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.length} >>\nstream\n${logo}\nendstream`);
  }
  pages.forEach((pg, i) => {
    const content = pg.content;
    const xobjects = pg.usesLogo ? " /XObject << /Im1 6 0 R >>" : "";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${first + i * 2 + 1} 0 R >>`);
    objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  // a file that holds binary data starts with a comment of high bytes, so tools do not mistake it for text
  let out = withLogo ? "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n" : "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is one byte: the text is plain ASCII (non-ASCII text was turned into escapes by lit()), and the crest's bytes are 0-255.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

/** Assembles a one-page PDF 1.4 file. */
export function buildPdf(page: Page, title: string): Uint8Array<ArrayBuffer> {
  return buildPdfPages([page], title);
}

export interface ReceiptPdf {
  receiptNo: string; landlordName: string; receivedBy: string; tenantName: string; forLabel: string; place: string;
  amount: string; paidOn: string; method: string; reference?: string | null; note?: string | null; remaining?: string | null; issuedOn: string;
}

export function buildReceiptPdf(r: ReceiptPdf): Uint8Array<ArrayBuffer> {
  const p = new Page();
  const M = 48;
  const W = PAGE.w - M * 2;
  // header band
  p.rect(0, PAGE.h - 128, PAGE.w, 128, "#3b2619");
  p.logo(M, PAGE.h - 96, 64);
  p.text(M + 80, PAGE.h - 62, "RECEIPT", { size: 22, bold: true, color: "#fbf6ea" });
  p.text(M + 80, PAGE.h - 84, pdfSafe(r.landlordName), { size: 11, color: "#d9cfba" });
  p.text(PAGE.w - M, PAGE.h - 66, r.receiptNo, { size: 20, bold: true, color: "#d9a94f", align: "right" });
  p.text(PAGE.w - M, PAGE.h - 86, `Issued ${r.issuedOn}`, { size: 10, color: "#d9cfba", align: "right" });

  // amount
  let y = PAGE.h - 190;
  p.text(M, y + 30, "AMOUNT RECEIVED", { size: 9, bold: true, color: "#6a6256" });
  p.text(M, y, r.amount, { size: 34, bold: true, color: "#3b2619" });
  y -= 22;
  p.line(M, y, M + W, y, "#e2dac8", 1);

  const row = (label: string, value: string) => {
    y -= 26;
    p.text(M, y, label.toUpperCase(), { size: 8.5, bold: true, color: "#6a6256" });
    const lines = wrap(pdfSafe(value), 12, W - 150);
    lines.forEach((ln, i) => p.text(M + 150, y - i * 15, ln, { size: 12, color: "#17120e" }));
    y -= (lines.length - 1) * 15 + 8;
    p.line(M, y, M + W, y, "#efe8d8", 0.6);
  };
  row("Received from", r.tenantName);
  row("For", `${r.forLabel}${r.place ? `, ${r.place}` : ""}`);
  row("Date received", r.paidOn);
  row("How", r.method);
  if (r.reference) row("Reference", r.reference);
  if (r.note) row("Note", r.note);
  if (r.remaining) row("Still owed on this charge", r.remaining);
  row("Received by", r.receivedBy);

  p.text(M, 56, "This receipt was made with Oga Landlord.", { size: 9, color: "#8a8174" });
  return buildPdf(p, `${r.receiptNo} - ${r.tenantName}`);
}
