// Paystack tells us about payments here. It checks the signature, tidies the event, and hands it to the database,
// where every rule about granting a plan lives (migration 0013, `billing_apply`).
// Deploy:  supabase functions deploy paystack-webhook --no-verify-jwt     (Paystack cannot send a login token)
// Secrets: supabase secrets set PAYSTACK_SECRET_KEY=sk_live_...
import { createClient } from "npm:@supabase/supabase-js@2";
import { eventKey, normalizeEvent, verifySignature } from "../_shared/paystack.ts";
import { reportMonitor } from "../_shared/monitor.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !serviceKey) {
    console.error("paystack-webhook is not configured");
    return json({ error: "not_configured" }, 500);
  }

  const raw = await req.text(); // the signature is over the exact bytes received, so read the body as text first
  if (raw.length > 200_000) return json({ error: "too_large" }, 413);
  if (!(await verifySignature(raw, req.headers.get("x-paystack-signature"), secret))) return json({ error: "invalid_signature" }, 401);

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const event = normalizeEvent(parsed);
  if (!event) return json({ ok: true, outcome: "ignored" }); // an event we do not act on: answer 200 so Paystack stops sending it

  const name = (parsed as { event: string }).event;
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  // A rent payment has a reference of its own kind (rt_...); everything else is about a landlord's plan.
  const key = await eventKey(name, raw);
  const isRent = event.kind === "charge_success" && typeof event.data.reference === "string" && event.data.reference.startsWith("rt_");
  const { data, error } = isRent
    ? await supabase.rpc("rent_apply", { p_key: key, p_data: event.data })
    : await supabase.rpc("billing_apply", { p_key: key, p_kind: event.kind, p_data: event.data });
  if (error) {
    console.error(isRent ? "rent_apply failed" : "billing_apply failed", event.kind, error.message); // never log the payload: it holds customer details
    return json({ error: "try_again" }, 500); // not 200, so Paystack sends it again
  }
  console.log(JSON.stringify({ event: event.kind, outcome: data }));
  // Tell the ADITH Super Dashboard about plan money (never rent: that is the landlord's, not ours).
  if (!isRent && event.kind === "charge_success" && (data === "activated" || data === "renewed")) {
    const reference = String(event.data.reference ?? "");
    const amount = Number(event.data.amount_kobo ?? 0);
    if (reference && amount > 0) {
      let newSubscriber = false;
      try {
        const { data: co } = await supabase.from("billing_checkouts").select("change_kind").eq("reference", reference).maybeSingle();
        newSubscriber = co?.change_kind === "new";
      } catch { /* reporting detail only */ }
      await reportMonitor([{ type: "revenue", id: `rev-${reference}`, amount_kobo: amount, new_subscriber: newSubscriber }]);
    }
  }
  return json({ ok: true, outcome: data });
});
