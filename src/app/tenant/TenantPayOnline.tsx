import { useState, type FormEvent } from "react";
import { formatNaira, koboToInput, nairaToKobo } from "../lib/format";
import { chargeLabel } from "../lib/money";
import { onlineAmountProblem, rentTotalKobo } from "../lib/payout";
import { startRentPayment } from "../lib/payoutApi";
import type { TenantCharge } from "./useTenancy";

/** "Pay online": shown only when the landlord has switched it on. The tenant is sent to Paystack's own page; the payment appears here once Paystack confirms it. The tenant pays Paystack's fee on top, so the landlord receives the full rent. */
export function TenantPayOnline({ charges, enabled }: { charges: TenantCharge[]; enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [chargeId, setChargeId] = useState("");
  const [amountText, setAmountText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const payable = charges.filter((c) => c.remaining_kobo > 0).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const chosen = payable.find((c) => c.charge_id === chargeId) ?? payable[0];
  if (!enabled || !chosen) return null;

  const amount = nairaToKobo(amountText ?? koboToInput(chosen.remaining_kobo));
  const total = amount !== null && amount > 0 ? rentTotalKobo(amount) : null;

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!chosen) return;
    const problem = onlineAmountProblem(amount, chosen.remaining_kobo);
    if (problem || amount === null) return setError(problem ?? "Enter the amount you want to pay.");
    setBusy(true); setError("");
    try { await startRentPayment(chosen.charge_id, amount); }       // on success the browser leaves for Paystack
    catch (err) { setError(err instanceof Error ? err.message : "That didn’t work. Please try again."); setBusy(false); }
  }

  return (
    <div className="payonline">
      {!open
        ? <div className="row"><button className="bt dark" type="button" onClick={() => setOpen(true)}>Pay online</button><span className="muted">Card or bank transfer, on Paystack’s secure page.</span></div>
        : (
          <form className="card" onSubmit={(e) => void pay(e)}>
            <strong>Pay online</strong>
            <span className="muted">You will be taken to Paystack to pay. Your landlord receives the full rent in their bank account the next working day, and your receipt appears here as soon as Paystack confirms.</span>
            {error && <p className="msg" role="alert">{error}</p>}
            <label>What are you paying for?
              <select value={chosen.charge_id} onChange={(e) => { setChargeId(e.target.value); setAmountText(null); }}>
                {payable.map((c) => <option key={c.charge_id} value={c.charge_id}>{chargeLabel(c.kind, c.description)} · {formatNaira(c.remaining_kobo)} owed</option>)}
              </select>
            </label>
            <label>Rent amount (₦)<input name="amount" inputMode="decimal" value={amountText ?? koboToInput(chosen.remaining_kobo)} onChange={(e) => setAmountText(e.target.value)} required /></label>
            {total !== null && amount !== null && (
              <span className="muted">Paystack’s fee of {formatNaira(total - amount)} is added on top, so you will pay {formatNaira(total)} in total and your landlord receives the full {formatNaira(amount)}.</span>
            )}
            <div className="row">
              <button className="bt dark" type="submit" disabled={busy}>{busy ? "Opening Paystack…" : "Continue to Paystack"}</button>
              <button className="bt" type="button" onClick={() => { setOpen(false); setError(""); }} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
    </div>
  );
}
