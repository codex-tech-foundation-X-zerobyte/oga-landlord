import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";
import { adminError } from "./adminApi";

// Feedback sent in from the apps, read-only except for answering it:
// write a response and change its status. Ported from Zerøbyte's
// AdminFeedback. The list and the update come from admin_list_feedback() /
// admin_update_feedback() (migration 0020).

interface FeedbackRow {
  out_id: string;
  out_name: string;
  out_email: string;
  out_category: string;
  out_severity: string;
  out_message: string;
  out_status: string;
  out_response: string | null;
  out_created_at: string;
}

const STATUSES = ["open", "in_progress", "resolved", "closed"];

const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Plain words for the one error only this screen can meet: feedback is not in the database yet (migration 0020). */
function feedbackError(e: { message?: string; code?: string } | null | undefined): string {
  const msg = e?.message ?? "";
  if (e?.code === "PGRST202" || /could not find the function|does not exist/i.test(msg)) {
    return "Feedback isn’t available yet. It needs the next database update before it can be shown.";
  }
  return adminError(e);
}

const dateText = (iso: string) => new Date(iso).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });

export default function AdminFeedback() {
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busyId, setBusyId] = useState("");
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("admin_list_feedback");
    if (e) return setError(feedbackError(e));
    setError("");
    setRows((data ?? []) as FeedbackRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(row: FeedbackRow, status: string) {
    const response = (draft[row.out_id] ?? row.out_response ?? "").trim();
    setBusyId(row.out_id);
    setError("");
    setDone("");
    const { error: e } = await supabase.rpc("admin_update_feedback", {
      p_id: row.out_id, p_status: status, p_response: response,
    });
    setBusyId("");
    if (e) return setError(feedbackError(e));
    setDone("Saved.");
    setDraft((d) => ({ ...d, [row.out_id]: response }));
    await load();
  }

  const visible = (rows ?? []).filter((r) => filter === "all" || r.out_status === filter);
  const counts = (status: string) => (rows ?? []).filter((r) => r.out_status === status).length;

  return (
    <>
      <p className="adm-note">Feedback sent in from the apps. Write a response and change the status — the person who sent it can see the response.</p>
      <div className="adm-chips" role="tablist" aria-label="Filter by status">
        <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "adm-chip on" : "adm-chip"} onClick={() => setFilter("all")}>
          All ({rows?.length ?? 0})
        </button>
        {STATUSES.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} className={filter === s ? "adm-chip on" : "adm-chip"} onClick={() => setFilter(s)}>
            {titleCase(s)} ({counts(s)})
          </button>
        ))}
      </div>
      <p className="msg" role="alert">{error}</p>
      {done && <p className="msg" role="status">{done}</p>}
      {rows === null && <p>Loading…</p>}
      {rows !== null && visible.length === 0 && <p className="adm-note">No feedback matches this filter.</p>}
      <div className="adm-grid">
        {visible.map((row) => {
          const response = draft[row.out_id] ?? row.out_response ?? "";
          const changed = response.trim() !== (row.out_response ?? "").trim();
          return (
            <article key={row.out_id} className="adm-card">
              <div className="adm-head">
                <h2>{titleCase(row.out_category)}</h2>
                <span className={row.out_status === "resolved" ? "tag" : "tag no"}>{titleCase(row.out_status)}</span>
              </div>
              <p className="adm-note">
                {row.out_name} · {row.out_email || "no email"} · {dateText(row.out_created_at)}
                {row.out_severity ? ` · Severity: ${titleCase(row.out_severity)}` : ""}
              </p>
              <p className="adm-wrap">{row.out_message}</p>
              <label>Response
                <textarea
                  rows={3}
                  value={response}
                  onChange={(e) => setDraft((d) => ({ ...d, [row.out_id]: e.target.value }))}
                  placeholder="Write a reply (optional)"
                />
              </label>
              <div className="acts">
                <button
                  className="bt dark"
                  type="button"
                  disabled={busyId === row.out_id || !changed}
                  onClick={() => void save(row, row.out_status)}
                >
                  {busyId === row.out_id ? "Saving…" : "Save response"}
                </button>
                <select
                  aria-label={`Status for feedback from ${row.out_name}`}
                  value={row.out_status}
                  disabled={busyId === row.out_id}
                  onChange={(e) => void save(row, e.target.value)}
                >
                  {STATUSES.includes(row.out_status) ? null : <option value={row.out_status}>{titleCase(row.out_status)}</option>}
                  {STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                </select>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
