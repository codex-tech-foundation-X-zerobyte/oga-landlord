import { useCovers } from "../media/Covers";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { STATES } from "../lib/states";
import { useAccess } from "../Access";
import { supabase } from "../supabase";
import { fetchAll } from "../lib/fetchAll";
import { formatDate, formatNaira } from "../lib/format";
import { startOfMonthIso, todayIso } from "../lib/money";

interface PropertyRow { id: string; name: string; address: string; state: string }
interface NextDue { dueDate: string; remainingKobo: number }

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function Properties() {
  const { isAgent } = useAccess();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<PropertyRow[] | null>(null);
  const [unitCounts, setUnitCounts] = useState<Record<string, number>>({});
  const [letCounts, setLetCounts] = useState<Record<string, number>>({});
  const [arrears, setArrears] = useState<Record<string, number>>({});
  const [collected, setCollected] = useState<Record<string, number>>({});
  const [nextDue, setNextDue] = useState<Record<string, NextDue>>({});
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "vacant" | "arrears">("all");
  const [error, setError] = useState("");
  const covers = useCovers("properties");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayIso();
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1] ?? "";

  const load = useCallback(async () => {
    const now = todayIso();
    const [p, u, leases, charges, upcoming, paid] = await Promise.all([
      supabase.from("properties").select("id, name, address, state").order("created_at", { ascending: false }),
      supabase.from("units").select("property_id"),
      fetchAll<{ property_id: string }>((a, b) => supabase.from("leases").select("property_id").eq("status", "active").order("id").range(a, b)),
      fetchAll<{ property_id: string; remaining_kobo: number }>((a, b) =>
        supabase.from("charge_balances").select("property_id, remaining_kobo").gt("remaining_kobo", 0).lt("due_date", now).order("charge_id").range(a, b)),
      fetchAll<{ property_id: string; due_date: string; remaining_kobo: number }>((a, b) =>
        supabase.from("charge_balances").select("property_id, due_date, remaining_kobo").gt("remaining_kobo", 0).gte("due_date", now).order("due_date").order("charge_id").range(a, b)),
      fetchAll<{ property_id: string; amount_kobo: number }>((a, b) =>
        supabase.from("payments").select("property_id, amount_kobo").gte("paid_on", startOfMonthIso(now)).is("voided_at", null).order("id").range(a, b)),
    ]);
    const err = p.error ?? u.error ?? leases.error ?? charges.error ?? upcoming.error ?? paid.error;
    if (err) return setError(friendlyError(err));
    const counts: Record<string, number> = {};
    for (const r of (u.data ?? []) as { property_id: string }[]) counts[r.property_id] = (counts[r.property_id] ?? 0) + 1;
    const letC: Record<string, number> = {};
    for (const r of leases.rows) letC[r.property_id] = (letC[r.property_id] ?? 0) + 1;
    const arr: Record<string, number> = {};
    for (const r of charges.rows) arr[r.property_id] = (arr[r.property_id] ?? 0) + r.remaining_kobo;
    const col: Record<string, number> = {};
    for (const r of paid.rows) col[r.property_id] = (col[r.property_id] ?? 0) + r.amount_kobo;
    const next: Record<string, NextDue> = {};
    for (const r of upcoming.rows) {
      if (!next[r.property_id]) next[r.property_id] = { dueDate: r.due_date, remainingKobo: r.remaining_kobo };
    }
    setUnitCounts(counts);
    setLetCounts(letC);
    setArrears(arr);
    setCollected(col);
    setNextDue(next);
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

  const shown = (rows ?? [])
    .filter((r) => `${r.name} ${r.address} ${r.state}`.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((r) => filter === "all" || (filter === "vacant" ? (unitCounts[r.id] ?? 0) > (letCounts[r.id] ?? 0) : (arrears[r.id] ?? 0) > 0));
  const totalUnits = (rows ?? []).reduce((s, r) => s + (unitCounts[r.id] ?? 0), 0);
  const totalLet = (rows ?? []).reduce((s, r) => s + Math.min(letCounts[r.id] ?? 0, unitCounts[r.id] ?? 0), 0);
  const totalArrears = (rows ?? []).reduce((s, r) => s + (arrears[r.id] ?? 0), 0);

  return (
    <section className="cl-page">
      <div className="cl-head-row">
        <div>
          <h1 className="cl-page-h">Properties</h1>
          <p className="cl-page-sub">Occupancy, arrears and the next thing to do at each property.</p>
        </div>
        <span className="cl-grow" />
        {!isAgent && (
          <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setAdding((v) => !v)}>
            {adding ? "Cancel" : <><Icon name="plus" size={16} />Add property</>}
          </button>
        )}
      </div>

      {error && <p className="cl-msg" role="alert">{error}</p>}

      {adding && (
        <form className="cl-card cl-form" onSubmit={add}>
          <label>Property name<input name="name" placeholder="Obi Court" maxLength={120} required /></label>
          <label>Address<input name="address" placeholder="9 Park Avenue, GRA" maxLength={300} required /></label>
          <label>State
            <select name="state" defaultValue="Enugu">{STATES.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <div className="cl-row">
            <button className="cl-btn cl-btn-primary cl-btn-sm" type="submit" disabled={busy}>{busy ? "Saving…" : "Save property"}</button>
          </div>
        </form>
      )}

      {rows === null && !error && <p className="cl-muted">Loading…</p>}

      {rows?.length === 0 && !adding && (
        <div className="cl-card cl-empty">
          <span className="cl-emptyic"><Icon name="building" size={20} /></span>
          <h2 className="cl-panel-h">{isAgent ? "No properties shared with you yet" : "No properties yet"}</h2>
          <p className="cl-muted">{isAgent ? "When a landlord approves your request, their properties appear here." : "Add your first property, then the flats or rooms inside it."}</p>
          {isAgent ? (
            <div className="cl-row"><Link className="cl-btn cl-btn-primary cl-btn-sm" to="/app/connections">Connect with a landlord</Link></div>
          ) : (
            <div className="cl-row">
              <button className="cl-btn cl-btn-primary cl-btn-sm" type="button" onClick={() => setAdding(true)}>Add your first property</button>
              <Link className="cl-btn cl-btn-ghost cl-btn-sm" to="/app/import">Import from spreadsheet</Link>
            </div>
          )}
        </div>
      )}

      {rows !== null && rows.length > 0 && (
        <>
          <div className="cl-prop-tools">
            <label className="cl-search">
              <Icon name="search" size={16} />
              <input type="search" placeholder="Search properties or areas" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search properties" />
            </label>
            <div className="cl-filter-chips" role="group" aria-label="Filter properties">
              <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All</button>
              <button type="button" aria-pressed={filter === "vacant"} onClick={() => setFilter("vacant")}>Has vacancy</button>
              <button type="button" aria-pressed={filter === "arrears"} onClick={() => setFilter("arrears")}>Has arrears</button>
            </div>
          </div>

          <p className="cl-prop-summary">
            <span><b>{rows.length}</b> {rows.length === 1 ? "property" : "properties"}</span>
            <span><b>{totalUnits}</b> units</span>
            <span><b>{totalLet}</b> occupied</span>
            <span><b>{Math.max(0, totalUnits - totalLet)}</b> vacant</span>
            <span><b className={totalArrears > 0 ? "brick" : undefined}>{formatNaira(totalArrears)}</b> in arrears</span>
          </p>

          {shown.length === 0 && (
            <div className="cl-card cl-empty-note">No property matches that search. Try another name or area.</div>
          )}

          <div className="cl-prop-list">
            {shown.map((r) => {
              const units = unitCounts[r.id] ?? 0;
              const letUnits = Math.min(letCounts[r.id] ?? 0, units);
              const vacant = Math.max(0, units - letUnits);
              const owed = arrears[r.id] ?? 0;
              const next = nextDue[r.id];
              const cover = covers.forProperty(r.id);
              const nextAction = units === 0
                ? "Add the flats or rooms inside this property."
                : owed > 0
                  ? `Chase the ${formatNaira(owed)} in arrears${vacant > 0 ? `, then list the ${vacant} vacant unit${vacant === 1 ? "" : "s"}` : ""}.`
                  : vacant > 0
                    ? `${vacant} vacant unit${vacant === 1 ? " is" : "s are"} ready to let — list ${vacant === 1 ? "it" : "them"} for tenants.`
                    : next
                      ? `Next rent of ${formatNaira(next.remainingKobo)} falls due on ${formatDate(next.dueDate)} — a reminder is ready.`
                      : "All in order. Nothing needs chasing here.";
              return (
                <article key={r.id} className="cl-card cl-prop">
                  <div className="cl-prop-top">
                    {cover
                      ? <img className="cl-prop-img" src={cover} alt="" loading="lazy" decoding="async" />
                      : <span className="cl-prop-ic"><Icon name="building" size={20} /></span>}
                    <div className="cl-grow">
                      <h2>{r.name}</h2>
                      <p className="cl-addr">
                        <svg className="cl-pin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z" /><circle cx="12" cy="10" r="2.6" />
                        </svg>
                        {r.address}, {r.state}
                      </p>
                    </div>
                    {owed > 0
                      ? <span className="cl-chip cl-chip-brick">Arrears {formatNaira(owed)}</span>
                      : <span className="cl-chip cl-chip-green">No arrears</span>}
                  </div>

                  <div className="cl-prop-grid">
                    <div>
                      <span>Occupancy</span>
                      <b>{units === 0 ? "No units yet" : `${letUnits} of ${units} units`}</b>
                      <div className="cl-occ-bar" role="img" aria-label={units === 0 ? "No units yet" : `${letUnits} of ${units} units let`}>
                        <i style={{ width: `${units === 0 ? 0 : Math.round((letUnits / units) * 100)}%` }} />
                      </div>
                    </div>
                    <div>
                      <span>Vacant</span>
                      <b>{vacant === 0 ? "None" : `${vacant} unit${vacant === 1 ? "" : "s"}`}</b>
                    </div>
                    <div>
                      <span>Collected in {monthName}</span>
                      <b className="green">{formatNaira(collected[r.id] ?? 0)}</b>
                    </div>
                    <div>
                      <span>Next rent due</span>
                      <b>{next ? `${formatDate(next.dueDate).replace(/ \d{4}$/, "")} · ${formatNaira(next.remainingKobo)}` : "—"}</b>
                    </div>
                  </div>

                  <div className="cl-prop-next">
                    <span className="cl-next-lbl">Next action</span>
                    <span className="cl-grow">{nextAction}</span>
                    <Link className="cl-btn cl-btn-ghost cl-btn-sm" to={`/app/properties/${r.id}`}>Open property</Link>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
