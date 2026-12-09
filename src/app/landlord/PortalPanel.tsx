import { useCallback, useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { friendlyError } from "../lib/errors";
import { formatDate, whatsappLink } from "../lib/format";
import { groupCode, inviteMessage, joinLink } from "../lib/tenantPortal";
import { useAccess } from "../Access";
import { supabase } from "../supabase";

export interface PortalTenant { id: string; owner_id: string; full_name: string; phone: string | null; user_id: string | null; portal_access: boolean }
interface InviteRow { expires_at: string; used_at: string | null; created_at: string }

/** Lets a landlord (or an agent who manages tenants) invite a tenant to the portal, and lets the landlord switch it on or off. */
export function PortalPanel({ tenant, canInvite, onChanged }: { tenant: PortalTenant; canInvite: boolean; onChanged: () => Promise<void> }) {
  const { sender, isAgent } = useAccess();
  const [latest, setLatest] = useState<InviteRow | null>(null);
  const [fresh, setFresh] = useState<{ code: string; expiresOn: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const loadInvite = useCallback(async () => {
    if (isAgent) return; // only the landlord can read invite history; agents just create invites
    const { data } = await supabase.from("tenant_invites").select("expires_at, used_at, created_at").eq("tenant_id", tenant.id).order("created_at", { ascending: false }).limit(1);
    setLatest(((data ?? []) as InviteRow[])[0] ?? null);
  }, [tenant.id, isAgent]);

  useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  async function createInvite() {
    setBusy(true);
    setError("");
    setNote("");
    const { data, error: err } = await supabase.rpc("create_tenant_invite", { p_tenant: tenant.id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    const code = String(data ?? "");
    setFresh({ code, expiresOn: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });
    await loadInvite();
  }

  async function setAccess(on: boolean) {
    if (!on && !window.confirm(`Switch off portal access for ${tenant.full_name}? They will see nothing until you switch it back on.`)) return;
    setBusy(true);
    setError("");
    const { error: err } = await supabase.rpc("set_tenant_portal_access", { p_tenant: tenant.id, p_on: on });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setNote(on ? "Portal access is on." : "Portal access is off.");
    await onChanged();
  }

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(done);
    } catch {
      setNote("We couldn’t copy automatically. Select the text and copy it.");
    }
  }

  const joined = tenant.user_id !== null;
  const pending = latest && !latest.used_at && new Date(latest.expires_at) > new Date();
  const link = fresh ? joinLink(window.location.origin, fresh.code) : "";
  const message = fresh ? inviteMessage({ senderName: sender(tenant.owner_id), tenantName: tenant.full_name, code: fresh.code, link, expiresOn: fresh.expiresOn }) : "";
  const wa = whatsappLink(tenant.phone);

  return (
    <div className="card portal">
      <div className="head">
        <div className="chead">
          <span className={`sic ${joined && tenant.portal_access ? "green" : "gold"}`}><Icon name="shield" size={20} /></span>
          <div>
            <strong>Tenant portal</strong>
            <p className="muted">
              {joined ? (tenant.portal_access ? "Joined. They can see their rent, receipts and your contact details." : "Joined, but access is switched off.")
                : pending ? `Invite sent. It works until ${formatDate(latest.expires_at.slice(0, 10))}.`
                : "Not joined yet. Invite them so they can see their own rent and receipts."}
            </p>
          </div>
        </div>
        <div className="row">
          {!joined && canInvite && <button className="bt mini dark" type="button" disabled={busy} onClick={() => void createInvite()}>{pending || fresh ? "Create a new invite" : "Invite to portal"}</button>}
          {joined && !isAgent && <button className="bt mini" type="button" disabled={busy} onClick={() => void setAccess(!tenant.portal_access)}>{tenant.portal_access ? "Switch off" : "Switch on"}</button>}
        </div>
      </div>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}

      {fresh && !joined && (
        <div className="invitebox">
          <p className="muted">Send this to {tenant.full_name}. For safety the code is shown only now; if you lose it, create a new invite (the old one stops working).</p>
          <div><span className="muted">Invite code</span><strong className="cid">{groupCode(fresh.code)}</strong></div>
          <textarea readOnly rows={6} value={message} aria-label="Invite message" />
          <div className="row">
            {wa ? <a className="bt dark" href={`${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a> : <span className="muted">Add a WhatsApp number to send this on WhatsApp.</span>}
            <button className="bt" type="button" onClick={() => void copy(message, "Message copied.")}>Copy message</button>
            <button className="bt" type="button" onClick={() => void copy(link, "Link copied.")}>Copy link</button>
          </div>
        </div>
      )}
    </div>
  );
}
