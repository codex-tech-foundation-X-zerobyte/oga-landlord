// A signed-in landlord sets where rent is paid out. Three actions:
//   banks    the list of Nigerian banks (name and code) for the dropdown
//   resolve  the account name Paystack finds for a bank and account number, so the landlord can check it is theirs
//   save     resolves the name again on the server (never trusting the browser), creates (or updates) the landlord's Paystack SUBACCOUNT
//            with Oga Landlord's share set to 0%, and stores it. A new or changed account starts as "waiting": Paystack holds the first
//            payout until the account owner verifies the subaccount on the Paystack dashboard (an admin then marks it verified in the app).
// Deploy:  supabase functions deploy paystack-payout-account
// Secrets: PAYSTACK_SECRET_KEY, SITE_URL
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, isAccountNumber, isBankCode, isSubaccountCode } from "../_shared/paystack.ts";

const PS = "https://api.paystack.co";

Deno.serve(async (req) => {
  const siteUrl = Deno.env.get("SITE_URL") ?? "";
  const cors = corsHeaders(req.headers.get("Origin"), siteUrl);
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("Authorization");
  if (!secret || !url || !anon || !service || !siteUrl) return reply({ error: "not_configured" }, 500);
  const token = /^Bearer (\S+)$/.exec(auth ?? "")?.[1];
  if (!auth || !token) return reply({ error: "not_signed_in" }, 401);

  const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const who = await asCaller.auth.getUser(token);
  if (who.error || !who.data.user) return reply({ error: "not_signed_in" }, 401);
  const uid = who.data.user.id;
  const meRows = await asCaller.from("profiles").select("role, full_name").eq("user_id", uid).limit(1);
  const me = { error: meRows.error, data: (meRows.data ?? [])[0] as { role?: string; full_name?: string } | undefined };
  if (me.error || me.data?.role !== "landlord") return reply({ error: "not_allowed" }, 403);

  const body = (await req.json().catch(() => ({}))) as { action?: unknown; bank_code?: unknown; account_number?: unknown; password?: unknown };
  const paystack = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${PS}${path}`, { ...init, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000) });
    return { ok: res.ok, body: (await res.json().catch(() => ({}))) as { status?: boolean; data?: unknown; message?: string } };
  };
  const banks = async (): Promise<{ name: string; code: string }[] | null> => {
    const r = await paystack("/bank?country=nigeria&perPage=300");
    if (!r.ok || r.body.status !== true || !Array.isArray(r.body.data)) return null;
    return (r.body.data as { name?: unknown; code?: unknown; active?: unknown }[])
      .filter((b) => typeof b.name === "string" && isBankCode(b.code) && b.active !== false).map((b) => ({ name: String(b.name), code: String(b.code) }));
  };
  const resolve = async (bank: string, number: string): Promise<string | null> => {
    const r = await paystack(`/bank/resolve?account_number=${number}&bank_code=${bank}`);
    const name = (r.body.data as { account_name?: unknown } | undefined)?.account_name;
    return r.ok && r.body.status === true && typeof name === "string" && name.length > 0 && name.length <= 120 ? name : null;
  };

  try {
    if (body.action === "banks") {
      const list = await banks();
      return list ? reply({ banks: list }) : reply({ error: "payment_unavailable" }, 502);
    }
    if (!isBankCode(body.bank_code) || !isAccountNumber(body.account_number)) return reply({ error: "bad_request" }, 400);
    const bank = body.bank_code, number = body.account_number;

    if (body.action !== "resolve" && body.action !== "save") return reply({ error: "bad_request" }, 400);
    // Every name lookup costs one of a limited number, so this cannot be used to look up strangers in bulk or to guess passwords.
    const taken = await asCaller.rpc("payout_lookup_take");
    if (taken.error) return reply({ error: "unavailable" }, 502);
    if (taken.data !== true) return reply({ error: "rate_limited" }, 429);

    if (body.action === "resolve") {
      const name = await resolve(bank, number);
      return name ? reply({ account_name: name }) : reply({ error: "account_not_found" }, 404);
    }
    // Changing where rent goes needs the password again: an open session on its own is not enough.
    const email = who.data.user.email;
    if (!email || typeof body.password !== "string" || body.password.length < 1 || body.password.length > 200) return reply({ error: "password_needed" }, 400);
    const checker = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await checker.auth.signInWithPassword({ email, password: body.password });
    if (signedIn.error) return reply({ error: "wrong_password" }, 403);
    await checker.auth.signOut({ scope: "local" }); // only the throwaway session made for this check

    const [name, list] = await Promise.all([resolve(bank, number), banks()]);
    const bankName = list?.find((b) => b.code === bank)?.name;
    if (!name) return reply({ error: "account_not_found" }, 404);
    if (!bankName) return reply({ error: "payment_unavailable" }, 502);

    const admin = createClient(url, service, { auth: { persistSession: false } });
    const existingRows = await admin.from("payout_accounts").select("subaccount_code, bank_code, account_number, status, accept_online").eq("owner_id", uid).limit(1);
    if (existingRows.error) return reply({ error: "unavailable" }, 502);
    const existing = { data: (existingRows.data ?? [])[0] as { subaccount_code: string; bank_code: string; account_number: string; status: string; accept_online: boolean } | undefined };
    const businessName = (me.data?.full_name ?? name).slice(0, 100);

    if (existing.data && existing.data.bank_code === bank && existing.data.account_number === number) {
      return reply({ account: { bank_name: bankName, last4: number.slice(-4), account_name: name, status: existing.data.status, accept_online: existing.data.accept_online } });
    }
    let code: unknown = existing.data?.subaccount_code;
    if (existing.data && isSubaccountCode(code)) {
      const r = await paystack(`/subaccount/${code}`, { method: "PUT", body: JSON.stringify({ business_name: businessName, settlement_bank: bank, account_number: number }) });
      if (!r.ok || r.body.status !== true) return reply({ error: "payment_unavailable" }, 502);
    } else {
      const r = await paystack("/subaccount", { method: "POST", body: JSON.stringify({ business_name: businessName, settlement_bank: bank, account_number: number, percentage_charge: 0 }) });
      code = (r.body.data as { subaccount_code?: unknown } | undefined)?.subaccount_code;
      if (!r.ok || r.body.status !== true || !isSubaccountCode(code)) return reply({ error: "payment_unavailable" }, 502);
    }
    const saved = await admin.from("payout_accounts").upsert({
      owner_id: uid, bank_code: bank, bank_name: bankName, account_number: number, account_name: name, subaccount_code: code,
      status: "waiting", verified_at: null, verified_by: null, accept_online: false, updated_at: new Date().toISOString(),
    }, { onConflict: "owner_id" });
    if (saved.error) return reply({ error: "unavailable" }, 502);
    return reply({ account: { bank_name: bankName, last4: number.slice(-4), account_name: name, status: "waiting", accept_online: false } });
  } catch {
    return reply({ error: "payment_unavailable" }, 502);
  }
});
