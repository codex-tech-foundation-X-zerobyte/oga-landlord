import { PayoutAccountCard } from "../landlord/PayoutAccountCard";
import { Link } from "react-router-dom";
import { SetupChecklist } from "../SetupChecklist";
import { useState, type FormEvent } from "react";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { normalizePhone } from "../../lib/validation";
import { supabase } from "../supabase";

export function Settings() {
  const { profile, refresh, signOut } = useAuth();
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!profile) return null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!profile) return;
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim().replace(/\s+/g, " ");
    const rawPhone = String(f.get("phone") ?? "").trim();
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (name.length < 2 || name.length > 120) return setMsg("Please enter your full name.");
    if (rawPhone && !phone) return setMsg("Enter a valid Nigerian WhatsApp number.");
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ full_name: name, phone }).eq("user_id", profile.user_id);
    setBusy(false);
    if (error) return setMsg(friendlyError(error));
    await refresh();
    setMsg("Saved.");
  }

  async function copy() {
    if (!profile?.connect_id) return;
    try {
      await navigator.clipboard.writeText(profile.connect_id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setMsg("Couldn’t copy automatically. Select the ID and copy it.");
    }
  }

  async function regenerate() {
    if (!window.confirm("Get a new ID? Your old ID stops working and pending requests sent to it are cancelled. Existing connections stay.")) return;
    const { error } = await supabase.rpc("regenerate_connect_id");
    if (error) return setMsg(friendlyError(error));
    await refresh();
    setMsg("Your new ID is ready.");
  }

  return (
    <section className="page narrow">
      <header className="pghead"><h1>Settings</h1><p className="muted">Your details, your Connect ID and your session.</p></header>
      {profile.role === "landlord" && <SetupChecklist />}

      {profile.connect_id && (
        <div className="card idcard">
          <span className="muted">Your Connect ID</span>
          <strong className="cid">{profile.connect_id}</strong>
          <p className="muted">
            Share this with {profile.role === "landlord" ? "agents you work with" : "landlords you work for"}. It only lets them send a
            request. Nothing is shared until you approve.
          </p>
          <div className="row">
            <button className="bt mini" type="button" onClick={() => void copy()}>{copied ? "Copied" : "Copy ID"}</button>
            <button className="bt mini" type="button" onClick={() => void regenerate()}>Get a new ID</button>
          </div>
        </div>
      )}


      <form className="card setcard" onSubmit={save}>
        <h2>Your details</h2>
        <label>Full name<input name="name" defaultValue={profile.full_name} maxLength={120} required /></label>
        <label>WhatsApp number<input name="phone" type="tel" inputMode="tel" defaultValue={profile.phone ?? ""} placeholder="0803 000 0000" /></label>
        <button className="bt dark" type="submit" disabled={busy}>Save changes</button>
        <p className="msg" role="status">{msg}</p>
      </form>

      {profile.role === "landlord" && <PayoutAccountCard />}

      <div className="card setcard">
        <h2>Session</h2>
        <p className="muted">Signed in as {profile.full_name}. Sign out on a shared phone or computer.</p>
        <div className="row"><button className="bt" type="button" onClick={() => void signOut()}>Sign out</button></div>
      </div>
          <div className="card setcard">
        <h2>About and legal</h2>
        <div className="legallinks">
          <Link to="/privacy">Privacy policy</Link><Link to="/terms">Terms and conditions</Link><Link to="/cookies">Cookies</Link><Link to="/copyright">Copyright</Link>
        </div>
      </div>
    </section>
  );
}
