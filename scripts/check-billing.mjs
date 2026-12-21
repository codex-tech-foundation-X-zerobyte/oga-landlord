// Run: node scripts/check-billing.mjs   (bundles src/app/lib/billing.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "billing.mjs");
await build({ input: "src/app/lib/billing.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const b = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const plan = (o = {}) => ({ code: "growth", name: "Growth", price_kobo: 1500000, max_units: 30, max_agents: 5, tenant_portal: true, active: true, ...o });
const sub = (o = {}) => ({ plan_code: "growth", status: "active", current_period_end: "2027-02-12T00:00:00Z", paystack_subscription_code: "SUB_1", cancels_at_period_end: false, ...o });

ok("prices and limits read naturally", () => {
  assert.equal(b.priceText(0), "Free");
  assert.equal(b.priceText(1500000), "₦15,000 a month");
  assert.equal(b.limitText(30, "unit", "units"), "Up to 30 units");
  assert.equal(b.limitText(1, "agent", "agents"), "1 agent");
  assert.equal(b.limitText(null, "unit", "units"), "Unlimited units");
  assert.equal(b.limitText(0, "agent", "agents"), "No agents");
});
ok("only paid, active plans are for sale, cheapest first", () => {
  const list = [plan({ code: "portfolio", price_kobo: 2500000 }), plan({ code: "beta", price_kobo: 0 }), plan({ code: "starter", price_kobo: 750000 }), plan({ code: "old", price_kobo: 100, active: false })];
  assert.deepEqual(b.plansForSale(list).map((p) => p.code), ["starter", "portfolio"]);
});
ok("the subscription is described in plain words for every state", () => {
  assert.equal(b.subscriptionState(null, null).tone, "neutral");
  assert.equal(b.subscriptionState(sub({ plan_code: "beta", status: "trialing", paystack_subscription_code: null }), plan({ name: "Beta" })).headline, "Free beta");
  const active = b.subscriptionState(sub(), plan());
  assert.deepEqual([active.headline, active.tone, active.detail], ["Growth · active", "good", "Paid until 12 Feb 2027. Nothing renews automatically."]);
  const ending = b.subscriptionState(sub({ cancels_at_period_end: true }), plan());
  assert.deepEqual([ending.headline, ending.tone], ["Growth · ends 12 Feb 2027", "warn"]);
  assert.match(ending.detail, /won’t be charged again/);
  const due = b.subscriptionState(sub({ status: "past_due" }), plan());
  assert.equal(due.tone, "warn");
  assert.match(due.detail, /keeps working/);
  const gone = b.subscriptionState(sub({ status: "cancelled" }), plan());
  assert.deepEqual([gone.headline, gone.tone], ["Subscription ended", "bad"]);
  for (const s of [active, ending, due, gone]) assert.ok(!/overdue|defaulter|failed|error/i.test(s.headline + s.detail), "no alarming words");
  assert.equal(b.subscriptionState(sub({ current_period_end: null }), plan()).detail, "Your subscription is active.");
});
ok("Home only nags when the subscription needs attention", () => {
  const today = "2027-02-10";
  assert.equal(b.billingNotice(null, today), null);
  assert.equal(b.billingNotice(sub({ status: "trialing", plan_code: "beta" }), today), null);
  assert.equal(b.billingNotice(sub(), today), null);
  assert.match(b.billingNotice(sub({ status: "past_due" }), today).title, /payment didn’t go through/);
  assert.match(b.billingNotice(sub({ status: "cancelled" }), today).title, /has ended/);
  // ending soon: only in the last 7 days, never in the past
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-03-30T00:00:00Z" }), today), null);
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-02-17T23:00:00Z" }), today).title, "Your plan ends in 7 days");
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-02-18T00:00:00Z" }), today), null);
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-02-11T00:00:00Z" }), today).title, "Your plan ends in 1 day");
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-02-10T05:00:00Z" }), today).title, "Your plan ends today");
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: "2027-02-09T00:00:00Z" }), today), null);
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: true, current_period_end: null }), today), null);
  assert.equal(b.billingNotice(sub({ cancels_at_period_end: false, current_period_end: "2027-02-11T00:00:00Z" }), today), null);
});
ok("subscribing is blocked exactly when the database would block it", () => {
  assert.equal(b.canSubscribe(null), true);
  assert.equal(b.canSubscribe(sub({ plan_code: "beta", status: "trialing", paystack_subscription_code: null })), true);
  assert.equal(b.canSubscribe(sub({ status: "cancelled" })), true);
  assert.equal(b.canSubscribe(sub({ status: "active", paystack_subscription_code: null })), true);
  assert.equal(b.canSubscribe(sub({ status: "active" })), false);
  assert.equal(b.canSubscribe(sub({ status: "past_due" })), false);
  assert.equal(b.canSubscribe(sub({ status: "active", cancels_at_period_end: true })), false);
});
ok("the return address only yields a reference in our own shape", () => {
  const ref = "ol_" + "0123456789abcdef".repeat(2);
  assert.equal(b.callbackReference(`?trxref=${ref}&reference=${ref}`), ref);
  assert.equal(b.callbackReference(`?reference=${ref}`), ref);
  assert.equal(b.callbackReference(`?trxref=${ref}`), ref);
  for (const bad of ["", "?reference=", "?reference=ol_short", `?reference=${ref}x`, `?reference=${ref.toUpperCase()}`, "?reference=<script>", `?reference=${ref}'%20or%201=1`, "?reference=../../x", "?other=1"]) assert.equal(b.callbackReference(bad), "", bad);
});
ok("only real https paystack.com addresses are followed", () => {
  assert.equal(b.isPaystackUrl("https://checkout.paystack.com/abc"), true);
  for (const bad of ["http://checkout.paystack.com/a", "https://evil.test/paystack.com", "https://paystack.com.evil.test/x", "https://paystack.com@evil.test/", "https://user:pw@paystack.com/", "javascript:alert(1)", " https://checkout.paystack.com/a", "https://checkout.paystack.com/a b", "", null, undefined, 5, "//checkout.paystack.com/a", "https://evilpaystack.com/"]) assert.equal(b.isPaystackUrl(bad), false, String(bad));
});
ok("every payment error word has a calm message and unknown ones never leak", () => {
  for (const code of ["already_subscribed", "plan_unavailable", "rate_limited", "not_allowed", "not_signed_in", "no_subscription", "payment_unavailable", "change_at_period_end"]) assert.ok(b.checkoutMessage(code).length > 20, code);
  assert.match(b.checkoutMessage("payment_unavailable"), /Nothing was charged/);
  for (const weird of ["relation \"x\" does not exist", undefined, null, 5, {}, "constructor", "__proto__", "toString"]) assert.match(b.checkoutMessage(weird), /Something went wrong\. Nothing was charged/);
});
ok("a checkout status maps to what the page does next", () => {
  assert.equal(b.outcomeOf("paid"), "paid");
  assert.equal(b.outcomeOf("failed"), "failed");
  assert.equal(b.outcomeOf("pending"), "waiting");
  for (const x of [undefined, null, "", "refunded"]) assert.equal(b.outcomeOf(x), "unknown");
});
const q = (o) => ({ out_kind: "upgrade", out_plan_code: "portfolio", out_price_kobo: 2500000, out_credit_kobo: 750000, out_amount_kobo: 1750000, out_ends_at: "2027-02-12T00:00:00Z", ...o });
ok("with no paid plan running, or no quote, a plan card is the plain Subscribe button", () => {
  assert.deepEqual(b.planChoice(null, "Growth", null), { button: "Subscribe", note: "", disabled: false });
  assert.deepEqual(b.planChoice(q({ out_kind: "new" }), "Growth", "2027-02-12T00:00:00Z"), { button: "Subscribe", note: "", disabled: false });
});
ok("an upgrade shows the amount to pay and the credit for the days left", () => {
  const c = b.planChoice(q({}), "Growth", "2027-02-12T00:00:00Z");
  assert.match(c.button, /^Upgrade for .*17,500/); assert.match(c.note, /7,500.*Growth/); assert.equal(c.disabled, false);
  assert.doesNotMatch(b.planChoice(q({ out_credit_kobo: 0, out_amount_kobo: 2500000 }), "Growth", null).note, /off for/);
});
ok("renewing the same plan says no days are lost and when the month is added", () => {
  const c = b.planChoice(q({ out_kind: "renew", out_credit_kobo: 0, out_amount_kobo: 1500000 }), "Growth", "2027-02-12T00:00:00Z");
  assert.equal(c.button, "Add another month"); assert.match(c.note, /after .*2027/); assert.match(c.note, /lose none/);
});
ok("a cheaper plan has no button and says when it opens", () => {
  const c = b.planChoice(q({ out_kind: "downgrade", out_credit_kobo: 0 }), "Portfolio", "2027-02-12T00:00:00Z");
  assert.equal(c.button, null); assert.equal(c.disabled, true); assert.match(c.note, /when Portfolio ends on .*2027/);
});
const betaSub = { owner_id: "o", plan_code: "beta", status: "trialing", current_period_end: null, paystack_subscription_code: null, cancels_at_period_end: false };
ok("when the beta is on, a beta landlord sees the usual free-plan message", () => {
  assert.equal(b.subscriptionState(betaSub, { code: "beta", name: "Free beta", price_kobo: 0 }, true).headline, "Free beta");
  assert.equal(b.billingNotice(betaSub, "2027-01-10", true), null);
});
ok("when the beta is off, a beta landlord is told it has ended and what that means", () => {
  const st = b.subscriptionState(betaSub, { code: "beta", name: "Free beta", price_kobo: 0 }, false);
  assert.equal(st.headline, "The free beta has ended"); assert.equal(st.tone, "bad"); assert.match(st.detail, /still see everything/);
  const n = b.billingNotice(betaSub, "2027-01-10", false);
  assert.ok(n); assert.match(n.title, /beta has ended/i); assert.match(n.detail, /paused/);
});
ok("a landlord on a paid plan never sees the beta message", () => {
  const paid = { ...betaSub, plan_code: "growth", status: "active", current_period_end: "2027-03-01T00:00:00Z" };
  assert.notEqual(b.subscriptionState(paid, { code: "growth", name: "Pro", price_kobo: 1500000 }, false).headline, "The free beta has ended");
  assert.equal(b.billingNotice(paid, "2027-01-10", false), null);
});
ok("a contact-the-admin plan has no button and says how to reach the admin", () => {
  const c = b.contactChoice("  WhatsApp 0803 000 0000 ");
  assert.equal(c.button, null); assert.equal(c.disabled, true); assert.match(c.note, /WhatsApp 0803 000 0000/);
  assert.match(b.contactChoice("").note, /Contact the Oga Landlord admin/);
});
ok("a year is priced as 11 months, a month as itself, and the label says which", () => {
  assert.equal(b.BILLED_MONTHS_PER_YEAR, 11);
  assert.match(b.priceLabel(1500000, 1), /15,000 a month/);
  assert.match(b.priceLabel(1500000, 12), /165,000 for 12 months/);
  assert.equal(b.priceLabel(0, 12), "Free");
});
ok("a yearly subscription says you pay for 11 months and get 12", () => {
  assert.equal(b.planChoice(null, "Pro", null, 12).button, "Subscribe for a year");
  assert.match(b.planChoice(null, "Pro", null, 12).note, /11 months and get 12/);
  assert.equal(b.planChoice(null, "Pro", null, 1).button, "Subscribe");
  assert.equal(b.planChoice(null, "Pro", null, 1).note, "");
});
ok("renewing for a year adds twelve months after the days left, and an upgrade says what it costs", () => {
  const r = b.planChoice({ out_kind: "renew", out_plan_code: "growth", out_price_kobo: 1500000, out_credit_kobo: 0, out_amount_kobo: 16500000, out_ends_at: "2028-02-12T00:00:00Z" }, "Pro", "2027-02-12T00:00:00Z", 12);
  assert.equal(r.button, "Add a year"); assert.match(r.note, /12 months after/); assert.match(r.note, /165,000/);
  const u = b.planChoice({ out_kind: "upgrade", out_plan_code: "portfolio", out_price_kobo: 2500000, out_credit_kobo: 8250000, out_amount_kobo: 19250000, out_ends_at: "2028-02-12T00:00:00Z" }, "Pro", "2027-02-12T00:00:00Z", 12);
  assert.match(u.button, /192,500/); assert.match(u.note, /82,500 off/); assert.match(u.note, /pay for 11/);
});
console.log(`\nALL ${n} BILLING CHECKS PASSED`);
