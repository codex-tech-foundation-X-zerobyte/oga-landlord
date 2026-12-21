import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";

// Rent that Paystack says was paid but the app did not record (wrong amount, currency or destination). Check it on the Paystack
// dashboard, sort it out with the landlord and tenant, then close it here with a short note. Closing records no payment.
interface Row { out_reference: string; out_landlord_name: string | null; out_amount_kobo: number; out_problem: string | null; out_created_at: string }

export function AdminRentReviews() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("admin_list_rent_reviews");
    if (e) return setError("The unrecorded rent payments could not be loaded.");
    setError(""); setRows((data ?? []) as Row[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function close(r: Row) {
    const note = (notes[r.out_reference] ?? "").trim();
    if (note.length < 3) return setError("Write a short note saying what you did.");
    setBusy(r.out_reference); setError("");
    const { error: e } = await supabase.rpc("admin_close_rent_review", { p_reference: r.out_reference, p_resolution: note });
    setBusy("");
    if (e) return setError("That didn’t work. Please try again.");
    await load();
  }

  return (
    <div className="ol-hc-payouts">
      <h4 className="ol-hc-sub">Rent paid but not recorded</h4>
      {error && <div className="ol-error" role="alert">{error}</div>}
      {rows && rows.length === 0 && <p className="ol-field-help">Nothing to look at.</p>}
      {(rows ?? []).map((r) => (
        <div key={r.out_reference} className="ol-hc-payout">
          <div><b>{r.out_landlord_name ?? "Unknown landlord"}</b> · ₦{(r.out_amount_kobo / 100).toLocaleString("en-NG")}</div>
          <div className="ol-field-help">{(r.out_problem ?? "").replace(/_/g, " ")} · {new Date(r.out_created_at).toLocaleString("en-NG")} · <code>{r.out_reference}</code></div>
          <label className="ol-field-help">What you did <input maxLength={300} value={notes[r.out_reference] ?? ""} onChange={(e) => setNotes({ ...notes, [r.out_reference]: e.target.value })} /></label>
          <button className="ol-btn" type="button" disabled={busy === r.out_reference} onClick={() => void close(r)}>Mark as dealt with</button>
        </div>
      ))}
    </div>
  );
}
