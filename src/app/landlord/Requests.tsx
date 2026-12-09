import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { useAccess } from "../Access";
import { friendlyError } from "../lib/errors";
import { fetchAll } from "../lib/fetchAll";
import { formatDate, whatsappLink } from "../lib/format";
import { STATUS_LABEL, actionsFor, countTodo, isReqStatus, replyMessage, sortRequests, type ReqStatus } from "../lib/maintenance";
import { supabase } from "../supabase";

interface Row { id: string; owner_id: string; property_id: string; lease_id: string; tenant_id: string; title: string; details: string | null; status: ReqStatus; created_at: string; updated_at: string }
interface Info { tenantName: string; phone: string | null; unit: string; property: string }

/** Repair requests from tenants. Landlords and agents who manage tenants can move them along; view-only agents can read them. */
export function Requests() {
  const { can, sender } = useAccess();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [info, setInfo] = useState<Record<string, Info>>({}); // by lease id
  const [tab, setTab] = useState<"todo" | "done">("todo");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    const [r, l, t, u, p] = await Promise.all([
      fetchAll<Row & { status: string }>((a, b) => supabase.from("maintenance_requests").select("id, owner_id, property_id, lease_id, tenant_id, title, details, status, created_at, updated_at").order("id").range(a, b)),
      fetchAll<{ id: string; tenant_id: string; unit_id: string; property_id: string }>((a, b) => supabase.from("leases").select("id, tenant_id, unit_id, property_id").order("id").range(a, b)),
      fetchAll<{ id: string; full_name: string; phone: string | null }>((a, b) => supabase.from("tenants").select("id, full_name, phone").order("id").range(a, b)),
      fetchAll<{ id: string; label: string }>((a, b) => supabase.from("units").select("id, label").order("id").range(a, b)),
      fetchAll<{ id: string; name: string }>((a, b) => supabase.from("properties").select("id, name").order("id").range(a, b)),
    ]);
    const failed = r.error ?? l.error ?? t.error ?? u.error ?? p.error;
    if (failed) return setError(friendlyError(failed));
    const tn = new Map(t.rows.map((x) => [x.id, x]));
    const un = new Map(u.rows.map((x) => [x.id, x.label]));
    const pn = new Map(p.rows.map((x) => [x.id, x.name]));
    setInfo(Object.fromEntries(l.rows.map((x) => [x.id, { tenantName: tn.get(x.tenant_id)?.full_name ?? "Tenant", phone: tn.get(x.tenant_id)?.phone ?? null, unit: un.get(x.unit_id) ?? "", property: pn.get(x.property_id) ?? "" }])));
    setRows(r.rows.filter((x) => isReqStatus(x.status)).map((x) => ({ ...x, status: x.status as ReqStatus })));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(row: Row, to: ReqStatus) {
    setBusyId(row.id);
    setError("");
    const { error: err } = await supabase.from("maintenance_requests").update({ status: to }).eq("id", row.id);
    setBusyId("");
    if (err) return setError(friendlyError(err));
    await load();
  }

  const todo = useMemo(() => sortRequests((rows ?? []).filter((r) => r.status !== "done")), [rows]);
  const done = useMemo(() => sortRequests((rows ?? []).filter((r) => r.status === "done")), [rows]);
  const shown = tab === "todo" ? todo : done;

  return (
    <section className="page">
      <p><Link to="/app/more">← More</Link></p>
      <h1>Repair requests</h1>
      <p className="muted">Problems your tenants have reported from their portal.</p>
      {error && <p className="msg" role="alert">{error}</p>}
      {rows === null && !error && <p className="muted">Loading…</p>}
      {rows !== null && (
        <>
          <div className="seg" role="tablist" aria-label="Request views">
            <button type="button" role="tab" aria-selected={tab === "todo"} className={tab === "todo" ? "on" : ""} onClick={() => setTab("todo")}>To do ({countTodo(rows)})</button>
            <button type="button" role="tab" aria-selected={tab === "done"} className={tab === "done" ? "on" : ""} onClick={() => setTab("done")}>Done ({done.length})</button>
          </div>
          {shown.length === 0 ? (
            <div className="card empty">
              <span className="sic green"><Icon name="check" size={20} /></span>
              <p className="muted">{tab === "todo" ? "Nothing needs fixing right now. When a tenant reports a problem, it appears here." : "Nothing has been marked done yet."}</p>
            </div>
          ) : (
            <div className="card panelcard">
              {shown.map((r) => {
                const i = info[r.lease_id];
                const allowed = can(r.owner_id, r.property_id, "tenants");
                const wa = whatsappLink(i?.phone);
                const text = i ? replyMessage({ tenantName: i.tenantName, title: r.title, status: r.status, senderName: sender(r.owner_id) }) : "";
                return (
                  <div key={r.id} className="rowcard plain reqrow">
                    <span className={`sic ${r.status === "done" ? "green" : r.status === "in_progress" ? "blue" : "gold"}`}><Icon name={r.status === "done" ? "check" : "alert"} size={18} /></span>
                    <span className="who2">
                      <strong>{r.title}</strong>
                      {r.details && <span className="detail">{r.details}</span>}
                      <span>{[i?.tenantName, [i?.unit, i?.property].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
                      <span>Reported {formatDate(r.created_at.slice(0, 10))}{r.status !== "open" ? ` · updated ${formatDate(r.updated_at.slice(0, 10))}` : ""}</span>
                      <span className={r.status === "done" ? "pill good" : "pill"}>{STATUS_LABEL[r.status]}</span>
                      <span className="row">
                        {allowed && actionsFor(r.status).map((a) => (
                          <button key={a.to} type="button" className={a.primary ? "bt mini dark" : "bt mini"} disabled={busyId === r.id} onClick={() => void setStatus(r, a.to)}>{a.label}</button>
                        ))}
                        {wa && <a className="bt mini" href={`${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">WhatsApp tenant</a>}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
