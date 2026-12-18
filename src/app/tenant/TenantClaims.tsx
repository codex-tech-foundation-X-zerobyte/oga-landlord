import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { formatDate, formatNaira, koboToInput, nairaToKobo } from "../lib/format";
import { checkProofFile, claimIsOpen, claimStatusText, type ClaimRow } from "../lib/claims";
import { loadMyClaims, submitClaim, withdrawClaim } from "../lib/claimsApi";
import { chargeLabel, todayIso } from "../lib/money";
import { parseIso } from "../lib/schedule";
import type { TenantCharge } from "./useTenancy";

/** "I paid by transfer": the tenant says so and uploads the receipt. Nothing is recorded as paid until the landlord checks and confirms. */
export function TenantClaims({ charges, onChanged }: { charges: TenantCharge[]; onChanged: () => void }) {
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<"" | "preparing" | "sending" | "finishing">("");
  const [chargeId, setChargeId] = useState("");
  const today = todayIso();

  const load = useCallback(async () => {
    try { setClaims(await loadMyClaims()); } catch { /* the list is a convenience; the form still works */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const withOpenClaim = new Set(claims.filter(claimIsOpen).map((c) => c.charge_id));
  const payable = charges.filter((c) => c.remaining_kobo > 0 && !withOpenClaim.has(c.charge_id)).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const chosen = payable.find((c) => c.charge_id === chargeId) ?? payable[0];
  const labelOf = (id: string) => { const c = charges.find((x) => x.charge_id === id); return c ? chargeLabel(c.kind, c.description) : "a charge"; };

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!chosen) return setError("There is nothing left to pay on any charge.");
    const amount = nairaToKobo(String(f.get("amount") ?? ""));
    if (amount === null || amount <= 0) return setError("Enter the amount you paid as a number, for example 50000.");
    if (amount > chosen.remaining_kobo) return setError(`That is more than the ${formatNaira(chosen.remaining_kobo)} still owed on this charge.`);
    const paidOn = String(f.get("paid_on") ?? "");
    if (!parseIso(paidOn) || paidOn > today) return setError("Choose the date you paid. It can’t be in the future.");
    const file = (f.get("proof") as File | null);
    if (!file || file.size === 0) return setError("Please add a photo or PDF of your payment receipt.");
    const ok = checkProofFile(file);
    if (!ok.ok) return setError(ok.reason);
    setError(""); setNote("");
    try {
      await submitClaim({ chargeId: chosen.charge_id, amountKobo: amount, paidOn, reference: String(f.get("reference") ?? "").trim(), note: String(f.get("note") ?? "").trim() }, file, setStage);
      setOpen(false); setNote("Sent. Your landlord will check it against their bank and your receipt will appear here.");
      await load(); onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn’t work. Please try again.");
    } finally { setStage(""); }
  }

  async function takeBack(id: string) {
    setError("");
    try { await withdrawClaim(id); await load(); } catch (err) { setError(err instanceof Error ? err.message : "That didn’t work."); }
  }

  const recent = claims.slice(0, 5);
  return (
    <div className="claims">
      {note && <p className="msg ok" role="status">{note}</p>}
      {!open && payable.length > 0 && <div className="row"><button className="bt dark" type="button" onClick={() => { setOpen(true); setNote(""); }}>I have paid by transfer</button></div>}
      {open && chosen && (
        <form className="card" onSubmit={(e) => void send(e)}>
          <strong>Tell your landlord you have paid</strong>
          <span className="muted">Add your receipt so your landlord can check it. Your balance changes when they confirm.</span>
          {error && <p className="msg" role="alert">{error}</p>}
          <label>What did you pay for?
            <select value={chosen.charge_id} onChange={(e) => setChargeId(e.target.value)}>
              {payable.map((c) => <option key={c.charge_id} value={c.charge_id}>{chargeLabel(c.kind, c.description)} · {formatNaira(c.remaining_kobo)} owed</option>)}
            </select>
          </label>
          <div className="twocol">
            <label>Amount you paid (₦)<input key={chosen.charge_id} name="amount" inputMode="decimal" defaultValue={koboToInput(chosen.remaining_kobo)} required /></label>
            <label>Date you paid<input name="paid_on" type="date" defaultValue={today} max={today} required /></label>
          </div>
          <label>Your receipt (photo or PDF)<input name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required /></label>
          <label>Transfer reference (optional)<input name="reference" maxLength={100} /></label>
          <label>Anything to tell your landlord (optional)<input name="note" maxLength={300} /></label>
          <div className="row">
            <button className="bt dark" type="submit" disabled={stage !== ""}>{stage === "preparing" ? "Preparing…" : stage === "sending" ? "Sending your receipt…" : stage === "finishing" ? "Almost done…" : "Send"}</button>
            <button className="bt" type="button" onClick={() => { setOpen(false); setError(""); }} disabled={stage !== ""}>Cancel</button>
          </div>
        </form>
      )}
      {!open && error && <p className="msg" role="alert">{error}</p>}
      {recent.length > 0 && (
        <div className="claimlist">
          <strong>Your payment notices</strong>
          {recent.map((c) => {
            const st = claimStatusText(c);
            return (
              <div key={c.id} className="rowcard plain">
                <span className="who2"><strong>{formatNaira(c.amount_kobo)} · {labelOf(c.charge_id)}</strong><span>Paid {formatDate(c.paid_on)}. {st.text}</span></span>
                {c.status === "pending" && <button className="bt mini" type="button" onClick={() => void takeBack(c.id)}>Take back</button>}
                {c.status === "confirmed" && c.payment_id && <Link className="bt mini" to={`/app/receipts/${c.payment_id}`}>Receipt</Link>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
