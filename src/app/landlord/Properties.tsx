import { CoverImage, useCovers } from "../media/Covers";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { STATES } from "../lib/states";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

interface PropertyRow { id: string; name: string; address: string; state: string }

export function Properties() {
  const { isAgent } = useAccess();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<PropertyRow[] | null>(null);
  const [unitCounts, setUnitCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const covers = useCovers("properties");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, u] = await Promise.all([
      supabase.from("properties").select("id, name, address, state").order("created_at", { ascending: false }),
      supabase.from("units").select("property_id"),
    ]);
    if (p.error || u.error) return setError(friendlyError(p.error ?? u.error));
    const counts: Record<string, number> = {};
    for (const r of (u.data ?? []) as { property_id: string }[]) counts[r.property_id] = (counts[r.property_id] ?? 0) + 1;
    setUnitCounts(counts);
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
      <ul className="list cols">
        {rows?.map((r) => (
          <li key={r.id}>
            <Link className="card pcard" to={`/app/properties/${r.id}`}>
              <span className="top2">
                <CoverImage url={covers.forProperty(r.id)} label={r.name} />
                <span className="grow"><strong>{r.name}</strong><span>{r.address}, {r.state}</span></span>
              </span>
              <span className="row"><span className="pill">{unitCounts[r.id] ?? 0} {(unitCounts[r.id] ?? 0) === 1 ? "unit" : "units"}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
