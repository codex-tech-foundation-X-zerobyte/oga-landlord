import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { CYCLE_LABEL, formatDate, formatNaira } from "../lib/format";
import { receiptNo, todayIso } from "../lib/money";
import { supabase } from "../supabase";
import { Avatar } from "../ui";

/** Simple register pages behind the full sidebar: Units, Leases, Receipts,
    Agreements and Reports. All read through the same database rules. */

function useRows<T>(load: () => Promise<T>): { data: T | null; error: string } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    load().then((d) => live && setData(d)).catch((e: { message?: string; code?: string }) => live && setError(friendlyError(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { data, error };
}

interface UnitRow { id: string; property_id: string; label: string; rent_kobo: number; rent_cycle: string }
interface LeaseRow { id: string; property_id: string; unit_id: string; tenant_id: string; start_date: string; end_date: string; rent_kobo: number; rent_cycle: string; status: string }

async function names() {
  const [pr, un, tn] = await Promise.all([
    fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
    fetchAll<{ id: string; label: string }>((a, b) => supabase.from("units").select("id, label").order("id").range(a, b)),
    fetchAll<{ id: string; full_name: string }>((a, b) => supabase.from("tenants").select("id, full_name").order("id").range(a, b)),
  ]);
  const err = pr.error ?? un.error ?? tn.error;
  if (err) throw err;
  return {
    property: Object.fromEntries(pr.rows.map((r) => [r.id, r.name])),
    unit: Object.fromEntries(un.rows.map((r) => [r.id, r.label])),
    tenant: Object.fromEntries(tn.rows.map((r) => [r.id, r.full_name])),
  };
}

export function Units() {
  const { data, error } = useRows(async () => {
    const [units, leases, n] = await Promise.all([
      fetchAll<UnitRow>((a, b) => supabase.from("units").select("id, property_id, label, rent_kobo, rent_cycle").order("label").order("id").range(a, b)),
      fetchAll<{ unit_id: string }>((a, b) => supabase.from("leases").select("unit_id").eq("status", "active").order("id").range(a, b)),
      names(),
    ]);
    const err = units.error ?? leases.error;
    if (err) throw err;
    return { units: units.rows, letUnits: new Set(leases.rows.map((l) => l.unit_id)), n };
  });
  const [q, setQ] = useState("");
  const shown = (data?.units ?? []).filter((u) =>
    `${u.label} ${data?.n.property[u.property_id] ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className="page">
      <div className="head"><div><h1>Units</h1><p className="muted">Every flat and room, let or empty.</p></div></div>
      {error && <p className="msg" role="alert">{error}</p>}
      <div className="searchrow"><input type="search" placeholder="Search units or properties" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search units" /></div>
      {data === null && !error && <p className="muted">Loading…</p>}
      {data && shown.length === 0 && <div className="card empty"><h2>No units found</h2><p className="muted">Add units inside a property, and they will appear here.</p><div className="row"><Link className="bt dark" to="/app/properties">Go to properties</Link></div></div>}
      <div className="card panelcard">
        {shown.map((u) => (
          <Link key={u.id} className="rowcard" to={`/app/properties/${u.property_id}`}>
            <span className="sic"><Icon name="door" size={18} /></span>
            <span className="who2"><strong>{u.label}</strong><span>{data?.n.property[u.property_id] ?? "Property"} · {formatNaira(u.rent_kobo)} · {CYCLE_LABEL[u.rent_cycle as keyof typeof CYCLE_LABEL] ?? u.rent_cycle}</span></span>
            <span className={`pill ${data?.letUnits.has(u.id) ? "good" : "warn"}`}>{data?.letUnits.has(u.id) ? "Let" : "Empty"}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Leases() {
  const { data, error } = useRows(async () => {
    const [leases, n] = await Promise.all([
      fetchAll<LeaseRow>((a, b) => supabase.from("leases").select("id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle, status").order("end_date").order("id").range(a, b)),
      names(),
    ]);
    if (leases.error) throw leases.error;
    return { leases: leases.rows, n };
  });
  const today = todayIso();
  return (
    <section className="page">
      <div className="head"><div><h1>Leases</h1><p className="muted">Tenancies, soonest ending first.</p></div></div>
      {error && <p className="msg" role="alert">{error}</p>}
      {data === null && !error && <p className="muted">Loading…</p>}
      {data && data.leases.length === 0 && <div className="card empty"><h2>No leases yet</h2><p className="muted">Add a tenant to a unit and their lease appears here.</p><div className="row"><Link className="bt dark" to="/app/people/new">Add tenant</Link></div></div>}
      <div className="card panelcard">
        {(data?.leases ?? []).map((l) => (
          <Link key={l.id} className="rowcard" to={`/app/people/${l.tenant_id}`}>
            <Avatar name={data?.n.tenant[l.tenant_id] ?? "Tenant"} />
            <span className="who2">
              <strong>{data?.n.tenant[l.tenant_id] ?? "Tenant"}</strong>
              <span>{[data?.n.unit[l.unit_id], data?.n.property[l.property_id]].filter(Boolean).join(" · ")} · {formatNaira(l.rent_kobo)} · {formatDate(l.start_date)} to {formatDate(l.end_date)}</span>
            </span>
            <span className={`pill ${l.status !== "active" ? "plain" : l.end_date < today ? "warn" : "good"}`}>
              {l.status !== "active" ? "Ended" : l.end_date < today ? "Past end date" : "Active"}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

interface PayRow { id: string; lease_id: string; amount_kobo: number; paid_on: string; receipt_no: number; voided_at: string | null }

export function Receipts() {
  const { data, error } = useRows(async () => {
    const [pays, leases, n] = await Promise.all([
      fetchAll<PayRow>((a, b) => supabase.from("payments").select("id, lease_id, amount_kobo, paid_on, receipt_no, voided_at").order("receipt_no", { ascending: false }).order("id").range(a, b)),
      fetchAll<{ id: string; tenant_id: string }>((a, b) => supabase.from("leases").select("id, tenant_id").order("id").range(a, b)),
      names(),
    ]);
    const err = pays.error ?? leases.error;
    if (err) throw err;
    return { pays: pays.rows, leaseTenant: Object.fromEntries(leases.rows.map((l) => [l.id, l.tenant_id])), n };
  });
  return (
    <section className="page">
      <div className="head"><div><h1>Receipts</h1><p className="muted">Every payment you have recorded, newest first.</p></div></div>
      {error && <p className="msg" role="alert">{error}</p>}
      {data === null && !error && <p className="muted">Loading…</p>}
      {data && data.pays.length === 0 && <div className="card empty"><h2>No receipts yet</h2><p className="muted">Record a payment and its receipt appears here.</p><div className="row"><Link className="bt dark" to="/app/money">Go to payments</Link></div></div>}
      <div className="card panelcard">
        {(data?.pays ?? []).map((p) => (
          <Link key={p.id} className="rowcard" to={`/app/receipts/${p.id}`}>
            <span className="sic green"><Icon name="receipt" size={18} /></span>
            <span className="who2">
              <strong>{receiptNo(p.receipt_no)}{p.voided_at ? " · voided" : ""}</strong>
              <span>{data?.n.tenant[data.leaseTenant[p.lease_id]] ?? "Tenant"} · {formatDate(p.paid_on)}</span>
            </span>
            <span className="amt">{formatNaira(p.amount_kobo)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

interface AgreementRow { id: string; lease_id: string; version: number; template_title: string; created_at: string }

export function Agreements() {
  const { data, error } = useRows(async () => {
    const [rows, leases, n] = await Promise.all([
      fetchAll<AgreementRow>((a, b) => supabase.from("lease_agreements").select("id, lease_id, version, template_title, created_at").order("created_at", { ascending: false }).order("id").range(a, b)),
      fetchAll<{ id: string; tenant_id: string; unit_id: string }>((a, b) => supabase.from("leases").select("id, tenant_id, unit_id").order("id").range(a, b)),
      names(),
    ]);
    const err = rows.error ?? leases.error;
    if (err) throw err;
    return { rows: rows.rows, lease: Object.fromEntries(leases.rows.map((l) => [l.id, l])), n };
  });
  return (
    <section className="page">
      <div className="head"><div><h1>Agreements</h1><p className="muted">Saved tenancy agreements, kept with their leases.</p></div></div>
      {error && <p className="msg" role="alert">{error}</p>}
      {data === null && !error && <p className="muted">Loading…</p>}
      {data && data.rows.length === 0 && <div className="card empty"><h2>No saved agreements yet</h2><p className="muted">Open a tenant and save their agreement, and it will be listed here.</p><div className="row"><Link className="bt dark" to="/app/people">Go to tenants</Link></div></div>}
      <div className="card panelcard">
        {(data?.rows ?? []).map((a) => {
          const lease = data?.lease[a.lease_id];
          return (
            <Link key={a.id} className="rowcard" to={`/app/agreement/${a.lease_id}`}>
              <span className="sic"><Icon name="file" size={18} /></span>
              <span className="who2">
                <strong>{a.template_title}</strong>
                <span>{lease ? `${data?.n.tenant[lease.tenant_id] ?? "Tenant"} · ${data?.n.unit[lease.unit_id] ?? ""}` : "Lease"} · version {a.version} · {formatDate(a.created_at.slice(0, 10))}</span>
              </span>
              <Icon name="arrow" size={18} />
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function Reports() {
  const today = useMemo(() => todayIso(), []);
  const { data, error } = useRows(async () => {
    const [charges, pays] = await Promise.all([
      fetchAll<{ due_date: string; amount_kobo: number; paid_kobo: number; remaining_kobo: number }>((a, b) =>
        supabase.from("charge_balances").select("due_date, amount_kobo, paid_kobo, remaining_kobo").order("charge_id").range(a, b)),
      fetchAll<{ paid_on: string; amount_kobo: number }>((a, b) =>
        supabase.from("payments").select("paid_on, amount_kobo").is("voided_at", null).order("id").range(a, b)),
    ]);
    const err = charges.error ?? pays.error;
    if (err) throw err;
    return { charges: charges.rows, pays: pays.rows };
  });
  const overdue = (data?.charges ?? []).filter((c) => c.remaining_kobo > 0 && c.due_date < today);
  const outstanding = (data?.charges ?? []).reduce((s, c) => s + c.remaining_kobo, 0);
  const collectedYear = (data?.pays ?? []).filter((p) => p.paid_on.startsWith(today.slice(0, 4))).reduce((s, p) => s + p.amount_kobo, 0);
  const collectedAll = (data?.pays ?? []).reduce((s, p) => s + p.amount_kobo, 0);
  const months = useMemo(() => {
    const out: { label: string; kobo: number }[] = [];
    const now = new Date(`${today}T00:00:00`);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      out.push({
        label: d.toLocaleDateString("en-NG", { month: "short" }),
        kobo: (data?.pays ?? []).filter((p) => p.paid_on.startsWith(key)).reduce((s, p) => s + p.amount_kobo, 0),
      });
    }
    return out;
  }, [data, today]);
  const max = Math.max(1, ...months.map((m) => m.kobo));
  return (
    <section className="page">
      <div className="head"><div><h1>Reports</h1><p className="muted">Collections and what is still outstanding.</p></div></div>
      {error && <p className="msg" role="alert">{error}</p>}
      {data === null && !error && <p className="muted">Loading…</p>}
      {data && (
        <>
          <div className="sgrid three">
            <div className="sc"><span className="sic green"><Icon name="wallet" size={20} /></span><span className="lab">Collected in {today.slice(0, 4)}</span><strong>{formatNaira(collectedYear)}</strong><span className="sub">{formatNaira(collectedAll)} all time</span></div>
            <div className="sc"><span className="sic gold"><Icon name="clock" size={20} /></span><span className="lab">Still outstanding</span><strong>{formatNaira(outstanding)}</strong><span className="sub">Across all charges</span></div>
            <div className="sc"><span className="sic red"><Icon name="alert" size={20} /></span><span className="lab">Overdue</span><strong>{formatNaira(overdue.reduce((s, c) => s + c.remaining_kobo, 0))}</strong><span className="sub">{overdue.length} charge{overdue.length === 1 ? "" : "s"} past due</span></div>
          </div>
          <div className="card">
            <h2 className="nomt">Collected, last 6 months</h2>
            <svg className="reportchart" viewBox="0 0 600 220" role="img" aria-label={months.map((m) => `${m.label} ${formatNaira(m.kobo)}`).join(", ")}>
              {months.map((m, i) => {
                const h = Math.max(4, Math.round((m.kobo / max) * 150));
                const x = 30 + i * 95;
                return (
                  <g key={m.label}>
                    <rect className="reportbar-rect" x={x} y={180 - h} width="56" height={h} rx="4" />
                    <text className="reportbar-val" x={x + 28} y={168 - h} textAnchor="middle">{m.kobo ? formatNaira(m.kobo) : "₦0"}</text>
                    <text className="reportbar-lab" x={x + 28} y={202} textAnchor="middle">{m.label}</text>
                  </g>
                );
              })}
            </svg>
            <p className="muted">For the full payment list, see <Link to="/app/receipts">Receipts</Link>. For who owes what, see <Link to="/app/money">Payments</Link>.</p>
          </div>
        </>
      )}
    </section>
  );
}
