import { useState, type FormEvent } from "react";
import { friendlyError } from "../lib/errors";
import { formatNaira, koboToInput, nairaToKobo } from "../lib/format";
import { METHOD_LABEL, todayIso, type PayMethod } from "../lib/money";
import { parseIso } from "../lib/schedule";
import { supabase } from "../supabase";

export interface PayTarget {
  chargeId: string; leaseId: string; propertyId: string; ownerId: string;
  remainingKobo: number; label: string;
}

/** Records one payment against one charge. Calls onSaved with the new payment's id. */
export function PaymentForm({ target, onSaved, onCancel }: { target: PayTarget; onSaved: (paymentId: string) => void; onCancel: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const today = todayIso();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const amount = nairaToKobo(String(f.get("amount") ?? ""));
    if (amount === null || amount <= 0) return setError("Enter the amount as a number, for example 200000.");
    if (amount > target.remainingKobo) return setError(`That is more than what is still owed (${formatNaira(target.remainingKobo)}).`);
    const paidOn = String(f.get("paid_on") ?? "");
    if (!parseIso(paidOn)) return setError("Please choose the date the money was received.");
    if (paidOn > today) return setError("The payment date can’t be in the future.");
    const method = String(f.get("method")) as PayMethod;
    if (!(method in METHOD_LABEL)) return setError("Please choose how it was paid.");
    const reference = String(f.get("reference") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();
    if (reference.length > 100) return setError("The reference is too long (100 characters at most).");
    if (note.length > 300) return setError("The note is too long (300 characters at most).");

    setBusy(true);
    setError("");
    const { data, error: err } = await supabase.from("payments").insert({
      owner_id: target.ownerId, property_id: target.propertyId, lease_id: target.leaseId, charge_id: target.chargeId,
      amount_kobo: amount, paid_on: paidOn, method, reference: reference || null, note: note || null,
    }).select("id").single();
    setBusy(false);
    if (err || !data) return setError(friendlyError(err));
    onSaved((data as { id: string }).id);
  }

  return (
    <form className="card" onSubmit={(e) => void submit(e)}>
      <strong>Record a payment for {target.label}</strong>
      <span className="muted">Still owed: {formatNaira(target.remainingKobo)}</span>
      {error && <p className="msg" role="alert">{error}</p>}
      <div className="twocol">
        <label>Amount received (₦)<input name="amount" defaultValue={koboToInput(target.remainingKobo)} inputMode="decimal" required /></label>
        <label>Date received<input name="paid_on" type="date" defaultValue={today} max={today} required /></label>
      </div>
      <label>How was it paid?
        <select name="method" defaultValue="transfer">
          {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
        </select>
      </label>
      <label>Reference (optional)<input name="reference" maxLength={100} placeholder="Transfer reference or teller number" /></label>
      <label>Note (optional)<input name="note" maxLength={300} /></label>
      <div className="row">
        <button className="bt" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="bt dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Save payment"}</button>
      </div>
    </form>
  );
}
