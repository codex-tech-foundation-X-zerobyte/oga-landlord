import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";

// Landlord payout accounts. Paystack holds a landlord's FIRST payout until the Paystack account owner verifies their subaccount on the
// Paystack dashboard (Settings → Subaccounts, or Subaccounts in the left menu). Do that there first, then press "Mark verified" here.
interface Row { out_owner_id: string; out_landlord_name: string; out_email: string | null; out_bank_name: string; out_last4: string; out_account_name: string; out_subaccount_code: string; out_status: "waiting" | "verified"; out_accept_online: boolean; out_updated_at: string }

export function AdminPayoutAccounts() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("admin_list_payout_accounts");
    if (e) return setError("The payout accounts could not be loaded.");
    setError(""); setRows((data ?? []) as Row[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function verify(r: Row) {
    setBusy(r.out_owner_id); setError("");
    const { error: e } = await supabase.rpc("admin_verify_payout_account", { p_owner: r.out_owner_id });
    setBusy("");
    if (e) return setError("That didn’t work. Please try again.");
    await load();
  }

  const waiting = (rows ?? []).filter((r) => r.out_status === "waiting");
  return (
    <div className="ol-hc-payouts">
      <h4 className="ol-hc-sub">Landlord payout accounts</h4>
      <p className="ol-field-help">Paystack holds a landlord’s first payout until you verify their subaccount on the Paystack dashboard. Verify it there first (use the subaccount code), then press Mark verified.</p>
      {error && <div className="ol-error" role="alert">{error}</div>}
      {rows && rows.length === 0 && <p className="ol-field-help">No landlord has added a payout account yet.</p>}
      {rows && rows.length > 0 && <p className="ol-field-help" aria-live="polite"><b>{waiting.length}</b> waiting for verification · {rows.length - waiting.length} verified</p>}
      {(rows ?? []).map((r) => (
        <div key={r.out_owner_id} className="ol-hc-payout">
          <div><b>{r.out_landlord_name}</b>{r.out_email ? ` · ${r.out_email}` : ""}</div>
          <div className="ol-field-help">{r.out_bank_name} ····{r.out_last4} · {r.out_account_name} · <code>{r.out_subaccount_code}</code> · online payment {r.out_accept_online ? "on" : "off"}</div>
          {r.out_status === "waiting"
            ? <button className="ol-btn" type="button" disabled={busy === r.out_owner_id} onClick={() => void verify(r)}>{busy === r.out_owner_id ? "Saving…" : "Mark verified"}</button>
            : <span className="ol-field-help">Verified</span>}
        </div>
      ))}
    </div>
  );
}
