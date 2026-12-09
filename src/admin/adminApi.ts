// Types and plain-language helpers for the superadmin screens. Pure functions only, so they can be checked offline.

export interface PlanOverview {
  out_code: string; out_name: string; out_price_kobo: number; out_max_units: number | null; out_max_agents: number | null;
  out_tenant_portal: boolean; out_paystack_plan_code: string | null; out_active: boolean;
  out_subscribers: number; out_over_units: number; out_over_agents: number;
}

export interface Summary {
  out_landlords: number; out_agents: number; out_tenants: number; out_trialing: number; out_active: number;
  out_past_due: number; out_cancelled: number; out_paying: number;
}

export interface Subscriber {
  out_owner_id: string; out_full_name: string; out_phone: string | null; out_plan_code: string; out_status: string;
  out_current_period_end: string | null; out_cancels_at_period_end: boolean; out_paystack_linked: boolean;
  out_units: number; out_agents: number; out_joined: string; out_total: number;
}

export type TemplateStatus = "draft" | "published" | "withdrawn";

export interface TemplateSummary {
  out_state: string; out_version: number; out_title: string; out_status: TemplateStatus;
  out_reviewed_at: string | null; out_reviewed_by: string | null; out_withdrawn_at: string | null; out_withdrawn_reason: string | null;
  out_notes: number; out_unknown: string[]; out_missing: string[]; out_chars: number; out_updated_at: string;
}

export interface TemplateRow {
  state: string; version: number; title: string; body: string;
  lawyer_reviewed_at: string | null; reviewed_by: string | null; withdrawn_at: string | null; withdrawn_reason: string | null;
}

export interface ActionRow { id: number; action: string; target: string; detail: Record<string, unknown>; created_at: string }

const KNOWN: Record<string, string> = {
  not_allowed: "You don’t have permission to do that. Sign out and in again with your two-step code.",
  plan_unknown: "That plan doesn’t exist.",
  plan_name_invalid: "The plan name must be between 1 and 40 characters.",
  plan_limit_invalid: "Limits must be whole numbers: at least 1 unit, and 0 or more agents. Leave a box empty for unlimited.",
  paystack_code_invalid: "A Paystack plan code looks like PLN_ followed by letters and numbers. Copy it from your Paystack dashboard.",
  paystack_code_in_use: "Another plan already uses that Paystack plan code.",
  paystack_code_required: "This plan is on sale, so it needs its Paystack plan code. Switch the plan off first if you want to remove the code.",
  free_plan_has_no_paystack: "The free plan is never sold, so it has no Paystack plan.",
  beta_must_stay_active: "The beta plan is where every new landlord starts, so it can’t be switched off.",
  template_unknown: "That template doesn’t exist.",
  template_is_final: "A published or withdrawn template can’t be changed. Start a new version instead.",
  template_title_invalid: "The title must be between 1 and 120 characters.",
  template_body_invalid: "The agreement text is missing or too long (60,000 characters at most).",
  template_has_notes: "There are still reviewer notes such as [LAWYER ...] in the text. Replace each one with the final wording.",
  template_unknown_details: "The text uses a {{detail}} the app doesn’t know. Fix the name, or the agreement can’t be made.",
  template_missing_details: "The text leaves out details every agreement needs (see the list below the editor).",
  reviewer_needed: "Enter the name of the lawyer who reviewed this template (at least 3 characters).",
  draft_exists: "This state already has a draft in progress. Finish or publish that one first.",
  template_not_published: "Only a published template can be withdrawn.",
  reason_needed: "Give a reason (at least 5 characters).",
  invalid_status: "That status isn’t recognised.",
};

/** Turns a database error into a plain message. Never shows raw technical text. */
export function adminError(e: { message?: string; code?: string } | null | undefined): string {
  const msg = e?.message ?? "";
  for (const [key, text] of Object.entries(KNOWN)) if (msg.includes(key)) return text;
  if (e?.code === "42501" || /permission denied|row-level security/i.test(msg)) return "You don’t have permission to do that.";
  return "Something went wrong. Please try again.";
}

export const naira = (kobo: number) => `\u20a6${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

/** "" or whitespace means unlimited (null); anything else must be a whole number of at least `min`. Returns undefined for an invalid entry. */
export function parseLimit(text: string, min: number): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d{1,6}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= min ? n : undefined;
}

export const limitLabel = (n: number | null) => (n === null ? "Unlimited" : String(n));

const STATUS_WORDS: Record<string, string> = { trialing: "Free beta", active: "Active", past_due: "Payment due", cancelled: "Cancelled" };
export const statusWord = (s: string) => STATUS_WORDS[s] ?? s;

/** One line for the state list: what the newest version of a state's template needs next. */
export function templateNextStep(t: TemplateSummary): string {
  if (t.out_status === "published") return "In use";
  if (t.out_status === "withdrawn") return "Withdrawn: start a new version";
  if (t.out_notes > 0) return `${t.out_notes} reviewer note${t.out_notes === 1 ? "" : "s"} left`;
  if (t.out_unknown.length > 0) return "Unknown detail in the text";
  if (t.out_missing.length > 0) return "Missing required details";
  return "Ready to publish";
}

const ACTION_WORDS: Record<string, string> = {
  plan_updated: "Plan changed", template_saved: "Draft saved", template_version_started: "New version started",
  template_published: "Template published", template_withdrawn: "Template withdrawn",
};
export const actionWord = (a: string) => ACTION_WORDS[a] ?? a;

const FIELD_WORDS: Record<string, string> = { name: "name", max_units: "unit limit", max_agents: "agent limit", tenant_portal: "tenant portal", paystack_plan_code: "Paystack plan", active: "on sale" };
const show = (v: unknown) => (v === null || v === undefined ? "unlimited/none" : v === true ? "yes" : v === false ? "no" : String(v));

/** A short plain description of what an action changed, built from the log's detail. */
export function describeAction(action: string, detail: Record<string, unknown>): string {
  if (action === "plan_updated") {
    const b = (detail.before ?? {}) as Record<string, unknown>, a = (detail.after ?? {}) as Record<string, unknown>;
    const parts = Object.keys(FIELD_WORDS).filter((k) => b[k] !== a[k]).map((k) => `${FIELD_WORDS[k]}: ${show(b[k])} → ${show(a[k])}`);
    return parts.length ? parts.join("; ") : "No change";
  }
  if (action === "template_published") return typeof detail.reviewed_by === "string" ? `Reviewed by ${detail.reviewed_by}` : "";
  if (action === "template_withdrawn") return typeof detail.reason === "string" ? detail.reason : "";
  if (action === "template_version_started") return typeof detail.copied_from === "number" ? `Copied from version ${detail.copied_from}` : "";
  if (action === "template_saved") return typeof detail.chars === "number" ? `${detail.chars.toLocaleString("en-NG")} characters` : "";
  return "";
}

/** Sample lease details used to preview a template. Clearly made-up names, so nobody mistakes a preview for a real agreement. */
export const SAMPLE_VALUES: Record<string, string> = {
  agreement_date: "1st March 2027", landlord_name: "Sample Landlord", landlord_address: "1 Sample Street, Enugu", tenant_name: "Sample Tenant",
  tenant_address: "2 Sample Close, Enugu", tenant_phone: "+2348000000000", property_name: "Sample Court", property_address: "3 Sample Road, Enugu",
  unit_label: "Flat 2", state: "Enugu", annual_rent: "\u20a61,200,000", annual_rent_words: "One Million, Two Hundred Thousand Naira Only",
  payment_frequency: "yearly, in advance", start_date: "1st March 2027", end_date: "28th February 2028", caution_amount: "\u20a6100,000",
  caution_amount_words: "One Hundred Thousand Naira Only",
};
