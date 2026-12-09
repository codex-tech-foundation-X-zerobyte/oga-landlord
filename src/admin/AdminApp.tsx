import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import ActivityTab from "./ActivityTab";
import AgreementsTab from "./AgreementsTab";
import LandlordsTab from "./LandlordsTab";
import PlansTab from "./PlansTab";
import { supabase } from "./client";

type Role = "landlord" | "agent" | "tenant";
interface Row {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: Role;
  created_at: string;
  contacted_at: string | null;
}
type Stage = "loading" | "signin" | "enroll" | "verify" | "denied" | "ready";

const IDLE_MS = 15 * 60 * 1000;
const RISKY = /^[=+\-@\t\r]/;

/** Quotes a CSV cell; text fields are prefixed so spreadsheets never run them as formulas. */
function csvCell(value: string, guard: boolean): string {
  const safe = guard && RISKY.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportCsv(rows: Row[]) {
  const head = ["Name", "Phone", "Email", "Role", "Joined", "Contacted"].join(",");
  const lines = rows.map((r) =>
    [csvCell(r.name, true), csvCell(r.phone, false), csvCell(r.email ?? "", true), csvCell(r.role, false), csvCell(r.created_at, false), csvCell(r.contacted_at ?? "", false)].join(","),
  );
  const blob = new Blob(["\uFEFF" + [head, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `waitlist-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function AdminApp() {
  const [stage, setStage] = useState<Stage>("loading");

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex,nofollow";
    document.head.appendChild(meta);
    document.title = "Admin · Oga Landlord";
    return () => meta.remove();
  }, []);

  const resolve = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return setStage("signin");
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") {
      const { data: ok } = await supabase.rpc("is_admin");
      return setStage(ok === true ? "ready" : "denied");
    }
    setStage(aal?.nextLevel === "aal2" ? "verify" : "enroll");
  }, []);

  useEffect(() => {
    void resolve();
  }, [resolve]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setStage("signin");
  }, []);

  // Sign out after 15 minutes without activity.
  useEffect(() => {
    if (stage !== "ready") return;
    let t = window.setTimeout(() => void signOut(), IDLE_MS);
    const reset = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => void signOut(), IDLE_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [stage, signOut]);

  return (
    <main className="adm">
      {stage === "loading" && <p>Loading…</p>}
      {stage === "signin" && <SignIn onDone={resolve} />}
      {(stage === "enroll" || stage === "verify") && <Mfa mode={stage} onDone={resolve} onCancel={signOut} />}
      {stage === "denied" && (
        <div className="card2">
          <h1>No access</h1>
          <p>This account isn’t an administrator.</p>
          <button className="bt" onClick={() => void signOut()}>Sign out</button>
        </div>
      )}
      {stage === "ready" && <AdminShell onSignOut={() => void signOut()} />}
    </main>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMsg("");
    const { error } = await supabase.auth.signInWithPassword({
      email: String(f.get("email") ?? "").trim(),
      password: String(f.get("password") ?? ""),
    });
    setBusy(false);
    if (error) return setMsg("Sign-in failed. Check your details and try again.");
    onDone();
  }

  return (
    <form className="card2" onSubmit={submit}>
      <h1>Admin sign-in</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="bt dark" type="submit" disabled={busy}>Sign in</button>
      <p role="status">{msg}</p>
    </form>
  );
}

function Mfa({ mode, onDone, onCancel }: { mode: "enroll" | "verify"; onDone: () => void; onCancel: () => void }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const { data: f } = await supabase.auth.mfa.listFactors();
      if (mode === "verify") {
        const id = f?.totp[0]?.id;
        return id ? setFactorId(id) : setMsg("No authenticator found. Contact the owner.");
      }
      for (const x of f?.all ?? []) {
        if (x.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: x.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Oga Landlord admin" });
      if (error || !data) return setMsg("Couldn’t start setup. Please try again.");
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
    })();
  }, [mode]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    if (!factorId || !/^\d{6}$/.test(code)) return setMsg("Enter the 6-digit code from your app.");
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (error) return setMsg("That code didn’t work. Try again.");
    onDone();
  }

  return (
    <form className="card2" onSubmit={submit}>
      <h1>{mode === "enroll" ? "Set up two-step sign-in" : "Enter your code"}</h1>
      {mode === "enroll" && qr && (
        <>
          <p>Scan this with an authenticator app (Google Authenticator, Authy or 1Password), then enter the 6-digit code.</p>
          <img className="qr" src={qr} alt="QR code for your authenticator app" width={190} height={190} />
          <p>Can’t scan? Enter this key instead: <code>{secret}</code></p>
        </>
      )}
      {mode === "verify" && <p>Open your authenticator app and enter the 6-digit code.</p>}
      <label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required /></label>
      <button className="bt dark" type="submit" disabled={busy || !factorId}>Verify</button>
      <button className="bt" type="button" onClick={onCancel}>Cancel</button>
      <p role="status">{msg}</p>
    </form>
  );
}

type Tab = "landlords" | "plans" | "agreements" | "activity" | "waitlist";
const TABS: { key: Tab; label: string }[] = [
  { key: "landlords", label: "Landlords" }, { key: "plans", label: "Plans" }, { key: "agreements", label: "Agreements" },
  { key: "activity", label: "Activity" }, { key: "waitlist", label: "Waitlist" },
];

function AdminShell({ onSignOut }: { onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>("landlords");
  return (
    <>
      <div className="bar2">
        <h1>Admin</h1>
        <button className="bt" onClick={onSignOut}>Sign out</button>
      </div>
      <div className="adm-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "adm-tab on" : "adm-tab"} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>
      {tab === "landlords" && <LandlordsTab />}
      {tab === "plans" && <PlansTab />}
      {tab === "agreements" && <AgreementsTab />}
      {tab === "activity" && <ActivityTab />}
      {tab === "waitlist" && <WaitlistTab />}
    </>
  );
}

function WaitlistTab() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [role, setRole] = useState<"all" | Role>("all");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("waitlist")
      .select("id,name,phone,email,role,created_at,contacted_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (e) return setError("Couldn’t load the list. Sign out and in again.");
    setError("");
    setRows(data as Row[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (role === "all" || r.role === role) &&
        (!s || r.name.toLowerCase().includes(s) || r.phone.includes(s) || (r.email ?? "").includes(s)),
    );
  }, [rows, q, role]);

  const stats = useMemo(() => {
    const all = rows ?? [];
    const today = new Date().toDateString();
    return {
      total: all.length,
      today: all.filter((r) => new Date(r.created_at).toDateString() === today).length,
      landlord: all.filter((r) => r.role === "landlord").length,
      agent: all.filter((r) => r.role === "agent").length,
      tenant: all.filter((r) => r.role === "tenant").length,
      email: all.filter((r) => r.email).length,
    };
  }, [rows]);

  async function markContacted(id: string) {
    const when = new Date().toISOString();
    const { error: e } = await supabase.from("waitlist").update({ contacted_at: when }).eq("id", id);
    if (e) return setError("Couldn’t update that entry.");
    setRows((rs) => (rs ?? []).map((r) => (r.id === id ? { ...r, contacted_at: when } : r)));
  }

  async function remove(r: Row) {
    if (!window.confirm(`Permanently delete ${r.name} from the waitlist?`)) return;
    const { error: e } = await supabase.from("waitlist").delete().eq("id", r.id);
    if (e) return setError("Couldn’t delete that entry.");
    setRows((rs) => (rs ?? []).filter((x) => x.id !== r.id));
  }

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{stats.total}</b>Total</div>
        <div className="stat"><b>{stats.today}</b>Today</div>
        <div className="stat"><b>{stats.landlord}</b>Landlords</div>
        <div className="stat"><b>{stats.agent}</b>Agents</div>
        <div className="stat"><b>{stats.tenant}</b>Tenants</div>
        <div className="stat"><b>{stats.email}</b>With email</div>
      </div>
      <div className="tools">
        <input type="search" placeholder="Search name, phone or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select value={role} onChange={(e) => setRole(e.target.value as "all" | Role)} aria-label="Filter by role">
          <option value="all">All roles</option>
          <option value="landlord">Landlords</option>
          <option value="agent">Agents</option>
          <option value="tenant">Tenants</option>
        </select>
        <button className="bt" onClick={() => exportCsv(shown)} disabled={shown.length === 0}>Export CSV</button>
      </div>
      <p className="msg" role="alert">{error}</p>
      <div className="tablewrap">
        <table>
          <thead>
            <tr><th>Name</th><th>WhatsApp</th><th>Email</th><th>Role</th><th>Joined</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={7}>Loading…</td></tr>}
            {rows !== null && shown.length === 0 && <tr><td colSpan={7}>No entries found.</td></tr>}
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.phone}</td>
                <td>{r.email ?? "—"}</td>
                <td>{r.role}</td>
                <td>{new Date(r.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td><span className={r.contacted_at ? "tag" : "tag no"}>{r.contacted_at ? "Contacted" : "New"}</span></td>
                <td>
                  <div className="acts">
                    <a className="bt mini" href={`https://wa.me/${r.phone.slice(1)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                    {!r.contacted_at && <button className="bt mini" onClick={() => void markContacted(r.id)}>Mark contacted</button>}
                    <button className="bt mini danger" onClick={() => void remove(r)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
