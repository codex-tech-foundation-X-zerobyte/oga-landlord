import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { cleanEmail, cleanName, normalizePhone } from "../../lib/validation";
import { friendlyError } from "../lib/errors";
import { CYCLE_LABEL, formatDate, formatNaira, koboToInput, nairaToKobo, type RentCycle } from "../lib/format";
import { defaultLeaseEnd, previewCharges } from "../lib/schedule";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

interface PropertyRow { id: string; owner_id: string; name: string }
interface UnitRow { id: string; property_id: string; label: string; rent_kobo: number; rent_cycle: RentCycle }

interface Form {
  name: string; phone: string; email: string;
  propertyId: string; unitId: string; start: string; end: string; rent: string; cycle: RentCycle; caution: string;
}
const EMPTY: Form = { name: "", phone: "", email: "", propertyId: "", unitId: "", start: "", end: "", rent: "", cycle: "annual", caution: "" };

type Parsed<T> = { error: string } | { value: T };

function parseWho(f: Form): Parsed<{ name: string; phone: string; email: string | null }> {
  const name = cleanName(f.name);
  if (!name) return { error: "Please enter the tenant’s name (2 to 80 characters)." };
  const phone = normalizePhone(f.phone);
  if (!phone) return { error: "Enter a Nigerian mobile number, for example 0803 123 4567." };
  const email = cleanEmail(f.email);
  if (email === undefined) return { error: "That email address doesn’t look right. Leave it blank if you don’t have one." };
  return { value: { name, phone, email } };
}

function parseLease(f: Form): Parsed<{ rentKobo: number; cautionKobo: number }> {
  if (!f.unitId) return { error: "Please choose a property and a vacant unit." };
  if (!f.start) return { error: "Please choose the lease start date." };
  if (!f.end) return { error: "Please choose the lease end date." };
  if (f.end <= f.start) return { error: "The end date must be after the start date." };
  const rentKobo = nairaToKobo(f.rent);
  if (rentKobo === null || rentKobo <= 0) return { error: "Enter the yearly rent as a number, for example 600000." };
  const cautionKobo = f.caution.trim() === "" ? 0 : nairaToKobo(f.caution);
  if (cautionKobo === null) return { error: "Enter the caution fee as a number, or leave it blank." };
  return { value: { rentKobo, cautionKobo } };
}

export function AddTenant() {
  const { can } = useAccess();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState<Form>(EMPTY);
  const [endTouched, setEndTouched] = useState(false);
  const [properties, setProperties] = useState<PropertyRow[] | null>(null);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [occupied, setOccupied] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [p, u, l] = await Promise.all([
        supabase.from("properties").select("id, owner_id, name").order("name"),
        supabase.from("units").select("id, property_id, label, rent_kobo, rent_cycle").order("label"),
        supabase.from("leases").select("unit_id").eq("status", "active"),
      ]);
      if (!active) return;
      const failed = p.error ?? u.error ?? l.error;
      if (failed) return setError(friendlyError(failed));
      setProperties((p.data ?? []) as PropertyRow[]);
      setUnits((u.data ?? []) as UnitRow[]);
      setOccupied(new Set(((l.data ?? []) as { unit_id: string }[]).map((x) => x.unit_id)));
    })();
    return () => {
      active = false;
    };
  }, []);

  const allowed = properties?.filter((p) => can(p.owner_id, p.id, "tenants") && can(p.owner_id, p.id, "rent")) ?? null;
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const vacant = useMemo(() => units.filter((u) => u.property_id === form.propertyId && !occupied.has(u.id)), [units, occupied, form.propertyId]);

  function chooseProperty(id: string) {
    setForm((f) => ({ ...f, propertyId: id, unitId: "", rent: "", cycle: "annual" }));
  }
  function chooseUnit(id: string) {
    const u = units.find((x) => x.id === id);
    setForm((f) => ({ ...f, unitId: id, rent: u ? koboToInput(u.rent_kobo) : f.rent, cycle: u ? u.rent_cycle : f.cycle }));
  }
  function chooseStart(start: string) {
    setForm((f) => ({ ...f, start, end: endTouched ? f.end : defaultLeaseEnd(start) ?? "" }));
  }

  function next(e: FormEvent) {
    e.preventDefault();
    if (step === 1) {
      const r = parseWho(form);
      if ("error" in r) return setError(r.error);
      setError("");
      setStep(2);
    } else if (step === 2) {
      const r = parseLease(form);
      if ("error" in r) return setError(r.error);
      setError("");
      setStep(3);
    }
  }

  const who = parseWho(form);
  const lease = parseLease(form);
  const charges = "value" in lease
    ? previewCharges({ start: form.start, end: form.end, annualRentKobo: lease.value.rentKobo, cycle: form.cycle, cautionKobo: lease.value.cautionKobo })
    : null;
  const sorted = charges ? [...charges].sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : [];
  const total = sorted.reduce((sum, c) => sum + c.amountKobo, 0);

  async function save() {
    if (!("value" in who) || !("value" in lease)) return setError("Please go back and check the details.");
    setBusy(true);
    setError("");
    const { data, error: err } = await supabase.rpc("add_tenant_with_lease", {
      p_unit: form.unitId,
      p_name: who.value.name,
      p_phone: who.value.phone,
      p_email: who.value.email,
      p_start: form.start,
      p_end: form.end,
      p_rent_kobo: lease.value.rentKobo,
      p_cycle: form.cycle,
      p_caution_kobo: lease.value.cautionKobo,
    });
    setBusy(false);
    if (err || typeof data !== "string") return setError(friendlyError(err));
    navigate(`/app/people/${data}`, { replace: true });
  }

  const propertyName = properties?.find((p) => p.id === form.propertyId)?.name ?? "";
  const unitName = units.find((u) => u.id === form.unitId)?.label ?? "";
  const titles = ["Who is the tenant?", "Which unit and what terms?", "Check and confirm"];

  return (
    <section className="page narrow">
      <p><Link to="/app/people">← People</Link></p>
      <h1>Add a tenant</h1>
      <p className="muted">Step {step} of 3 · {titles[step - 1]}</p>
      {error && <p className="msg" role="alert">{error}</p>}

      {step === 1 && (
        <form className="card" onSubmit={next}>
          <label>Full name<input value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} autoComplete="off" required /></label>
          <label>WhatsApp number<input value={form.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" placeholder="0803 123 4567" autoComplete="off" required /></label>
          <label>Email (optional)<input value={form.email} onChange={(e) => set("email", e.target.value)} type="email" maxLength={254} autoComplete="off" /></label>
          <button className="bt dark" type="submit">Next</button>
        </form>
      )}

      {step === 2 && (
        <form className="card" onSubmit={next}>
          {properties === null && !error && <p className="muted">Loading…</p>}
          {allowed?.length === 0 && <p>You need a property and a unit first. <Link to="/app/properties">Add a property</Link></p>}
          <label>Property
            <select value={form.propertyId} onChange={(e) => chooseProperty(e.target.value)} required>
              <option value="">Choose a property</option>
              {allowed?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Vacant unit
            <select value={form.unitId} onChange={(e) => chooseUnit(e.target.value)} disabled={!form.propertyId} required>
              <option value="">{form.propertyId && vacant.length === 0 ? "No vacant units here" : "Choose a unit"}</option>
              {vacant.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </label>
          {form.propertyId && vacant.length === 0 && (
            <p className="muted">Every unit here has a tenant. <Link to={`/app/properties/${form.propertyId}`}>Add a unit</Link> or end an existing lease first.</p>
          )}
          <div className="twocol">
            <label>Lease starts<input type="date" value={form.start} onChange={(e) => chooseStart(e.target.value)} required /></label>
            <label>Lease ends<input type="date" value={form.end} onChange={(e) => { setEndTouched(true); set("end", e.target.value); }} required /></label>
          </div>
          <label>Yearly rent (₦)<input value={form.rent} onChange={(e) => set("rent", e.target.value)} inputMode="decimal" placeholder="600000" required /></label>
          <label>Paid
            <select value={form.cycle} onChange={(e) => set("cycle", e.target.value as RentCycle)}>
              {(Object.keys(CYCLE_LABEL) as RentCycle[]).map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
            </select>
          </label>
          <label>Caution fee (₦, optional)<input value={form.caution} onChange={(e) => set("caution", e.target.value)} inputMode="decimal" /></label>
          <div className="row">
            <button className="bt" type="button" onClick={() => { setError(""); setStep(1); }}>Back</button>
            <button className="bt dark" type="submit">Next</button>
          </div>
        </form>
      )}

      {step === 3 && "value" in who && "value" in lease && (
        <div className="card">
          <strong>{who.value.name}</strong>
          <span className="muted">{who.value.phone}{who.value.email && ` · ${who.value.email}`}</span>
          <span>{unitName} · {propertyName}</span>
          <span>{formatDate(form.start)} to {formatDate(form.end)} · {formatNaira(lease.value.rentKobo)} a year · {CYCLE_LABEL[form.cycle]}</span>
          <h2>Rent schedule</h2>
          {charges === null ? <p className="msg" role="alert">We couldn’t work out the schedule. Please go back and check the dates.</p> : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Due</th><th>For</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {sorted.map((c, i) => (
                    <tr key={`${c.kind}${c.dueDate}${i}`}><td>{formatDate(c.dueDate)}</td><td>{c.label}</td><td className="num">{formatNaira(c.amountKobo)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={2}>Total</td><td className="num">{formatNaira(total)}</td></tr></tfoot>
              </table>
            </div>
          )}
          <div className="row">
            <button className="bt" type="button" onClick={() => { setError(""); setStep(2); }} disabled={busy}>Back</button>
            <button className="bt dark" type="button" onClick={() => void save()} disabled={busy || charges === null}>{busy ? "Saving…" : "Save tenant and lease"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
