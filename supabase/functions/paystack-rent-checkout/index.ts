// A signed-in tenant taps "Pay online" on a charge. The database checks everything (it is their charge, the landlord accepts online
// payment, the amount is allowed) and creates the checkout; this asks Paystack for a payment page for the LANDLORD'S SUBACCOUNT.
// The tenant is charged rent + Paystack's fee on top (out_total_kobo, grossed up in the database), so after Paystack takes its
// fee from the subaccount share the landlord still receives the full rent. Oga Landlord's share is 0%.
// The money is recorded only when Paystack's signed webhook arrives (paystack-webhook -> rent_apply), never from this function.
// Deploy:  supabase functions deploy paystack-rent-checkout
// Secrets: PAYSTACK_SECRET_KEY, SITE_URL
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isPaystackUrl, isUuid, safeError } from "../_shared/paystack.ts";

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

  let charge: unknown, amount: unknown;
  try {
    const b = (await req.json()) as { charge?: unknown; amount_kobo?: unknown };
    charge = b.charge; amount = b.amount_kobo;
  } catch {
    return reply({ error: "bad_request" }, 400);
  }
  if (!isUuid(charge) || typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) return reply({ error: "bad_request" }, 400);

  const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const who = await supabase.auth.getUser(token);
  if (who.error || !who.data.user) return reply({ error: "not_signed_in" }, 401);

  const made = await supabase.rpc("rent_create_checkout", { p_charge: charge, p_amount: amount });
  if (made.error) return reply({ error: safeError(made.error.message) }, 400);
  const row = (Array.isArray(made.data) ? made.data[0] : made.data) as { out_reference: string; out_email: string; out_amount_kobo: number; out_total_kobo: number; out_subaccount: string } | undefined;
  if (!row) return reply({ error: "unavailable" }, 502);

  const fail = async () => { await supabase.rpc("rent_fail_checkout", { p_reference: row.out_reference }); return reply({ error: "payment_unavailable" }, 502); };
  try {
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: row.out_email, amount: row.out_total_kobo, currency: "NGN", reference: row.out_reference,
        subaccount: row.out_subaccount, bearer: "subaccount",       // fee comes from the subaccount share, but the tenant funded it on top, so the landlord nets the full rent
        callback_url: `${siteUrl.replace(/\/+$/, "")}/app`, metadata: { kind: "rent" },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json()) as { status?: boolean; data?: { authorization_url?: unknown } };
    if (!res.ok || body.status !== true || !isPaystackUrl(body.data?.authorization_url)) return await fail();
    return reply({ url: body.data?.authorization_url });
  } catch {
    return await fail();
  }
});
