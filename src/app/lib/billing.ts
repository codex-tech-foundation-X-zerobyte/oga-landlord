// Pure helpers for the Billing page. No network, no React.
import { formatDate, formatNaira } from "./format";

export interface PlanRow { code: string; name: string; price_kobo: number; max_units: number | null; max_agents: number | null; tenant_portal: boolean; media_mb: number; active: boolean; /** not sold online: the landlord contacts the admin */ contact_admin?: boolean }
export interface SubRow {
  plan_code: string; status: "trialing" | "active" | "past_due" | "cancelled"; current_period_end: string | null;
  paystack_subscription_code: string | null; cancels_at_period_end: boolean;
}

/** Plans are billed monthly. 0 is the free beta. */
/** A year is paid for as 11 months. This only decides what the page says before a quote exists: the database sets the real amount. */
export const BILLED_MONTHS_PER_YEAR = 11;
export type Months = 1 | 12;

/** "N15,000 a month" or "N165,000 for 12 months". */
export function priceLabel(kobo: number, months: Months): string {
  if (kobo <= 0) return "Free";
  return months === 12 ? `${formatNaira(kobo * BILLED_MONTHS_PER_YEAR)} for 12 months` : `${formatNaira(kobo)} a month`;
}

export function priceText(kobo: number): string {
  return kobo <= 0 ? "Free" : `${formatNaira(kobo)} a month`;
}

/** "Up to 30 units", "Unlimited units", "1 agent". */
export function limitText(n: number | null, one: string, many: string, upTo = true): string {
  if (n === null) return `Unlimited ${many}`;
  if (n === 0) return `No ${many}`;
  return `${upTo && n > 1 ? "Up to " : ""}${n} ${n === 1 ? one : many}`;
}

/** The plans a landlord can buy, cheapest first. The free beta and plans switched off are not for sale. */
export function plansForSale(plans: PlanRow[]): PlanRow[] {
  return plans.filter((p) => p.active && p.price_kobo > 0).sort((a, b) => a.price_kobo - b.price_kobo);
}

export interface State { headline: string; detail: string; tone: "good" | "warn" | "bad" | "neutral" }

/** What the landlord is told about their subscription, in plain words. */
export function subscriptionState(sub: SubRow | null, plan: PlanRow | null, betaOn = true): State {
  const name = plan?.name ?? "Your plan";
  if (!sub) return { headline: "No plan yet", detail: "Pick a plan below to get started.", tone: "neutral" };
  if (sub.plan_code === "beta" && !betaOn && sub.status !== "cancelled") return { headline: "The free beta has ended", detail: "You can still see everything, but adding new things is paused. Choose a plan below to continue.", tone: "bad" };
  const until = sub.current_period_end ? formatDate(sub.current_period_end.slice(0, 10)) : "";
  switch (sub.status) {
    case "trialing":
      return sub.plan_code === "beta"
        ? { headline: "Free beta", detail: "You’re on the free beta plan. Choose a paid plan below whenever you’re ready.", tone: "neutral" }
        : { headline: `${name} (trial)`, detail: "You’re on a trial. Choose a plan below to keep going.", tone: "neutral" };
    case "active":
      return sub.cancels_at_period_end
        ? { headline: `${name} · ends ${until || "soon"}`, detail: "You won’t be charged again. Everything stays available until then.", tone: "warn" }
        : { headline: `${name} · active`, detail: until ? `Paid until ${until}. Nothing renews automatically.` : "Your subscription is active.", tone: "good" };
    case "past_due":
      return { headline: `${name} · payment didn’t go through`, detail: "Please update your card with Manage billing. Everything keeps working while you sort it out.", tone: "warn" };
    case "cancelled":
      return { headline: "Subscription ended", detail: "You can still see everything, but adding new things is paused. Subscribe below to continue.", tone: "bad" };
  }
}

export interface Notice { title: string; detail: string }

const DAY = 86_400_000;
const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;

/** A short note for the Home screen when the subscription needs attention, or null when everything is fine. `today` is "YYYY-MM-DD". */
export function billingNotice(sub: SubRow | null, today: string, betaOn = true): Notice | null {
  if (!sub) return null;
  if (sub.plan_code === "beta" && !betaOn && sub.status !== "cancelled") return { title: "The free beta has ended", detail: "Adding new things is paused until you choose a plan." };
  if (sub.status === "past_due") return { title: "Your payment didn’t go through", detail: "Update your card so nothing is interrupted." };
  if (sub.status === "cancelled") return { title: "Your subscription has ended", detail: "Adding new things is paused until you subscribe again." };
  if (sub.status === "active" && sub.cancels_at_period_end && sub.current_period_end) {
    const left = dayNumber(sub.current_period_end.slice(0, 10)) - dayNumber(today);
    if (left < 0) return null;
    if (left <= 7) return { title: left === 0 ? "Your plan ends today" : `Your plan ends in ${left} day${left === 1 ? "" : "s"}`, detail: `It ends on ${formatDate(sub.current_period_end.slice(0, 10))} and won’t renew.` };
  }
  return null;
}

/** Mirrors the database rule, so the button is greyed out before the database would refuse. */
export function canSubscribe(sub: SubRow | null): boolean {
  if (!sub) return true;
  return !((sub.status === "active" || sub.status === "past_due") && sub.paystack_subscription_code !== null);
}

/** The reference Paystack puts in the address when sending the landlord back. Only our own shape is accepted. */
export function callbackReference(search: string): string {
  const params = new URLSearchParams(search);
  const ref = params.get("reference") ?? params.get("trxref") ?? "";
  return /^ol_[0-9a-f]{32}$/.test(ref) ? ref : "";
}

/** The browser only follows a payment address that really is https and paystack.com. */
export function isPaystackUrl(u: unknown): u is string {
  if (typeof u !== "string" || u.length > 2000 || !/^\S+$/.test(u)) return false;
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.username === "" && url.password === "" && (url.hostname === "paystack.com" || url.hostname.endsWith(".paystack.com"));
  } catch {
    return false;
  }
}

const CHECKOUT_MESSAGE: Record<string, string> = {
  already_subscribed: "You already paid for this period. Please wait a little before paying again.",
  plan_unavailable: "That plan isn’t available right now. Please choose another or try again later.",
  rate_limited: "Too many attempts. Please wait a little and try again.",
  change_at_period_end: "You can switch to a cheaper plan when your current plan ends.",
  not_allowed: "Only the landlord can manage billing.",
  not_signed_in: "Please log in again to continue.",
  no_subscription: "There’s no card to manage yet.",
  payment_unavailable: "We couldn’t reach the payment page. Nothing was charged. Please try again in a moment.",
};
/** A calm message for any error word the payment functions can return. */
export function checkoutMessage(code: unknown): string {
  // own keys only: a plain object also "has" names like constructor and toString
  const known = typeof code === "string" && Object.prototype.hasOwnProperty.call(CHECKOUT_MESSAGE, code);
  return known ? (CHECKOUT_MESSAGE[code] as string) : "Something went wrong. Nothing was charged. Please try again.";
}

export type Outcome = "waiting" | "paid" | "failed" | "unknown";
/** What a checkout's status means for the landlord returning from Paystack. */
export function outcomeOf(checkoutStatus: string | null | undefined): Outcome {
  if (checkoutStatus === "paid") return "paid";
  if (checkoutStatus === "failed") return "failed";
  if (checkoutStatus === "pending") return "waiting";
  return "unknown";
}

/** What the database says changing to a plan would cost today (billing_quote). */
export interface Quote { out_kind: "new" | "renew" | "upgrade" | "downgrade"; out_plan_code: string; out_price_kobo: number; out_credit_kobo: number; out_amount_kobo: number; out_ends_at: string }

export interface PlanChoice { button: string | null; note: string; disabled: boolean }

/** The words and the button on one plan card for someone who already has a paid plan. With no quote (nothing paid yet, or it could not be fetched) it is the plain Subscribe button. */
export function planChoice(q: Quote | null, currentName: string, currentEnd: string | null, months: Months = 1): PlanChoice {
  const endText = currentEnd ? formatDate(currentEnd.slice(0, 10)) : "";
  const span = months === 12 ? "12 months" : "a month";
  if (!q || q.out_kind === "new") {
    return { button: months === 12 ? "Subscribe for a year" : "Subscribe", note: months === 12 ? "You pay for 11 months and get 12." : "", disabled: false };
  }
  switch (q.out_kind) {
    case "renew":
      return { button: months === 12 ? "Add a year" : "Add another month", note: `Adds ${span} after ${endText || "your current paid time"}. You pay ${formatNaira(q.out_amount_kobo)}${months === 12 ? " (11 months' price)" : ""} and lose none of the days you have left.`, disabled: false };
    case "upgrade":
      return {
        button: `Upgrade for ${formatNaira(q.out_amount_kobo)}`,
        note: (q.out_credit_kobo > 0 ? `${formatNaira(q.out_credit_kobo)} off for the time you have left on ${currentName}. ` : "") + `${months === 12 ? "12 months" : "A fresh month"} on this plan ${months === 12 ? "start today, and you pay for 11." : "starts today."}`,
        disabled: false,
      };
    case "downgrade":
      return { button: null, note: `You can switch to this plan when ${currentName} ends${endText ? ` on ${endText}` : ""}. Switching now would lose the days you have paid for.`, disabled: true };
  }
}

/** The card of a plan that is not sold online: no button, just who to contact. */
export function contactChoice(adminContact: string): PlanChoice {
  const how = adminContact.trim();
  return { button: null, note: how ? `Contact the admin to get this plan: ${how}` : "Contact the Oga Landlord admin and we will set this plan up for you.", disabled: true };
}
