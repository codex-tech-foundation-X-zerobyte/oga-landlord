import { useState, type FormEvent } from "react";
import { friendlyError } from "../lib/errors";
import { nairaToKobo } from "../lib/format";
import { MANUAL_METHODS, METHOD_LABEL, todayIso, type PayMethod } from "../lib/money";
import { parseIso } from "../lib/schedule";
import { supabase } from "../supabase";

export interface LeaseChoice { leaseId: string; propertyId: string; ownerId: string; label: string }

/** A payment that belongs to no charge: a caution top-up, an advance, a part payment of something not on the schedule.
 *  Say what it is for (required): it is printed on the receipt, because nothing else on the receipt would explain it. */
export function OtherPaymentForm({ choices, onSaved, onCancel }: { choices: LeaseChoice[]; onSaved: (paymentId: string) => void; onCancel: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const today = todayIso();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const choice = choices.find((c) => c.leaseId === String(f.get("lease") ?? ""));
    if (!choice) return setError("Please choose who paid.");
    const amount = nairaToKobo(String(f.get("amount") ?? ""));
    if (amount === null || amount <= 0) return setError("Enter the amount as a number, for example 50000.");
    const paidOn = String(f.get("paid_on") ?? "");
    if (!parseIso(paidOn)) return setError("Please choose the date the money was received.");
    if (paidOn > today) return setError("The payment date can’t be in the future.");
    const method = String(f.get("method")) as PayMethod;
    if (!MANUAL_METHODS.includes(method)) return setError("Please choose how it was paid.");
    const why = String(f.get("why") ?? "").trim();
    if (why.length < 3) return setError("Say what the payment is for, for example “caution fee top-up”. It is printed on the receipt.");
    if (why.length > 300) return setError("That is too long (300 characters at most).");
    const reference = String(f.get("reference") ?? "").trim();
    if (reference.length > 100) return setError("The reference is too long (100 characters at most).");

    setBusy(true);
    setError("");
    const { data, error: err } = await supabase.from("payments").insert({
      owner_id: choice.ownerId, property_id: choice.propertyId, lease_id: choice.leaseId, charge_id: null,
      amount_kobo: amount, paid_on: paidOn, method, reference: reference || null, note: why,
    }).select("id").single();
    setBusy(false);
    if (err || !data) return setError(friendlyError(err));
    onSaved((data as { id: string }).id);
  }

  return (
    <form className="card" onSubmit={(e) => void submit(e)}>
      <strong>Record a payment that is not a charge</strong>
      <span className="muted">For money that is not on the tenant’s schedule. For rent or another charge, use Record payment on that charge instead, so the balance stays right.</span>
      {error && <p className="msg" role="alert">{error}</p>}
      <label>Who paid?
        <select name="lease" defaultValue={choices.length === 1 ? choices[0]?.leaseId : ""} required>
          {choices.length !== 1 && <option value="">Choose a tenant</option>}
          {choices.map((c) => <option key={c.leaseId} value={c.leaseId}>{c.label}</option>)}
        </select>
      </label>
      <label>What is it for?<input name="why" maxLength={300} placeholder="For example: caution fee top-up" required /></label>
      <div className="twocol">
        <label>Amount received (₦)<input name="amount" inputMode="decimal" required /></label>
        <label>Date received<input name="paid_on" type="date" defaultValue={today} max={today} required /></label>
      </div>
      <label>How was it paid?
        <select name="method" defaultValue="transfer">
          {MANUAL_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
        </select>
      </label>
      <label>Reference (optional)<input name="reference" maxLength={100} placeholder="Transfer reference or teller number" /></label>
      <div className="row">
        <button className="bt dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Save payment"}</button>
        <button className="bt" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
