import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../AuthProvider";
import { CYCLE_LABEL, formatNaira, koboToInput, nairaToKobo, type RentCycle } from "../lib/format";
import { friendlyError } from "../lib/errors";
import { STATES } from "../lib/states";
import { useAccess } from "../Access";
import { supabase } from "../supabase";
import { MediaSection } from "../media/Section";
import { loadMedia, loadOwnerBytes, loadOwnerLimit, loadPropertySpace, sweepOrphans, tidyMedia } from "../lib/mediaApi";
import { LIMITS, type MediaRow } from "../lib/media";

interface PropertyRow {
  id: string; owner_id: string; name: string; address: string; state: string;
  pay_bank_name: string | null; pay_account_name: string | null; pay_account_number: string | null; pay_note: string | null;
}
interface UnitRow { id: string; label: string; rent_kobo: number; rent_cycle: RentCycle }

const blank = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};

export function PropertyDetail() {
  const { isAgent, can } = useAccess();
  const { id = "" } = useParams();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [property, setProperty] = useState<PropertyRow | null>(null);
  const [units, setUnits] = useState<UnitRow[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [editingUnit, setEditingUnit] = useState<string | null>(null);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [ownerBytes, setOwnerBytes] = useState(0);
  const [ownerLimit, setOwnerLimit] = useState<number>(LIMITS.ownerBytes);
  const [agentUploads, setAgentUploads] = useState(false);     // what the database said, so a hidden button is never the safeguard

  const load = useCallback(async () => {
    const [p, u] = await Promise.all([
      supabase.from("properties")
        .select("id, owner_id, name, address, state, pay_bank_name, pay_account_name, pay_account_number, pay_note").eq("id", id).maybeSingle(),
      supabase.from("units").select("id, label, rent_kobo, rent_cycle").eq("property_id", id).order("label"),
    ]);
    if (p.error || u.error) return setError(friendlyError(p.error ?? u.error));
    setProperty((p.data as PropertyRow | null) ?? null);
    setUnits((u.data ?? []) as UnitRow[]);
  }, [id]);

  // Photos and videos load separately: a problem there must never hide the property itself.
  const loadPictures = useCallback(async () => {
    try {
      setMedia(await loadMedia(id));
      if (!isAgent) {
        setOwnerBytes(await loadOwnerBytes());
        setOwnerLimit(await loadOwnerLimit());
      } else {
        const space = await loadPropertySpace(id);     // empty unless this agent may add files here
        if (space) { setOwnerBytes(space.used); setOwnerLimit(space.limit); setAgentUploads(true); } else setAgentUploads(false);
      }
    } catch { /* the property page still works; the pictures section just stays empty */ }
  }, [id, isAgent]);

  useEffect(() => {
    void load();
    void loadPictures();
  }, [load, loadPictures]);

  // Once per visit, a landlord's unfinished uploads and leftover files are cleared.
  useEffect(() => {
    if (!isAgent) void tidyMedia().catch(() => undefined);
  }, [isAgent]);

  const canUpload = isAgent && agentUploads && !!property && can(property.owner_id, property.id, "media");

  async function saveProperty(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const account = blank(f.get("account"));
    if (account && !/^\d{10}$/.test(account)) return setError("An account number has 10 digits.");
    const name = blank(f.get("name"));
    const address = blank(f.get("address"));
    if (!name || !address) return setError("Please enter a name and an address.");
    setError("");
    const { error: err } = await supabase.from("properties").update({
      name, address, state: String(f.get("state")),
      pay_bank_name: blank(f.get("bank")), pay_account_name: blank(f.get("accname")), pay_account_number: account, pay_note: blank(f.get("paynote")),
    }).eq("id", id);
    if (err) return setError(friendlyError(err));
    setEditing(false);
    setNote("Saved.");
    await load();
  }

  async function deleteProperty() {
    if (!window.confirm("Delete this property and all its units? This can’t be undone.")) return;
    const { error: err } = await supabase.from("properties").delete().eq("id", id);
    if (err) return setError(friendlyError(err));
    await sweepOrphans().catch(() => undefined); // its photos and videos are removed from storage too
    navigate("/app/properties", { replace: true });
  }

  async function addUnit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile) return;
    const form = e.currentTarget;
    const f = new FormData(form);
    const label = String(f.get("label") ?? "").trim();
    const rent = nairaToKobo(String(f.get("rent") ?? ""));
    const cycle = String(f.get("cycle")) as RentCycle;
    if (!label) return setError("Please name the unit, for example Flat 1.");
    if (rent === null) return setError("Enter the yearly rent as a number, for example 600000.");
    setError("");
    const { error: err } = await supabase.from("units").insert({ owner_id: profile.user_id, property_id: id, label, rent_kobo: rent, rent_cycle: cycle });
    if (err) return setError(friendlyError(err));
    form.reset();
    setNote("Unit added.");
    await load();
  }

  async function saveUnit(e: FormEvent<HTMLFormElement>, unitId: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const label = String(f.get("label") ?? "").trim();
    const rent = nairaToKobo(String(f.get("rent") ?? ""));
    if (!label || rent === null) return setError("Please check the unit name and rent.");
    setError("");
    const { error: err } = await supabase.from("units").update({ label, rent_kobo: rent, rent_cycle: String(f.get("cycle")) }).eq("id", unitId);
    if (err) return setError(friendlyError(err));
    setEditingUnit(null);
    await load();
  }

  async function deleteUnit(u: UnitRow) {
    if (!window.confirm(`Delete ${u.label}?`)) return;
    const { error: err } = await supabase.from("units").delete().eq("id", u.id);
    if (err) return setError(friendlyError(err));
    setNote("");
    await Promise.all([load(), sweepOrphans().catch(() => undefined)]);
    await loadPictures();
  }

  if (!property) {
    return (
      <section className="page">
        <p><Link to="/app/properties">← Properties</Link></p>
        {error ? <p className="msg" role="alert">{error}</p> : units === null ? <p className="muted">Loading…</p> : <p>We couldn’t find that property.</p>}
      </section>
    );
  }

  return (
    <section className="page">
      <p><Link to="/app/properties">← Properties</Link></p>
      <div className="head">
        <div><h1>{property.name}</h1><p className="muted">{property.address}, {property.state}</p></div>
        {!isAgent && <button className="bt" type="button" onClick={() => setEditing((v) => !v)}>{editing ? "Cancel" : "Edit"}</button>}
      </div>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}

      {editing ? (
        <form className="card" onSubmit={saveProperty}>
          <label>Property name<input name="name" defaultValue={property.name} maxLength={120} required /></label>
          <label>Address<input name="address" defaultValue={property.address} maxLength={300} required /></label>
          <label>State<select name="state" defaultValue={property.state}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <h2>How tenants should pay you</h2>
          <p className="muted">Shown to tenants and used in reminders. Leave blank if you collect another way.</p>
          <label>Bank<input name="bank" defaultValue={property.pay_bank_name ?? ""} maxLength={80} /></label>
          <label>Account name<input name="accname" defaultValue={property.pay_account_name ?? ""} maxLength={120} /></label>
          <label>Account number<input name="account" defaultValue={property.pay_account_number ?? ""} inputMode="numeric" maxLength={10} placeholder="10 digits" /></label>
          <label>Note<input name="paynote" defaultValue={property.pay_note ?? ""} maxLength={300} placeholder="For example: send your receipt on WhatsApp" /></label>
          <button className="bt dark" type="submit">Save changes</button>
        </form>
      ) : (
        property.pay_account_number && (
          <div className="card">
            <span className="muted">Tenants pay to</span>
            <strong>{property.pay_account_name}</strong>
            <span>{property.pay_bank_name} · {property.pay_account_number}</span>
            {property.pay_note && <span className="muted">{property.pay_note}</span>}
          </div>
        )
      )}

      <MediaSection title="Photos and videos of the building" place={property.name} propertyId={property.id} unitId={null}
        rows={media} canManage={!isAgent || canUpload} agentId={isAgent ? profile?.user_id : undefined} ownerBytes={ownerBytes} ownerLimit={ownerLimit} onChanged={loadPictures} />

      <h2>Units</h2>
      {units?.length === 0 && <div className="card empty"><p className="muted">No units yet. Add the first flat or room below.</p></div>}
      <ul className="list">
        {units?.map((u) => (
          <li key={u.id} className="card item">
            {editingUnit === u.id ? (
              <form onSubmit={(e) => void saveUnit(e, u.id)}>
                <label>Unit name<input name="label" defaultValue={u.label} maxLength={60} required /></label>
                <label>Yearly rent (₦)<input name="rent" defaultValue={koboToInput(u.rent_kobo)} inputMode="decimal" required /></label>
                <label>Paid<select name="cycle" defaultValue={u.rent_cycle}>
                  {(Object.keys(CYCLE_LABEL) as RentCycle[]).map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
                </select></label>
                <div className="row"><button className="bt dark mini" type="submit">Save</button>
                  <button className="bt mini" type="button" onClick={() => setEditingUnit(null)}>Cancel</button></div>
              </form>
            ) : (
              <>
                <strong>{u.label}</strong>
                <span>{formatNaira(u.rent_kobo)} a year · {CYCLE_LABEL[u.rent_cycle]}</span>
                {!isAgent && (
                  <div className="row">
                    <button className="bt mini" type="button" onClick={() => setEditingUnit(u.id)}>Edit</button>
                    <button className="bt mini danger" type="button" onClick={() => void deleteUnit(u)}>Delete</button>
                  </div>
                )}
                <MediaSection collapsible title="Photos and videos" place={`${property.name}, ${u.label}`} propertyId={property.id} unitId={u.id}
                  rows={media} canManage={!isAgent || canUpload} agentId={isAgent ? profile?.user_id : undefined} ownerBytes={ownerBytes} ownerLimit={ownerLimit} onChanged={loadPictures} />
              </>
            )}
          </li>
        ))}
      </ul>

      {!isAgent && (
        <>
      <form className="card" onSubmit={addUnit}>
        <h2>Add a unit</h2>
        <label>Unit name<input name="label" placeholder="Flat 1" maxLength={60} required /></label>
        <label>Yearly rent (₦)<input name="rent" placeholder="600000" inputMode="decimal" required /></label>
        <label>Paid<select name="cycle" defaultValue="annual">
          {(Object.keys(CYCLE_LABEL) as RentCycle[]).map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
        </select></label>
        <button className="bt dark" type="submit">Add unit</button>
      </form>

      <button className="bt danger" type="button" onClick={() => void deleteProperty()}>Delete this property</button>
        </>
      )}
    </section>
  );
}
