import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { CYCLE_LABEL, formatDate, formatNaira, koboToInput, nairaToKobo, type RentCycle } from "../lib/format";
import { parseIso } from "../lib/schedule";
import { CoverImage, useCovers } from "../media/Covers";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

interface UnitRow {
  id: string; property_id: string; label: string; rent_kobo: number; rent_cycle: RentCycle;
  is_available: boolean; asking_rent_kobo: number | null; available_from: string | null; listing_note: string | null;
}

function ListingForm({ unit, propertyName, cover, onSaved, onError }: { unit: UnitRow; propertyName: string; cover: string | undefined; onSaved: (msg: string) => void; onError: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);

  async function save(form: HTMLFormElement, list: boolean) {
    const f = new FormData(form);
    const asking = nairaToKobo(String(f.get("asking") ?? ""));
    const from = String(f.get("from") ?? "");
    const note = String(f.get("note") ?? "").trim();
    if (list) {
      if (asking === null || asking <= 0) return onError("Enter the asking rent as a number, for example 600000.");
      if (from && !parseIso(from)) return onError("Please choose a valid date, or leave it empty.");
      if (note.length > 500) return onError("The note is too long (500 characters at most).");
    }
    setBusy(true);
    const patch = list
      ? { is_available: true, asking_rent_kobo: asking, available_from: from || null, listing_note: note || null }
      : { is_available: false };
    const { data, error } = await supabase.from("units").update(patch).eq("id", unit.id).select("id");
    setBusy(false);
    if (error) return onError(friendlyError(error));
    if (!data || data.length === 0) return onError("You don’t have permission to do that.");
    onSaved(list ? `${unit.label} is listed.` : `${unit.label} is off the market.`);
  }

  return (
    <form className="card" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void save(e.currentTarget, true); }}>
      {cover && <CoverImage url={cover} label={`${unit.label} at ${propertyName}`} big />}
      <div className="head">
        <div>
          <strong>{unit.label}</strong>
          <p className="muted">{propertyName} · usual rent {formatNaira(unit.rent_kobo)} · {CYCLE_LABEL[unit.rent_cycle]}</p>
        </div>
        {unit.is_available && <span className="pill good">Listed</span>}
      </div>
      <div className="twocol">
        <label>Asking rent (₦ a year)<input name="asking" inputMode="decimal" defaultValue={koboToInput(unit.asking_rent_kobo ?? unit.rent_kobo)} required /></label>
        <label>Available from (optional)<input name="from" type="date" defaultValue={unit.available_from ?? ""} /></label>
      </div>
      <label>Note for agents (optional)<textarea name="note" rows={2} maxLength={500} defaultValue={unit.listing_note ?? ""} placeholder="For example: self-contained, tiled, prepaid meter" /></label>
      {unit.is_available && unit.available_from && <span className="muted">Available from {formatDate(unit.available_from)}</span>}
      <div className="row">
        <button className="bt dark" type="submit" disabled={busy}>{unit.is_available ? "Save changes" : "List this unit"}</button>
        {unit.is_available && <button className="bt" type="button" disabled={busy} onClick={(e) => { if (e.currentTarget.form) void save(e.currentTarget.form, false); }}>Take off the market</button>}
      </div>
    </form>
  );
}

function ListedCard({ unit, propertyName, cover }: { unit: UnitRow; propertyName: string; cover: string | undefined }) {
  return (
    <div className="card">
      {cover && <CoverImage url={cover} label={`${unit.label} at ${propertyName}`} big />}
      <div className="head">
        <div>
          <strong>{unit.label}</strong>
          <p className="muted">{propertyName}</p>
        </div>
        <span className="pill good">Available</span>
      </div>
      <strong className="price">{formatNaira(unit.asking_rent_kobo ?? unit.rent_kobo)} <small className="muted">a year · {CYCLE_LABEL[unit.rent_cycle]}</small></strong>
      {unit.available_from && <span className="muted">Available from {formatDate(unit.available_from)}</span>}
      {unit.listing_note && <span>{unit.listing_note}</span>}
    </div>
  );
}

export function Available() {
  const { isAgent } = useAccess();
  const [units, setUnits] = useState<UnitRow[] | null>(null);
  const [occupied, setOccupied] = useState<Set<string>>(new Set());
  const [properties, setProperties] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const covers = useCovers("available");

  const load = useCallback(async () => {
    const [u, p, l] = await Promise.all([
      fetchAll<UnitRow>((a, b) => supabase.from("units").select("id, property_id, label, rent_kobo, rent_cycle, is_available, asking_rent_kobo, available_from, listing_note").order("label").order("id").range(a, b)),
      fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
      fetchAll<{ unit_id: string }>((a, b) => supabase.from("leases").select("unit_id").eq("status", "active").order("id").range(a, b)),
    ]);
    const failed = u.error ?? p.error ?? l.error;
    if (failed) { setUnits([]); return setError(friendlyError(failed)); }
    setProperties(Object.fromEntries(p.rows.map((x) => [x.id, x.name])));
    setOccupied(new Set(l.rows.map((x) => x.unit_id)));
    setUnits(u.rows);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const vacant = (units ?? []).filter((u) => !occupied.has(u.id));
  const listed = vacant.filter((u) => u.is_available);
  const unlisted = vacant.filter((u) => !u.is_available);
  const taken = (units ?? []).length - vacant.length;
  const done = (msg: string) => { setError(""); setNote(msg); void load(); };
  const fail = (msg: string) => { setNote(""); setError(msg); };
  const render = (list: UnitRow[]) => isAgent ? list.map((u) => <ListedCard key={u.id} unit={u} propertyName={properties[u.property_id] ?? ""} cover={covers.forUnit(u.property_id, u.id)} />) :  list.map((u) => <ListingForm key={`${u.id}-${u.is_available}-${u.asking_rent_kobo}`} cover={covers.forUnit(u.property_id, u.id)} unit={u} propertyName={properties[u.property_id] ?? ""} onSaved={done} onError={fail} />);

  return (
    <section className="page narrow">
      <p><Link to="/app">← Home</Link></p>
      <h1>Available units</h1>
      <p className="muted">{isAgent ? "Units the landlords you work with have listed as empty, with their asking rent." : "List an empty unit with its asking rent. Agents you have connected with can see listed units for the properties you gave them. A unit comes off the list on its own when you add a tenant to it."}</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}
      {units === null && !error && <p className="muted">Loading…</p>}

      {units && units.length === 0 && !error && <div className="card empty"><p className="muted">You have no units yet. <Link to="/app/properties">Add a property and its units</Link> first.</p></div>}
      {units && units.length > 0 && (isAgent ? listed.length === 0 : vacant.length === 0) && <div className="card empty"><p className="muted">{isAgent ? "Nothing is listed right now." : "Every unit has a tenant right now."}</p></div>}

      {listed.length > 0 && <><h2>Listed ({listed.length})</h2>{render(listed)}</>}
      {!isAgent && unlisted.length > 0 && <><h2>Empty, not listed ({unlisted.length})</h2>{render(unlisted)}</>}
      {!isAgent && taken > 0 && <p className="muted">{taken} unit{taken === 1 ? " has" : "s have"} a tenant and can’t be listed.</p>}
    </section>
  );
}
