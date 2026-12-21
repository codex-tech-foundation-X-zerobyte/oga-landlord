import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { cleanEmail, cleanName, normalizePhone } from "../../lib/validation";
import { friendlyError } from "../lib/errors";
import { CYCLE_LABEL, formatDate, formatNaira, whatsappLink, type RentCycle } from "../lib/format";
import { METHOD_LABEL, chargeLabel, chargeStatus, receiptNo, statusText, todayIso, type PayMethod } from "../lib/money";
import { useAccess } from "../Access";
import { Avatar } from "../ui";
import { PaymentForm } from "./PaymentForm";
import { PortalPanel } from "./PortalPanel";
import { ReminderPanel } from "./ReminderPanel";
import { supabase } from "../supabase";

interface TenantRow { id: string; owner_id: string; full_name: string; phone: string | null; email: string | null; user_id: string | null; portal_access: boolean }
interface LeaseRow {
  id: string; unit_id: string; property_id: string; start_date: string; end_date: string;
  rent_kobo: number; rent_cycle: RentCycle; caution_kobo: number; status: "active" | "ended";
}
interface ChargeRow {
  charge_id: string; owner_id: string; property_id: string; lease_id: string; kind: string; description: string | null;
  due_date: string; amount_kobo: number; paid_kobo: number; remaining_kobo: number;
}
interface PaymentRow { id: string; lease_id: string; amount_kobo: number; paid_on: string; method: PayMethod; receipt_no: number; voided_at: string | null }

export function TenantDetail() {
  const { isAgent, can } = useAccess();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [tenant, setTenant] = useState<TenantRow | null>(null);
  const [leases, setLeases] = useState<LeaseRow[]>([]);
  const [charges, setCharges] = useState<ChargeRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [recording, setRecording] = useState<string | null>(null);
  const [reminding, setReminding] = useState<string | null>(null);
  const today = todayIso();
  const [units, setUnits] = useState<Record<string, string>>({});
  const [properties, setProperties] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const [t, l, u, p] = await Promise.all([
      supabase.from("tenants").select("id, owner_id, full_name, phone, email, user_id, portal_access").eq("id", id).maybeSingle(),
      supabase.from("leases").select("id, unit_id, property_id, start_date, end_date, rent_kobo, rent_cycle, caution_kobo, status").eq("tenant_id", id).order("start_date", { ascending: false }),
      supabase.from("units").select("id, label"),
      supabase.from("properties").select("id, name"),
    ]);
    const failed = t.error ?? l.error ?? u.error ?? p.error;
    if (failed) { setLoaded(true); return setError(friendlyError(failed)); }
    const leaseRows = (l.data ?? []) as LeaseRow[];
    let chargeRows: ChargeRow[] = [];
    let paymentRows: PaymentRow[] = [];
    if (leaseRows.length > 0) {
      const ids = leaseRows.map((x) => x.id);
      const [c, pay] = await Promise.all([
        supabase.from("charge_balances").select("charge_id, owner_id, property_id, lease_id, kind, description, due_date, amount_kobo, paid_kobo, remaining_kobo").in("lease_id", ids).order("due_date"),
        supabase.from("payments").select("id, lease_id, amount_kobo, paid_on, method, receipt_no, voided_at").in("lease_id", ids).order("receipt_no", { ascending: false }),
      ]);
      const bad = c.error ?? pay.error;
      if (bad) { setLoaded(true); return setError(friendlyError(bad)); }
      chargeRows = (c.data ?? []) as ChargeRow[];
      paymentRows = (pay.data ?? []) as PaymentRow[];
    }
    setUnits(Object.fromEntries(((u.data ?? []) as { id: string; label: string }[]).map((x) => [x.id, x.label])));
    setProperties(Object.fromEntries(((p.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name])));
    setTenant((t.data as TenantRow | null) ?? null);
    setLeases(leaseRows);
    setCharges(chargeRows);
    setPayments(paymentRows);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveContact(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = cleanName(String(f.get("name") ?? ""));
    if (!name) return setError("Please enter the tenant’s name (2 to 80 characters).");
    const phone = normalizePhone(String(f.get("phone") ?? ""));
    if (!phone) return setError("Enter a Nigerian mobile number, for example 0803 123 4567.");
    const email = cleanEmail(String(f.get("email") ?? ""));
    if (email === undefined) return setError("That email address doesn’t look right. Leave it blank if you don’t have one.");
    setError("");
    const { data, error: err } = await supabase.from("tenants").update({ full_name: name, phone, email }).eq("id", id).select("id");
    if (err) return setError(friendlyError(err));
    if (!data || data.length === 0) return setError("You don’t have permission to do that.");
    setEditing(false);
    setNote("Saved.");
    await load();
  }

  async function endLease(l: LeaseRow) {
    if (!window.confirm(`End the lease for ${units[l.unit_id] ?? "this unit"}? The unit becomes vacant and the tenant stays on your list.`)) return;
    const { data, error: err } = await supabase.from("leases").update({ status: "ended" }).eq("id", l.id).select("id");
    if (err) return setError(friendlyError(err));
    if (!data || data.length === 0) return setError("You don’t have permission to do that.");
    setError("");
    setNote("Lease ended.");
    await load();
  }

  async function deleteTenant() {
    if (!window.confirm("Delete this tenant? This can’t be undone.")) return;
    const { data, error: err } = await supabase.from("tenants").delete().eq("id", id).select("id");
    if (err) return setError(friendlyError(err));
    if (!data || data.length === 0) return setError("You don’t have permission to do that.");
    navigate("/app/people", { replace: true });
  }

  if (!tenant) {
    return (
      <section className="page">
        <p><Link to="/app/people">← People</Link></p>
        {error ? <p className="msg" role="alert">{error}</p> : !loaded ? <p className="muted">Loading…</p> : <p>We couldn’t find that tenant.</p>}
      </section>
    );
  }

  const wa = whatsappLink(tenant.phone);
  const canEdit = !isAgent || leases.some((l) => can(tenant.owner_id, l.property_id, "tenants"));
  return (
    <section className="page">
      <p><Link to="/app/people">← People</Link></p>
      <div className="head">
        <div className="chead">
          <Avatar name={tenant.full_name} size="lg" />
          <div>
            <h1 className="nomt">{tenant.full_name}</h1>
            <p className="muted">{tenant.phone ?? "No WhatsApp number yet"}{tenant.email && ` · ${tenant.email}`}</p>
          </div>
        </div>
        <div className="row">
          {wa && <a className="bt" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {canEdit && <button className="bt" type="button" onClick={() => setEditing((v) => !v)}>{editing ? "Cancel" : "Edit contact"}</button>}
        </div>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}

      {editing && (
        <form className="card" onSubmit={(e) => void saveContact(e)}>
          <label>Full name<input name="name" defaultValue={tenant.full_name} maxLength={80} required /></label>
          <label>WhatsApp number<input name="phone" defaultValue={tenant.phone ?? ""} inputMode="tel" placeholder="0803 123 4567" required /></label>
          <label>Email<input name="email" type="email" defaultValue={tenant.email ?? ""} maxLength={254} /></label>
          <button className="bt dark" type="submit">Save changes</button>
        </form>
      )}

      <PortalPanel tenant={tenant} canInvite={canEdit} onChanged={load} />

      <h2>Leases</h2>
      {leases.length === 0 && <div className="card empty"><p className="muted">This tenant has no lease yet.</p></div>}
      {leases.map((l) => {
        const rows = charges.filter((c) => c.lease_id === l.id);
        const leasePayments = payments.filter((x) => x.lease_id === l.id);
        const owing = rows.reduce((sum, c) => sum + c.remaining_kobo, 0);
        return (
          <div key={l.id} className="card">
            <div className="head">
              <div>
                <strong>{units[l.unit_id] ?? "Unit"}{properties[l.property_id] && ` · ${properties[l.property_id]}`}</strong>
                <p className="muted">{formatDate(l.start_date)} to {formatDate(l.end_date)}</p>
              </div>
              <span className={l.status === "active" ? "pill" : "pill warn"}>{l.status === "active" ? "Active" : "Ended"}</span>
            </div>
            <span>{formatNaira(l.rent_kobo)} a year · {CYCLE_LABEL[l.rent_cycle]}{l.caution_kobo > 0 && ` · caution fee ${formatNaira(l.caution_kobo)}`}</span>
            {rows.length > 0 && (
              <>
                <strong>{owing > 0 ? `Still owed: ${formatNaira(owing)}` : "Everything is paid"}</strong>
                <div className="tbl-wrap">
                  <table className="tbl tbl-stack">
                    <thead><tr><th>Due</th><th>For</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
                    <tbody>
                      {rows.map((c) => {
                        const st = chargeStatus(c.due_date, c.amount_kobo, c.paid_kobo, today);
                        return (
                          <tr key={c.charge_id}>
                            <td>{formatDate(c.due_date)}</td>
                            <td>{chargeLabel(c.kind, c.description)}</td>
                            <td className="num">{formatNaira(c.amount_kobo)}</td>
                            <td><span className={st.state === "paid" ? "pill good" : st.state === "overdue" ? "pill warn" : "pill"}>{statusText(st)}</span></td>
                            <td className="num">
                              {st.state !== "paid" && can(c.owner_id, c.property_id, "payments") && <button className="bt mini dark" type="button" onClick={() => { setReminding(null); setRecording(c.charge_id); }}>Record payment</button>}
                              {st.state === "overdue" && <button className="bt mini" type="button" onClick={() => { setRecording(null); setReminding(c.charge_id); }}>Remind</button>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {rows.filter((c) => c.charge_id === reminding).map((c) => (
                  <ReminderPanel
                    key={c.charge_id}
                    target={{
                      ownerId: c.owner_id, propertyId: c.property_id, leaseId: c.lease_id, tenantName: tenant.full_name, tenantPhone: tenant.phone, tenantEmail: tenant.email,
                      unitLabel: units[l.unit_id] ?? "", propertyName: properties[l.property_id] ?? "", forLabel: chargeLabel(c.kind, c.description), dueDate: c.due_date, remainingKobo: c.remaining_kobo,
                    }}
                    onClose={() => setReminding(null)}
                  />
                ))}
                {rows.filter((c) => c.charge_id === recording).map((c) => (
                  <PaymentForm
                    key={c.charge_id}
                    target={{ chargeId: c.charge_id, leaseId: c.lease_id, propertyId: c.property_id, ownerId: c.owner_id, remainingKobo: c.remaining_kobo, label: chargeLabel(c.kind, c.description) }}
                    onSaved={(pid) => navigate(`/app/receipts/${pid}`)}
                    onCancel={() => setRecording(null)}
                  />
                ))}
              </>
            )}
            {leasePayments.length > 0 && (
              <>
                <strong>Payments received</strong>
                <ul className="list">
                  {leasePayments.map((x) => (
                    <li key={x.id}>
                      <Link to={`/app/receipts/${x.id}`}>{receiptNo(x.receipt_no)}</Link>{" · "}
                      {formatDate(x.paid_on)}{" · "}{METHOD_LABEL[x.method] ?? x.method}{" · "}
                      {x.voided_at ? <><s>{formatNaira(x.amount_kobo)}</s> <span className="bad">voided</span></> : formatNaira(x.amount_kobo)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {can(tenant.owner_id, l.property_id, "tenants") && (
              <div className="row">
                <Link className="bt mini" to={`/app/agreement/${l.id}`}>Tenancy agreement</Link>
                {l.status === "active" && <button className="bt mini danger" type="button" onClick={() => void endLease(l)}>End lease</button>}
              </div>
            )}
          </div>
        );
      })}

      {!isAgent && leases.length === 0 && <button className="bt danger" type="button" onClick={() => void deleteTenant()}>Delete this tenant</button>}
    </section>
  );
}
