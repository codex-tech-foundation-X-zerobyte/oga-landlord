// Pure helpers for charges, payments and receipts. No network, no React.
import { formatDate, formatNaira } from "./format";
import { addDaysIso, addMonthsIso, parseIso } from "./schedule";

export type PayMethod = "cash" | "transfer" | "pos" | "other" | "online";
export const METHOD_LABEL: Record<PayMethod, string> = { cash: "Cash", transfer: "Bank transfer", pos: "POS", other: "Other", online: "Paid online" };
/** What a person can pick when recording a payment by hand. "Paid online" is only ever set by the Paystack payment itself. */
export const MANUAL_METHODS: PayMethod[] = ["cash", "transfer", "pos", "other"];

const KIND_LABEL: Record<string, string> = { rent: "Rent", caution: "Caution fee", agency: "Agency fee", legal: "Legal fee", other: "Other charge" };

export function chargeLabel(kind: string, description?: string | null): string {
  if (kind === "other" && description) return description;
  return KIND_LABEL[kind] ?? description ?? kind;
}

/** What a receipt says it is for. A payment tied to a charge says the charge; one with no charge says what the person who recorded it wrote ("a payment: caution top-up"). */
export function paymentForLabel(charge: { kind: string; description: string | null } | null | undefined, note: string | null | undefined): string {
  if (charge) return chargeLabel(charge.kind, charge.description);
  const why = (note ?? "").trim().replace(/\s+/g, " ");
  return why ? `a payment: ${why.length > 60 ? `${why.slice(0, 57)}...` : why}` : "a payment";
}

/** Today's date as YYYY-MM-DD in the device's own time zone. */
export function todayIso(now: Date = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(now.getFullYear(), 4)}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function startOfMonthIso(today: string): string {
  return `${today.slice(0, 7)}-01`;
}

/** Last day of the month that `today` falls in. */
export function endOfMonthIso(today: string): string {
  const first = startOfMonthIso(today);
  const next = addMonthsIso(first, 1);
  return (next ? addDaysIso(next, -1) : null) ?? today;
}

/** "Good morning", "Good afternoon" or "Good evening" for the device's local hour. */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Whole days from one date to another (to minus from). */
export function daysBetween(fromIso: string, toIso: string): number {
  const a = parseIso(fromIso);
  const b = parseIso(toIso);
  if (!a || !b) return 0;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
}

export type ChargeState = "paid" | "overdue" | "due";

export interface ChargeStatus {
  remainingKobo: number;
  state: ChargeState;
  /** some money has been paid but not all of it */
  partial: boolean;
  daysOverdue: number;
}

export function chargeStatus(dueDate: string, amountKobo: number, paidKobo: number, today: string): ChargeStatus {
  const remainingKobo = Math.max(0, amountKobo - paidKobo);
  if (remainingKobo === 0) return { remainingKobo, state: "paid", partial: false, daysOverdue: 0 };
  const late = daysBetween(dueDate, today);
  return { remainingKobo, state: late > 0 ? "overdue" : "due", partial: paidKobo > 0, daysOverdue: Math.max(0, late) };
}

export function statusText(s: ChargeStatus): string {
  if (s.state === "paid") return "Paid";
  if (s.state === "overdue") return `${s.daysOverdue} day${s.daysOverdue === 1 ? "" : "s"} overdue${s.partial ? ", part paid" : ""}`;
  return s.partial ? "Part paid" : "Not yet due";
}

/** "R-000042" */
export function receiptNo(n: number): string {
  return `R-${String(n).padStart(6, "0")}`;
}

export interface Windowed { dueDate: string; remainingKobo: number }

/** Splits unpaid charges into overdue / due within `days` / later, with their totals. */
export function summarise(items: Windowed[], today: string, days = 30) {
  const limit = addDaysIso(today, days) ?? today;
  const out = { overdueKobo: 0, overdueCount: 0, soonKobo: 0, soonCount: 0 };
  for (const i of items) {
    if (i.remainingKobo <= 0) continue;
    if (i.dueDate < today) { out.overdueKobo += i.remainingKobo; out.overdueCount++; }
    else if (i.dueDate <= limit) { out.soonKobo += i.remainingKobo; out.soonCount++; }
  }
  return out;
}

const TITLES = /^(mr|mrs|miss|ms|dr|chief|engr|eng|prof|alhaji|alhaja|pastor|pst|rev|barr|hon|sir|madam|mallam|elder|apostle|arc)\.?$/i;

/** How to greet someone in a message: "Mrs. Okafor" if they have a title, otherwise their first name ("Ada"). */
export function greetingName(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "";
  if (words.length > 1 && TITLES.test(first)) return `${first} ${words[words.length - 1]}`;
  return first;
}

export interface ReceiptText {
  landlordName: string; tenantName: string; receiptNumber: number; amountKobo: number; paidOn: string;
  forLabel: string; unitLabel: string; propertyName: string;
  /** what is still owed on that charge after this payment; null if unknown */
  remainingKobo: number | null;
}

/** The message sent to a tenant on WhatsApp. Plain facts only. */
export function receiptMessage(r: ReceiptText): string {
  const first = greetingName(r.tenantName);
  const where = [r.unitLabel, r.propertyName].filter(Boolean).join(", ");
  const lines = [
    `Hello ${first}, we have received ${formatNaira(r.amountKobo)} on ${formatDate(r.paidOn)} for ${r.forLabel}${where ? ` (${where})` : ""}.`,
    `Receipt number: ${receiptNo(r.receiptNumber)}.`,
  ];
  if (r.remainingKobo !== null) lines.push(r.remainingKobo === 0 ? "This charge is now fully paid." : `Still to pay on this charge: ${formatNaira(r.remainingKobo)}.`);
  lines.push("Thank you.", r.landlordName);
  return lines.join("\n");
}
