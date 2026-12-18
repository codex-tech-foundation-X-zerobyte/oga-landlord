import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";
import { adminError } from "./adminApi";

// Launch settings: the free-beta switch and the line the "contact the admin" plan shows. The database decides who may change them.
interface Launch { beta_mode: boolean; admin_contact: string; landlords_on_beta: number }

export function AdminLaunchSettings() {
  const [s, setS] = useState<Launch | null>(null);
  const [contact, setContact] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("admin_get_launch_settings");
    if (e) return setError(adminError(e));
    const v = data as Launch;
    setS(v); setContact(v.admin_contact); setError("");
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function setBeta(on: boolean) {
    if (!s) return;
    const n = s.landlords_on_beta;
    const sure = on
      ? "Switch the free beta ON? Everyone on the Beta plan can add and change things again."
      : `Switch the free beta OFF? ${n} landlord${n === 1 ? " is" : "s are"} on the Beta plan right now. They will still see everything, but cannot add or change anything until they subscribe, and anyone who signs up from now on starts the same way. You can switch it back on at any time.`;
    if (!window.confirm(sure)) return;
    setBusy(true); setError(""); setNote("");
    const { error: e } = await supabase.rpc("admin_set_beta_mode", { p_on: on });
    setBusy(false);
    if (e) return setError(adminError(e));
    setNote(on ? "The free beta is on." : "The free beta is off.");
    await load();
  }
  async function saveContact() {
    setBusy(true); setError(""); setNote("");
    const { error: e } = await supabase.rpc("admin_set_admin_contact", { p_text: contact });
    setBusy(false);
    if (e) return setError(adminError(e));
    setNote("Saved."); await load();
  }

  return (
    <div className="adm-launch">
      <h3>Launch settings</h3>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && <p className="msg ok" role="status">{note}</p>}
      {s && (
        <>
          <p className="adm-note">
            <b>Free beta: {s.beta_mode ? "ON" : "OFF"}.</b> {s.beta_mode
              ? "New landlords start on the free Beta plan and it works fully."
              : "The Beta plan counts as ended: landlords on it can see everything but cannot add or change anything until they subscribe."}
            {" "}{s.landlords_on_beta} landlord{s.landlords_on_beta === 1 ? " is" : "s are"} on the Beta plan.
          </p>
          <div className="row"><button className="ol-btn" type="button" disabled={busy} onClick={() => void setBeta(!s.beta_mode)}>{s.beta_mode ? "Switch the free beta off" : "Switch the free beta on"}</button></div>
          <label className="adm-field">How landlords reach you for a “contact the admin” plan
            <input value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} placeholder="For example: WhatsApp 0803 000 0000" />
          </label>
          <div className="row"><button className="ol-btn secondary" type="button" disabled={busy || contact.trim() === s.admin_contact} onClick={() => void saveContact()}>Save contact line</button></div>
        </>
      )}
    </div>
  );
}
