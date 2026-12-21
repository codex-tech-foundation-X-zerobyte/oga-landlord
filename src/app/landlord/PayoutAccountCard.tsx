import { useCallback, useEffect, useState, type FormEvent } from "react";
import { isAccountNumber, maskedAccount, payoutStatus, type PayoutAccount } from "../lib/payout";
import { loadBanks, loadMyPayoutAccount, resolveAccount, saveAccount, setAcceptOnline, type Bank } from "../lib/payoutApi";

/** Where rent is paid out. Rent goes straight from the tenant to this bank account through Paystack; Oga Landlord keeps no share. */
export function PayoutAccountCard() {
  const [account, setAccount] = useState<PayoutAccount | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [bank, setBank] = useState("");
  const [number, setNumber] = useState("");
  const [found, setFound] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setAccount(await loadMyPayoutAccount()); } catch (e) { setAccount(null); setError(e instanceof Error ? e.message : "Could not load your payout account."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function openForm() {
    setEditing(true); setError(""); setNote(""); setFound(""); setPassword("");
    if (!banks) {
      try { setBanks(await loadBanks()); } catch (e) { setError(e instanceof Error ? e.message : "The list of banks could not be loaded."); }
    }
  }
  const touch = (b: string, n: string) => { setBank(b); setNumber(n); setFound(""); setError(""); };

  async function check() {
    if (!bank) return setError("Choose your bank.");
    if (!isAccountNumber(number)) return setError("Your account number is 10 digits.");
    setBusy(true); setError("");
    try { setFound(await resolveAccount(bank, number.trim())); } catch (e) { setError(e instanceof Error ? e.message : "That didn’t work."); } finally { setBusy(false); }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!found) return setError("Check the account name first.");
    if (!password) return setError("Enter your password to save the account.");
    setBusy(true); setError("");
    try { await saveAccount(bank, number.trim(), password); setEditing(false); setNumber(""); setFound(""); setPassword(""); setNote("Saved. We will verify your account with Paystack."); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "That didn’t work."); } finally { setBusy(false); }
  }
  async function toggle(on: boolean) {
    setBusy(true); setError(""); setNote("");
    try { await setAcceptOnline(on); await load(); setNote(on ? "Tenants can now pay rent online." : "Online payment is off. Tenants will see your bank details instead."); }
    catch (err) { setError(err instanceof Error ? err.message : "That didn’t work."); } finally { setBusy(false); }
  }

  if (account === undefined) return <div className="card setcard"><h2>Online rent payments</h2><p className="muted">Loading…</p></div>;
  const st = payoutStatus(account);
  return (
    <div className="card setcard">
      <h2>Online rent payments</h2>
      <p className="muted">Tenants can pay rent online by card or bank transfer through Paystack. The money goes straight to your bank account. Oga Landlord takes nothing from it.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && <p className="msg ok" role="status">{note}</p>}
      <p><strong>{st.headline}</strong>{account ? ` · ${maskedAccount(account)} · ${account.account_name}` : ""}</p>
      <p className="muted">{st.detail}</p>
      {account?.status === "verified" && !editing && (
        <label className="check"><input type="checkbox" checked={account.accept_online} disabled={busy} onChange={(e) => void toggle(e.target.checked)} /> Let tenants pay rent online</label>
      )}
      {!editing && <div className="row"><button className="bt" type="button" onClick={() => void openForm()}>{account ? "Change account" : "Add payout account"}</button></div>}
      {editing && (
        <form className="stack" onSubmit={(e) => void save(e)}>
          <label>Bank
            <select value={bank} onChange={(e) => touch(e.target.value, number)} disabled={!banks}>
              <option value="">{banks ? "Choose your bank" : "Loading banks…"}</option>
              {(banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
          <label>Account number<input inputMode="numeric" maxLength={10} value={number} onChange={(e) => touch(bank, e.target.value.replace(/\D/g, ""))} placeholder="10 digits" /></label>
          {found
            ? <p className="msg ok" role="status">Account name: <strong>{found}</strong>. If this is not you, don’t save.</p>
            : <div className="row"><button className="bt" type="button" disabled={busy || !bank || !isAccountNumber(number)} onClick={() => void check()}>{busy ? "Checking…" : "Check account name"}</button></div>}
          {found && <label>Your password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          <div className="row">
            <button className="bt dark" type="submit" disabled={busy || !found}>{busy ? "Saving…" : "Save account"}</button>
            <button className="bt" type="button" onClick={() => { setEditing(false); setError(""); }} disabled={busy}>Cancel</button>
          </div>
          <p className="muted">A new or changed account waits for verification, and online payment stays off until you switch it on again.</p>
        </form>
      )}
    </div>
  );
}
