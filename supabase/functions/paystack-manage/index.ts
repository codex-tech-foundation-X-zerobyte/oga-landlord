// Gives a signed-in landlord a one-time Paystack link to update their card or cancel their subscription.
// Deploy:  supabase functions deploy paystack-manage
// Secrets: PAYSTACK_SECRET_KEY, SITE_URL
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isPaystackUrl, isSubscriptionCode } from "../_shared/paystack.ts";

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

  const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const who = await supabase.auth.getUser(token); // check the token with the auth server, never just read it
  if (who.error || !who.data.user) return reply({ error: "not_signed_in" }, 401);

  // Row-level security means this can only ever return the caller's own subscription.
  const sub = await supabase.from("subscriptions").select("paystack_subscription_code").eq("owner_id", who.data.user.id).maybeSingle();
  const code = (sub.data as { paystack_subscription_code: string | null } | null)?.paystack_subscription_code;
  if (!isSubscriptionCode(code)) return reply({ error: "no_subscription" }, 404);

  try {
    const res = await fetch(`https://api.paystack.co/subscription/${code}/manage/link`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(15_000) });
    const body = (await res.json()) as { status?: boolean; data?: { link?: unknown } };
    if (!res.ok || body.status !== true || !isPaystackUrl(body.data?.link)) return reply({ error: "unavailable" }, 502);
    return reply({ url: body.data?.link });
  } catch {
    return reply({ error: "unavailable" }, 502);
  }
});
