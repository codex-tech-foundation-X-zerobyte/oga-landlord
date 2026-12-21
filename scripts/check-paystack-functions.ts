// Run: npx deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions scripts/check-paystack-functions.ts   (the first run downloads the Supabase library from npm)
// Runs the three real Paystack functions with the network faked out: no Paystack, no database, no money.
// two tiny assertion helpers, so the test needs nothing from the internet but the Supabase library the functions already use
function assert(cond: unknown, msg = "assertion failed"): asserts cond { if (!cond) throw new Error(msg); }
function assertEquals(actual: unknown, expected: unknown, msg = ""): void {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} expected ${e} but got ${a}`);
}

const SECRET = "sk_test_unit_secret";
const SITE = "https://app.example.test";
Deno.env.set("PAYSTACK_SECRET_KEY", SECRET);
Deno.env.set("SITE_URL", SITE);
Deno.env.set("SUPABASE_ANON_KEY", "anon-key");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-key");

// ---- a fake database (a real little server on this computer) and a fake Paystack (the one web address the functions call by name) ----
interface Call { url: string; method: string; headers: Headers; body: string }
let calls: Call[] = [];
let rpc: Record<string, (args: Record<string, unknown>) => { status: number; body: unknown }> = {};
let authUser: { status: number; body: unknown } = { status: 200, body: { id: "user-1", aud: "authenticated", role: "authenticated", email: "a@b.test" } };
let tableRows: unknown[] = [];
let profileRow: unknown = { role: "landlord", full_name: "Chinedu Okeke" };
let payoutRow: unknown = null;
let upserts: unknown[] = [];
let paystack: (c: Call) => { status: number; body: unknown } | "throw" = () => ({ status: 200, body: {} });
const asJson = (r: { status: number; body: unknown }) => new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });

const realServe = Deno.serve.bind(Deno);
const server = realServe({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, async (req: Request) => {
  const call: Call = { url: req.url, method: req.method, headers: req.headers, body: req.method === "GET" ? "" : await req.text() };
  calls.push(call);
  const u = new URL(req.url);
  if (u.pathname.startsWith("/rest/v1/rpc/")) {
    const h = rpc[u.pathname.split("/").pop() ?? ""];
    return h ? asJson(h(JSON.parse(call.body || "{}"))) : asJson({ status: 404, body: { message: "no such function" } });
  }
  if (u.pathname === "/auth/v1/user") return asJson(authUser);
  if (u.pathname === "/auth/v1/token") return JSON.parse(call.body).password === "right-password"
    ? asJson({ status: 200, body: { access_token: "a.b.c", refresh_token: "r", token_type: "bearer", expires_in: 3600, user: authUser.body } })
    : asJson({ status: 400, body: { error: "invalid_grant", error_description: "Invalid login credentials" } });
  if (u.pathname === "/auth/v1/logout") return asJson({ status: 200, body: {} });
  const asRows = (row: unknown) => asJson({ status: 200, body: row ? [row] : [] });
  if (u.pathname === "/rest/v1/profiles") return asRows(profileRow);
  if (u.pathname === "/rest/v1/payout_accounts") { if (req.method === "GET") return asRows(payoutRow); upserts.push(JSON.parse(call.body || "{}")); return asJson({ status: 201, body: [] }); }
  if (u.pathname.startsWith("/rest/v1/")) return asJson({ status: 200, body: tableRows });
  return asJson({ status: 404, body: {} });
});
Deno.env.set("SUPABASE_URL", `http://127.0.0.1:${(server.addr as Deno.NetAddr).port}`);

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const req = new Request(input, init);
  if (new URL(req.url).host !== "api.paystack.co") return realFetch(input, init);
  const call: Call = { url: req.url, method: req.method, headers: req.headers, body: req.method === "GET" ? "" : await req.text() };
  calls.push(call);
  const r = paystack(call);
  if (r === "throw") throw new TypeError("network down");
  return asJson(r);
}) as typeof fetch;

const t = (name: string, fn: () => Promise<void> | void) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

// ---- load each function, capturing the handler it registers ----
type Handler = (req: Request) => Response | Promise<Response>;
async function load(path: string): Promise<Handler> {
  let h: Handler | undefined;
  (Deno as unknown as { serve: (x: Handler) => void }).serve = (x: Handler) => { h = x; };
  await import(path);
  assert(h, "the function registered no handler");
  return h;
}
const webhook = await load("../supabase/functions/paystack-webhook/index.ts");
const checkout = await load("../supabase/functions/paystack-checkout/index.ts");
const manage = await load("../supabase/functions/paystack-manage/index.ts");
const rentCheckout = await load("../supabase/functions/paystack-rent-checkout/index.ts");
const payoutAccount = await load("../supabase/functions/paystack-payout-account/index.ts");

const enc = new TextEncoder();
async function sign(body: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const reset = () => { profileRow = { role: "landlord", full_name: "Chinedu Okeke" }; payoutRow = null; upserts = []; calls = []; rpc = { payout_lookup_take: () => ({ status: 200, body: true }) }; tableRows = []; authUser = { status: 200, body: { id: "user-1", aud: "authenticated", role: "authenticated", email: "a@b.test" } }; paystack = () => ({ status: 200, body: {} }); };
const hook = async (body: string, sig?: string | null) => webhook(new Request("https://x.test/hook", { method: "POST", body, headers: sig === null ? {} : { "x-paystack-signature": sig ?? (await sign(body)) } }));
const rpcCalls = () => calls.filter((c) => c.url.includes("/rest/v1/rpc/"));

const CHARGE = JSON.stringify({ event: "charge.success", data: { status: "success", reference: "ol_abc12345", amount: 1500000, currency: "NGN", paid_at: "2027-01-12T10:00:00.000Z", customer: { customer_code: "CUS_1", email: "o@x.test", phone: "0803" }, plan: { plan_code: "PLN_growth" }, authorization: { card_type: "visa", last4: "4081", bin: "408408" } } });

t("webhook: only POST", async () => {
  reset();
  assertEquals((await webhook(new Request("https://x.test/hook"))).status, 405);
});
t("webhook: a missing, wrong or forged signature is refused and nothing reaches the database", async () => {
  reset();
  assertEquals((await hook(CHARGE, null)).status, 401);
  assertEquals((await hook(CHARGE, "nonsense")).status, 401);
  assertEquals((await hook(CHARGE, await sign(CHARGE, "sk_test_another_secret"))).status, 401);
  assertEquals((await hook(CHARGE, await sign(CHARGE + " "))).status, 401); // signed a different body
  assertEquals(rpcCalls().length, 0);
});
t("webhook: a valid payment is passed on with only the fields the database needs", async () => {
  reset();
  rpc.billing_apply = () => ({ status: 200, body: "activated" });
  const res = await hook(CHARGE);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, outcome: "activated" });
  const c = rpcCalls();
  assertEquals(c.length, 1);
  const args = JSON.parse(c[0].body);
  assertEquals(args.p_kind, "charge_success");
  assert(String(args.p_key).startsWith("charge.success:") && args.p_key.length > 30);
  assertEquals(args.p_data, { reference: "ol_abc12345", amount_kobo: 1500000, currency: "NGN", paid_at: "2027-01-12T10:00:00.000Z", customer_code: "CUS_1", email: "o@x.test", plan_code: "PLN_growth" });
  assert(!c[0].body.includes("4081") && !c[0].body.includes("0803"), "card and phone details are never forwarded");
  assertEquals(c[0].headers.get("authorization"), "Bearer service-key");
});
t("webhook: a dispute and a paid invoice reach the database; an unpaid invoice and an unknown event do not", async () => {
  reset();
  rpc.billing_apply = () => ({ status: 200, body: "dispute_open" });
  const dispute = JSON.stringify({ event: "charge.dispute.create", data: { id: 9876, status: "awaiting-merchant-feedback", category: "chargeback", currency: "NGN", refund_amount: 750000,
    dueAt: "2027-01-15T18:00:00.000Z", transaction: { id: 302961, reference: "ol_abc12345", amount: 750000 }, customer: { email: "o@x.test", phone: "0803" } } });
  assertEquals((await hook(dispute)).status, 200);
  let c = rpcCalls();
  assertEquals(c.length, 1);
  let args = JSON.parse(c[0].body);
  assertEquals(args.p_kind, "dispute_create");
  assertEquals(args.p_data.dispute_id, "9876");
  assertEquals(args.p_data.reference, "ol_abc12345");
  assert(!c[0].body.includes("o@x.test") && !c[0].body.includes("0803"), "customer details are never forwarded");
  reset();
  rpc.billing_apply = () => ({ status: 200, body: "period_synced" });
  const invoice = (paid: boolean) => JSON.stringify({ event: "invoice.update", data: { paid, subscription: { subscription_code: "SUB_abc123", next_payment_date: "2027-02-12T00:00:00.000Z" }, customer: { customer_code: "CUS_1" } } });
  assertEquals((await hook(invoice(true))).status, 200);
  c = rpcCalls();
  assertEquals(c.length, 1);
  args = JSON.parse(c[0].body);
  assertEquals(args.p_kind, "invoice_update");
  assertEquals(args.p_data, { subscription_code: "SUB_abc123", customer_code: "CUS_1", next_payment_date: "2027-02-12T00:00:00.000Z" });
  reset();
  assertEquals(await (await hook(invoice(false))).json(), { ok: true, outcome: "ignored" });
  assertEquals(await (await hook(JSON.stringify({ event: "charge.dispute.something_new", data: { id: 1 } }))).json(), { ok: true, outcome: "ignored" });
  assertEquals(rpcCalls().length, 0);
});
t("webhook: the same delivery always gets the same key, a different one does not", async () => {
  reset();
  rpc.billing_apply = () => ({ status: 200, body: "duplicate" });
  await hook(CHARGE); await hook(CHARGE);
  await hook(CHARGE.replace("1500000", "1500001"));
  const keys = rpcCalls().map((c) => JSON.parse(c.body).p_key);
  assertEquals(keys[0], keys[1]);
  assert(keys[0] !== keys[2]);
});
t("webhook: events we do not act on get a 200 and no database call", async () => {
  reset();
  for (const b of [JSON.stringify({ event: "transfer.success", data: {} }), JSON.stringify({ event: "charge.success", data: { status: "failed", reference: "x" } }), JSON.stringify({ event: "invoice.create", data: {} })]) {
    const res = await hook(b);
    assertEquals(res.status, 200);
    assertEquals((await res.json()).outcome, "ignored");
  }
  assertEquals(rpcCalls().length, 0);
});
t("webhook: a database failure answers 500 so Paystack sends the event again", async () => {
  reset();
  rpc.billing_apply = () => ({ status: 500, body: { message: "boom" } });
  const res = await hook(CHARGE);
  assertEquals(res.status, 500);
  assert(!(await res.text()).includes("boom"), "internal errors are not echoed");
});
t("webhook: signed junk, oversized bodies and missing settings", async () => {
  reset();
  assertEquals((await hook("not json")).status, 400);
  assertEquals((await hook("x".repeat(200_001))).status, 413);
  Deno.env.delete("PAYSTACK_SECRET_KEY");
  assertEquals((await hook(CHARGE, "a".repeat(128))).status, 500);
  Deno.env.set("PAYSTACK_SECRET_KEY", SECRET);
});

const post = (h: Handler, body: unknown, headers: Record<string, string> = { Authorization: "Bearer user-jwt", Origin: SITE }) =>
  h(new Request("https://x.test/fn", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } }));
const ROW = { out_reference: "ol_ref00001", out_email: "o@x.test", out_amount_kobo: 1500000 };

t("checkout: a year is asked for as 12 months, only 1 or 12 are accepted, and the database sets the amount", async () => {
  reset(); rpc.billing_create_checkout = () => ({ status: 200, body: [{ ...ROW, out_amount_kobo: 16500000 }] });
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/yr" } } });
  const res = await post(checkout, { plan: "growth", months: 12 });
  assertEquals(res.status, 200);
  const args = JSON.parse(rpcCalls()[0].body); assertEquals([args.p_plan, args.p_months], ["growth", 12]);
  assertEquals(JSON.parse(calls.find((c) => c.url.includes("transaction/initialize"))!.body).amount, 16500000);
  reset(); rpc.billing_create_checkout = () => ({ status: 200, body: [ROW] });
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/mo" } } });
  await post(checkout, { plan: "growth" });
  assertEquals(JSON.parse(rpcCalls()[0].body).p_months, 1, "no months means one month");
  for (const bad of [6, 0, -12, 12.5, "12", null]) { reset(); assertEquals((await post(checkout, { plan: "growth", months: bad })).status, 400, String(bad)); assertEquals(rpcCalls().length, 0); }
});
t("checkout: browsers from the app may call it, others get no permission", async () => {
  reset();
  const ok = await checkout(new Request("https://x.test/fn", { method: "OPTIONS", headers: { Origin: SITE } }));
  assertEquals(ok.status, 204);
  assertEquals(ok.headers.get("Access-Control-Allow-Origin"), SITE);
  const bad = await checkout(new Request("https://x.test/fn", { method: "OPTIONS", headers: { Origin: "https://evil.test" } }));
  assertEquals(bad.headers.get("Access-Control-Allow-Origin"), null);
});
t("checkout: needs a login and a sane plan, and rejects a token the auth server rejects", async () => {
  reset();
  assertEquals((await post(checkout, { plan: "growth" }, { Origin: SITE })).status, 401);
  assertEquals((await post(checkout, { plan: "Bad Plan!" })).status, 400);
  assertEquals((await post(checkout, { plan: "../x" })).status, 400);
  assertEquals((await post(checkout, {})).status, 400);
  authUser = { status: 401, body: { msg: "bad jwt" } };
  assertEquals((await post(checkout, { plan: "growth" })).status, 401);
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
  assertEquals(rpcCalls().length, 0);
});
t("checkout: the database's refusal is passed on in one safe word, never raw text", async () => {
  reset();
  rpc.billing_create_checkout = () => ({ status: 400, body: { message: "already_subscribed" } });
  let res = await post(checkout, { plan: "growth" });
  assertEquals([res.status, (await res.json()).error], [400, "already_subscribed"]);
  rpc.billing_create_checkout = () => ({ status: 400, body: { message: "change_at_period_end" } });
  res = await post(checkout, { plan: "starter" });
  assertEquals([res.status, (await res.json()).error], [400, "change_at_period_end"]);
  rpc.billing_create_checkout = () => ({ status: 400, body: { message: 'relation "secret_table" does not exist' } });
  res = await post(checkout, { plan: "growth" });
  const text = await res.text();
  assertEquals(res.status, 400);
  assert(text.includes("unavailable") && !text.includes("secret_table"));
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
});
t("checkout: a good request asks Paystack for a page with the right details and returns its address", async () => {
  reset();
  rpc.billing_create_checkout = (a) => { assertEquals(a, { p_plan: "growth", p_months: 1 }); return { status: 200, body: [ROW] }; };
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/abc123", reference: "ol_ref00001" } } });
  const res = await post(checkout, { plan: "growth" });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { url: "https://checkout.paystack.com/abc123" });
  const p = calls.find((c) => c.url.includes("api.paystack.co/transaction/initialize"));
  assert(p);
  assertEquals(p.headers.get("authorization"), `Bearer ${SECRET}`);
  assertEquals(JSON.parse(p.body), { email: "o@x.test", amount: 1500000, currency: "NGN", reference: "ol_ref00001", callback_url: `${SITE}/app/billing`, metadata: { checkout_reference: "ol_ref00001" } });
  assertEquals(rpcCalls().map((c) => c.url.split("/").pop()), ["billing_create_checkout"]);
});
t("checkout: a bad address from Paystack, or no answer at all, closes the checkout and tells the user nothing technical", async () => {
  for (const r of [{ status: 200, body: { status: true, data: { authorization_url: "https://evil.test/paystack.com" } } }, { status: 200, body: { status: true, data: { authorization_url: "https://paystack.com.evil.test/x" } } }, { status: 500, body: { status: false } }, "throw" as const]) {
    reset();
    rpc.billing_create_checkout = () => ({ status: 200, body: [ROW] });
    rpc.billing_fail_checkout = (a) => { assertEquals(a, { p_reference: "ol_ref00001" }); return { status: 200, body: null }; };
    paystack = () => r;
    const res = await post(checkout, { plan: "growth" });
    assertEquals(res.status, 502);
    assertEquals((await res.json()).error, "payment_unavailable");
    assertEquals(rpcCalls().map((c) => c.url.split("/").pop()), ["billing_create_checkout", "billing_fail_checkout"]);
  }
});

t("manage: needs a login and an existing subscription", async () => {
  reset();
  assertEquals((await post(manage, {}, { Origin: SITE })).status, 401);
  tableRows = [];
  assertEquals((await post(manage, {})).status, 404);
  tableRows = [{ paystack_subscription_code: null }];
  assertEquals((await post(manage, {})).status, 404);
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
});
t("manage: a malformed stored code never reaches Paystack, and a good one returns the Paystack link", async () => {
  reset();
  tableRows = [{ paystack_subscription_code: "SUB_x/../../customer" }];
  assertEquals((await post(manage, {})).status, 404);
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
  tableRows = [{ paystack_subscription_code: "SUB_abc123xyz" }];
  paystack = (c) => { assertEquals(c.url, "https://api.paystack.co/subscription/SUB_abc123xyz/manage/link"); assertEquals(c.headers.get("authorization"), `Bearer ${SECRET}`); return { status: 200, body: { status: true, data: { link: "https://paystack.com/manage/subscriptions/abc?subscription_token=tok" } } }; };
  const res = await post(manage, {});
  assertEquals(res.status, 200);
  assertEquals((await res.json()).url, "https://paystack.com/manage/subscriptions/abc?subscription_token=tok");
  paystack = () => ({ status: 200, body: { status: true, data: { link: "https://evil.test/manage" } } });
  assertEquals((await post(manage, {})).status, 502);
});


// ===================== rent paid online (migration 0029) =====================
const CHARGE_ID = "11111111-2222-4333-8444-555555555555";
const RENT_ROW = { out_reference: "rt_" + "a".repeat(32), out_email: "t@x.test", out_amount_kobo: 2000000, out_subaccount: "ACCT_orlandlord1" };

t("rent checkout: needs a signed-in person and a well-formed request", async () => {
  reset();
  assertEquals((await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 1000000 }, {})).status, 401);
  for (const bad of [{}, { charge: "x", amount_kobo: 1000000 }, { charge: CHARGE_ID, amount_kobo: 10.5 }, { charge: CHARGE_ID, amount_kobo: -5 }, { charge: CHARGE_ID, amount_kobo: "100" }]) {
    assertEquals((await post(rentCheckout, bad)).status, 400, JSON.stringify(bad));
  }
  assertEquals(rpcCalls().length, 0);
});
t("rent checkout: the database's refusal is passed on as one safe word", async () => {
  reset(); rpc.rent_create_checkout = () => ({ status: 400, body: { message: "online_not_available" } });
  let res = await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 1000000 });
  assertEquals([res.status, (await res.json()).error], [400, "online_not_available"]);
  rpc.rent_create_checkout = () => ({ status: 400, body: { message: 'relation "secret" does not exist' } });
  res = await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 1000000 });
  const text = await res.text(); assert(!text.includes("secret"), "no raw database text reaches the browser"); assert(text.includes("unavailable"));
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
});
t("rent checkout: asks Paystack for the landlord's subaccount, fee on the landlord, and returns only a paystack address", async () => {
  reset(); rpc.rent_create_checkout = () => ({ status: 200, body: [RENT_ROW] });
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/abc123" } } });
  const res = await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 2000000 });
  assertEquals([res.status, (await res.json()).url], [200, "https://checkout.paystack.com/abc123"]);
  const ps = calls.find((c) => c.url.includes("transaction/initialize"))!;
  const sent = JSON.parse(ps.body);
  assertEquals([sent.amount, sent.currency, sent.reference, sent.email, sent.subaccount, sent.bearer], [2000000, "NGN", RENT_ROW.out_reference, "t@x.test", "ACCT_orlandlord1", "subaccount"]);
  assert(!("transaction_charge" in sent) && !("split_code" in sent), "no share is taken for Oga Landlord");
  assertEquals(ps.headers.get("authorization"), `Bearer ${SECRET}`);
  assert(sent.callback_url.startsWith(SITE));
});
t("rent checkout: a Paystack failure, or an address that is not Paystack's, closes the checkout and tells the person plainly", async () => {
  reset(); rpc.rent_create_checkout = () => ({ status: 200, body: [RENT_ROW] }); rpc.rent_fail_checkout = () => ({ status: 200, body: null });
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://evil.example/pay" } } });
  let res = await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 2000000 });
  assertEquals([res.status, (await res.json()).error], [502, "payment_unavailable"]);
  assert(rpcCalls().some((c) => c.url.endsWith("rent_fail_checkout")), "the checkout was closed");
  paystack = () => "throw"; res = await post(rentCheckout, { charge: CHARGE_ID, amount_kobo: 2000000 });
  assertEquals(res.status, 502);
});

t("payout account: only a signed-in landlord", async () => {
  reset();
  assertEquals((await post(payoutAccount, { action: "banks" }, {})).status, 401);
  profileRow = { role: "tenant", full_name: "T" };
  assertEquals((await post(payoutAccount, { action: "banks" })).status, 403);
  profileRow = null; assertEquals((await post(payoutAccount, { action: "banks" })).status, 403);
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0, "Paystack was never asked");
});
t("payout account: the bank list is passed on as names and codes only", async () => {
  reset();
  paystack = () => ({ status: 200, body: { status: true, data: [{ name: "GTBank", code: "058", active: true, extra: "x" }, { name: "Closed Bank", code: "999", active: false }, { name: "Bad", code: "no way" }] } });
  const b = await (await post(payoutAccount, { action: "banks" })).json();
  assertEquals(b, { banks: [{ name: "GTBank", code: "058" }] });
});
t("payout account: checks the inputs before asking Paystack anything", async () => {
  reset();
  for (const bad of [{ action: "resolve", bank_code: "058", account_number: "123" }, { action: "resolve", bank_code: "$$", account_number: "0123456789" }, { action: "save", password: "right-password", bank_code: "058" }, { action: "nonsense", bank_code: "058", account_number: "0123456789" }]) {
    assertEquals((await post(payoutAccount, bad)).status, 400, JSON.stringify(bad));
  }
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
});
const BANKS = { status: true, data: [{ name: "GTBank", code: "058", active: true }] };
t("payout account: an account Paystack cannot find is refused and nothing is stored", async () => {
  reset(); paystack = (c) => c.url.includes("/bank/resolve") ? { status: 422, body: { status: false, message: "Could not resolve account name" } } : { status: 200, body: BANKS };
  const res = await post(payoutAccount, { action: "save", password: "right-password", bank_code: "058", account_number: "0123456789" });
  assertEquals(res.status, 404); assertEquals(upserts.length, 0); assert(!calls.some((c) => c.url.includes("/subaccount")));
});
t("payout account: a new account makes a subaccount with 0% for Oga Landlord, using the name Paystack found, and waits for verification", async () => {
  reset();
  paystack = (c) => c.url.includes("/bank/resolve") ? { status: 200, body: { status: true, data: { account_name: "OKEKE CHINEDU" } } }
    : c.url.includes("/bank?") ? { status: 200, body: BANKS } : c.url.endsWith("/subaccount") ? { status: 201, body: { status: true, data: { subaccount_code: "ACCT_abc123xyz" } } } : { status: 404, body: {} };
  const res = await post(payoutAccount, { action: "save", password: "right-password", bank_code: "058", account_number: "0123456789", account_name: "MY OWN CHOSEN NAME" });
  const b = await res.json();
  assertEquals(b.account, { bank_name: "GTBank", last4: "6789", account_name: "OKEKE CHINEDU", status: "waiting", accept_online: false });
  const made = JSON.parse(calls.find((c) => c.url.endsWith("/subaccount"))!.body);
  assertEquals([made.percentage_charge, made.settlement_bank, made.account_number], [0, "058", "0123456789"]);
  assertEquals(upserts.length, 1);
  const row = upserts[0] as Record<string, unknown>;
  assertEquals([row.account_name, row.subaccount_code, row.status, row.accept_online, row.verified_at], ["OKEKE CHINEDU", "ACCT_abc123xyz", "waiting", false, null]);
  assert(!JSON.stringify(b).includes("0123456789"), "the full account number is not sent back");
});
t("payout account: saving the same account again changes nothing at Paystack; a changed one updates the subaccount and waits again", async () => {
  reset(); payoutRow = { subaccount_code: "ACCT_abc123xyz", bank_code: "058", account_number: "0123456789", status: "verified", accept_online: true };
  paystack = (c) => c.url.includes("/bank/resolve") ? { status: 200, body: { status: true, data: { account_name: "OKEKE CHINEDU" } } } : c.url.includes("/bank?") ? { status: 200, body: BANKS } : { status: 200, body: { status: true, data: {} } };
  let b = await (await post(payoutAccount, { action: "save", password: "right-password", bank_code: "058", account_number: "0123456789" })).json();
  assertEquals([b.account.status, b.account.accept_online], ["verified", true]); assertEquals(upserts.length, 0);
  assert(!calls.some((c) => c.url.includes("/subaccount")), "nothing was sent to Paystack");
  b = await (await post(payoutAccount, { action: "save", password: "right-password", bank_code: "058", account_number: "0987654321" })).json();
  assertEquals([b.account.status, b.account.accept_online], ["waiting", false]);
  const put = calls.find((c) => c.method === "PUT")!; assert(put.url.endsWith("/subaccount/ACCT_abc123xyz"));
  assertEquals((upserts[0] as Record<string, unknown>).verified_at, null);
});
t("payout account: saving needs the right password", async () => {
  for (const [password, status] of [[undefined, 400], ["wrong", 403]] as const) {
    reset();
    const res = await post(payoutAccount, { action: "save", bank_code: "058", account_number: "0123456789", password });
    assertEquals(res.status, status); assertEquals(upserts.length, 0);
    assert(!calls.some((c) => c.url.includes("api.paystack.co")), "Paystack was not asked");
  }
});
t("payout account: no lookups left means Paystack is not asked", async () => {
  reset(); rpc.payout_lookup_take = () => ({ status: 200, body: false });
  const res = await post(payoutAccount, { action: "resolve", bank_code: "058", account_number: "0123456789" });
  assertEquals(res.status, 429); assert(!calls.some((c) => c.url.includes("api.paystack.co")));
});
t("payout account: Paystack being down stores nothing", async () => {
  reset(); paystack = () => "throw";
  const res = await post(payoutAccount, { action: "save", password: "right-password", bank_code: "058", account_number: "0123456789" });
  assertEquals(res.status, 502); assertEquals(upserts.length, 0);
});

const RENT_CHARGE = JSON.stringify({ event: "charge.success", data: { status: "success", reference: "rt_" + "b".repeat(32), amount: 2000000, currency: "NGN", paid_at: "2027-01-12T10:00:00.000Z", fees: 150000, channel: "card", subaccount: { subaccount_code: "ACCT_orlandlord1" }, customer: { customer_code: "CUS_x" } } });
t("webhook: a rent payment goes to the rent recorder, with the subaccount it was paid to", async () => {
  reset(); rpc.rent_apply = () => ({ status: 200, body: "recorded" }); rpc.billing_apply = () => ({ status: 200, body: "should_not_be_called" });
  const res = await hook(RENT_CHARGE);
  assertEquals(await res.json(), { ok: true, outcome: "recorded" });
  const c = rpcCalls(); assertEquals(c.length, 1); assert(c[0].url.endsWith("rent_apply"));
  const args = JSON.parse(c[0].body);
  assertEquals([args.p_data.reference, args.p_data.amount_kobo, args.p_data.subaccount_code, args.p_data.fees_kobo], ["rt_" + "b".repeat(32), 2000000, "ACCT_orlandlord1", 150000]);
  assert(!("p_kind" in args), "the recorder takes the event data only");
});
t("webhook: a plan payment still goes to billing, and a rent recorder error makes Paystack try again", async () => {
  reset(); rpc.billing_apply = () => ({ status: 200, body: "activated" }); rpc.rent_apply = () => ({ status: 200, body: "x" });
  await hook(CHARGE); assert(rpcCalls()[0].url.endsWith("billing_apply"));
  reset(); rpc.rent_apply = () => ({ status: 500, body: { message: "boom" } });
  assertEquals((await hook(RENT_CHARGE)).status, 500);
});

Deno.test("shut down the fake database", async () => { await server.shutdown(); });
