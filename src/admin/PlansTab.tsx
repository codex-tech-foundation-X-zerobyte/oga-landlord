import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { adminError, limitLabel, naira, parseLimit, parseMediaMb, type PlanOverview } from "./adminApi";

export default function PlansTab() {
  const [plans, setPlans] = useState<PlanOverview[] | null>(null);
  const [mediaMb, setMediaMb] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [o, m] = await Promise.all([supabase.rpc("admin_plan_overview"), supabase.from("plans").select("code, media_mb")]);
    if (o.error) return setError(adminError(o.error));
    setError("");
    setPlans((o.data ?? []) as PlanOverview[]);
    setMediaMb(Object.fromEntries(((m.data ?? []) as { code: string; media_mb: number }[]).map((r) => [r.code, r.media_mb])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <p className="adm-note">
        Limits and the Paystack link are set here. A price must always equal the amount of its Paystack plan, so prices are shown but not editable:
        to change one, create a new Paystack plan first. Lowering a limit never cuts anyone off: it stops <b>new</b> units and connections, and
        tells you who is now above the limit.
      </p>
      <p className="msg" role="alert">{error}</p>
      {plans === null && <p>Loading…</p>}
      <div className="adm-grid">
        {(plans ?? []).map((p) => <PlanCard key={p.out_code} plan={p} mediaMb={mediaMb[p.out_code] ?? 250} onSaved={load} />)}
      </div>
    </>
  );
}

function PlanCard({ plan, mediaMb, onSaved }: { plan: PlanOverview; mediaMb: number; onSaved: () => Promise<void> }) {
  const free = plan.out_price_kobo === 0;
  const [name, setName] = useState(plan.out_name);
  const [units, setUnits] = useState(plan.out_max_units === null ? "" : String(plan.out_max_units));
  const [agents, setAgents] = useState(plan.out_max_agents === null ? "" : String(plan.out_max_agents));
  const [media, setMedia] = useState(String(mediaMb));
  const [portal, setPortal] = useState(plan.out_tenant_portal);
  const [code, setCode] = useState(plan.out_paystack_plan_code ?? "");
  const [active, setActive] = useState(plan.out_active);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  const onSale = !free && plan.out_active && plan.out_paystack_plan_code !== null;
  const dirty =
    name !== plan.out_name || units !== (plan.out_max_units === null ? "" : String(plan.out_max_units)) ||
    agents !== (plan.out_max_agents === null ? "" : String(plan.out_max_agents)) || portal !== plan.out_tenant_portal ||
    code.trim() !== (plan.out_paystack_plan_code ?? "") || active !== plan.out_active || media.trim() !== String(mediaMb);

  async function save(e: FormEvent) {
    e.preventDefault();
    const u = parseLimit(units, 1), a = parseLimit(agents, 0);
    setBad(true);
    if (u === undefined) return setMsg("Units: enter a whole number of 1 or more, or leave it empty for unlimited.");
    if (a === undefined) return setMsg("Agents: enter a whole number (0 or more), or leave it empty for unlimited.");
    const mb = parseMediaMb(media);
    if (mb === undefined) return setMsg("Photo and video space: enter a whole number of megabytes from 50 to 20000.");
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("admin_update_plan", {
      p_code: plan.out_code, p_name: name, p_max_units: u, p_max_agents: a, p_tenant_portal: portal,
      p_paystack_plan_code: code.trim() === "" ? null : code.trim(), p_active: active,
    });
    if (error) { setBusy(false); return setMsg(adminError(error)); }
    let overMedia = 0;
    if (mb !== mediaMb) {
      const m = await supabase.rpc("admin_set_plan_media", { p_code: plan.out_code, p_mb: mb });
      if (m.error) { setBusy(false); return setMsg(`The rest was saved, but the photo space was not: ${adminError(m.error)}`); }
      overMedia = ((m.data ?? []) as { out_over: number }[])[0]?.out_over ?? 0;
    }
    setBusy(false);
    const r = ((data ?? []) as { out_over_units: number; out_over_agents: number }[])[0];
    const over: string[] = [];
    if (overMedia > 0) over.push(`${overMedia} above the photo space`);
    if (r && r.out_over_units > 0) over.push(`${r.out_over_units} landlord${r.out_over_units === 1 ? " is" : "s are"} above the unit limit`);
    if (r && r.out_over_agents > 0) over.push(`${r.out_over_agents} above the agent limit`);
    setBad(false);
    setMsg(over.length ? `Saved. ${over.join(" and ")}. Nobody has been cut off; they just can’t add more.` : "Saved.");
    await onSaved();
  }

  return (
    <form className="adm-card" onSubmit={save}>
      <div className="adm-head">
        <h2>{plan.out_name}</h2>
        <span className={onSale || free ? "tag" : "tag no"}>{free ? "Free" : onSale ? "On sale" : "Not on sale yet"}</span>
      </div>
      <p className="adm-note">
        {free ? "Every new landlord starts here." : `${naira(plan.out_price_kobo)} a month.`} {plan.out_subscribers} landlord{plan.out_subscribers === 1 ? "" : "s"} on it now.
        {plan.out_over_units > 0 && <> {plan.out_over_units} above the unit limit.</>}
        {plan.out_over_agents > 0 && <> {plan.out_over_agents} above the agent limit.</>}
      </p>
      <label>Name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required /></label>
      <div className="adm-two">
        <label>Units allowed<input inputMode="numeric" value={units} placeholder="Unlimited" onChange={(e) => setUnits(e.target.value)} /></label>
        <label>Agents allowed<input inputMode="numeric" value={agents} placeholder="Unlimited" onChange={(e) => setAgents(e.target.value)} /></label>
      </div>
      <label>Photo and video space (MB per landlord)<input inputMode="numeric" value={media} onChange={(e) => setMedia(e.target.value)} /></label>
      <label className="adm-check"><input type="checkbox" checked={portal} onChange={(e) => setPortal(e.target.checked)} /> Includes the tenant portal</label>
      {!free && (
        <>
          <label>Paystack plan code<input value={code} placeholder="PLN_xxxxxxxx" autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} /></label>
          <label className="adm-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Available to buy</label>
          {!plan.out_paystack_plan_code && <p className="adm-note">Without a Paystack plan code nobody can buy this plan. Create the plan in Paystack (monthly, exactly {naira(plan.out_price_kobo)}) and paste its code here.</p>}
        </>
      )}
      <p className="adm-note">Now: {limitLabel(plan.out_max_units)} units, {limitLabel(plan.out_max_agents)} agents, {mediaMb} MB of photos and videos.</p>
      <div className="acts">
        <button className="bt dark" type="submit" disabled={busy || !dirty}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
      <p className={bad ? "msg adm-bad" : "msg"} role="status">{msg}</p>
    </form>
  );
}
