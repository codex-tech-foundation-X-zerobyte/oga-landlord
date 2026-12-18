import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { saveRecordsOwner } from "./AdminResourceTable";
import {
  SET_STATUS_CHOICES, adminError, canOverride, endDateToIso, limitLabel, overrideProblem, statusWord,
  type PlanOverview, type Subscriber, type Summary,
} from "./adminApi";

const PAGE = 50;

/** How a landlord's row opens their records. The shell (Package 1) passes
    onOpenSection (see sections.ts); the record screen then picks up which
    landlord from the session handoff. onOpenRecords is the direct form, for
    a shell that can carry the landlord through; otherwise a window event is
    fired that the shell can listen for ("ol-admin:open-records", detail
    { kind, ownerId, name }). */
export interface LandlordsTabProps {
  onOpenRecords?: (kind: "properties" | "tenants", ownerId: string, name: string) => void;
  onOpenSection?: (id: "properties" | "tenants") => void;
}

export default function LandlordsTab({ onOpenRecords, onOpenSection }: LandlordsTabProps = {}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [plans, setPlans] = useState<PlanOverview[]>([]);
  const [rows, setRows] = useState<Subscriber[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Subscriber | null>(null);
  const [done, setDone] = useState("");

  const loadSummary = useCallback(async () => {
    const [s, p] = await Promise.all([supabase.rpc("admin_summary"), supabase.rpc("admin_plan_overview")]);
    if (s.error) return setError(adminError(s.error));
    setSummary(((s.data ?? []) as Summary[])[0] ?? null);
    setPlans((p.data ?? []) as PlanOverview[]);
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const load = useCallback(async () => {
    setRows(null);
    const { data, error: e } = await supabase.rpc("admin_list_subscribers", {
      p_search: applied || null, p_status: status || null, p_plan: plan || null, p_limit: PAGE, p_offset: page * PAGE,
    });
    if (e) return setError(adminError(e));
    setError("");
    setRows((data ?? []) as Subscriber[]);
  }, [applied, status, plan, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function changed(message: string) {
    setEditing(null);
    setDone(message);
    await Promise.all([load(), loadSummary()]);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setPage(0);
    setApplied(search.trim());
  }

  const total = rows && rows.length > 0 ? rows[0]!.out_total : 0;
  const planName = (code: string) => plans.find((p) => p.out_code === code)?.out_name ?? code;

  function openRecords(kind: "properties" | "tenants", row: Subscriber) {
    const name = row.out_full_name || "landlord";
    saveRecordsOwner(kind, row.out_owner_id, name);
    if (onOpenRecords) return onOpenRecords(kind, row.out_owner_id, name);
    if (onOpenSection) return onOpenSection(kind);
    window.dispatchEvent(new CustomEvent("ol-admin:open-records", { detail: { kind, ownerId: row.out_owner_id, name } }));
  }

  return (
    <>
      {summary && (
        <div className="stats">
          <div className="stat"><b>{summary.out_landlords}</b>Landlords</div>
          <div className="stat"><b>{summary.out_agents}</b>Agents</div>
          <div className="stat"><b>{summary.out_tenants}</b>Tenants</div>
          <div className="stat"><b>{summary.out_paying}</b>Paying</div>
          <div className="stat"><b>{summary.out_trialing}</b>On free beta</div>
          <div className="stat"><b>{summary.out_past_due}</b>Payment due</div>
          <div className="stat"><b>{summary.out_cancelled}</b>Cancelled</div>
        </div>
      )}
      <form className="tools" onSubmit={submit}>
        <input type="search" placeholder="Search name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search landlords" />
        <select value={status} onChange={(e) => { setPage(0); setStatus(e.target.value); }} aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="trialing">Free beta</option>
          <option value="active">Active</option>
          <option value="past_due">Payment due</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select value={plan} onChange={(e) => { setPage(0); setPlan(e.target.value); }} aria-label="Filter by plan">
          <option value="">Any plan</option>
          {plans.map((p) => <option key={p.out_code} value={p.out_code}>{p.out_name}</option>)}
        </select>
        <button className="bt" type="submit">Search</button>
      </form>
      <p className="msg" role="alert">{error}</p>
      {done && <p className="msg" role="status">{done}</p>}
      {editing && (
        <OverrideForm
          key={editing.out_owner_id}
          row={editing}
          plans={plans}
          onCancel={() => setEditing(null)}
          onSaved={changed}
        />
      )}
      <div className="tablewrap">
        <table>
          <thead>
            <tr><th>Landlord</th><th>Email</th><th>WhatsApp</th><th>Plan</th><th>Status</th><th>Period ends</th><th>Units</th><th>Agents</th><th>Joined</th><th>Contact</th><th>Plan</th><th>Records</th></tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={12}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && <tr><td colSpan={12}>No landlords found.</td></tr>}
            {(rows ?? []).map((r) => {
              const p = plans.find((x) => x.out_code === r.out_plan_code);
              const overUnits = p && p.out_max_units !== null && r.out_units > p.out_max_units;
              const overAgents = p && p.out_max_agents !== null && r.out_agents > p.out_max_agents;
              return (
                <tr key={r.out_owner_id}>
                  <td>{r.out_full_name || "—"}</td>
                  <td className="adm-email">{r.out_email ? <a href={`mailto:${r.out_email}`}>{r.out_email}</a> : "—"}</td>
                  <td>{r.out_phone ?? "—"}</td>
                  <td>{planName(r.out_plan_code)}</td>
                  <td>
                    <span className={r.out_status === "active" || r.out_status === "trialing" ? "tag" : "tag no"}>{statusWord(r.out_status)}</span>
                    {r.out_cancels_at_period_end && <span className="tag no adm-gap">Ending</span>}
                  </td>
                  <td>{r.out_current_period_end ? new Date(r.out_current_period_end).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "—"}</td>
                  <td>{r.out_units}{p ? ` / ${limitLabel(p.out_max_units)}` : ""}{overUnits && <span className="tag no adm-gap">Over</span>}</td>
                  <td>{r.out_agents}{p ? ` / ${limitLabel(p.out_max_agents)}` : ""}{overAgents && <span className="tag no adm-gap">Over</span>}</td>
                  <td>{new Date(r.out_joined).toLocaleDateString("en-NG", { dateStyle: "medium" })}</td>
                  <td>
                    {r.out_phone ? (
                      <a className="bt mini" href={`https://wa.me/${r.out_phone.slice(1)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                    ) : "—"}
                  </td>
                  <td>
                    {canOverride(r) ? (
                      <button className="bt mini" type="button" onClick={() => { setDone(""); setEditing(r); }}>Change plan</button>
                    ) : (
                      <span className="adm-note">Paying through Paystack</span>
                    )}
                  </td>
                  <td>
                    <div className="acts">
                      <button className="bt mini" type="button" onClick={() => openRecords("properties", r)}>Properties</button>
                      <button className="bt mini" type="button" onClick={() => openRecords("tenants", r)}>Tenants</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {total > 0 && (
        <div className="adm-pager">
          <span>{page * PAGE + 1}–{Math.min(total, page * PAGE + (rows?.length ?? 0))} of {total}</span>
          <button className="bt mini" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button>
          <button className="bt mini" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((n) => n + 1)}>Next</button>
        </div>
      )}
      <p className="adm-note">You see a landlord’s name, phone, plan and how many units and agents they have. Tenant records and payments are never shown here.</p>
    </>
  );
}

function OverrideForm({ row, plans, onCancel, onSaved }: {
  row: Subscriber; plans: PlanOverview[]; onCancel: () => void; onSaved: (message: string) => Promise<void>;
}) {
  const [plan, setPlan] = useState(row.out_plan_code);
  const [status, setStatus] = useState(row.out_status);
  const [end, setEnd] = useState(row.out_current_period_end ? row.out_current_period_end.slice(0, 10) : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    const problem = overrideProblem(reason, end);
    if (problem) return setMsg(problem);
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("admin_set_subscription", {
      p_owner: row.out_owner_id, p_plan_code: plan, p_status: status, p_period_end: endDateToIso(end), p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) return setMsg(adminError(error));
    const paused = ((data ?? []) as { out_agents_paused: number }[])[0]?.out_agents_paused ?? 0;
    const who = row.out_full_name || "the landlord";
    await onSaved(paused > 0 ? `Saved for ${who}. ${paused} agent${paused === 1 ? " was" : "s were"} paused because they are above the new plan's limit.` : `Saved for ${who}.`);
  }

  return (
    <form className="adm-card" onSubmit={save}>
      <div className="adm-head"><h2>Change plan: {row.out_full_name || "landlord"}</h2></div>
      <p className="adm-note">
        Use this when the free beta ends, or to give someone a plan without a Paystack payment. It does not charge anyone. Agents above the new
        plan’s limit are paused straight away. The change and your reason are kept in the activity log.
      </p>
      <div className="adm-two">
        <label>Plan
          <select value={plan} onChange={(e) => setPlan(e.target.value)}>
            {plans.map((p) => <option key={p.out_code} value={p.out_code}>{p.out_name}</option>)}
          </select>
        </label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {SET_STATUS_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      </div>
      <label>Ends on (optional)<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      <label>Reason (kept in the log)<input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="For example: beta ended, agreed to start on Starter" required /></label>
      <div className="acts">
        <button className="bt dark" type="submit" disabled={busy}>{busy ? "Saving…" : "Save change"}</button>
        <button className="bt" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      <p className="msg adm-bad" role="alert">{msg}</p>
    </form>
  );
}
