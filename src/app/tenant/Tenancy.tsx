import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { CYCLE_LABEL, formatDate, formatNaira, whatsappLink } from "../lib/format";
import { receiptNo } from "../lib/money";
import { TenantNotReady } from "./TenantHome";
import { useTenancy } from "./useTenancy";

/** My tenancy: one compact summary of home, rent, dates and landlord. */
export function Tenancy() {
  const state = useTenancy();
  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const d = state.data;
  const active = d.leases.find((x) => x.status === "active") ?? d.leases[0] ?? null;
  const prop = active ? d.property[active.property_id] : undefined;
  const wa = whatsappLink(d.landlord.phone);
  return (
    <section className="page">
      <div className="head"><div><h1>My tenancy</h1><p className="muted">Your home, rent and landlord in one place.</p></div></div>
      {!active ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="door" size={20} /></span>
          <h2>No tenancy to show yet</h2>
          <p className="muted">Your landlord hasn’t added your tenancy details. They will appear here as soon as they do.</p>
        </div>
      ) : (
        <>
          <div className="card">
            <dl className="factlist">
              <div><dt>Your home</dt><dd>{d.unitLabel[active.unit_id] ?? "Your unit"}{prop ? `, ${prop.name}` : ""}{prop?.address ? `, ${prop.address}` : ""}</dd></div>
              <div><dt>Rent</dt><dd>{formatNaira(active.rent_kobo)} · {CYCLE_LABEL[active.rent_cycle]}</dd></div>
              <div><dt>Tenancy</dt><dd>{active.status === "active" ? "Active" : "Ended"} · {formatDate(active.start_date)} to {formatDate(active.end_date)}</dd></div>
              <div><dt>Landlord</dt><dd>{d.landlord.name}{d.landlord.phone ? ` · ${d.landlord.phone}` : ""}</dd></div>
            </dl>
            <div className="row">
              <Link className="bt dark" to="/app/messages"><Icon name="chat" size={18} />Message landlord</Link>
              {wa && <a className="bt" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
              <Link className="bt" to="/app/agreement">View agreement</Link>
            </div>
          </div>
          {d.leases.length > 1 && (
            <div className="card panelcard">
              <header><h2>Past tenancies</h2></header>
              {d.leases.filter((l) => l.id !== active.id).map((l) => (
                <div key={l.id} className="rowcard plain">
                  <span className="sic"><Icon name="door" size={18} /></span>
                  <span className="who2">
                    <strong>{d.unitLabel[l.unit_id] ?? "Unit"}{d.property[l.property_id] ? `, ${d.property[l.property_id].name}` : ""}</strong>
                    <span>{formatDate(l.start_date)} to {formatDate(l.end_date)} · {formatNaira(l.rent_kobo)}</span>
                  </span>
                  <span className="pill plain">{l.status === "active" ? "Active" : "Ended"}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Tenant receipts: every recorded payment, newest first. */
export function TenantReceipts() {
  const state = useTenancy();
  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const pays = state.data.payments;
  return (
    <section className="page">
      <div className="head"><div><h1>Receipts</h1><p className="muted">Receipts appear here once your landlord records or confirms a payment.</p></div></div>
      {pays.length === 0 ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="receipt" size={20} /></span>
          <h2>No receipts yet</h2>
          <p className="muted">If you have paid and nothing shows here, upload your proof on the home page or message your landlord.</p>
          <div className="row"><Link className="bt dark" to="/app/messages">Message landlord</Link></div>
        </div>
      ) : (
        <div className="card panelcard">
          {pays.map((p) => (
            <Link key={p.id} className="rowcard" to={`/app/receipts/${p.id}`}>
              <span className="sic green"><Icon name="receipt" size={18} /></span>
              <span className="who2"><strong>{receiptNo(p.receipt_no)}{p.voided_at ? " · voided" : ""}</strong><span>{formatDate(p.paid_on)}</span></span>
              <span className="amt">{formatNaira(p.amount_kobo)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
