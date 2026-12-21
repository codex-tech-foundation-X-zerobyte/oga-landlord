// A signed-in landlord taps Subscribe. The database creates the checkout (and refuses anything not allowed), then this asks
// Paystack for a payment page and returns its address. The secret key never leaves this function.
//
// The price comes from the database -- the one place the admin controls it, on Admin → Plans -- never from the request
// and never from a Paystack plan: Paystack is only told the amount, as a one-time payment for one month. Nothing
// renews automatically and no card is stored. (That is how Zerøbyte Business does it.)
// Deploy:  supabase functions deploy paystack-checkout
// Secrets: PAYSTACK_SECRET_KEY, SITE_URL (for example https://ogalandlord.com, no trailing slash)
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isPaystackUrl, isPlanCode, safeError } from "../_shared/paystack.ts";

Deno.serve(async (req) => {
  const siteUrl = Deno.env.get("SITE_URL") ?? "";
  const cors = corsHeaders(req.headers.get("Origin"), siteUrl);
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const auth = req.headers.get("Authorization");
  if (!secret || !url || !anon || !siteUrl) return reply({ error: "not_configured" }, 500);
  const token = /^Bearer (\S+)$/.exec(auth ?? "")?.[1];
  if (!auth || !token) return reply({ error: "not_signed_in" }, 401);

  let plan: unknown, months: unknown;
  try {
    const b = (await req.json()) as { plan?: unknown; months?: unknown };
    plan = b.plan; months = b.months === undefined ? 1 : b.months;
  } catch {
    return reply({ error: "bad_request" }, 400);
  }
  if (!isPlanCode(plan) || (months !== 1 && months !== 12)) return reply({ error: "bad_request" }, 400);

  // Act as the signed-in person, so the database sees who is asking.
  const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const who = await supabase.auth.getUser(token); // check the token with the auth server, never just read it
  if (who.error || !who.data.user) return reply({ error: "not_signed_in" }, 401);

  const made = await supabase.rpc("billing_create_checkout", { p_plan: plan, p_months: months });
  if (made.error) return reply({ error: safeError(made.error.message) }, 400);
  const row = (Array.isArray(made.data) ? made.data[0] : made.data) as { out_reference: string; out_email: string; out_amount_kobo: number } | undefined;
  if (!row) return reply({ error: "unavailable" }, 502);

  const fail = async () => { await supabase.rpc("billing_fail_checkout", { p_reference: row.out_reference }); return reply({ error: "payment_unavailable" }, 502); };
  try {
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: row.out_email, amount: row.out_amount_kobo, currency: "NGN", reference: row.out_reference, callback_url: `${siteUrl.replace(/\/+$/, "")}/app/billing`, metadata: { checkout_reference: row.out_reference } }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json()) as { status?: boolean; data?: { authorization_url?: unknown } };
    if (!res.ok || body.status !== true || !isPaystackUrl(body.data?.authorization_url)) return await fail();
    return reply({ url: body.data?.authorization_url });
  } catch {
    return await fail();
  }
});
