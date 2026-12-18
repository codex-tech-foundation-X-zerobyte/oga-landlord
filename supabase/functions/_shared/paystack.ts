// Pure helpers shared by the Paystack functions. Uses only Web Crypto and standard JavaScript, so the same file runs in Deno
// (the deployed functions) and in Node (scripts/check-paystack.mjs).

export type Kind = "charge_success" | "subscription_create" | "invoice_failed" | "not_renew" | "disable" | "invoice_update"
  | "dispute_create" | "dispute_remind" | "dispute_resolve";
export interface Normalized { kind: Kind; data: Record<string, string | number> }

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Paystack signs the RAW request body with HMAC SHA512 and your secret key, and sends it as hex in x-paystack-signature. */
export async function verifySignature(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret || !/^[0-9a-fA-F]{128}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  const given = signature.toLowerCase();
  let diff = 0; // compare every character, so the time taken does not reveal how much matched
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** One key per delivery: Paystack re-sends the identical body, so the same body always gives the same key. */
export async function eventKey(eventName: string, rawBody: string): Promise<string> {
  const digest = hex(await crypto.subtle.digest("SHA-256", enc.encode(rawBody)));
  return `${String(eventName).slice(0, 60)}:${digest}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= 200 ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
/** Paystack ids are whole numbers; the database keeps them as text. */
const id = (v: unknown): string | undefined => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === "string" && /^[0-9]{1,20}$/.test(v) ? v : undefined);
const pick = (o: Record<string, string | number | undefined>): Record<string, string | number> =>
  Object.fromEntries(Object.entries(o).filter((e): e is [string, string | number] => e[1] !== undefined));

/** Pulls out only the few fields the database needs. Events we do not act on return null. */
export function normalizeEvent(body: unknown): Normalized | null {
  if (!isObj(body) || typeof body.event !== "string" || !isObj(body.data)) return null;
  const d = body.data;
  const customer = isObj(d.customer) ? d.customer : {};
  const plan = isObj(d.plan) ? d.plan : {};
  const subscription = isObj(d.subscription) ? d.subscription : {};
  switch (body.event) {
    case "charge.success":
      if (d.status !== "success") return null;
      return { kind: "charge_success", data: pick({ reference: str(d.reference), amount_kobo: int(d.amount), currency: str(d.currency), paid_at: str(d.paid_at), customer_code: str(customer.customer_code), email: str(customer.email), plan_code: str(plan.plan_code),
        transaction_id: id(d.id), channel: str(d.channel), fees_kobo: int(d.fees),
        subaccount_code: str(isObj(d.subaccount) ? d.subaccount.subaccount_code : undefined) }) };
    case "subscription.create":
      return { kind: "subscription_create", data: pick({ subscription_code: str(d.subscription_code), customer_code: str(customer.customer_code), email: str(customer.email), plan_code: str(plan.plan_code), next_payment_date: str(d.next_payment_date) }) };
    case "invoice.payment_failed":
      return { kind: "invoice_failed", data: pick({ subscription_code: str(subscription.subscription_code) ?? str(d.subscription_code) }) };
    case "subscription.not_renew":
      return { kind: "not_renew", data: pick({ subscription_code: str(d.subscription_code) ?? str(subscription.subscription_code) }) };
    case "subscription.disable":
      return { kind: "disable", data: pick({ subscription_code: str(d.subscription_code) ?? str(subscription.subscription_code) }) };
    case "invoice.update": {
      // An invoice that has been paid. Money is recorded by charge.success; this only tells us when the next charge is due.
      if (d.paid !== true) return null;
      const next = str(subscription.next_payment_date);
      return { kind: "invoice_update", data: pick({ subscription_code: str(subscription.subscription_code), customer_code: str(customer.customer_code), next_payment_date: next }) };
    }
    case "charge.dispute.create":
    case "charge.dispute.remind":
    case "charge.dispute.resolve": {
      const kind = body.event === "charge.dispute.create" ? "dispute_create" : body.event === "charge.dispute.remind" ? "dispute_remind" : "dispute_resolve";
      const tx = isObj(d.transaction) ? d.transaction : {};
      return { kind, data: pick({
        dispute_id: id(d.id), status: str(d.status), resolution: str(d.resolution), category: str(d.category), currency: str(d.currency) ?? str(tx.currency),
        reference: str(tx.reference), transaction_id: id(tx.id), amount_kobo: int(tx.amount), refund_amount_kobo: int(d.refund_amount),
        due_at: str(d.dueAt) ?? str(d.due_at), resolved_at: str(d.resolvedAt) ?? str(d.resolved_at), opened_at: str(d.created_at) }) };
    }
    default:
      return null;
  }
}

/** A web address is only followed if it is a real https paystack.com address. */
export function isPaystackUrl(u: unknown): u is string {
  if (typeof u !== "string" || u.length > 2000 || !/^\S+$/.test(u)) return false; // no spaces or control characters anywhere
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.username === "" && url.password === "" && (url.hostname === "paystack.com" || url.hostname.endsWith(".paystack.com"));
  } catch {
    return false;
  }
}

export const isPlanCode = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v);
export const isSubscriptionCode = (v: unknown): v is string => typeof v === "string" && /^SUB_[A-Za-z0-9]{3,40}$/.test(v);

/** The one error word the browser may be told. Anything else becomes a generic message. */
const SAFE_ERRORS = new Set(["already_subscribed", "plan_unavailable", "rate_limited", "not_allowed", "change_at_period_end",
  "online_not_available", "plan_inactive", "already_paid", "claim_amount_too_big"]);
export function safeError(message: unknown): string {
  const m = typeof message === "string" ? message : "";
  for (const code of SAFE_ERRORS) if (m.includes(code)) return code;
  return "unavailable";
}

/** CORS: only the app's own address may call these from a browser. */
export function corsHeaders(origin: string | null, siteUrl: string): Record<string, string> {
  let allowed = "";
  try { allowed = new URL(siteUrl).origin; } catch { /* no valid site address: allow nothing */ }
  const h: Record<string, string> = { "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
  if (origin && allowed && origin === allowed) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

/** Checks for the payout-account and rent functions. */
export const isBankCode = (v: unknown): v is string => typeof v === "string" && /^[0-9A-Za-z]{2,10}$/.test(v);
export const isAccountNumber = (v: unknown): v is string => typeof v === "string" && /^[0-9]{10}$/.test(v);
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const isSubaccountCode = (v: unknown): v is string => typeof v === "string" && /^ACCT_[A-Za-z0-9]{3,40}$/.test(v);
