import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icons";
import { friendlyError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { DETAILS_MAX, OPEN_LIMIT, TENANT_STATUS_LABEL, TITLE_MAX, cleanReport, countTodo, isReqStatus, reportProblem, sortRequests, type ReqStatus } from "../lib/maintenance";
import { supabase } from "../supabase";
import { TenantNotReady } from "./TenantHome";
import { useTenancy } from "./useTenancy";

interface MyRequest { id: string; title: string; details: string | null; status: ReqStatus; created_at: string; updated_at: string }

/** A tenant reports a problem and follows what happens to it. Tenants can send reports, never change them. */
export function TenantRequests() {
  const state = useTenancy();
  const [rows, setRows] = useState<MyRequest[] | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from("maintenance_requests").select("id, title, details, status, created_at, updated_at").order("created_at", { ascending: false });
    if (err) return setError(friendlyError(err));
    setRows(((data ?? []) as { id: string; title: string; details: string | null; status: string; created_at: string; updated_at: string }[])
      .filter((r) => isReqStatus(r.status)).map((r) => ({ ...r, status: r.status as ReqStatus })));
  }, []);

  useEffect(() => {
    if (state.status === "ready") void load();
  }, [state.status, load]);

  if (state.status !== "ready") return <TenantNotReady state={state} />;
  const d = state.data;
  const lease = d.leases.find((l) => l.status === "active") ?? null;
  const waiting = rows ? countTodo(rows) : 0;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!lease) return;
    const form = e.currentTarget;
    const f = new FormData(form);
    const t = cleanReport(String(f.get("title") ?? ""), String(f.get("details") ?? ""));
    const problem = reportProblem(t.title, t.details);
    if (problem) return setMsg(problem);
    if (waiting >= OPEN_LIMIT) return setMsg("You already have 10 reports waiting. Please wait until some are done before sending more.");
    setBusy(true);
    setMsg("");
    setError("");
    const { error: err } = await supabase.from("maintenance_requests").insert({
      owner_id: d.ownerId, property_id: lease.property_id, lease_id: lease.id, tenant_id: d.tenantId, title: t.title, details: t.details === "" ? null : t.details,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setFormKey((k) => k + 1); // clears the form
    setMsg("Sent. Your landlord can now see it.");
    await load();
  }

  return (
    <section className="page narrow">
      <h1>Report a problem</h1>
      <p className="muted">Tell your landlord about something that needs fixing. Keep it short; add detail if it helps.</p>

      {!lease ? (
        <div className="card empty">
          <span className="sic gold"><Icon name="door" size={20} /></span>
          <p className="muted">You can send a report once your landlord has added your tenancy.</p>
        </div>
      ) : (
        <form key={formKey} className="card" onSubmit={onSubmit}>
          <label>What is wrong?<input name="title" maxLength={TITLE_MAX} placeholder="For example: Leaking kitchen tap" required /></label>
          <label>More detail (optional)<textarea name="details" rows={4} maxLength={DETAILS_MAX} placeholder="Where it is, since when, anything that helps." /></label>
          <button className="bt dark" type="submit" disabled={busy}>{busy ? "Sending…" : "Send report"}</button>
          {msg && <p className={msg.startsWith("Sent") ? "msg ok" : "msg"} role="status">{msg}</p>}
        </form>
      )}
      {error && <p className="msg" role="alert">{error}</p>}

      <h2>Your reports</h2>
      {rows === null ? <p className="muted">Loading…</p> : rows.length === 0 ? (
        <div className="card empty"><p className="muted">You haven’t reported anything yet.</p></div>
      ) : (
        <div className="card panelcard">
          {sortRequests(rows).map((r) => (
            <div key={r.id} className="rowcard plain">
              <span className={`sic ${r.status === "done" ? "green" : r.status === "in_progress" ? "blue" : "gold"}`}><Icon name={r.status === "done" ? "check" : "clock"} size={18} /></span>
              <span className="who2">
                <strong>{r.title}</strong>
                {r.details && <span className="detail">{r.details}</span>}
                <span>Sent {formatDate(r.created_at.slice(0, 10))}{r.status !== "open" ? ` · updated ${formatDate(r.updated_at.slice(0, 10))}` : ""}</span>
                <span className={r.status === "done" ? "pill good" : "pill"}>{TENANT_STATUS_LABEL[r.status]}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
