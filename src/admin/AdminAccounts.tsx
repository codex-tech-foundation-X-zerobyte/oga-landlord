import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { adminError } from "./adminApi";

// Who can open the admin pages. The list comes from admin_list_admins()
// (migration 0020). Granting and removing go through admin_grant_admin() and
// admin_remove_admin(); the database refuses to remove the last admin.
//
// The person being granted access must already have an account — granting
// does not create one. Only their email is needed; the database looks their
// account up from it.

interface AdminRow {
  out_user_id: string;
  out_email: string;
  out_created_at: string;
}

/** Plain words for the errors only this screen can meet (adminError has no message for them). */
function accountsError(e: { message?: string; code?: string } | null | undefined): string {
  const msg = e?.message ?? "";
  if (msg.includes("admin_unknown")) return "No account exists with that email. The person needs to sign up first.";
  if (msg.includes("admin_exists")) return "That person is already an admin.";
  if (/last admin/i.test(msg)) return "You can’t remove the last admin. Grant someone else first.";
  if (e?.code === "PGRST202" || /could not find the function|does not exist/i.test(msg)) {
    return "Admin accounts aren’t available yet. They need the next database update before they can be shown.";
  }
  return adminError(e);
}

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { dateStyle: "medium" });

export default function AdminAccounts() {
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [email, setEmail] = useState("");
  const [granting, setGranting] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    const [list, user] = await Promise.all([supabase.rpc("admin_list_admins"), supabase.auth.getUser()]);
    setMe(user.data.user?.id ?? "");
    if (list.error) return setError(accountsError(list.error));
    setError("");
    setRows((list.data ?? []) as AdminRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function grant(e: FormEvent) {
    e.preventDefault();
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) return setError("Enter a valid email address.");
    setGranting(true);
    setError("");
    setDone("");
    const { error: err } = await supabase.rpc("admin_grant_admin", { p_email: address });
    setGranting(false);
    if (err) return setError(accountsError(err));
    setEmail("");
    setDone(`${address} can now open the admin pages. They still need to set up two-step sign-in when they sign in.`);
    await load();
  }

  async function remove(row: AdminRow) {
    if (!window.confirm(`Remove ${row.out_email} as an admin? They will no longer be able to open these pages.`)) return;
    setBusyId(row.out_user_id);
    setError("");
    setDone("");
    const { error: err } = await supabase.rpc("admin_remove_admin", { p_user_id: row.out_user_id });
    setBusyId("");
    if (err) return setError(accountsError(err));
    setDone(`${row.out_email} is no longer an admin.`);
    await load();
  }

  return (
    <>
      <p className="adm-note">
        Every admin can open these pages. Granting access does not create an account — the person must already have one, and they
        set up two-step sign-in when they sign in.
      </p>
      <form className="adm-card" onSubmit={grant}>
        <div className="adm-head"><h2>Grant admin access</h2></div>
        <label>Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@example.com" required />
        </label>
        <div className="acts">
          <button className="bt dark" type="submit" disabled={granting}>{granting ? "Granting…" : "Grant access"}</button>
        </div>
        <p className="msg" role="alert">{error}</p>
        {done && <p className="msg" role="status">{done}</p>}
      </form>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Email</th><th>Admin since</th><th /></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={3}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && <tr><td colSpan={3}>No admins found.</td></tr>}
            {(rows ?? []).map((r) => (
              <tr key={r.out_user_id}>
                <td>
                  {r.out_email}
                  {r.out_user_id === me && <span className="tag adm-gap">You</span>}
                </td>
                <td>{dateText(r.out_created_at)}</td>
                <td>
                  <button
                    className="bt mini danger"
                    type="button"
                    disabled={busyId === r.out_user_id}
                    onClick={() => void remove(r)}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="adm-note">{rows === null ? "" : `${rows.length} admin${rows.length === 1 ? "" : "s"} in total. The last admin can’t be removed.`}</p>
    </>
  );
}
