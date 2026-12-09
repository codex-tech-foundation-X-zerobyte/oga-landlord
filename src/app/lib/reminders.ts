// Rent reminders: wording, payment instructions, and the WhatsApp / email links. Pure functions.
import { formatDate, formatNaira, whatsappLink } from "./format";
import { daysBetween, greetingName, todayIso } from "./money";

export const TEMPLATE_MAX = 600;

export const DEFAULT_TEMPLATE =
  "Hello {name}, this is a friendly reminder that {amount} for {for} ({unit}, {property}) was due on {due}.\n" +
  "{payment}\n" +
  "Please send your payment confirmation once it is done. Thank you.\n" +
  "{landlord}";

export const PLACEHOLDERS = ["{name}", "{amount}", "{for}", "{unit}", "{property}", "{due}", "{payment}", "{landlord}"] as const;

export interface PaymentAccount {
  pay_bank_name: string | null; pay_account_name: string | null; pay_account_number: string | null; pay_note: string | null;
}

/** "Please pay to: GTBank, account name X, account number 0123456789. Note." or "" if nothing is set. */
export function paymentBlock(p: PaymentAccount | null): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.pay_bank_name) parts.push(p.pay_bank_name);
  if (p.pay_account_name) parts.push(`account name ${p.pay_account_name}`);
  if (p.pay_account_number) parts.push(`account number ${p.pay_account_number}`);
  const where = parts.length ? `Please pay to: ${parts.join(", ")}.` : "";
  return [where, p.pay_note ?? ""].filter(Boolean).join(" ");
}

export interface ReminderVars {
  tenantName: string; amountKobo: number; forLabel: string; unitLabel: string; propertyName: string;
  dueDate: string; payment: string; landlordName: string;
}

/** Fills the placeholders. Unknown placeholders are left as typed so the landlord can see a typo. */
export function renderReminder(template: string | null | undefined, v: ReminderVars): string {
  const t = template && template.trim() ? template : DEFAULT_TEMPLATE;
  const first = greetingName(v.tenantName);
  const values: Record<string, string> = {
    "{name}": first, "{amount}": formatNaira(v.amountKobo), "{for}": v.forLabel, "{unit}": v.unitLabel,
    "{property}": v.propertyName, "{due}": formatDate(v.dueDate), "{payment}": v.payment, "{landlord}": v.landlordName,
  };
  // a line that is only {payment} disappears completely when there is nothing to say
  let out = v.payment ? t : t.split("\n").filter((line) => line.trim() !== "{payment}").join("\n");
  for (const [k, val] of Object.entries(values)) out = out.split(k).join(val);
  // tidy what other empty values leave behind: "(, )", double spaces, runs of blank lines
  return out
    .replace(/\(\s*,\s*\)/g, "")
    .replace(/\(\s*,\s*/g, "(")
    .replace(/,\s*\)/g, ")")
    .replace(/ {2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function whatsappReminderLink(phone: string | null | undefined, message: string): string | null {
  const base = whatsappLink(phone);
  return base ? `${base}?text=${encodeURIComponent(message)}` : null;
}

export function mailtoLink(email: string | null | undefined, subject: string, body: string): string | null {
  return email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
}

export function reminderSubject(forLabel: string, dueDate: string): string {
  return `Rent reminder: ${forLabel} due ${formatDate(dueDate)}`;
}

/** "today", "yesterday", "3 days ago" for a timestamp, using the device's local date. */
export function agoText(sentAt: string, now: Date = new Date()): string {
  const days = daysBetween(todayIso(new Date(sentAt)), todayIso(now));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}
