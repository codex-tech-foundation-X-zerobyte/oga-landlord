import { useEffect, useRef, useState } from "react";
import { adminError, naira } from "./adminApi";
import { buildDetailPdf } from "./adminReceiptPdf";
import { supabase } from "./client";

export type ReceiptTarget = { kind: "plan"; reference: string } | { kind: "rent"; id: string };

interface PlanReceipt {
  kind: "plan"; reference: string; landlord_name: string; email: string; plan_code: string; plan_name: string; amount_kobo: number;
  /** how this payment was made up (migration 0026); an older answer has neither */
  change_kind?: "new" | "renew" | "upgrade"; credit_kobo?: number; months?: number;
  fee_kobo: number | null; transaction_id: string | null; channel: string | null; status: "success" | "failed" | "pending";
  created_at: string; paid_at: string | null; period_start: string | null; period_end: string | null;
  dispute: { status: string; resolution: string | null; category: string | null; due_at: string | null; resolved_at: string | null } | null;
}
interface RentReceipt {
  kind: "rent"; id: string; receipt_no: number | null; landlord_name: string; tenant_name: string; property: string; unit: string;
  charge_kind: string | null; charge_description: string | null; amount_kobo: number; method: string; reference: string | null;
  paid_on: string; recorded_at: string; status: "paid" | "voided"; voided_at: string | null; void_reason: string | null;
}
type Receipt = PlanReceipt | RentReceipt;

const NOT_RECORDED = "Not recorded";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : NOT_RECORDED);
const day = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-NG", { dateStyle: "medium" }) : NOT_RECORDED);
const words = (v: string | null) => (v ? v.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : NOT_RECORDED);
const STATUS: Record<string, string> = { success: "Paid", failed: "Failed", pending: "Pending", paid: "Paid", voided: "Voided" };

/** The label and value rows shown on screen and printed on the PDF. Fields the database never saved say "Not recorded". */
export function receiptRows(r: Receipt): { heading: string; reference: string; rows: [string, string][] } {
  if (r.kind === "plan") {
    const rows: [string, string][] = [
      ["Landlord", r.landlord_name || NOT_RECORDED], ["Email", r.email || NOT_RECORDED], ["Plan", r.plan_name],
      ["Status", STATUS[r.status] ?? r.status], ["Paystack fee", r.fee_kobo === null ? NOT_RECORDED : naira(r.fee_kobo)],
      ["Reference", r.reference], ["Paystack transaction id", r.transaction_id ?? NOT_RECORDED], ["Payment method", words(r.channel)],
      ["Date and time", when(r.paid_at ?? r.created_at)],
      ["Period covered", r.period_start && r.period_end ? `${day(r.period_start)} to ${day(r.period_end)}` : NOT_RECORDED],
    ];
    // right after the Plan row, so the amount is read as plan price, credit, then what was paid
    const made: [string, string][] = [];
    if (r.change_kind === "renew") made.push(["Payment type", "Renewal: a month added after the days left"]);
    if (r.change_kind === "upgrade") made.push(["Payment type", "Upgrade to this plan"]);
    if ((r.credit_kobo ?? 0) > 0) made.push(["Credit for unused days", `${naira(r.credit_kobo ?? 0)} off the plan price of ${naira(r.amount_kobo + (r.credit_kobo ?? 0))}`]);
    if (r.months === 12) made.unshift(["Period bought", "12 months, paid for as 11"]);
    rows.splice(3, 0, ...made);
    if (r.dispute) rows.push(["Dispute", `${words(r.dispute.status)}${r.dispute.resolution ? `, ${words(r.dispute.resolution)}` : ""}${r.dispute.due_at && !r.dispute.resolved_at ? `, reply by ${day(r.dispute.due_at)}` : ""}`]);
    return { heading: "PLAN PAYMENT RECEIPT", reference: r.reference, rows };
  }
  const rows: [string, string][] = [
    ["Landlord", r.landlord_name || NOT_RECORDED], ["Tenant", r.tenant_name || NOT_RECORDED], ["Property and unit", [r.property, r.unit].filter(Boolean).join(", ") || NOT_RECORDED],
    ["Charge", [words(r.charge_kind), r.charge_description].filter((x) => x && x !== NOT_RECORDED).join(": ") || "Not tied to a charge"],
    ["Method", words(r.method)], ["Reference", r.reference ?? NOT_RECORDED], ["Receipt number", r.receipt_no ? String(r.receipt_no) : NOT_RECORDED],
    ["Date paid", day(r.paid_on)], ["Recorded", when(r.recorded_at)], ["Status", STATUS[r.status] ?? r.status],
  ];
  if (r.status === "voided") rows.push(["Voided", `${when(r.voided_at)}${r.void_reason ? `: ${r.void_reason}` : ""}`]);
  return { heading: "RENT PAYMENT RECORD", reference: r.receipt_no ? `Receipt ${r.receipt_no}` : "Rent payment", rows };
}

function pdfFor(r: Receipt): Uint8Array<ArrayBuffer> {
  const { heading, reference, rows } = receiptRows(r);
  return buildDetailPdf({ heading, reference, amount: naira(r.amount_kobo), rows, issuedOn: new Date().toLocaleDateString("en-NG", { dateStyle: "medium" }) });
}

/** A read-only receipt for one payment, with Download and Open-to-print. */
export function ReceiptDialog({ target, onClose }: { target: ReceiptTarget; onClose: () => void }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const key = target.kind === "plan" ? `plan:${target.reference}` : `rent:${target.id}`;

  useEffect(() => {
    let live = true;
    setReceipt(null);
    setError("");
    const call = target.kind === "plan"
      ? supabase.rpc("admin_get_plan_receipt", { p_reference: target.reference })
      : supabase.rpc("admin_get_rent_receipt", { p_payment_id: target.id });
    void call.then(({ data, error: failure }) => {
      if (!live) return;
      if (failure) setError(failure.message.includes("not_found") ? "This payment could not be found." : adminError(failure));
      else setReceipt(data as Receipt);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [onClose]);

  const file = (open: boolean) => {
    if (!receipt) return;
    const url = URL.createObjectURL(new Blob([pdfFor(receipt)], { type: "application/pdf" }));
    if (open) window.open(url, "_blank", "noopener");
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = `${receipt.kind === "plan" ? receipt.reference : `rent-${receipt.receipt_no ?? receipt.id.slice(0, 8)}`}.pdf`;
      a.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const shown = receipt ? receiptRows(receipt) : null;

  return (
    <div className="ol-modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ol-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
        <header className="ol-modal-head">
          <div>
            <p className="ol-eyebrow">{target.kind === "plan" ? "Plan payment" : "Rent payment"}</p>
            <h2 id="receipt-title">{receipt ? naira(receipt.amount_kobo) : "Receipt"}</h2>
          </div>
          <button ref={closeRef} type="button" className="ol-btn secondary" onClick={onClose}>Close</button>
        </header>
        {error && <div className="ol-error" role="alert">{error}</div>}
        {!receipt && !error && <p className="ol-modal-wait" aria-busy="true">Loading…</p>}
        {shown && receipt && (
          <>
            <span className={`ol-pill ${receipt.status === "success" || receipt.status === "paid" ? "good" : receipt.status === "pending" ? "warn" : "bad"}`}>{STATUS[receipt.status]}</span>
            <dl className="ol-receipt">
              {shown.rows.map(([label, value]) => (<div key={label}><dt>{label}</dt><dd className={value === NOT_RECORDED ? "ol-faint" : ""}>{value}</dd></div>))}
            </dl>
            {receipt.kind === "rent" && <p className="ol-modal-note">Read-only. Rent is the landlord's money and is never part of Oga Landlord's plan revenue. Opening this was added to the admin log.</p>}
            <footer className="ol-modal-foot">
              <button type="button" className="ol-btn" onClick={() => file(false)}>Download PDF</button>
              <button type="button" className="ol-btn secondary" onClick={() => file(true)}>Open to print</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
