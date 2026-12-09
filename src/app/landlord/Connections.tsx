import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { REQUEST_STATUS_LABEL, expiryText, normalizeConnectId, permissionList, type Permissions } from "../lib/connect";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { supabase } from "../supabase";
import { Avatar } from "../ui";
import { BlockedList } from "./Blocked";

interface RequestRow extends Permissions {
  id: string; direction: "incoming" | "outgoing"; status: string; other_name: string; other_connect_id: string;
  property_id: string | null; property_name: string | null; message: string | null; created_at: string; expires_at: string;
}
interface ConnectionRow extends Permissions {
  id: string; my_role: string; status: "active" | "paused"; other_name: string; other_connect_id: string;
  property_id: string | null; property_name: string | null; created_at: string;
}
interface Found { connectId: string; name: string }

/** The agent's side of connections: invitations from landlords, asking a landlord by Connect ID, leaving. */
export function Connections() {
  const [requests, setRequests] = useState<RequestRow[] | null>(null);
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [idInput, setIdInput] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [blockedVersion, setBlockedVersion] = useState(0);

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([supabase.rpc("list_connection_requests"), supabase.rpc("list_my_connections")]);
    const failed = r.error ?? c.error;
    if (failed) { setRequests([]); return setError(friendlyError(failed)); }
    setRequests((r.data ?? []) as RequestRow[]);
    setConnections(((c.data ?? []) as ConnectionRow[]).filter((x) => x.my_role === "agent"));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function find(e: FormEvent) {
    e.preventDefault();
    setNote("");
    setFound(null);
    const id = normalizeConnectId(idInput);
    if (!id || !id.startsWith("OGA-L-")) return setError("That doesn’t look like a landlord’s Connect ID. It starts with OGA-L- and has 8 more letters and numbers.");
    setError("");
    setBusy(true);
    const { data, error: err } = await supabase.rpc("lookup_connect_id", { p_id: id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    const row = ((data ?? []) as { connect_id: string; display_name: string }[])[0];
    if (!row) return setError("We couldn’t find a landlord with that ID. Check it with them and try again.");
    setFound({ connectId: row.connect_id, name: row.display_name });
  }

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!found) return;
    const message = String(new FormData(e.currentTarget).get("message") ?? "").trim();
    if (message.length > 200) return setError("The message is too long (200 characters at most).");
    setBusy(true);
    setError("");
    const { error: err } = await supabase.rpc("send_connection_request", { p_connect_id: found.connectId, p_message: message || null });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setNote(`Request sent to ${found.name}. It expires in 7 days. They choose which properties you see and what you can do.`);
    setFound(null);
    setIdInput("");
    await load();
  }

  async function respond(r: RequestRow, accept: boolean) {
    setBusy(true);
    const { error: err } = await supabase.rpc("respond_connection_request", { p_request: r.id, p_accept: accept });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    setNote(accept ? `You are now connected with ${r.other_name}.` : "Invitation declined.");
    await load();
  }

  async function block(connectId: string, name: string) {
    if (!window.confirm(`Block ${name}? They won’t be able to find you or send requests, and any connection or pending request with them ends now. They are not told.`)) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("block_connect_id", { p_connect_id: connectId });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    setNote(`${name} is blocked.`);
    setBlockedVersion((v) => v + 1);
    await load();
  }

  async function cancel(r: RequestRow) {
    setBusy(true);
    const { error: err } = await supabase.rpc("cancel_connection_request", { p_request: r.id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    setNote("Request cancelled.");
    await load();
  }

  async function leave(c: ConnectionRow) {
    if (!window.confirm(`Stop working with ${c.other_name}? You lose access to their properties straight away. They can invite you again later.`)) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("update_connection", { p_assignment: c.id, p_status: "revoked" });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    setNote(`You left ${c.other_name}.`);
    await load();
  }

  const incoming = (requests ?? []).filter((r) => r.direction === "incoming" && r.status === "pending");
  const outgoing = (requests ?? []).filter((r) => r.direction === "outgoing" && r.status === "pending");
  const history = (requests ?? []).filter((r) => r.status !== "pending").slice(0, 10);
  const scope = (c: { property_name: string | null; property_id: string | null }) => (c.property_id ? c.property_name ?? "One property" : "All their properties");

  return (
    <section className="page narrow">
      <p><Link to="/app/more">← Account</Link></p>
      <h1>Landlords</h1>
      <p className="muted">Work with landlords who invite you, or ask a landlord for their Connect ID and send a request. You only see what each landlord chooses to share.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}
      {requests === null && !error && <p className="muted">Loading…</p>}

      {incoming.length > 0 && (
        <>
          <h2>Invitations</h2>
          {incoming.map((r) => (
            <div key={r.id} className="card">
              <div className="chead">
                <Avatar name={r.other_name} />
                <div className="grow"><strong>{r.other_name}</strong><p className="muted">{r.other_connect_id} · {expiryText(r.expires_at)}</p></div>
              </div>
              <span>Would give you: <strong>{scope(r)}</strong></span>
              <span className="muted">{permissionList(r).join(" · ")}</span>
              {r.message && <span>“{r.message}”</span>}
              <div className="row">
                <button className="bt mini dark" type="button" onClick={() => void respond(r, true)} disabled={busy}>Accept</button>
                <button className="bt mini" type="button" onClick={() => void respond(r, false)} disabled={busy}>Decline</button>
                <button className="bt mini danger" type="button" onClick={() => void block(r.other_connect_id, r.other_name)} disabled={busy}>Decline and block</button>
              </div>
            </div>
          ))}
        </>
      )}

      <h2>Landlords you work with</h2>
      {connections.length === 0 && requests !== null && (
        <div className="card empty">
          <span className="sic gold"><Icon name="key" size={20} /></span>
          <p className="muted">You aren’t connected to any landlord yet. Ask a landlord for their Connect ID below, or give them yours (it is on your Account page).</p>
        </div>
      )}
      {connections.map((c) => (
        <div key={c.id} className="card">
          <div className="chead">
            <Avatar name={c.other_name} />
            <div className="grow"><strong>{c.other_name}</strong><p className="muted">{scope(c)} · since {formatDate(c.created_at.slice(0, 10))}</p></div>
            <span className={c.status === "active" ? "pill good" : "pill warn"}>{c.status === "active" ? "Active" : "Paused by landlord"}</span>
          </div>
          <span className="muted">{permissionList(c).join(" · ")}</span>
          <div className="row">
            <button className="bt mini danger" type="button" onClick={() => void leave(c)} disabled={busy}>Leave</button>
            <button className="bt mini danger" type="button" onClick={() => void block(c.other_connect_id, c.other_name)} disabled={busy}>Leave and block</button>
          </div>
        </div>
      ))}

      <h2>Ask a landlord</h2>
      <form className="card" onSubmit={(e) => void find(e)}>
        <label>Their Connect ID<input value={idInput} onChange={(e) => setIdInput(e.target.value)} placeholder="OGA-L-XXXXXXXX" autoComplete="off" autoCapitalize="characters" required /></label>
        <div className="row"><button className="bt" type="submit" disabled={busy}>Find landlord</button></div>
      </form>
      {found && (
        <form className="card" onSubmit={(e) => void send(e)}>
          <strong>{found.name}</strong>
          <span className="muted">{found.connectId}. We only show part of their name until they accept.</span>
          <label>Message (optional)<input name="message" maxLength={200} placeholder="Introduce yourself in a line" /></label>
          <div className="row">
            <button className="bt" type="button" onClick={() => setFound(null)} disabled={busy}>Cancel</button>
            <button className="bt dark" type="submit" disabled={busy}>Send request</button>
          </div>
        </form>
      )}

      {outgoing.length > 0 && (
        <>
          <h2>Waiting for an answer</h2>
          {outgoing.map((r) => (
            <div key={r.id} className="card">
              <strong>{r.other_name}</strong>
              <span className="muted">{r.other_connect_id} · {expiryText(r.expires_at)}</span>
              <div className="row"><button className="bt mini" type="button" onClick={() => void cancel(r)} disabled={busy}>Cancel request</button></div>
            </div>
          ))}
        </>
      )}

      {history.length > 0 && (
        <>
          <h2>Recent requests</h2>
          <ul className="list">
            {history.map((r) => (
              <li key={r.id} className="muted">{r.other_name}: {REQUEST_STATUS_LABEL[r.status] ?? r.status} ({r.direction === "incoming" ? "they invited you" : "you asked"}, {formatDate(r.created_at.slice(0, 10))})</li>
            ))}
          </ul>
        </>
      )}
      <BlockedList version={blockedVersion} onChanged={(m) => { setError(""); setNote(m); }} />
    </section>
  );
}
