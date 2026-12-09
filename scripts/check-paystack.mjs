// Run: node scripts/check-paystack.mjs   (bundles supabase/functions/_shared/paystack.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "paystack.mjs");
await build({ input: "supabase/functions/_shared/paystack.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const p = await import(pathToFileURL(out).href);

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log("ok  " + name); };
const SECRET = "sk_test_abc123";
const body = JSON.stringify({ event: "charge.success", data: { reference: "r1", amount: 750000 } });
const sig = (b, s = SECRET) => createHmac("sha512", s).update(b).digest("hex");

await ok("signature: Paystack's own scheme (HMAC SHA512 over the raw body) is accepted", async () => {
  assert.equal(await p.verifySignature(body, sig(body), SECRET), true);
  assert.equal(await p.verifySignature(body, sig(body).toUpperCase(), SECRET), true);
});
await ok("signature: any change to the body, the secret or the signature is refused", async () => {
  assert.equal(await p.verifySignature(body + " ", sig(body), SECRET), false);
  assert.equal(await p.verifySignature(body.replace("750000", "750001"), sig(body), SECRET), false);
  assert.equal(await p.verifySignature(body, sig(body, "sk_test_other"), SECRET), false);
  assert.equal(await p.verifySignature(body, sig(body).slice(0, -1) + (sig(body).endsWith("0") ? "1" : "0"), SECRET), false);
});
await ok("signature: missing, short, long, non-hex or empty-secret input is refused", async () => {
  for (const bad of [null, "", "abc", sig(body).slice(1), sig(body) + "00", "z".repeat(128), " " + sig(body).slice(1)]) assert.equal(await p.verifySignature(body, bad, SECRET), false);
  assert.equal(await p.verifySignature(body, sig(body, ""), ""), false);
});
await ok("the event key is stable for a re-delivery and different for anything else", async () => {
  const a = await p.eventKey("charge.success", body);
  assert.equal(a, await p.eventKey("charge.success", body));
  assert.notEqual(a, await p.eventKey("charge.success", body + " "));
  assert.notEqual(a, await p.eventKey("subscription.create", body));
  assert.ok(a.length > 30 && a.length < 200 && a.startsWith("charge.success:"));
});

const charge = (over = {}, dataOver = {}) => ({ event: "charge.success", data: { status: "success", reference: "ol_1", amount: 1500000, currency: "NGN", paid_at: "2027-01-12T10:00:00.000Z", customer: { customer_code: "CUS_1", email: "o@x.test", phone: "080", first_name: "Ada" }, plan: { plan_code: "PLN_g", name: "Growth", amount: 1500000 }, authorization: { last4: "4081", bin: "408408", signature: "SIG_1" }, ...dataOver }, ...over });
await ok("events: a payment keeps only what is needed and drops card and personal details", () => {
  const e = p.normalizeEvent(charge());
  assert.deepEqual(e, { kind: "charge_success", data: { reference: "ol_1", amount_kobo: 1500000, currency: "NGN", paid_at: "2027-01-12T10:00:00.000Z", customer_code: "CUS_1", email: "o@x.test", plan_code: "PLN_g" } });
  assert.ok(!JSON.stringify(e).includes("4081") && !JSON.stringify(e).includes("080") && !JSON.stringify(e).includes("Ada"));
});
await ok("events: a one-off payment (no plan) is still understood", () => {
  const e = p.normalizeEvent(charge({}, { plan: {} }));
  assert.equal(e.data.plan_code, undefined);
  assert.equal(e.data.reference, "ol_1");
});
await ok("events: a failed or unfinished charge is ignored", () => {
  assert.equal(p.normalizeEvent(charge({}, { status: "failed" })), null);
  assert.equal(p.normalizeEvent(charge({}, { status: undefined })), null);
});
await ok("events: subscription events, whichever way Paystack nests the code", () => {
  assert.deepEqual(p.normalizeEvent({ event: "subscription.create", data: { subscription_code: "SUB_1", next_payment_date: "2027-02-12T00:00:00.000Z", customer: { customer_code: "CUS_1", email: "o@x.test" }, plan: { plan_code: "PLN_g" }, email_token: "tok" } }),
    { kind: "subscription_create", data: { subscription_code: "SUB_1", customer_code: "CUS_1", email: "o@x.test", plan_code: "PLN_g", next_payment_date: "2027-02-12T00:00:00.000Z" } });
  assert.deepEqual(p.normalizeEvent({ event: "invoice.payment_failed", data: { subscription: { subscription_code: "SUB_1" }, customer: { customer_code: "CUS_1" } } }), { kind: "invoice_failed", data: { subscription_code: "SUB_1" } });
  assert.deepEqual(p.normalizeEvent({ event: "subscription.not_renew", data: { subscription_code: "SUB_1" } }), { kind: "not_renew", data: { subscription_code: "SUB_1" } });
  assert.deepEqual(p.normalizeEvent({ event: "subscription.disable", data: { subscription: { subscription_code: "SUB_1" } } }), { kind: "disable", data: { subscription_code: "SUB_1" } });
});
await ok("events: other events and malformed bodies are ignored, never thrown on", () => {
  for (const b of [null, undefined, 5, "x", [], {}, { event: 5 }, { event: "charge.success" }, { event: "charge.success", data: null }, { event: "charge.success", data: [] }, { event: "transfer.success", data: {} }, { event: "invoice.create", data: {} }, { event: "customeridentification.success", data: {} }]) assert.equal(p.normalizeEvent(b), null);
});
await ok("events: amounts must be whole non-negative numbers, strings must be short", () => {
  for (const amount of [1500000.5, -1, "1500000", null, NaN, Infinity, 2 ** 60]) assert.equal(p.normalizeEvent(charge({}, { amount })).data.amount_kobo, undefined, String(amount));
  assert.equal(p.normalizeEvent(charge({}, { reference: "x".repeat(201) })).data.reference, undefined);
  assert.equal(p.normalizeEvent(charge({}, { reference: "" })).data.reference, undefined);
  assert.equal(p.normalizeEvent(charge({}, { reference: { evil: 1 } })).data.reference, undefined);
  assert.equal(p.normalizeEvent(charge({}, { currency: 5 })).data.currency, undefined);
});
await ok("events: prototype tricks do not leak anything extra", () => {
  const e = p.normalizeEvent(JSON.parse('{"event":"charge.success","data":{"status":"success","reference":"r","__proto__":{"polluted":"yes"},"constructor":{"x":1}}}'));
  assert.deepEqual(Object.keys(e.data), ["reference"]);
  assert.equal({}.polluted, undefined);
});
await ok("web addresses: only real https paystack.com addresses are followed", () => {
  for (const good of ["https://checkout.paystack.com/abc123", "https://paystack.com/manage/subscriptions/x?token=1", "https://sub.checkout.paystack.com/a"]) assert.equal(p.isPaystackUrl(good), true, good);
  for (const bad of ["http://checkout.paystack.com/a", "https://evil.test/paystack.com", "https://paystack.com.evil.test/x", "https://notpaystack.com/x", "https://paystack.com@evil.test/x", "https://user:pw@checkout.paystack.com/x", "javascript:alert(1)", "//checkout.paystack.com/x", "checkout.paystack.com", "", " https://checkout.paystack.com/x", "https://checkout.paystack.com.:443@evil.test", null, undefined, 5, {}, "https://paystack.co/x", "https://evilpaystack.com/x", "https://checkout.paystack.com/" + "a".repeat(2000)]) assert.equal(p.isPaystackUrl(bad), false, String(bad));
});
await ok("plan and subscription codes are strictly shaped", () => {
  for (const g of ["starter", "growth", "portfolio", "a_1"]) assert.equal(p.isPlanCode(g), true);
  for (const b of ["", "Growth", "a b", "../x", "a".repeat(41), "x;drop", null, 5]) assert.equal(p.isPlanCode(b), false, String(b));
  assert.equal(p.isSubscriptionCode("SUB_abc123XYZ"), true);
  for (const b of ["SUB_", "SUB_a/../b", "SUB_ab", "sub_abc123", "SUB_abc 123", "CUS_abc123", "SUB_" + "a".repeat(41), null]) assert.equal(p.isSubscriptionCode(b), false, String(b));
});
await ok("errors: the browser only ever hears one of four safe words, or 'unavailable'", () => {
  assert.equal(p.safeError("already_subscribed"), "already_subscribed");
  assert.equal(p.safeError("ERROR: plan_unavailable (P0001)"), "plan_unavailable");
  assert.equal(p.safeError("rate_limited"), "rate_limited");
  assert.equal(p.safeError('relation "billing_checkouts" does not exist'), "unavailable");
  assert.equal(p.safeError(undefined), "unavailable");
  assert.equal(p.safeError({ message: "already_subscribed" }), "unavailable");
});
await ok("CORS: only the app's own address is allowed", () => {
  assert.equal(p.corsHeaders("https://app.example.test", "https://app.example.test/")["Access-Control-Allow-Origin"], "https://app.example.test");
  assert.equal(p.corsHeaders("https://evil.test", "https://app.example.test")["Access-Control-Allow-Origin"], undefined);
  assert.equal(p.corsHeaders(null, "https://app.example.test")["Access-Control-Allow-Origin"], undefined);
  assert.equal(p.corsHeaders("https://app.example.test", "not a url")["Access-Control-Allow-Origin"], undefined);
  assert.equal(p.corsHeaders("https://app.example.test", "")["Access-Control-Allow-Origin"], undefined);
});

console.log(`\nALL ${n} PAYSTACK CHECKS PASSED`);
