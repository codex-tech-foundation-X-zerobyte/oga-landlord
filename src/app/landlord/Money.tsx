import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { formatDate, formatNaira } from "../lib/format";
import { METHOD_LABEL, chargeLabel, chargeStatus, receiptNo, startOfMonthIso, statusText, summarise, todayIso, type PayMethod } from "../lib/money";
import { addDaysIso } from "../lib/schedule";
import { supabase } from "../supabase";
import { Avatar, StatCard } from "../ui";
import { useAccess } from "../Access";
import { PaymentForm } from "./PaymentForm";
import { ReminderPanel } from "./ReminderPanel";

interface BalanceRow {
  charge_id: string; owner_id: string; property_id: string; lease_id: string; kind: string; description: string | null;
  due_date: string; amount_kobo: number; paid_kobo: number; remaining_kobo: number;
}
interface LeaseRow { id: string; tenant_id: string; unit_id: string }
interface TenantInfo { name: string; phone: string | null; email: string | null }
interface PaymentRow { id: string; lease_id: string; amount_kobo: number; paid_on: string; method: PayMethod; receipt_no: number; voided_at: string | null }
type Tab = "overdue" | "soon" | "payments";

const BALANCE_COLS = "charge_id, owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, paid_kobo, remaining_kobo";

export function Money() {
  const { can } = useAccess();
  const navigate = useNavigate();
  const today = useMemo(() => todayIso(), []);
  const [rows, setRows] = useState<BalanceRow[] | null>(null);
  const [leases, setLeases] = useState<Record<string, LeaseRow>>({});
  const [tenants, setTenants] = useState<Record<string, TenantInfo>>({});
  const [units, setUnits] = useState<Record<string, string>>({});
  const [properties, setProperties] = useState<Record<string, string>>({});
  const [recent, setRecent] = useState<PaymentRow[]>([]);
  const [collected, setCollected] = useState(0);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: "pay" | "remind" } | null>(null);

  const load = useCallback(async () => {
    const limit = addDaysIso(today, 30) ?? today;
    const [c, l, t, u, p, rec, month] = await Promise.all([
      fetchAll<BalanceRow>((a, b) => supabase.from("charge_balances").select(BALANCE_COLS).gt("remaining_kobo", 0).lte("due_date", limit).order("due_date").order("charge_id").range(a, b)),
      fetchAll<LeaseRow>((a, b) => supabase.from("leases").select("id, tenant_id, unit_id").order("id").range(a, b)),
      fetchAll<{ id: string; full_name: string; phone: string | null; email: string | null }>((a, b) => supabase.from("tenants").select("id, full_name, phone, email").order("id").range(a, b)),
      fetchAll<{ id: string; label: string }>((a, b) => supabase.from("units").select("id, label").order("id").range(a, b)),
      fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
      supabase.from("payments").select("id, lease_id, amount_kobo, paid_on, method, receipt_no, voided_at").order("receipt_no", { ascending: false }).limit(30),
      fetchAll<{ amount_kobo: number }>((a, b) => supabase.from("payments").select("amount_kobo").gte("paid_on", startOfMonthIso(today)).is("voided_at", null).order("id").range(a, b)),
    ]);
    const failed = c.error ?? l.error ?? t.error ?? u.error ?? p.error ?? rec.error ?? month.error;
    if (failed) return setError(friendlyError(failed));
    setLeases(Object.fromEntries(l.rows.map((x) => [x.id, x])));
    setTenants(Object.fromEntries(t.rows.map((x) => [x.id, { name: x.full_name, phone: x.phone, email: x.email }])));
    setUnits(Object.fromEntries(u.rows.map((x) => [x.id, x.label])));
    setProperties(Object.fromEntries(p.rows.map((x) => [x.id, x.name])));
    setRecent((rec.data ?? []) as PaymentRow[]);
    setCollected(month.rows.reduce((sum, x) => sum + x.amount_kobo, 0));
    setRows(c.rows);
  }, [today]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => summarise((rows ?? []).map((r) => ({ dueDate: r.due_date, remainingKobo: r.remaining_kobo })), today), [rows, today]);
  const overdue = (rows ?? []).filter((r) => r.due_date < today);
  const soon = (rows ?? []).filter((r) => r.due_date >= today);
  const shown: Tab = tab ?? (overdue.length > 0 ? "overdue" : "soon");

  const who = (r: { lease_id: string }) => {
    const lease = leases[r.lease_id];
    const info = lease ? tenants[lease.tenant_id] : undefined;
    return { tenantId: lease?.tenant_id ?? "", tenant: info?.name ?? "Tenant", phone: info?.phone ?? null, email: info?.email ?? null, unit: lease ? units[lease.unit_id] ?? "" : "" };
  };

  function list(items: BalanceRow[], emptyText: string) {
    if (items.length === 0) return <div className="card empty"><p className="muted">{emptyText}</p></div>;
    return (
      <ul className="list">
        {items.map((r) => {
          const s = chargeStatus(r.due_date, r.amount_kobo, r.paid_kobo, today);
          const w = who(r);
          const label = chargeLabel(r.kind, r.description);
          return (
            <li key={r.charge_id}>
              <div className="card">
                <div className="chead">
                  <Avatar name={w.tenant} />
                  <div className="grow">
                    <strong><Link to={`/app/people/${w.tenantId}`}>{w.tenant}</Link></strong>
                    <p className="muted">{[w.unit, properties[r.property_id]].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="amtbox"><strong>{formatNaira(s.remainingKobo)}</strong><span className={s.state === "overdue" ? "pill warn" : "pill plain"}>{statusText(s)}</span></div>
                </div>
                <span className="muted">{label}, due {formatDate(r.due_date)}{s.partial && ` · ${formatNaira(r.paid_kobo)} of ${formatNaira(r.amount_kobo)} paid`}</span>
                {open?.id === r.charge_id && open.mode === "pay" ? (
                  <PaymentForm
                    target={{ chargeId: r.charge_id, leaseId: r.lease_id, propertyId: r.property_id, ownerId: r.owner_id, remainingKobo: s.remainingKobo, label: `${w.tenant} (${label})` }}
                    onSaved={(id) => navigate(`/app/receipts/${id}`)}
                    onCancel={() => setOpen(null)}
                  />
                ) : open?.id === r.charge_id && open.mode === "remind" ? (
                  <ReminderPanel
                    target={{
                      ownerId: r.owner_id, propertyId: r.property_id, leaseId: r.lease_id, tenantName: w.tenant, tenantPhone: w.phone, tenantEmail: w.email,
                      unitLabel: w.unit, propertyName: properties[r.property_id] ?? "", forLabel: label, dueDate: r.due_date, remainingKobo: s.remainingKobo,
                    }}
                    onClose={() => setOpen(null)}
                  />
                ) : (
                  <div className="row">
                    {can(r.owner_id, r.property_id, "payments") && <button className="bt mini dark" type="button" onClick={() => setOpen({ id: r.charge_id, mode: "pay" })}>Record payment</button>}
                    {s.state === "overdue" && <button className="bt mini" type="button" onClick={() => setOpen({ id: r.charge_id, mode: "remind" })}>Remind</button>}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="page">
      <h1>Money</h1>
      {error && <p className="msg" role="alert">{error}</p>}
      {rows === null && !error && <p className="muted">Loading…</p>}
      {rows && (
        <>
          <div className="sgrid three">
            <StatCard icon="alert" tint="red" label="Overdue" value={formatNaira(summary.overdueKobo)} valueClass={summary.overdueCount > 0 ? "bad" : undefined} sub={`${summary.overdueCount} charge${summary.overdueCount === 1 ? "" : "s"}`} />
            <StatCard icon="clock" tint="gold" label="Due in the next 30 days" value={formatNaira(summary.soonKobo)} sub={`${summary.soonCount} charge${summary.soonCount === 1 ? "" : "s"}`} />
            <StatCard icon="trend" tint="green" label="Collected this month" value={formatNaira(collected)} sub="Money received, not yet voided" />
          </div>
          <div className="seg" role="tablist" aria-label="Money views">
            <button type="button" role="tab" aria-selected={shown === "overdue"} className={shown === "overdue" ? "on" : ""} onClick={() => setTab("overdue")}>Overdue ({overdue.length})</button>
            <button type="button" role="tab" aria-selected={shown === "soon"} className={shown === "soon" ? "on" : ""} onClick={() => setTab("soon")}>Coming up ({soon.length})</button>
            <button type="button" role="tab" aria-selected={shown === "payments"} className={shown === "payments" ? "on" : ""} onClick={() => setTab("payments")}>Payments</button>
          </div>
          {shown === "overdue" && list(overdue, "Nothing is overdue. Well done.")}
          {shown === "soon" && list(soon, "No rent is due in the next 30 days.")}
          {shown === "payments" && (
            recent.length === 0 ? <div className="card empty"><p className="muted">No payments recorded yet. When a tenant pays, open Overdue or Coming up and choose Record payment.</p></div> : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Receipt</th><th>Tenant</th><th>Date</th><th>How</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {recent.map((p) => {
                      const w = who(p);
                      return (
                        <tr key={p.id}>
                          <td><Link to={`/app/receipts/${p.id}`}>{receiptNo(p.receipt_no)}</Link></td>
                          <td>{w.tenant}</td>
                          <td>{formatDate(p.paid_on)}</td>
                          <td>{METHOD_LABEL[p.method] ?? p.method}{p.voided_at && <span className="bad"> · voided</span>}</td>
                          <td className="num">{p.voided_at ? <s>{formatNaira(p.amount_kobo)}</s> : formatNaira(p.amount_kobo)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
