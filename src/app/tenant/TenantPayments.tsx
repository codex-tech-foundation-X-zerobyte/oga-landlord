import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { formatDate, formatNaira } from "../lib/format";
import { METHOD_LABEL, chargeLabel, chargeStatus, receiptNo, statusText, todayIso } from "../lib/money";
import { TenantNotReady } from "./TenantHome";
import { useTenancy } from "./useTenancy";

export function TenantPayments() {
  const state = useTenancy();
  const today = useMemo(() => todayIso(), []);
  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const d = state.data;

  return (
    <section className="page">
      <h1>Payments</h1>
      <h2>Charges</h2>
      {d.charges.length === 0 ? (
        <div className="card empty"><p className="muted">No charges yet.</p></div>
      ) : (
        <div className="card panelcard">
          {d.charges.map((c) => {
            const st = chargeStatus(c.due_date, c.amount_kobo, c.paid_kobo, today);
            // Friendly wording for a tenant: "awaiting payment", never "overdue".
            const text = st.state === "overdue" ? `Awaiting payment${st.partial ? ", part paid" : ""}` : statusText(st);
            return (
              <div key={c.charge_id} className="rowcard plain">
                <span className={`sic ${st.state === "paid" ? "green" : st.state === "overdue" ? "red" : "gold"}`}><Icon name={st.state === "paid" ? "check" : st.state === "overdue" ? "alert" : "clock"} size={18} /></span>
                <span className="who2">
                  <strong>{chargeLabel(c.kind, c.description)}</strong>
                  <span>Due {formatDate(c.due_date)}</span>
                  <span className={st.state === "paid" ? "pill good" : st.state === "overdue" ? "pill warn" : "pill"}>{text}</span>
                </span>
                <span className="amt">{formatNaira(c.amount_kobo)}{c.paid_kobo > 0 && c.remaining_kobo > 0 && <small>{formatNaira(c.paid_kobo)} paid</small>}</span>
              </div>
            );
          })}
        </div>
      )}

      <h2>Receipts</h2>
      {d.payments.length === 0 ? (
        <div className="card empty"><p className="muted">No payments have been recorded yet. Your receipts will appear here.</p></div>
      ) : (
        <ul className="list">
          {d.payments.map((p) => (
            <li key={p.id} className="card">
              <Link to={`/app/receipts/${p.id}`}><strong>{receiptNo(p.receipt_no)}</strong></Link>
              <span>{formatDate(p.paid_on)} · {METHOD_LABEL[p.method] ?? p.method} · {p.voided_at ? <><s>{formatNaira(p.amount_kobo)}</s> <span className="bad">voided</span></> : formatNaira(p.amount_kobo)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
