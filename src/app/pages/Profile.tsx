import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAuth } from "../AuthProvider";
import { friendlyError } from "../lib/errors";
import { normalizePhone } from "../../lib/validation";
import { supabase } from "../supabase";

export function Profile() {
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
      <h1>Your account</h1>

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

      {profile.role !== "tenant" && (
        <div className="linkgrid">
          {profile.role === "landlord" ? (
            <Link className="card pcard" to="/app/agents">
              <span className="top2"><span className="sic blue"><Icon name="users" size={22} /></span><span className="grow"><strong>Agents</strong><span>Invite and manage the people who help you</span></span></span>
            </Link>
          ) : (
            <Link className="card pcard" to="/app/connections">
              <span className="top2"><span className="sic blue"><Icon name="users" size={22} /></span><span className="grow"><strong>Landlords</strong><span>Invitations and the landlords you work with</span></span></span>
            </Link>
          )}
          {profile.role === "landlord" && (
            <Link className="card pcard" to="/app/billing">
              <span className="top2"><span className="sic green"><Icon name="wallet" size={22} /></span><span className="grow"><strong>Plan and billing</strong><span>Your plan, usage and payments</span></span></span>
            </Link>
          )}
          <Link className="card pcard" to="/app/requests">
            <span className="top2"><span className="sic gold"><Icon name="alert" size={22} /></span><span className="grow"><strong>Repair requests</strong><span>Problems your tenants have reported</span></span></span>
          </Link>
          <Link className="card pcard" to="/app/available">
            <span className="top2"><span className="sic green"><Icon name="door" size={22} /></span><span className="grow"><strong>Available units</strong><span>{profile.role === "landlord" ? "List empty units for agents" : "See units landlords have listed"}</span></span></span>
          </Link>
        </div>
      )}

      <form className="card" onSubmit={save}>
        <label>Full name<input name="name" defaultValue={profile.full_name} maxLength={120} required /></label>
        <label>WhatsApp number<input name="phone" type="tel" inputMode="tel" defaultValue={profile.phone ?? ""} placeholder="0803 000 0000" /></label>
        <button className="bt dark" type="submit" disabled={busy}>Save changes</button>
        <p className="msg" role="status">{msg}</p>
      </form>

      <button className="bt" type="button" onClick={() => void signOut()}>Sign out</button>
    </section>
  );
}
