import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { AdminLaunchSettings } from "./AdminLaunchSettings";
import { adminError, limitLabel, naira, parseLimit, parseMediaMb, parsePriceNaira, type PlanOverview } from "./adminApi";

export default function PlansTab() {
  const [plans, setPlans] = useState<PlanOverview[] | null>(null);
  const [mediaMb, setMediaMb] = useState<Record<string, number>>({});
  const [contactPlans, setContactPlans] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [o, m] = await Promise.all([supabase.rpc("admin_plan_overview"), supabase.from("plans").select("code, media_mb, contact_admin")]);
    if (o.error) return setError(adminError(o.error));
    setError("");
    setPlans((o.data ?? []) as PlanOverview[]);
    setMediaMb(Object.fromEntries(((m.data ?? []) as { code: string; media_mb: number }[]).map((r) => [r.code, r.media_mb])));
    setContactPlans(Object.fromEntries(((m.data ?? []) as { code: string; contact_admin: boolean }[]).map((r) => [r.code, r.contact_admin])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <p className="adm-note">
        Everything about a plan is set here — its price, what comes with it, and whether it is on sale — and the
        backend reads it from here, so there is nothing to set up in Paystack first. A new price applies to new
        payments only: landlords who already paid keep the month they paid for.
      </p>
      <AdminLaunchSettings />
      <p className="msg" role="alert">{error}</p>
      {plans === null && <p>Loading…</p>}
      <div className="adm-grid">
        {(plans ?? []).map((p) => <PlanCard key={p.out_code} plan={p} mediaMb={mediaMb[p.out_code] ?? 250} contact={contactPlans[p.out_code] === true} onSaved={load} />)}
      </div>
    </>
  );
}

function PlanCard({ plan, mediaMb, contact, onSaved }: { plan: PlanOverview; mediaMb: number; contact: boolean; onSaved: () => Promise<void> }) {
  const free = plan.out_price_kobo === 0;
  const [name, setName] = useState(plan.out_name);
  const [units, setUnits] = useState(plan.out_max_units === null ? "" : String(plan.out_max_units));
  const [agents, setAgents] = useState(plan.out_max_agents === null ? "" : String(plan.out_max_agents));
  const [media, setMedia] = useState(String(mediaMb));
  const [portal, setPortal] = useState(plan.out_tenant_portal);
  const [active, setActive] = useState(plan.out_active);
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  const onSale = !free && plan.out_active;
  const dirty =
    name !== plan.out_name || units !== (plan.out_max_units === null ? "" : String(plan.out_max_units)) ||
    agents !== (plan.out_max_agents === null ? "" : String(plan.out_max_agents)) || portal !== plan.out_tenant_portal ||
    active !== plan.out_active || media.trim() !== String(mediaMb);

  async function updatePrice() {
    const kobo = parsePriceNaira(price);
    if (kobo === undefined) return setMsg("Price: enter a whole number of naira from ₦100 to ₦10,000,000.");
    if (!window.confirm(`Change ${plan.out_name}’s monthly price from ${naira(plan.out_price_kobo)} to ${naira(kobo)}? Landlords who already paid keep the month they paid for; the new price applies to new payments.`)) return;
    setBusy(true);
    setMsg("");
    const { error } = await supabase.rpc("admin_update_plan_price", { p_code: plan.out_code, p_price_kobo: kobo });
    setBusy(false);
    if (error) return setMsg(adminError(error));
    setPrice("");
    setMsg("Price saved.");
    await onSaved();
  }

  async function setContact(on: boolean) {
    setBusy(true); setBad(true); setMsg("");
    const { error } = await supabase.rpc("admin_set_plan_contact", { p_code: plan.out_code, p_on: on });
    setBusy(false);
    if (error) return setMsg(adminError(error));
    setBad(false); setMsg(on ? "Landlords now contact the admin for this plan." : "This plan can be bought online again.");
    await onSaved();
  }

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
      p_code: plan.out_code, p_name: name, p_max_units: u, p_max_agents: a, p_tenant_portal: portal, p_active: active,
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
        <span className={onSale || free ? "tag" : "tag no"}>{free ? "Free" : contact ? "Contact the admin" : onSale ? "On sale" : "Not on sale yet"}</span>
      </div>
      <p className="adm-note">
        {free ? "Every new landlord starts here." : `${naira(plan.out_price_kobo)} a month.`} {plan.out_subscribers} landlord{plan.out_subscribers === 1 ? "" : "s"} on it now.
        {plan.out_over_units > 0 && <> {plan.out_over_units} above the unit limit.</>}
        {plan.out_over_agents > 0 && <> {plan.out_over_agents} above the agent limit.</>}
      </p>
      <label>Name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required /></label>
      {!free && (
        <label className="check"><input type="checkbox" checked={contact} disabled={busy} onChange={(e) => void setContact(e.target.checked)} /> Not sold online: landlords contact the admin for this plan</label>
      )}
      {!free && (
        <>
          <label>Price a month (₦)<input inputMode="numeric" value={price} placeholder={String(plan.out_price_kobo / 100)} onChange={(e) => setPrice(e.target.value)} /></label>
          <div className="acts">
            <button className="bt" type="button" disabled={busy || price.trim() === ""} onClick={() => void updatePrice()}>{busy ? "Saving…" : "Update price"}</button>
          </div>
          <p className="adm-note">The price is what landlords pay on Paystack. It applies to new payments only.</p>
        </>
      )}
      <div className="adm-two">
        <label>Units allowed<input inputMode="numeric" value={units} placeholder="Unlimited" onChange={(e) => setUnits(e.target.value)} /></label>
        <label>Agents allowed<input inputMode="numeric" value={agents} placeholder="Unlimited" onChange={(e) => setAgents(e.target.value)} /></label>
      </div>
      <label>Photo and video space (MB per landlord)<input inputMode="numeric" value={media} onChange={(e) => setMedia(e.target.value)} /></label>
      <label className="adm-check"><input type="checkbox" checked={portal} onChange={(e) => setPortal(e.target.checked)} /> Includes the tenant portal</label>
      {!free && (
        <label className="adm-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Available to buy</label>
      )}
      <p className="adm-note">Now: {limitLabel(plan.out_max_units)} units, {limitLabel(plan.out_max_agents)} agents, {mediaMb} MB of photos and videos.</p>
      <div className="acts">
        <button className="bt dark" type="submit" disabled={busy || !dirty}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
      <p className={bad ? "msg adm-bad" : "msg"} role="status">{msg}</p>
    </form>
  );
}
