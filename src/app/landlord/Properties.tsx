import { CoverImage, useCovers } from "../media/Covers";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { STATES } from "../lib/states";
import { useAccess } from "../Access";
import { supabase } from "../supabase";
import { fetchAll } from "../lib/fetchAll";
import { formatNaira } from "../lib/format";
import { todayIso } from "../lib/money";

interface PropertyRow { id: string; name: string; address: string; state: string }

export function Properties() {
  const { isAgent } = useAccess();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<PropertyRow[] | null>(null);
  const [unitCounts, setUnitCounts] = useState<Record<string, number>>({});
  const [letCounts, setLetCounts] = useState<Record<string, number>>({});
  const [arrears, setArrears] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "vacant" | "arrears">("all");
  const [error, setError] = useState("");
  const covers = useCovers("properties");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const today = todayIso();
    const [p, u, leases, charges] = await Promise.all([
      supabase.from("properties").select("id, name, address, state").order("created_at", { ascending: false }),
      supabase.from("units").select("property_id"),
      fetchAll<{ property_id: string }>((a, b) => supabase.from("leases").select("property_id").eq("status", "active").order("id").range(a, b)),
      fetchAll<{ property_id: string; remaining_kobo: number }>((a, b) =>
        supabase.from("charge_balances").select("property_id, remaining_kobo").gt("remaining_kobo", 0).lt("due_date", today).order("charge_id").range(a, b)),
    ]);
    const err = p.error ?? u.error ?? leases.error ?? charges.error;
    if (err) return setError(friendlyError(err));
    const counts: Record<string, number> = {};
    for (const r of (u.data ?? []) as { property_id: string }[]) counts[r.property_id] = (counts[r.property_id] ?? 0) + 1;
    const letC: Record<string, number> = {};
    for (const r of leases.rows) letC[r.property_id] = (letC[r.property_id] ?? 0) + 1;
    const arr: Record<string, number> = {};
    for (const r of charges.rows) arr[r.property_id] = (arr[r.property_id] ?? 0) + r.remaining_kobo;
    setUnitCounts(counts);
    setLetCounts(letC);
    setArrears(arr);
    setRows((p.data ?? []) as PropertyRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile) return;
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    const address = String(f.get("address") ?? "").trim();
    const state = String(f.get("state") ?? "");
    if (!name || !address) return setError("Please enter a name and an address.");
    setBusy(true);
    setError("");
    const { data, error: err } = await supabase
      .from("properties")
      .insert({ owner_id: profile.user_id, name, address, state, created_by: profile.user_id })
      .select("id")
      .single();
    setBusy(false);
    if (err || !data) return setError(friendlyError(err));
    navigate(`/app/properties/${(data as { id: string }).id}`);
  }

  return (
    <section className="page">
      <div className="head">
        <h1>Properties</h1>
        {!isAgent && <button className="bt dark" type="button" onClick={() => setAdding((v) => !v)}>{adding ? "Cancel" : <><Icon name="plus" size={18} />Add property</>}</button>}
      </div>
      {error && <p className="msg" role="alert">{error}</p>}

      {adding && (
        <form className="card" onSubmit={add}>
          <label>Property name<input name="name" placeholder="Obi Court" maxLength={120} required /></label>
          <label>Address<input name="address" placeholder="9 Park Avenue, GRA" maxLength={300} required /></label>
          <label>State
            <select name="state" defaultValue="Enugu">{STATES.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <button className="bt dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Save property"}</button>
        </form>
      )}

      {rows === null && !error && <p className="muted">Loading…</p>}
      {rows?.length === 0 && !adding && (
        <div className="card empty">
          <h2>{isAgent ? "No properties shared with you yet" : "No properties yet"}</h2>
          <p className="muted">{isAgent ? "When a landlord approves your request, their properties appear here." : "Add your first property, then the flats or rooms inside it."}</p>
          {isAgent ? (
            <div className="row"><Link className="bt dark" to="/app/connections">Connect with a landlord</Link></div>
          ) : (
            <div className="row">
              <button className="bt dark" type="button" onClick={() => setAdding(true)}>Add your first property</button>
              <Link className="bt" to="/app/import">Import from spreadsheet</Link>
            </div>
          )}
        </div>
      )}
      {rows !== null && rows.length > 0 && (
        <>
          <div className="searchrow">
            <input type="search" placeholder="Search properties" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search properties" />
          </div>
          <div className="chiprow" role="group" aria-label="Property filters">
            <button type="button" className={filter === "all" ? "on" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
            <button type="button" className={filter === "vacant" ? "on" : ""} aria-pressed={filter === "vacant"} onClick={() => setFilter("vacant")}>Has vacant units</button>
            <button type="button" className={filter === "arrears" ? "on" : ""} aria-pressed={filter === "arrears"} onClick={() => setFilter("arrears")}>Has arrears</button>
          </div>
        </>
      )}
      <ul className="list cols">
        {(rows ?? [])
          .filter((r) => `${r.name} ${r.address} ${r.state}`.toLowerCase().includes(q.trim().toLowerCase()))
          .filter((r) => filter === "all" || (filter === "vacant" ? (unitCounts[r.id] ?? 0) > (letCounts[r.id] ?? 0) : (arrears[r.id] ?? 0) > 0))
          .map((r) => {
            const units = unitCounts[r.id] ?? 0;
            const letUnits = Math.min(letCounts[r.id] ?? 0, units);
            const vacant = Math.max(0, units - letUnits);
            const owed = arrears[r.id] ?? 0;
            const next = owed > 0 ? "Chase arrears" : vacant > 0 ? "Fill vacant unit" : units === 0 ? "Add units" : "All in order";
            return (
              <li key={r.id}>
                <Link className="card pcard proprow" to={`/app/properties/${r.id}`}>
                  <span className="top2">
                    <CoverImage url={covers.forProperty(r.id)} label={r.name} />
                    <span className="grow"><strong>{r.name}</strong><span>{r.address}, {r.state}</span></span>
                  </span>
                  {units > 0 && (
                    <span className="occbar" role="img" aria-label={`${letUnits} of ${units} units let`}>
                      <svg viewBox="0 0 100 6" preserveAspectRatio="none" width="100%" height="6"><rect className="occbg" width="100" height="6" rx="3" /><rect className="occfg" width={Math.round((letUnits / units) * 100)} height="6" rx="3" /></svg>
                    </span>
                  )}
                  <span className="propmeta">
                    <span><b>{letUnits} of {units}</b> units let</span>
                    {vacant > 0 && <span><b>{vacant}</b> vacant</span>}
                    {owed > 0 && <span className="hot">{formatNaira(owed)} in arrears</span>}
                    <span>Next: <b>{next}</b></span>
                  </span>
                </Link>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
