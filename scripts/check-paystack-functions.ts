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

const enc = new TextEncoder();
async function sign(body: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const reset = () => { calls = []; rpc = {}; tableRows = []; authUser = { status: 200, body: { id: "user-1", aud: "authenticated", role: "authenticated", email: "a@b.test" } }; paystack = () => ({ status: 200, body: {} }); };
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
const ROW = { out_reference: "ol_ref00001", out_email: "o@x.test", out_amount_kobo: 1500000, out_paystack_plan_code: "PLN_growth" };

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
  rpc.billing_create_checkout = () => ({ status: 400, body: { message: 'relation "secret_table" does not exist' } });
  res = await post(checkout, { plan: "growth" });
  const text = await res.text();
  assertEquals(res.status, 400);
  assert(text.includes("unavailable") && !text.includes("secret_table"));
  assertEquals(calls.filter((c) => c.url.includes("api.paystack.co")).length, 0);
});
t("checkout: a good request asks Paystack for a page with the right details and returns its address", async () => {
  reset();
  rpc.billing_create_checkout = (a) => { assertEquals(a, { p_plan: "growth" }); return { status: 200, body: [ROW] }; };
  paystack = () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/abc123", reference: "ol_ref00001" } } });
  const res = await post(checkout, { plan: "growth" });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { url: "https://checkout.paystack.com/abc123" });
  const p = calls.find((c) => c.url.includes("api.paystack.co/transaction/initialize"));
  assert(p);
  assertEquals(p.headers.get("authorization"), `Bearer ${SECRET}`);
  assertEquals(JSON.parse(p.body), { email: "o@x.test", amount: 1500000, currency: "NGN", plan: "PLN_growth", reference: "ol_ref00001", callback_url: `${SITE}/app/billing`, metadata: { checkout_reference: "ol_ref00001" } });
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


Deno.test("shut down the fake database", async () => { await server.shutdown(); });
