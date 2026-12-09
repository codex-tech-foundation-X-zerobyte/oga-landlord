import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { formatDate, formatNaira, whatsappLink } from "../lib/format";
import { METHOD_LABEL, chargeLabel, receiptMessage, receiptNo, todayIso, type PayMethod } from "../lib/money";
import { buildReceiptPdf } from "../lib/pdf";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

interface PaymentRow {
  id: string; owner_id: string; lease_id: string; charge_id: string | null; amount_kobo: number; paid_on: string;
  method: PayMethod; reference: string | null; note: string | null; receipt_no: number; voided_at: string | null; void_reason: string | null;
}
interface Detail {
  payment: PaymentRow;
  tenantName: string; tenantPhone: string | null; tenantId: string;
  unitLabel: string; propertyName: string;
  forLabel: string; remainingKobo: number | null;
}

export function Receipt() {
  const { id = "" } = useParams();
  const { profile } = useAuth();
  const { sender } = useAccess();
  const [d, setD] = useState<Detail | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [canShareFile, setCanShareFile] = useState(false);

  const load = useCallback(async () => {
    const pay = await supabase.from("payments").select("id, owner_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note, receipt_no, voided_at, void_reason").eq("id", id).maybeSingle();
    if (pay.error) { setLoaded(true); return setError(friendlyError(pay.error)); }
    const payment = pay.data as PaymentRow | null;
    if (!payment) return setLoaded(true);
    const lease = await supabase.from("leases").select("tenant_id, unit_id, property_id").eq("id", payment.lease_id).maybeSingle();
    const l = lease.data as { tenant_id: string; unit_id: string; property_id: string } | null;
    if (lease.error || !l) { setLoaded(true); return setError(friendlyError(lease.error)); }
    const [t, u, p, c] = await Promise.all([
      supabase.from("tenants").select("full_name, phone").eq("id", l.tenant_id).maybeSingle(),
      supabase.from("units").select("label").eq("id", l.unit_id).maybeSingle(),
      supabase.from("properties").select("name").eq("id", l.property_id).maybeSingle(),
      payment.charge_id
        ? supabase.from("charge_balances").select("kind, description, remaining_kobo").eq("charge_id", payment.charge_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    const failed = t.error ?? u.error ?? p.error ?? c.error;
    if (failed) { setLoaded(true); return setError(friendlyError(failed)); }
    const tenant = t.data as { full_name: string; phone: string | null } | null;
    const charge = c.data as { kind: string; description: string | null; remaining_kobo: number } | null;
    setD({
      payment, tenantId: l.tenant_id,
      tenantName: tenant?.full_name ?? "Tenant", tenantPhone: tenant?.phone ?? null,
      unitLabel: (u.data as { label: string } | null)?.label ?? "", propertyName: (p.data as { name: string } | null)?.name ?? "",
      forLabel: charge ? chargeLabel(charge.kind, charge.description) : "rent",
      remainingKobo: charge ? charge.remaining_kobo : null,
    });
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    try {
      setCanShareFile(typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] }));
    } catch {
      setCanShareFile(false);
    }
  }, []);

  if (!d) {
    return (
      <section className="page narrow">
        <p><Link to="/app/money">← Money</Link></p>
        {error ? <p className="msg" role="alert">{error}</p> : !loaded ? <p className="muted">Loading…</p> : <p>We couldn’t find that receipt.</p>}
      </section>
    );
  }

  const detail = d;
  const p = d.payment;
  const isOwner = profile?.user_id === p.owner_id;
  const message = receiptMessage({
    landlordName: sender(p.owner_id), tenantName: d.tenantName, receiptNumber: p.receipt_no, amountKobo: p.amount_kobo, paidOn: p.paid_on,
    forLabel: d.forLabel, unitLabel: d.unitLabel, propertyName: d.propertyName, remainingKobo: d.remainingKobo,
  });
  const base = whatsappLink(d.tenantPhone);
  const wa = base ? `${base}?text=${encodeURIComponent(message)}` : null;

  function pdfFile(): File {
    const bytes = buildReceiptPdf({
      receiptNo: receiptNo(p.receipt_no), landlordName: sender(p.owner_id), receivedBy: profile?.full_name ?? "", tenantName: detail.tenantName,
      forLabel: detail.forLabel, place: [detail.unitLabel, detail.propertyName].filter(Boolean).join(", "), amount: formatNaira(p.amount_kobo), paidOn: formatDate(p.paid_on),
      method: METHOD_LABEL[p.method] ?? p.method, reference: p.reference, note: p.note, remaining: detail.remainingKobo !== null ? formatNaira(detail.remainingKobo) : null,
      issuedOn: formatDate(todayIso()),
    });
    return new File([bytes], `${receiptNo(p.receipt_no)}.pdf`, { type: "application/pdf" });
  }

  function downloadPdf() {
    const file = pdfFile();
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

  async function sharePdf() {
    try {
      await navigator.share({ files: [pdfFile()], title: `Receipt ${receiptNo(p.receipt_no)}`, text: message });
    } catch (e) {
      if ((e as { name?: string }).name !== "AbortError") setNote("We couldn’t open sharing. Use Download PDF instead.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setNote("Copied. You can paste it into WhatsApp or SMS.");
    } catch {
      setNote("We couldn’t copy it automatically. Select the text below and copy it.");
    }
  }

  async function voidPayment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim();
    if (!reason) return setError("Please give a reason for voiding this payment.");
    if (reason.length > 300) return setError("The reason is too long (300 characters at most).");
    if (!window.confirm("Void this payment? It stays on record, marked as voided, and the money counts as unpaid again.")) return;
    setError("");
    const { data, error: err } = await supabase.from("payments").update({ voided_at: new Date().toISOString(), void_reason: reason }).eq("id", p.id).select("id");
    if (err) return setError(friendlyError(err));
    if (!data || data.length === 0) return setError("You don’t have permission to do that.");
    setVoiding(false);
    setNote("Payment voided.");
    await load();
  }

  return (
    <section className="page narrow">
      <p className="noprint"><Link to="/app/money">← Money</Link></p>
      {error && <p className="msg noprint" role="alert">{error}</p>}
      {note && !error && <p className="msg ok noprint" role="status">{note}</p>}

      <article className="card receipt">
        <h1>Receipt {receiptNo(p.receipt_no)}</h1>
        {p.voided_at && <p className="msg" role="status">Voided on {formatDate(p.voided_at.slice(0, 10))}. Reason: {p.void_reason}</p>}
        <dl>
          <div><dt>Received from</dt><dd>{d.tenantName}</dd></div>
          <div><dt>For</dt><dd>{d.forLabel}, {[d.unitLabel, d.propertyName].filter(Boolean).join(", ")}</dd></div>
          <div><dt>Amount</dt><dd className="big">{p.voided_at ? <s>{formatNaira(p.amount_kobo)}</s> : formatNaira(p.amount_kobo)}</dd></div>
          <div><dt>Date received</dt><dd>{formatDate(p.paid_on)}</dd></div>
          <div><dt>How</dt><dd>{METHOD_LABEL[p.method] ?? p.method}</dd></div>
          {p.reference && <div><dt>Reference</dt><dd>{p.reference}</dd></div>}
          {p.note && <div><dt>Note</dt><dd>{p.note}</dd></div>}
          {d.remainingKobo !== null && !p.voided_at && <div><dt>Still owed on this charge</dt><dd>{formatNaira(d.remainingKobo)}</dd></div>}
          <div><dt>Received by</dt><dd>{profile?.full_name ?? ""}</dd></div>
        </dl>
      </article>

      {!p.voided_at && (
        <div className="card noprint">
          <strong>Send to {d.tenantName}</strong>
          <textarea readOnly rows={7} value={message} aria-label="Receipt message" />
          <div className="row">
            {wa ? <a className="bt dark" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a> : <span className="muted">Add a WhatsApp number on the <Link to={`/app/people/${d.tenantId}`}>tenant’s page</Link> to send this on WhatsApp.</span>}
            <button className="bt" type="button" onClick={() => void copy()}>Copy message</button>
            <button className="bt" type="button" onClick={downloadPdf}>Download PDF</button>
            {canShareFile && <button className="bt" type="button" onClick={() => void sharePdf()}>Share PDF</button>}
            <button className="bt" type="button" onClick={() => window.print()}>Print</button>
          </div>
        </div>
      )}

      {!p.voided_at && isOwner && (
        <div className="noprint">
          {!voiding ? (
            <button className="bt danger" type="button" onClick={() => setVoiding(true)}>Void this payment</button>
          ) : (
            <form className="card" onSubmit={(e) => void voidPayment(e)}>
              <strong>Void this payment</strong>
              <span className="muted">Payments are never deleted. A voided payment stays on record and no longer counts towards what the tenant has paid.</span>
              <label>Reason<input name="reason" maxLength={300} placeholder="For example: entered the wrong amount" required /></label>
              <div className="row">
                <button className="bt" type="button" onClick={() => setVoiding(false)}>Cancel</button>
                <button className="bt danger" type="submit">Void payment</button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
