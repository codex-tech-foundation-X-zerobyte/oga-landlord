// Pure helpers for the tenant portal and the invite flow. No network, no React.
import { formatDate, formatNaira } from "./format";
import { greetingName } from "./money";

/** What a person typed or pasted, cleaned up: letters and digits only, upper case, at most 16 characters. */
export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 16);
}

/** Codes are exactly 16 characters from 0-9 and A-F, with optional dashes or spaces between groups. Anything else is not a code. */
export function looksLikeCode(raw: string): boolean {
  return /^[0-9A-Fa-f\s-]*$/.test(raw) && /^[0-9A-F]{16}$/.test(cleanCode(raw));
}

/** "ABCD1234ABCD1234" -> "ABCD-1234-ABCD-1234". Anything that is not a full code is returned cleaned but ungrouped. */
export function groupCode(raw: string): string {
  const c = cleanCode(raw);
  return c.length === 16 ? c.replace(/(.{4})(?=.)/g, "$1-") : c;
}

/** The link a landlord shares. The code travels in the address after the "#" so it is never sent to any server or logged. */
export function joinLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/join#code=${encodeURIComponent(cleanCode(code))}`;
}

/** Reads a code out of a join link's "#code=..." part. Returns "" if there is none or it is not a full code. */
export function codeFromHash(hash: string): string {
  const m = /(?:^|[#&])code=([^&]+)/.exec(hash);
  if (!m) return "";
  let raw = "";
  try { raw = decodeURIComponent(m[1] ?? ""); } catch { return ""; }
  return looksLikeCode(raw) ? cleanCode(raw) : "";
}

export interface InviteText { senderName: string; tenantName: string; code: string; link: string; expiresOn: string }

/** The message a landlord sends on WhatsApp. Friendly, plain, no pressure. */
export function inviteMessage(i: InviteText): string {
  return [
    `Hello ${greetingName(i.tenantName)}, I have set up the Oga Landlord app so you can see your rent, receipts and my contact details in one place.`,
    `Open this link to create your login: ${i.link}`,
    `Your invite code is ${groupCode(i.code)} (it works until ${formatDate(i.expiresOn)}).`,
    `Thank you.`,
    i.senderName,
  ].join("\n");
}

export interface OwedCharge { dueDate: string; remainingKobo: number; label: string }

export interface TenantSummary {
  owedKobo: number;
  overdueKobo: number;
  overdueCount: number;
  /** the earliest unpaid charge that is not yet late, if any */
  next: OwedCharge | null;
  /** all unpaid charges, earliest due first */
  unpaid: OwedCharge[];
}

/** What a tenant sees on their home screen. Money amounts are kobo. */
export function tenantSummary(charges: OwedCharge[], today: string): TenantSummary {
  const unpaid = charges.filter((c) => c.remainingKobo > 0).sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  const late = unpaid.filter((c) => c.dueDate < today);
  return {
    owedKobo: unpaid.reduce((s, c) => s + c.remainingKobo, 0),
    overdueKobo: late.reduce((s, c) => s + c.remainingKobo, 0),
    overdueCount: late.length,
    next: unpaid.find((c) => c.dueDate >= today) ?? null,
    unpaid,
  };
}

export interface PayInstructions { bank: string | null; accountName: string | null; accountNumber: string | null; note: string | null }

/** True if the landlord has saved enough for a tenant to make a transfer. */
export function hasPayDetails(p: PayInstructions): boolean {
  return Boolean(p.accountNumber && /^[0-9]{10}$/.test(p.accountNumber));
}

/** Plain text a tenant can copy and send to their bank app or a friend. */
export function payDetailsText(p: PayInstructions, amountKobo?: number): string {
  const lines = [
    p.bank ? `Bank: ${p.bank}` : null,
    p.accountName ? `Account name: ${p.accountName}` : null,
    p.accountNumber ? `Account number: ${p.accountNumber}` : null,
    amountKobo && amountKobo > 0 ? `Amount: ${formatNaira(amountKobo)}` : null,
    p.note ? p.note : null,
  ].filter((x): x is string => x !== null);
  return lines.join("\n");
}
