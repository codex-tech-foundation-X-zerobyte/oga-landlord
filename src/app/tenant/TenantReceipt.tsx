import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatDate, formatNaira } from "../lib/format";
import { METHOD_LABEL, chargeLabel, receiptNo, todayIso } from "../lib/money";
import { buildReceiptPdf } from "../lib/pdf";
import { TenantNotReady } from "./TenantHome";
import { useTenancy } from "./useTenancy";

/** A tenant's view of one receipt: read it, print it, or save it as a PDF. Tenants cannot change anything here. */
export function TenantReceipt() {
  const { id = "" } = useParams();
  const state = useTenancy();
  const [note, setNote] = useState("");
  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const d = state.data;
  const p = d.payments.find((x) => x.id === id);
  if (!p) {
    return (
      <section className="page narrow">
        <p><Link to="/app/payments">← Payments</Link></p>
        <p>We couldn’t find that receipt.</p>
      </section>
    );
  }
  const lease = d.leases.find((l) => l.id === p.lease_id);
  const charge = p.charge_id ? d.charges.find((c) => c.charge_id === p.charge_id) : undefined;
  const forLabel = charge ? chargeLabel(charge.kind, charge.description) : "rent";
  const place = [lease ? d.unitLabel[lease.unit_id] : "", lease ? d.property[lease.property_id]?.name : ""].filter(Boolean).join(", ");
  const remaining = charge ? charge.remaining_kobo : null;

  function downloadPdf() {
    if (!p) return;
    const bytes = buildReceiptPdf({
      receiptNo: receiptNo(p.receipt_no), landlordName: d.landlord.name, receivedBy: d.landlord.name, tenantName: d.tenantName,
      forLabel, place, amount: formatNaira(p.amount_kobo), paidOn: formatDate(p.paid_on), method: METHOD_LABEL[p.method] ?? p.method,
      reference: p.reference, note: p.note, remaining: remaining !== null ? formatNaira(remaining) : null, issuedOn: formatDate(todayIso()),
    });
    const file = new File([bytes], `${receiptNo(p.receipt_no)}.pdf`, { type: "application/pdf" });
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setNote("PDF saved to your downloads.");
  }

  return (
    <section className="page narrow">
      <p className="noprint"><Link to="/app/payments">← Payments</Link></p>
      {note && <p className="msg ok noprint" role="status">{note}</p>}
      <article className="card receipt">
        <h1>Receipt {receiptNo(p.receipt_no)}</h1>
        {p.voided_at && <p className="msg" role="status">This payment was cancelled on {formatDate(p.voided_at.slice(0, 10))}. Reason: {p.void_reason}</p>}
        <dl>
          <div><dt>Received from</dt><dd>{d.tenantName}</dd></div>
          <div><dt>For</dt><dd>{forLabel}{place && `, ${place}`}</dd></div>
          <div><dt>Amount</dt><dd className="big">{p.voided_at ? <s>{formatNaira(p.amount_kobo)}</s> : formatNaira(p.amount_kobo)}</dd></div>
          <div><dt>Date received</dt><dd>{formatDate(p.paid_on)}</dd></div>
          <div><dt>How</dt><dd>{METHOD_LABEL[p.method] ?? p.method}</dd></div>
          {p.reference && <div><dt>Reference</dt><dd>{p.reference}</dd></div>}
          {p.note && <div><dt>Note</dt><dd>{p.note}</dd></div>}
          {remaining !== null && !p.voided_at && <div><dt>Still to pay on this charge</dt><dd>{formatNaira(remaining)}</dd></div>}
          <div><dt>Received by</dt><dd>{d.landlord.name}</dd></div>
        </dl>
      </article>
      {!p.voided_at && (
        <div className="row noprint">
          <button className="bt dark" type="button" onClick={downloadPdf}>Download PDF</button>
          <button className="bt" type="button" onClick={() => window.print()}>Print</button>
        </div>
      )}
    </section>
  );
}
