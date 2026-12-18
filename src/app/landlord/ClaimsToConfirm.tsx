import { useState } from "react";
import { formatDate, formatNaira, koboToInput, nairaToKobo } from "../lib/format";
import type { ClaimRow } from "../lib/claims";
import { decideClaim, proofUrl } from "../lib/claimsApi";

/** Transfers tenants say they made. Check each against your bank, then confirm (which records the payment and its receipt) or decline. */
export function ClaimsToConfirm({ claims, who, charge, onDone }: {
  claims: ClaimRow[]; who: (c: ClaimRow) => string; charge: (c: ClaimRow) => string; onDone: (paymentId: string | null) => void;
}) {
  const [deciding, setDeciding] = useState<{ id: string; mode: "confirm" | "decline" } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function view(c: ClaimRow) {
    setError("");
    const url = await proofUrl(c.proof_path);
    if (!url) return setError("The receipt could not be opened. Please try again.");
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function confirm(c: ClaimRow, form: FormData) {
    const amount = nairaToKobo(String(form.get("amount") ?? ""));
    if (amount === null || amount <= 0) return setError("Enter the amount you saw in your bank, as a number.");
    setBusy(true); setError("");
    try { onDone(await decideClaim(c.id, "confirm", { amountKobo: amount })); setDeciding(null); }
    catch (e) { setError(e instanceof Error ? e.message : "That didn’t work."); }
    finally { setBusy(false); }
  }
  async function decline(c: ClaimRow, form: FormData) {
    const reason = String(form.get("reason") ?? "").trim();
    if (reason.length < 3) return setError("Please tell the tenant why, in a few words.");
    setBusy(true); setError("");
    try { await decideClaim(c.id, "decline", { reason }); onDone(null); setDeciding(null); }
    catch (e) { setError(e instanceof Error ? e.message : "That didn’t work."); }
    finally { setBusy(false); }
  }

  if (claims.length === 0) return <div className="card empty"><p className="muted">No transfers are waiting for you to check.</p></div>;
  return (
    <div className="claimsbox">
      <p className="muted">Check each one against your bank statement before you confirm. Confirming records the payment and gives the tenant a receipt.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {claims.map((c) => (
        <div key={c.id} className="card">
          <div className="head"><strong>{who(c)}</strong><span className="pill">{formatNaira(c.amount_kobo)}</span></div>
          <span className="muted">{charge(c)} · paid {formatDate(c.paid_on)}{c.reference ? ` · ref ${c.reference}` : ""}</span>
          {c.note && <span className="muted">“{c.note}”</span>}
          <div className="row">
            <button className="bt mini" type="button" onClick={() => void view(c)}>View their receipt</button>
            {deciding?.id !== c.id && <>
              <button className="bt mini dark" type="button" onClick={() => { setDeciding({ id: c.id, mode: "confirm" }); setError(""); }}>Confirm payment</button>
              <button className="bt mini" type="button" onClick={() => { setDeciding({ id: c.id, mode: "decline" }); setError(""); }}>Decline</button>
            </>}
          </div>
          {deciding?.id === c.id && deciding.mode === "confirm" && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); void confirm(c, new FormData(e.currentTarget)); }}>
              <label>Amount that reached your bank (₦)<input name="amount" inputMode="decimal" defaultValue={koboToInput(c.amount_kobo)} required /></label>
              <button className="bt mini dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Record payment"}</button>
              <button className="bt mini" type="button" onClick={() => setDeciding(null)} disabled={busy}>Cancel</button>
            </form>
          )}
          {deciding?.id === c.id && deciding.mode === "decline" && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); void decline(c, new FormData(e.currentTarget)); }}>
              <label>Reason the tenant will see<input name="reason" maxLength={300} placeholder="For example: I can’t see this transfer" required /></label>
              <button className="bt mini dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Decline"}</button>
              <button className="bt mini" type="button" onClick={() => setDeciding(null)} disabled={busy}>Cancel</button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}
