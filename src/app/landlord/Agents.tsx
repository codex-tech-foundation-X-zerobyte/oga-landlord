import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { friendlyError } from "../lib/errors";
import { REQUEST_STATUS_LABEL, expiryText, normalizeConnectId, permissionList, type Permissions } from "../lib/connect";
import { formatDate } from "../lib/format";
import { supabase } from "../supabase";
import { BlockedList } from "./Blocked";

interface RequestRow extends Permissions {
  id: string; direction: "incoming" | "outgoing"; status: string; other_name: string; other_connect_id: string;
  property_id: string | null; property_name: string | null; message: string | null; created_at: string; expires_at: string;
}
interface ConnectionRow extends Permissions {
  id: string; status: "active" | "paused"; other_name: string; other_connect_id: string; property_id: string | null; property_name: string | null; created_at: string;
}
interface PropertyRow { id: string; name: string }
interface Found { connectId: string; name: string }

/** Scope and permission choices, used both when inviting and when approving. */
function ScopeFields({ properties, defaults }: { properties: PropertyRow[]; defaults?: Permissions }) {
  return (
    <>
      <label>Which properties can this agent see?
        <select name="property" defaultValue="">
          <option value="">All my properties</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name} only</option>)}
        </select>
      </label>
      <fieldset>
        <legend>What can they do?</legend>
        <label className="check"><input type="checkbox" name="payments" defaultChecked={defaults?.can_record_payments ?? true} /> Record payments</label>
        <label className="check"><input type="checkbox" name="tenants" defaultChecked={defaults?.can_manage_tenants ?? true} /> Manage tenants</label>
        <label className="check"><input type="checkbox" name="rent" defaultChecked={defaults?.can_edit_rent ?? false} /> Change rent</label>
      </fieldset>
    </>
  );
}

function readScope(f: FormData) {
  return {
    property: String(f.get("property") ?? "") || null,
    payments: f.get("payments") === "on",
    tenants: f.get("tenants") === "on",
    rent: f.get("rent") === "on",
  };
}

export function Agents() {
  const [requests, setRequests] = useState<RequestRow[] | null>(null);
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [idInput, setIdInput] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [blockedVersion, setBlockedVersion] = useState(0);

  const load = useCallback(async () => {
    const [r, c, p] = await Promise.all([
      supabase.rpc("list_connection_requests"),
      supabase.rpc("list_my_connections"),
      supabase.from("properties").select("id, name").order("name"),
    ]);
    const failed = r.error ?? c.error ?? p.error;
    if (failed) { setRequests([]); return setError(friendlyError(failed)); }
    setRequests((r.data ?? []) as RequestRow[]);
    setConnections((c.data ?? []) as ConnectionRow[]);
    setProperties((p.data ?? []) as PropertyRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function find(e: FormEvent) {
    e.preventDefault();
    setNote("");
    setFound(null);
    const id = normalizeConnectId(idInput);
    if (!id || !id.startsWith("OGA-A-")) return setError("That doesn’t look like an agent’s Connect ID. It starts with OGA-A- and has 8 more letters and numbers.");
    setError("");
    setBusy(true);
    const { data, error: err } = await supabase.rpc("lookup_connect_id", { p_id: id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    const row = ((data ?? []) as { connect_id: string; display_name: string }[])[0];
    if (!row) return setError("We couldn’t find an agent with that ID. Check it with them and try again.");
    setFound({ connectId: row.connect_id, name: row.display_name });
  }

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!found) return;
    const f = new FormData(e.currentTarget);
    const s = readScope(f);
    const message = String(f.get("message") ?? "").trim();
    if (message.length > 200) return setError("The message is too long (200 characters at most).");
    setBusy(true);
    setError("");
    const { error: err } = await supabase.rpc("send_connection_request", {
      p_connect_id: found.connectId, p_property: s.property, p_payments: s.payments, p_tenants: s.tenants, p_rent: s.rent, p_message: message || null,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setNote(`Request sent to ${found.name}. It expires in 7 days. Nothing is shared until they accept.`);
    setFound(null);
    setIdInput("");
    await load();
  }

  async function respond(r: RequestRow, accept: boolean, form?: FormData) {
    setBusy(true);
    setError("");
    const s = form ? readScope(form) : null;
    const { error: err } = await supabase.rpc("respond_connection_request", {
      p_request: r.id, p_accept: accept, p_property: s?.property ?? null, p_payments: s?.payments ?? null, p_tenants: s?.tenants ?? null, p_rent: s?.rent ?? null,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setApproving(null);
    setNote(accept ? `${r.other_name} is now connected.` : "Request declined.");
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

  async function change(c: ConnectionRow, status: "active" | "paused" | "revoked") {
    if (status === "revoked" && !window.confirm(`Remove ${c.other_name}? They lose access straight away. This can’t be undone, but you can invite them again.`)) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("update_connection", { p_assignment: c.id, p_status: status });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setError("");
    setNote(status === "revoked" ? `${c.other_name} was removed.` : status === "paused" ? `${c.other_name} is paused.` : `${c.other_name} is active again.`);
    await load();
  }

  async function setUpload(c: ConnectionRow, on: boolean) {
    setBusy(true);
    const { data, error: err } = await supabase.from("agent_assignments").update({ can_upload_media: on }).eq("id", c.id).select("id");
    setBusy(false);
    if (err) return setError(friendlyError(err));
    if (!data || data.length === 0) return setError("You don’t have permission to do that.");
    setError("");
    setNote(on ? `${c.other_name} can now add photos and videos.` : `${c.other_name} can no longer add photos and videos.`);
    await load();
  }

  const incoming = (requests ?? []).filter((r) => r.direction === "incoming" && r.status === "pending");
  const outgoing = (requests ?? []).filter((r) => r.direction === "outgoing" && r.status === "pending");
  const history = (requests ?? []).filter((r) => r.status !== "pending").slice(0, 10);
  const scope = (c: { property_name: string | null; property_id: string | null }) => (c.property_id ? c.property_name ?? "One property" : "All properties");

  return (
    <section className="page narrow">
      <p><Link to="/app">← Home</Link></p>
      <h1>Agents</h1>
      <p className="muted">An agent helps you collect rent and look after tenants. Agents are free: your plan covers them. They only see what you choose.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {note && !error && <p className="msg ok" role="status">{note}</p>}
      {requests === null && !error && <p className="muted">Loading…</p>}

      {incoming.length > 0 && (
        <>
          <h2>Asking to work with you</h2>
          {incoming.map((r) => (
            <div key={r.id} className="card">
              <strong>{r.other_name}</strong>
              <span className="muted">{r.other_connect_id} · {expiryText(r.expires_at)}</span>
              {r.message && <span>“{r.message}”</span>}
              {approving === r.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void respond(r, true, new FormData(e.currentTarget)); }}>
                  <ScopeFields properties={properties} />
                  <div className="row">
                    <button className="bt" type="button" onClick={() => setApproving(null)} disabled={busy}>Back</button>
                    <button className="bt dark" type="submit" disabled={busy}>Approve</button>
                  </div>
                </form>
              ) : (
                <div className="row">
                  <button className="bt mini dark" type="button" onClick={() => setApproving(r.id)} disabled={busy}>Approve…</button>
                  <button className="bt mini" type="button" onClick={() => void respond(r, false)} disabled={busy}>Decline</button>
                  <button className="bt mini danger" type="button" onClick={() => void block(r.other_connect_id, r.other_name)} disabled={busy}>Decline and block</button>
                </div>
              )}
            </div>
          ))}
        </>
      )}

      <h2>Your agents</h2>
      {connections.length === 0 && requests !== null && <div className="card empty"><p className="muted">No agents yet. Ask an agent for their Connect ID and invite them below.</p></div>}
      {connections.map((c) => (
        <div key={c.id} className="card">
          <div className="head">
            <div>
              <strong>{c.other_name}</strong>
              <p className="muted">{c.other_connect_id} · {scope(c)} · since {formatDate(c.created_at.slice(0, 10))}</p>
            </div>
            <span className={c.status === "active" ? "pill good" : "pill warn"}>{c.status === "active" ? "Active" : "Paused"}</span>
          </div>
          <span className="muted">{permissionList(c).join(" · ")}</span>
          <label className="check"><input type="checkbox" checked={c.can_upload_media === true} disabled={busy} onChange={(e) => void setUpload(c, e.target.checked)} /> Can add photos and videos (they count against your space)</label>
          <div className="row">
            {c.status === "active"
              ? <button className="bt mini" type="button" onClick={() => void change(c, "paused")} disabled={busy}>Pause</button>
              : <button className="bt mini" type="button" onClick={() => void change(c, "active")} disabled={busy}>Resume</button>}
            <button className="bt mini danger" type="button" onClick={() => void change(c, "revoked")} disabled={busy}>Remove</button>
            <button className="bt mini danger" type="button" onClick={() => void block(c.other_connect_id, c.other_name)} disabled={busy}>Remove and block</button>
          </div>
        </div>
      ))}

      <h2>Invite an agent</h2>
      <form className="card" onSubmit={(e) => void find(e)}>
        <label>Their Connect ID<input value={idInput} onChange={(e) => setIdInput(e.target.value)} placeholder="OGA-A-XXXXXXXX" autoComplete="off" autoCapitalize="characters" required /></label>
        <div className="row"><button className="bt" type="submit" disabled={busy}>Find agent</button></div>
      </form>
      {found && (
        <form className="card" onSubmit={(e) => void send(e)}>
          <strong>{found.name}</strong>
          <span className="muted">{found.connectId}. We only show part of their name until they accept.</span>
          <ScopeFields properties={properties} />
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
              <span className="muted">{r.other_connect_id} · {scope(r)} · {expiryText(r.expires_at)}</span>
              <span className="muted">{permissionList(r).join(" · ")}</span>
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
              <li key={r.id} className="muted">{r.other_name}: {REQUEST_STATUS_LABEL[r.status] ?? r.status} ({r.direction === "incoming" ? "they asked" : "you asked"}, {formatDate(r.created_at.slice(0, 10))})</li>
            ))}
          </ul>
        </>
      )}
      <BlockedList version={blockedVersion} onChanged={(m) => { setError(""); setNote(m); }} />
    </section>
  );
}
