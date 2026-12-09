import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";
import { actionWord, describeAction, type ActionRow } from "./adminApi";

// Everything changed from the admin pages, recorded append-only — it can't
// be edited or deleted. Extended from the original latest-200 list with:
// an action filter, a date range, the actor, and paging past the first page.
//
// The actor is shown from whatever the row carries: admin_actions stores the
// admin's id (admin_id) and whatever the change logged in its detail — a
// name or email there is shown in full, otherwise the admin id shortened.
// There is no join to a profile table, so a full name is only available when
// the logged change itself recorded one.

const PAGE = 50;

interface ActivityRow extends ActionRow {
  admin_id?: string | null;
}

const actorOf = (row: ActivityRow): string => {
  const d = row.detail ?? {};
  for (const key of ["actor", "admin_name", "admin_email", "name", "email", "by"]) {
    const v = d[key];
    if (typeof v === "string" && v.trim()) return v;
  }
  if (row.admin_id) return `Admin ${row.admin_id.slice(0, 8)}`;
  return "—";
};

const endOfDay = (date: string) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString();
};

export default function ActivityTab() {
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [actions, setActions] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  // The distinct actions for the filter. The log is append-only and small
  // enough that one capped read is fine; unknown future actions still appear
  // because the list is read from the log itself.
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from("admin_actions").select("action").order("created_at", { ascending: false }).limit(1000);
      const seen = [...new Set(((data ?? []) as { action: string }[]).map((r) => r.action))];
      setActions(seen);
    })();
  }, []);

  const load = useCallback(async () => {
    setRows(null);
    let q = supabase
      .from("admin_actions")
      .select("id,admin_id,action,target,detail,created_at")
      .order("created_at", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (action) q = q.eq("action", action);
    if (from) q = q.gte("created_at", `${from}T00:00:00`);
    if (to) q = q.lt("created_at", endOfDay(to));
    const { data, error: e } = await q;
    if (e) return setError("Couldn’t load the activity log. Sign out and in again.");
    setError("");
    setRows((data ?? []) as ActivityRow[]);
  }, [action, from, to, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <p className="adm-note">Everything changed from this page is recorded here and can’t be edited or deleted.</p>
      <div className="tools">
        <select value={action} onChange={(e) => { setPage(0); setAction(e.target.value); }} aria-label="Filter by action">
          <option value="">Any action</option>
          {actions.map((a) => <option key={a} value={a}>{actionWord(a)}</option>)}
        </select>
        <label>From
          <input type="date" value={from} onChange={(e) => { setPage(0); setFrom(e.target.value); }} aria-label="From date" />
        </label>
        <label>To
          <input type="date" value={to} onChange={(e) => { setPage(0); setTo(e.target.value); }} aria-label="To date" />
        </label>
        <button className="bt" type="button" onClick={() => void load()}>Refresh</button>
      </div>
      <p className="msg" role="alert">{error}</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>When</th><th>What</th><th>Where</th><th>By</th><th>Details</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={5}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && <tr><td colSpan={5}>Nothing matches these filters.</td></tr>}
            {(rows ?? []).map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td>{actionWord(r.action)}</td>
                <td>{r.target}</td>
                <td>{actorOf(r)}</td>
                <td className="adm-wrap">{describeAction(r.action, r.detail)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="adm-pager">
        <span>Page {page + 1}</span>
        <button className="bt mini" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button>
        <button className="bt mini" disabled={(rows?.length ?? 0) < PAGE} onClick={() => setPage((n) => n + 1)}>Next</button>
      </div>
    </>
  );
}
