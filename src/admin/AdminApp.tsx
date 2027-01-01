import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Icon } from "../components/Icons";
import { LogoMark } from "../components/Logo";
import { Turnstile } from "../components/Turnstile";
import { currentTheme, setTheme } from "../theme";
import { AdminCommandPalette } from "./AdminCommandPalette";
import { supabase } from "./client";
import { ADMIN_GROUPS, ADMIN_PINNED, ADMIN_SECTIONS, OL_ADMIN_SIDEBAR_KEY, OL_ADMIN_START_KEY, OL_ADMIN_THEME_KEY, sectionById, sectionBySlug, type AdminSectionDef, type AdminSectionId } from "./sections";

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
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMsg("");
    const { error } = await supabase.auth.signInWithPassword({
      email: String(f.get("email") ?? "").trim(),
      password: String(f.get("password") ?? ""),
      options: { captchaToken: captcha },
    });
    setBusy(false);
    if (error) { setCaptchaReset((k) => k + 1); return setMsg("Sign-in failed. Check your details and try again."); }
    onDone();
  }

  return (
    <form className="card2" onSubmit={submit}>
      <span className="adm-brand"><LogoMark size={64} /></span>
      <h1>Admin sign-in</h1>
      <p className="muted">For administrators only. Landlords, agents and tenants sign in on the main log in page.</p>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
      <button className="bt dark" type="submit" disabled={busy || !captcha}>Sign in</button>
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
      {mode === "enroll" && <p className="muted">This page is for administrators only. Setting up two-step sign-in does not make an account an administrator; the owner has to add it to the admin list.</p>}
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

// ---------- Admin shell ----------
// Samuel's approved Calm Ledger preview: 236px white sidebar with Overview /
// Landlords / Payments / Plans / System at the top, every other admin
// function grouped underneath, identity foot, serif page heading with no
// breadcrumb or command bar (the ⌘K palette still opens by keyboard and from
// the sidebar foot), and a phone top bar + Overview/Landlords/Payments/More
// bottom nav. Deep-linked addresses, theme toggle and badges stay.
// The sign-in / two-step / idle sign-out flow above is untouched.

/** The saved choice, otherwise the device setting. Oga defaults to the device, not forced dark. */
function initialDark(): boolean {
  try {
    const site = window.localStorage.getItem("oga-theme");
    if (site === "dark" || site === "light") return site === "dark";
    const saved = window.localStorage.getItem(OL_ADMIN_THEME_KEY);
    if (saved) return saved === "dark";
    return currentTheme() === "dark";
  } catch {
    return false;
  }
}

function sectionIdFromPath(): AdminSectionId | null {
  const slug = window.location.pathname.split("/").filter(Boolean).slice(-1)[0] ?? "";
  return sectionBySlug(slug)?.id ?? null;
}

const QUICK_SECTIONS: AdminSectionId[] = ["overview", "landlords", "revenue"];

function AdminShell({ onSignOut }: { onSignOut: () => void }) {
  const [section, setSection] = useState<AdminSectionId>(() => {
    const fromPath = sectionIdFromPath();
    if (fromPath) return fromPath;
    const saved = window.localStorage.getItem(OL_ADMIN_START_KEY);
    return ADMIN_SECTIONS.find((item) => item.id === saved)?.id ?? "overview";
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(OL_ADMIN_SIDEBAR_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dark, setDark] = useState(initialDark);
  const [pastDue, setPastDue] = useState(0);
  const [openMaintenance, setOpenMaintenance] = useState(0);
  const [payoutsWaiting, setPayoutsWaiting] = useState(0);
  const [adminEmail, setAdminEmail] = useState("");

  const changeTheme = (e: MouseEvent<HTMLButtonElement>) => {
    const next = !dark;
    const box = e.currentTarget.getBoundingClientRect();
    setTheme(next ? "dark" : "light", { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    setDark(next);
    try {
      window.localStorage.setItem(OL_ADMIN_THEME_KEY, next ? "dark" : "light");
    } catch {
      /* storage unavailable */
    }
  };

  // Badges for the sidebar, as previewed: past-due landlords on Landlords,
  // payout accounts awaiting verification on Payments, open repairs on
  // Maintenance. Quietly stays at zero if a count cannot be read.
  useEffect(() => {
    supabase.rpc("admin_overview").then(({ data }) => {
      const row = (Array.isArray(data) ? data[0] : data ?? {}) as Record<string, unknown>;
      if (typeof row.out_past_due === "number") setPastDue(row.out_past_due);
      if (typeof row.out_open_maintenance === "number") setOpenMaintenance(row.out_open_maintenance);
    });
    supabase.rpc("admin_list_payout_accounts").then(({ data }) => {
      if (Array.isArray(data)) {
        setPayoutsWaiting(data.filter((row) => (row as { out_status?: unknown }).out_status === "waiting").length);
      }
    });
    supabase.auth.getUser().then(({ data }) => setAdminEmail(data.user?.email ?? ""));
  }, []);

  useEffect(() => {
    const onPop = () => setSection(sectionIdFromPath() ?? "overview");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      window.localStorage.setItem(OL_ADMIN_SIDEBAR_KEY, String(next));
    } catch {
      /* storage unavailable */
    }
  };

  const selectSection = (next: AdminSectionId) => {
    if (next !== section) window.history.pushState({}, "", `/admin/${sectionById(next).slug}`);
    try {
      window.localStorage.setItem(OL_ADMIN_START_KEY, next);
    } catch {
      /* storage unavailable */
    }
    setSection(next);
    setMobileNavOpen(false);
  };

  const badgeFor = (id: AdminSectionId) =>
    id === "landlords" ? pastDue : id === "revenue" ? payoutsWaiting : id === "maintenance" ? openMaintenance : 0;
  const def = sectionById(section);
  const SectionComponent = def.component;
  const alertCount = pastDue + payoutsWaiting + openMaintenance;
  const initials =
    adminEmail
      .split("@")[0]
      .split(/[^a-zA-Z]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "A";

  const navItem = (item: AdminSectionDef) => {
    const badge = badgeFor(item.id);
    return (
      <button
        key={item.id}
        type="button"
        className={`ol-item${section === item.id ? " active" : ""}`}
        onClick={() => selectSection(item.id)}
        title={sidebarCollapsed ? item.label : undefined}
        aria-label={item.label}
        aria-current={section === item.id ? "page" : undefined}
      >
        <Icon name={item.icon} size={18} />
        <span className="ol-name">{item.label}</span>
        {badge > 0 && <b className="ol-badge">{badge > 9 ? "9+" : badge}</b>}
      </button>
    );
  };

  return (
    <div className={`adm-shell${dark ? " ol-dark" : ""}${sidebarCollapsed ? " ol-collapsed" : ""}${mobileNavOpen ? " ol-mobile-nav-open" : ""}`}>
      <button type="button" className="ol-backdrop" aria-label="Close admin navigation" onClick={() => setMobileNavOpen(false)} />
      <aside className="ol-side" aria-label="Admin navigation">
        <div className="ol-brand">
          <span className="ol-logo">
            <LogoMark size={34} />
          </span>
          <span className="ol-brand-text">
            <strong>Admin</strong>
          </span>
          <button type="button" className="ol-collapse" onClick={toggleSidebar} aria-label={sidebarCollapsed ? "Expand admin sidebar" : "Collapse admin sidebar"}>
            {sidebarCollapsed ? <Icon name="next" size={16} /> : <Icon name="prev" size={16} />}
          </button>
        </div>
        <nav className="ol-nav" aria-label="Admin sections">
          {ADMIN_PINNED.map(navItem)}
          {ADMIN_GROUPS.map((group) => (
            <div className="ol-group" key={group.label}>
              <p className="ol-side-h">{group.label}</p>
              {group.items.map(navItem)}
            </div>
          ))}
        </nav>
        <div className="ol-foot">
          <div className="ol-identity">
            <span className="ol-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="ol-identity-text" title={adminEmail || undefined}>
              <b>{adminEmail ? adminEmail.split("@")[0] : "Admin"}</b>
              <small>Admin</small>
            </span>
            <button type="button" className="ol-icon-btn" onClick={() => setPaletteOpen(true)} aria-label="Jump to a section or search" title="Jump to a section (⌘K)">
              <Icon name="search" size={16} />
            </button>
            <button
              type="button"
              className="ol-icon-btn"
              onClick={changeTheme}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              title={dark ? "Light mode" : "Dark mode"}
            >
              <Icon name={dark ? "sun" : "moon"} size={16} />
            </button>
          </div>
          <div className="ol-foot-actions">
            <a className="ol-foot-btn" href="/">
              <Icon name="arrow" size={15} />
              <span>Return to app</span>
            </a>
            <button type="button" className="ol-foot-btn" onClick={onSignOut}>
              <Icon name="logout" size={15} />
              <span>Sign out</span>
            </button>
          </div>
          <p className="ol-note">You sign out automatically after 15 minutes without activity.</p>
        </div>
      </aside>
      <main className="ol-main">
        {/* Phone top bar, as previewed; hidden on desktop where the sidebar carries the brand. */}
        <header className="ol-top">
          <span className="ol-top-logo">
            <LogoMark size={30} />
          </span>
          <span className="ol-top-title">Oga Landlord Admin</span>
          <span className="ol-grow" />
          <button
            type="button"
            className="ol-icon-btn ol-bell"
            onClick={() => selectSection("overview")}
            aria-label={alertCount > 0 ? `Admin alerts: ${alertCount} need attention` : "Admin alerts"}
          >
            <Icon name="bell" size={18} />
            {alertCount > 0 && <span className="ol-bell-dot" aria-hidden="true" />}
          </button>
          <button type="button" className="ol-avatar ol-avatar-btn" onClick={() => selectSection("profile")} aria-label="My profile">
            {initials}
          </button>
        </header>
        <div className="ol-page" key={section}>
          <div className="ol-page-head">
            <div className="ol-title-row">
              <h1>{def.title}</h1>
              <p className="ol-sub">{def.subtitle}</p>
            </div>
            <div className="ol-header-actions" id="ol-header-actions" />
          </div>
          <Suspense
            fallback={
              <section className="ol-card wide" aria-busy="true">
                <div className="ol-aempty">Loading…</div>
              </section>
            }
          >
            <SectionComponent onOpenSection={selectSection} />
          </Suspense>
        </div>
      </main>
      <nav className="ol-tabbar" aria-label="Quick navigation">
        {QUICK_SECTIONS.map((id) => {
          const item = sectionById(id);
          const badge = badgeFor(id);
          return (
            <button key={id} type="button" className={`ol-tab${section === id && !mobileNavOpen ? " active" : ""}`} onClick={() => selectSection(id)}>
              <span className="ol-tab-icon">
                <Icon name={item.icon} size={21} />
                {badge > 0 && <b>{badge > 9 ? "9+" : badge}</b>}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
        <button type="button" className={`ol-tab${mobileNavOpen ? " active" : ""}`} onClick={() => setMobileNavOpen(!mobileNavOpen)} aria-label="Open admin navigation">
          <span className="ol-tab-icon">
            <Icon name="menu" size={21} />
          </span>
          <span>More</span>
        </button>
      </nav>
      <AdminCommandPalette
        open={paletteOpen}
        sections={ADMIN_SECTIONS}
        onClose={() => setPaletteOpen(false)}
        onPick={(id) => {
          setPaletteOpen(false);
          selectSection(id);
        }}
      />
    </div>
  );
}

export function WaitlistTab() {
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
