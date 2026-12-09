import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { adminError, limitLabel, statusWord, type PlanOverview, type Subscriber, type Summary } from "./adminApi";

const PAGE = 50;

export default function LandlordsTab() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [plans, setPlans] = useState<PlanOverview[]>([]);
  const [rows, setRows] = useState<Subscriber[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    void (async () => {
      const [s, p] = await Promise.all([supabase.rpc("admin_summary"), supabase.rpc("admin_plan_overview")]);
      if (s.error) return setError(adminError(s.error));
      setSummary(((s.data ?? []) as Summary[])[0] ?? null);
      setPlans((p.data ?? []) as PlanOverview[]);
    })();
  }, []);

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

  function submit(e: FormEvent) {
    e.preventDefault();
    setPage(0);
    setApplied(search.trim());
  }

  const total = rows && rows.length > 0 ? rows[0]!.out_total : 0;
  const planName = (code: string) => plans.find((p) => p.out_code === code)?.out_name ?? code;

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
        <input type="search" placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search landlords" />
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
      <div className="tablewrap">
        <table>
          <thead>
            <tr><th>Landlord</th><th>WhatsApp</th><th>Plan</th><th>Status</th><th>Period ends</th><th>Units</th><th>Agents</th><th>Joined</th><th>Contact</th></tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={9}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && <tr><td colSpan={9}>No landlords found.</td></tr>}
            {(rows ?? []).map((r) => {
              const p = plans.find((x) => x.out_code === r.out_plan_code);
              const overUnits = p && p.out_max_units !== null && r.out_units > p.out_max_units;
              const overAgents = p && p.out_max_agents !== null && r.out_agents > p.out_max_agents;
              return (
                <tr key={r.out_owner_id}>
                  <td>{r.out_full_name || "—"}</td>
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
