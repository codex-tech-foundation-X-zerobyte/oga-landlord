import { useEffect, useState } from "react";
import { supabase } from "./client";
import { actionWord, describeAction, type ActionRow } from "./adminApi";

export default function ActivityTab() {
  const [rows, setRows] = useState<ActionRow[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await supabase.from("admin_actions").select("id,action,target,detail,created_at").order("created_at", { ascending: false }).limit(200);
      if (e) return setError("Couldn’t load the activity log. Sign out and in again.");
      setRows((data ?? []) as ActionRow[]);
    })();
  }, []);

  return (
    <>
      <p className="adm-note">Everything changed from this page is recorded here and can’t be edited or deleted. The latest 200 are shown.</p>
      <p className="msg" role="alert">{error}</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>When</th><th>What</th><th>Where</th><th>Details</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={4}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && <tr><td colSpan={4}>Nothing has been changed yet.</td></tr>}
            {(rows ?? []).map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td>{actionWord(r.action)}</td>
                <td>{r.target}</td>
                <td className="adm-wrap">{describeAction(r.action, r.detail)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
