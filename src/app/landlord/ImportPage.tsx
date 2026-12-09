import { useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { friendlyError } from "../lib/errors";
import { CYCLE_LABEL, formatNaira, type RentCycle } from "../lib/format";
import { parseCsv, toRecords } from "../lib/csv";
import { KNOWN_HEADERS, MAX_BYTES, MAX_ROWS, REQUIRED_HEADERS, planRows, type ExistingData, type RowPlan } from "../lib/importRows";
import { supabase } from "../supabase";
import { useAuth } from "../AuthProvider";

const TEMPLATE = "\uFEFF" + [
  KNOWN_HEADERS.join(","),
  "Example Court,1 Example Road GRA,Enugu,Flat 1,600000,annual,Example Tenant,08000000000,,01/01/2027,31/12/2027,50000",
].join("\r\n") + "\r\n";

type Outcome = { row: number; label: string; status: "done" | "skipped" | "failed"; note: string };
interface Summary { properties: number; units: number; tenants: number; outcomes: Outcome[]; stopped: boolean }

function describe(r: RowPlan): string {
  const parts: string[] = [];
  if (r.newProperty) parts.push("new property");
  if (r.newUnit) parts.push("new unit");
  if (r.tenant) parts.push(`tenant and lease (${CYCLE_LABEL[r.cycle as RentCycle]}, ${formatNaira(r.tenant.rentKobo)} a year)`);
  return parts.length ? `Add ${parts.join(", ")}` : "Already exists, nothing to add";
}

export function ImportPage() {
  const { profile } = useAuth();
  const [plans, setPlans] = useState<RowPlan[] | null>(null);
  const [existing, setExisting] = useState<ExistingData | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState<Summary | null>(null);
  const stop = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "oga-landlord-import-template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    setPlans(null);
    setSummary(null);
    setNotes([]);
    setError("");
    if (!file) return;
    if (/\.(xlsx|xls|xlsm|ods)$/i.test(file.name)) return setError("That is a spreadsheet file. In Excel or Google Sheets choose Save As (or Download) and pick CSV, then upload that file.");
    if (!/\.csv$/i.test(file.name)) return setError("Please choose a .csv file. You can download the template above to start.");
    if (file.size > MAX_BYTES) return setError("That file is bigger than 1 MB. Please split it into smaller files.");

    const parsed = parseCsv(await file.text());
    if (!parsed.ok) return setError(parsed.error);
    const { headers, records } = toRecords(parsed.rows);
    const missing = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
    if (missing.length > 0) return setError(`The first row must contain the column names. Missing: ${missing.join(", ")}. Use the template to be safe.`);
    if (records.length === 0) return setError("The file has no rows under the column names.");
    if (records.length > MAX_ROWS) return setError(`The file has ${records.length} rows. Please import at most ${MAX_ROWS} at a time.`);
    const unknown = headers.filter((h) => h && !(KNOWN_HEADERS as readonly string[]).includes(h));
    if (unknown.length > 0) setNotes([`These columns are not used and will be ignored: ${unknown.join(", ")}.`]);

    const [p, u, l] = await Promise.all([
      supabase.from("properties").select("id, name"),
      supabase.from("units").select("id, property_id, label, rent_kobo, rent_cycle"),
      supabase.from("leases").select("unit_id").eq("status", "active"),
    ]);
    const failed = p.error ?? u.error ?? l.error;
    if (failed) return setError(friendlyError(failed));
    const ex: ExistingData = {
      properties: (p.data ?? []) as ExistingData["properties"],
      units: (u.data ?? []) as ExistingData["units"],
      occupiedUnitIds: new Set(((l.data ?? []) as { unit_id: string }[]).map((x) => x.unit_id)),
    };
    setExisting(ex);
    setPlans(planRows(records, ex));
  }

  async function run() {
    if (!plans || !existing || !profile) return;
    const valid = plans.filter((r) => r.errors.length === 0);
    setBusy(true);
    setError("");
    stop.current = false;
    setProgress({ done: 0, total: valid.length });

    const propCache = new Map(existing.properties.map((x) => [x.name.trim().toLowerCase(), x.id]));
    const unitCache = new Map(existing.units.map((x) => [`${x.property_id}|${x.label.trim().toLowerCase()}`, x.id]));
    const out: Outcome[] = [];
    let properties = 0, units = 0, tenants = 0, stopped = false;

    for (let i = 0; i < valid.length; i++) {
      if (stop.current) { stopped = true; break; }
      const r = valid[i] as RowPlan;
      const label = `${r.property} · ${r.unit}`;
      const notes: string[] = [];
      const fail = (note: string) => out.push({ row: r.row, label, status: "failed", note: [...notes, note].join("; ") });

      // 1. property
      let propertyId = propCache.get(r.property.toLowerCase()) ?? null;
      if (!propertyId) {
        if (!r.address || !r.state) { fail("The property could not be created by an earlier row, so this row was skipped."); setProgress({ done: i + 1, total: valid.length }); continue; }
        const ins = await supabase.from("properties").insert({ owner_id: profile.user_id, name: r.property, address: r.address, state: r.state, created_by: profile.user_id }).select("id").single();
        if (ins.error || !ins.data) { fail(friendlyError(ins.error)); setProgress({ done: i + 1, total: valid.length }); continue; }
        propertyId = (ins.data as { id: string }).id;
        propCache.set(r.property.toLowerCase(), propertyId);
        properties++;
        notes.push("property added");
      }

      // 2. unit
      const unitKey = `${propertyId}|${r.unit.toLowerCase()}`;
      let unitId = unitCache.get(unitKey) ?? null;
      let unitIsNew = false;
      if (!unitId) {
        if (r.unitRentKobo === null) { fail("A yearly rent is needed to create this unit."); setProgress({ done: i + 1, total: valid.length }); continue; }
        const ins = await supabase.from("units").insert({ owner_id: profile.user_id, property_id: propertyId, label: r.unit, rent_kobo: r.unitRentKobo, rent_cycle: r.cycle }).select("id").single();
        if (ins.error || !ins.data) { fail(friendlyError(ins.error)); setProgress({ done: i + 1, total: valid.length }); continue; }
        unitId = (ins.data as { id: string }).id;
        unitCache.set(unitKey, unitId);
        units++;
        unitIsNew = true;
        notes.push("unit added");
      }

      // 3. tenant and lease
      if (r.tenant) {
        const rpc = await supabase.rpc("add_tenant_with_lease", {
          p_unit: unitId, p_name: r.tenant.name, p_phone: r.tenant.phone, p_email: r.tenant.email,
          p_start: r.tenant.start, p_end: r.tenant.end, p_rent_kobo: r.tenant.rentKobo, p_cycle: r.cycle, p_caution_kobo: r.tenant.cautionKobo,
        });
        if (rpc.error) fail(friendlyError(rpc.error));
        else { tenants++; out.push({ row: r.row, label, status: "done", note: [...notes, "tenant and lease added"].join(", ") }); }
      } else if (unitIsNew || notes.length > 0) {
        out.push({ row: r.row, label, status: "done", note: notes.join(", ") });
      } else {
        out.push({ row: r.row, label, status: "skipped", note: "Already exists" });
      }
      setProgress({ done: i + 1, total: valid.length });
    }

    setBusy(false);
    setPlans(null);
    setSummary({ properties, units, tenants, outcomes: out, stopped });
  }

  const valid = plans?.filter((r) => r.errors.length === 0) ?? [];
  const invalid = plans?.filter((r) => r.errors.length > 0) ?? [];
  const failed = summary?.outcomes.filter((o) => o.status === "failed") ?? [];

  return (
    <section className="page">
      <p><Link to="/app/people">← People</Link></p>
      <h1>Import from a spreadsheet</h1>
      <div className="card">
        <p>One row per unit. Add the tenant columns for units that are occupied. If a property is new, fill in its address and state on its first row.</p>
        <p className="muted">Dates can be written 31/12/2027 or 2027-12-31. Amounts are in naira, digits only. “paid” is annual, biannual or monthly. If lease_end is empty we use one year from lease_start. Up to {MAX_ROWS} rows, 1 MB.</p>
        <div className="row">
          <button className="bt" type="button" onClick={downloadTemplate}>Download template</button>
          <button className="bt dark" type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Choose CSV file</button>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} hidden />
        </div>
        <p className="muted">The template has one example row. Delete it before importing.</p>
      </div>

      {error && <p className="msg" role="alert">{error}</p>}
      {notes.map((n) => <p key={n} className="muted">{n}</p>)}

      {plans && (
        <>
          <div className="card">
            <strong>{valid.length} of {plans.length} rows are ready</strong>
            {invalid.length > 0 && <span className="bad">{invalid.length} row{invalid.length === 1 ? "" : "s"} need fixing and will be skipped</span>}
            <span className="muted">
              {valid.filter((r) => r.newProperty).length} new properties · {valid.filter((r) => r.newUnit).length} new units · {valid.filter((r) => r.tenant).length} tenants with leases
            </span>
            {invalid.length > 0 && <span className="muted">You can fix the file and upload it again. Anything already added is recognised, so nothing is duplicated.</span>}
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Row</th><th>Property · unit</th><th>Tenant</th><th>What will happen</th></tr></thead>
              <tbody>
                {plans.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.property || "—"} · {r.unit || "—"}</td>
                    <td>{r.tenantName || "—"}</td>
                    <td>{r.errors.length > 0 ? <span className="bad">{r.errors.map((e) => <span key={e}>{e}<br /></span>)}</span> : describe(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {busy ? (
            <div className="card">
              <progress value={progress.done} max={progress.total} />
              <span>Importing {progress.done} of {progress.total}…</span>
              <button className="bt mini" type="button" onClick={() => { stop.current = true; }}>Stop after this row</button>
            </div>
          ) : (
            <div className="row">
              <button className="bt dark" type="button" disabled={valid.length === 0} onClick={() => void run()}>
                Import {valid.length} row{valid.length === 1 ? "" : "s"}
              </button>
            </div>
          )}
        </>
      )}

      {summary && (
        <div className="card">
          <h2>{summary.stopped ? "Import stopped" : "Import finished"}</h2>
          <span>{summary.properties} properties, {summary.units} units and {summary.tenants} tenants added.</span>
          {failed.length > 0 && (
            <>
              <span className="bad">{failed.length} row{failed.length === 1 ? "" : "s"} did not go through:</span>
              <ul>{failed.map((o) => <li key={o.row}>Row {o.row} ({o.label}): {o.note}</li>)}</ul>
              <span className="muted">Fix those rows and upload the file again. Rows that already worked are recognised and won’t be duplicated.</span>
            </>
          )}
          <div className="row">
            <Link className="bt dark" to="/app/people">See people</Link>
            <Link className="bt" to="/app/properties">See properties</Link>
          </div>
        </div>
      )}
    </section>
  );
}
