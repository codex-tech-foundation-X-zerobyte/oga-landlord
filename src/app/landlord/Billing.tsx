import { FunctionsHttpError } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { PlanRow, SubRow, callbackReference, canSubscribe, checkoutMessage, isPaystackUrl, limitText, outcomeOf, contactChoice, planChoice, plansForSale, priceLabel, type Months, subscriptionState, type Outcome, type Quote } from "../lib/billing";
import { friendlyError } from "../lib/errors";
import { usePublicSettings } from "../lib/settings";
import { supabase } from "../supabase";

/** The error word a payment function put in its answer, if it gave one. */
async function errorWord(err: unknown): Promise<string | undefined> {
  if (err instanceof FunctionsHttpError) {
    try {
      const body = (await err.context.json()) as { error?: unknown };
      return typeof body.error === "string" ? body.error : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Plan, usage and payment. Landlords pay through Paystack's own page; we never see card details. */
export function Billing() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const reference = useMemo(() => callbackReference(loc.search), [loc.search]);
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [sub, setSub] = useState<SubRow | null>(null);
  const [usage, setUsage] = useState<{ units: number; agents: number } | null>(null);
  const settings = usePublicSettings();
  const monthsRef = useRef<Months>(1);
  const [months, setMonths] = useState<Months>(1);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState<Outcome | null>(reference ? "waiting" : null);

  const load = useCallback(async () => {
    const [p, s, u, a] = await Promise.all([
      supabase.from("plans").select("code, name, price_kobo, max_units, max_agents, tenant_portal, media_mb, active, contact_admin").order("price_kobo"),
      supabase.from("subscriptions").select("plan_code, status, current_period_end, paystack_subscription_code, cancels_at_period_end").maybeSingle(),
      supabase.from("units").select("id", { count: "exact", head: true }),
      supabase.from("agent_assignments").select("id", { count: "exact", head: true }).eq("status", "active"),
    ]);
    const failed = p.error ?? s.error ?? u.error ?? a.error;
    if (failed) return setError(friendlyError(failed));
    setPlans((p.data ?? []) as PlanRow[]);
    setSub((s.data as SubRow | null) ?? null);
    setUsage({ units: u.count ?? 0, agents: a.count ?? 0 });
    // What each plan would cost today for someone whose plan is paid. A failure here only means the plain Subscribe button.
    const paidAndRunning = (s.data as SubRow | null)?.status === "active";
    if (paidAndRunning) {
      const codes = ((p.data ?? []) as PlanRow[]).filter((x) => x.active && x.price_kobo > 0 && !x.contact_admin).map((x) => x.code);
      const got = await Promise.all(codes.map(async (c) => {
        const r = await supabase.rpc("billing_quote", { p_plan: c, p_months: monthsRef.current });
        return [c, ((r.data ?? []) as Quote[])[0]] as const;
      }));
      setQuotes(Object.fromEntries(got.filter((g): g is readonly [string, Quote] => !!g[1])));
    } else setQuotes({});
  }, []);

  useEffect(() => {
    monthsRef.current = months;
    if (profile?.role === "landlord") void load();
  }, [profile?.role, load, months]);

  // Coming back from Paystack: the address only tells us WHICH checkout to look at. Whether it was paid is read from our own records,
  // which are updated by Paystack's signed message, so a made-up address can never unlock anything.
  useEffect(() => {
    if (!reference || profile?.role !== "landlord") return;
    let live = true;
    let tries = 0;
    const tick = async () => {
      const { data } = await supabase.from("billing_checkouts").select("status").eq("reference", reference).maybeSingle();
      if (!live) return;
      const o = outcomeOf((data as { status: string } | null)?.status);
      if (o === "paid" || o === "failed") {
        setConfirming(o);
        window.clearInterval(timer);
        nav("/app/billing", { replace: true }); // the reference is not needed any more
        await load();
        window.setTimeout(() => { if (live) void load(); }, 6000); // the subscription details can arrive a moment later
      } else if (++tries >= 15) {
        setConfirming("unknown");
        window.clearInterval(timer);
        nav("/app/billing", { replace: true });
      }
    };
    const timer = window.setInterval(() => void tick(), 3000);
    void tick();
    return () => { live = false; window.clearInterval(timer); };
  }, [reference, profile?.role, nav, load]);

  async function subscribe(plan: PlanRow) {
    setBusy(plan.code);
    setError("");
    const { data, error: err } = await supabase.functions.invoke("paystack-checkout", { body: { plan: plan.code, months } });
    if (err) {
      setBusy("");
      return setError(checkoutMessage(await errorWord(err)));
    }
    const url = (data as { url?: unknown } | null)?.url;
    if (!isPaystackUrl(url)) {
      setBusy("");
      return setError(checkoutMessage(undefined));
    }
    window.location.assign(url);
  }

  async function manage() {
    setBusy("manage");
    setError("");
    const { data, error: err } = await supabase.functions.invoke("paystack-manage", { body: {} });
    if (err) {
      setBusy("");
      return setError(checkoutMessage(await errorWord(err)));
    }
    const url = (data as { url?: unknown } | null)?.url;
    if (!isPaystackUrl(url)) {
      setBusy("");
      return setError(checkoutMessage(undefined));
    }
    window.location.assign(url);
  }

  if (profile?.role !== "landlord") {
    return <section className="page narrow"><p><Link to="/app">← Home</Link></p><p>Billing is managed by the landlord.</p></section>;
  }

  const current = plans?.find((p) => p.code === sub?.plan_code) ?? null;
  const state = subscriptionState(sub, current, settings.beta_mode);
  const forSale = plans ? plansForSale(plans) : [];
  const allowed = canSubscribe(sub);

  return (
    <section className="page">
      <p><Link to="/app">← Home</Link></p>
      <h1>Plan and billing</h1>

      {confirming === "waiting" && <p className="msg" role="status">Confirming your payment. This usually takes a few seconds…</p>}
      {confirming === "paid" && <p className="msg ok" role="status">Thank you. Your payment went through and your plan is active.</p>}
      {confirming === "failed" && <p className="msg" role="status">That payment wasn’t completed, so nothing was charged. You can try again below.</p>}
      {confirming === "unknown" && <p className="msg" role="status">We haven’t heard back from the payment page yet. If you paid, your plan will update within a few minutes; refresh this page to check.</p>}
      {error && <p className="msg" role="alert">{error}</p>}
      {plans === null && !error && <p className="muted">Loading…</p>}

      {plans !== null && (
        <>
          <div className={`card billnow ${state.tone}`}>
            <div className="head">
              <div className="chead">
                <span className={`sic ${state.tone === "good" ? "green" : state.tone === "bad" ? "red" : "gold"}`}><Icon name={state.tone === "good" ? "check" : "wallet"} size={20} /></span>
                <div>
                  <strong>{state.headline}</strong>
                  <p className="muted">{state.detail}</p>
                </div>
              </div>
              {sub?.paystack_subscription_code && <button className="bt mini" type="button" disabled={busy !== ""} onClick={() => void manage()}>{busy === "manage" ? "Opening…" : "Manage billing"}</button>}
            </div>
            {current && usage && (
              <p className="muted">
                Using {usage.units} of {current.max_units === null ? "unlimited" : current.max_units} units
                {current.max_agents !== 0 && <> and {usage.agents} of {current.max_agents === null ? "unlimited" : current.max_agents} active agents</>}.
              </p>
            )}
          </div>

          <h2>Plans</h2>
          <div className="seg" role="group" aria-label="Billing period">
            <button type="button" className={months === 1 ? "on" : ""} aria-pressed={months === 1} onClick={() => setMonths(1)}>Monthly</button>
            <button type="button" className={months === 12 ? "on" : ""} aria-pressed={months === 12} onClick={() => setMonths(12)}>Yearly · 1 month free</button>
          </div>
          {!allowed && <p className="muted">You already have a subscription. Use <strong>Manage billing</strong> to update your card or cancel; you can pick a different plan once it ends.</p>}
          <div className="plangrid">
            {forSale.map((p) => {
              const mine = sub?.plan_code === p.code && sub.status === "active";
              const choice = p.contact_admin ? contactChoice(settings.admin_contact) : planChoice(quotes[p.code] ?? null, current?.name ?? "your plan", sub?.current_period_end ?? null, months);
              return (
                <div key={p.code} className={`card plancard${mine ? " current" : ""}`}>
                  <h3>{p.name}</h3>
                  <p className="planprice">{p.contact_admin ? "Contact the admin" : priceLabel(p.price_kobo, months)}</p>
                  <ul>
                    <li>{limitText(p.max_units, "unit", "units")}</li>
                    <li>{p.max_agents === 0 ? "No agents" : limitText(p.max_agents, "active agent", "active agents")}</li>
                    <li>{p.tenant_portal ? "Tenant portal included" : "No tenant portal"}</li>
                    <li>{p.media_mb} MB of photos and videos</li>
                  </ul>
                  {mine && <span className="pill good">Your plan</span>}
                  {choice.note && <p className="muted planchange">{choice.note}</p>}
                  {choice.button && (
                    <button className="bt dark" type="button" disabled={!allowed || busy !== ""} onClick={() => void subscribe(p)}>{busy === p.code ? "Opening payment page…" : choice.button}</button>
                  )}
                </div>
              );
            })}
          </div>
          {forSale.length === 0 && <div className="card empty"><p className="muted">Paid plans aren’t open yet. You’re all set on your current plan.</p></div>}
          <p className="muted">Payments are one-time, for a month or for a year (a year is 12 months for the price of 11), at the price shown. Nothing renews automatically and your card is never stored by Oga Landlord. Payments are handled by Paystack on their own secure page. We never see or store your card details.</p>
        </>
      )}
    </section>
  );
}
