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
  out_owner_id: string; out_full_name: string; out_email: string | null; out_phone: string | null; out_plan_code: string; out_status: string;
  out_current_period_end: string | null; out_cancels_at_period_end: boolean; out_paystack_linked: boolean;
  out_units: number; out_agents: number; out_joined: string; out_total: number;
}

export type TemplateStatus = "draft" | "published" | "withdrawn";

export interface TemplateSummary {
  out_state: string; out_version: number; out_title: string; out_status: TemplateStatus;
  out_reviewed_at: string | null; out_reviewed_by: string | null; out_withdrawn_at: string | null; out_withdrawn_reason: string | null;
  out_notes: number; out_unknown: string[]; out_missing: string[]; out_chars: number; out_updated_at: string;
}

export interface AdminOverview {
  out_landlords: number; out_agents: number; out_tenants: number; out_properties: number; out_units: number;
  out_active_leases: number; out_trialing: number; out_active: number; out_past_due: number; out_cancelled: number;
  out_paying: number; out_open_maintenance: number; out_signups_7d: number; out_signups_30d: number;
  out_rent_collected_30d_kobo: number; out_checkouts_30d_kobo: number;
}

export interface DayPoint { date: string; count?: number; kobo?: number }

export interface Analytics {
  signups: { series: { date: string; count: number }[] };
  payments: { series: { date: string; kobo: number }[] };
  checkouts: { series: { date: string; kobo: number }[] };
  plans: { plan: string; landlords: number }[];
  top_landlords: { name: string; rent_kobo: number }[];
}

export interface RevenueOverview {
  platform: {
    total_kobo: number; today_kobo: number; week_kobo: number; month_kobo: number;
    by_plan: { plan: string; kobo: number }[];
    daily: { date: string; kobo: number }[];
    recent: { reference: string; email: string; plan: string; kobo: number; created_at: string }[];
  };
  rent_recorded: { total_kobo: number; daily: { date: string; kobo: number }[] };
}

export interface HealthCenter {
  subscriptions: { trialing: number; active: number; past_due: number; trials_ending_48h: number; cancelled_30d: number };
  billing: { pending_stuck_1h: number; successful_24h: number; failed_24h: number; webhook_errors_24h: number };
  integrity: { leases_without_charges: number; charges_unpaid_past_due: number; voided_payments_30d: number };
  capacity: {
    landlords: number; properties: number; units: number; tenants: number; leases: number; media_files: number;
    property_media_bytes: number; landlords_over_media: number; media_vs_plan: string;
  };
  customers: { landlords_without_properties: number; landlords_no_payments_30d: number; silent_30d: number };
  security: { admins: number; admins_without_mfa: number };
}

export interface RecordRow { out_total: number; out_row: Record<string, unknown> }

export interface AdminRow { out_user_id: string; out_email: string | null; out_created_at: string }

export type FeedbackStatus = "open" | "in_progress" | "resolved" | "closed";

export interface FeedbackRow {
  out_id: string; out_name: string | null; out_email: string | null; out_category: string | null; out_severity: string;
  out_message: string | null; out_status: FeedbackStatus; out_response: string | null; out_created_at: string;
}

export interface TemplateRow {
  state: string; version: number; title: string; body: string;
  lawyer_reviewed_at: string | null; reviewed_by: string | null; withdrawn_at: string | null; withdrawn_reason: string | null;
  optional_clauses?: { id: string; title: string; body: string }[];
}

export interface ActionRow { id: number; action: string; target: string; detail: Record<string, unknown>; created_at: string }

const KNOWN: Record<string, string> = {
  not_allowed: "You don’t have permission to do that. Sign out and in again with your two-step code.",
  plan_unknown: "That plan doesn’t exist.",
  plan_name_invalid: "The plan name must be between 1 and 40 characters.",
  plan_limit_invalid: "Limits must be whole numbers: at least 1 unit, and 0 or more agents. Leave a box empty for unlimited.",
  plan_price_invalid: "The price must be a whole number of naira from ₦100 to ₦10,000,000.",
  free_plan_no_price: "The free plan is never sold, so it has no price to set.",
  beta_must_stay_active: "The beta plan is where every new landlord starts, so it can’t be switched off.",
  template_unknown: "That template doesn’t exist.",
  template_is_final: "A published or withdrawn template can’t be changed. Start a new version instead.",
  clauses_invalid: "The clauses are not in the right shape. Each needs a title and text; there can be at most twelve.",
  clause_id_invalid: "A clause has a bad id. Remove it and add it again.",
  clause_id_repeated: "Two clauses have the same id. Remove one and add it again.",
  clause_title_invalid: "Every clause needs a title of 3 to 120 letters.",
  clause_body_invalid: "Every clause needs text of at least 20 characters (4,000 at most), and can’t start a line with “#”.",
  clause_has_notes: "A clause still has a reviewer’s note in it (something starting [LAWYER or [TODO). Remove it first.",
  clause_unknown_details: "A clause uses a {{detail}} the app does not know.",
  template_clause_invalid: "The optional clauses are not ready to publish. Open each one and check it.",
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
  landlord_unknown: "That landlord couldn’t be found.",
  media_limit_invalid: "Photo and video space must be a whole number of megabytes from 50 to 20000.",
  period_end_invalid: "That end date isn’t sensible. Leave it empty, or pick a date within the next five years.",
  paystack_subscription_live:
    "This landlord still has a live Paystack subscription, so their card would keep being charged. Ask them to cancel under Plan and billing → Manage billing (or cancel it in Paystack), then change the plan here.",
  resource_unknown: "That record list doesn’t exist.",
  admin_unknown: "There is no account with that email address.",
  admin_exists: "That person is already an admin.",
  admin_last_admin: "The last admin can’t be removed. Grant someone else first.",
  feedback_unknown: "That feedback message doesn’t exist any more.",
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
  plan_updated: "Plan changed", plan_price_set: "Price changed", plan_media_set: "Photo space changed", subscription_set: "Landlord's plan changed", template_saved: "Draft saved", template_version_started: "New version started",
  template_published: "Template published", template_withdrawn: "Template withdrawn",
  admin_granted: "Admin added", admin_removed: "Admin removed", feedback_updated: "Feedback answered",
};
export const actionWord = (a: string) => ACTION_WORDS[a] ?? a;

const FIELD_WORDS: Record<string, string> = { name: "name", max_units: "unit limit", max_agents: "agent limit", tenant_portal: "tenant portal", active: "on sale" };
const show = (v: unknown) => (v === null || v === undefined ? "unlimited/none" : v === true ? "yes" : v === false ? "no" : String(v));

/** A short plain description of what an action changed, built from the log's detail. */
export function describeAction(action: string, detail: Record<string, unknown>): string {
  if (action === "plan_updated") {
    const b = (detail.before ?? {}) as Record<string, unknown>, a = (detail.after ?? {}) as Record<string, unknown>;
    const parts = Object.keys(FIELD_WORDS).filter((k) => b[k] !== a[k]).map((k) => `${FIELD_WORDS[k]}: ${show(b[k])} → ${show(a[k])}`);
    return parts.length ? parts.join("; ") : "No change";
  }
  if (action === "plan_price_set") return `${naira(Number(detail.before_kobo ?? 0))} → ${naira(Number(detail.after_kobo ?? 0))}`;
  if (action === "plan_media_set") return `${show(detail.before_mb)} MB → ${show(detail.after_mb)} MB`;
  if (action === "subscription_set") {
    const b = (detail.before ?? {}) as Record<string, unknown>, a = (detail.after ?? {}) as Record<string, unknown>;
    const parts: string[] = [];
    if (b.plan !== a.plan) parts.push(`plan: ${show(b.plan)} → ${show(a.plan)}`);
    if (b.status !== a.status) parts.push(`status: ${statusWord(String(b.status))} → ${statusWord(String(a.status))}`);
    if (b.period_end !== a.period_end) parts.push(`period end: ${b.period_end ? String(b.period_end).slice(0, 10) : "none"} → ${a.period_end ? String(a.period_end).slice(0, 10) : "none"}`);
    if (typeof detail.agents_paused === "number" && detail.agents_paused > 0) parts.push(`${detail.agents_paused} agent${detail.agents_paused === 1 ? "" : "s"} paused`);
    if (typeof detail.reason === "string") parts.push(`reason: ${detail.reason}`);
    return parts.join("; ");
  }
  if (action === "template_published") return typeof detail.reviewed_by === "string" ? `Reviewed by ${detail.reviewed_by}` : "";
  if (action === "template_withdrawn") return typeof detail.reason === "string" ? detail.reason : "";
  if (action === "template_version_started") return typeof detail.copied_from === "number" ? `Copied from version ${detail.copied_from}` : "";
  if (action === "template_saved") return typeof detail.chars === "number" ? `${detail.chars.toLocaleString("en-NG")} characters` : "";
  if (action === "admin_granted") return "Admin added";
  if (action === "admin_removed") return "Admin removed";
  if (action === "feedback_updated") return typeof detail.status === "string" ? `Status: ${detail.status}` : "";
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

/** The statuses an admin may set, in plain words, with what each one means for the landlord. */
export const SET_STATUS_CHOICES: { value: string; label: string }[] = [
  { value: "active", label: "Active (has full access)" },
  { value: "trialing", label: "Free beta (has full access)" },
  { value: "past_due", label: "Payment due (still has access)" },
  { value: "cancelled", label: "Cancelled (read-only, no new records)" },
];

/** Can this landlord's plan be changed by hand? Not while a live Paystack subscription would keep charging the card. */
export const canOverride = (s: Pick<Subscriber, "out_paystack_linked" | "out_status">) => !(s.out_paystack_linked && s.out_status !== "cancelled");

/** Checks the "change a landlord's plan" form before it is sent. Returns a message, or null when it is fine. */
export function overrideProblem(reason: string, endDate: string): string | null {
  if (reason.trim().length < 5) return "Write a reason of at least 5 characters. It is kept in the activity log.";
  if (reason.trim().length > 300) return "The reason is too long (300 characters at most).";
  if (endDate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return "Pick the end date from the calendar, or leave it empty.";
  return null;
}

/** An empty date means no end date. Otherwise the end of that day, in the admin's own time. */
export function endDateToIso(endDate: string): string | null {
  if (endDate === "") return null;
  const d = new Date(`${endDate}T23:59:59`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Photo and video space for a plan, in whole megabytes from 50 to 20000. Returns undefined when the text is not valid. */
export function parseMediaMb(text: string): number | undefined {
  const t = text.trim();
  if (!/^\d{1,5}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 50 && n <= 20000 ? n : undefined;
}

/** A plan price typed in naira, as kobo for the database. Whole naira only, from ₦100 (the least Paystack takes for a
    naira payment) to ₦10,000,000 (a guard against a mistyped extra zero). Returns undefined when the text is not valid. */
export function parsePriceNaira(text: string): number | undefined {
  const t = text.trim();
  if (!/^\d{1,8}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 100 && n <= 10000000 ? n * 100 : undefined;
}
