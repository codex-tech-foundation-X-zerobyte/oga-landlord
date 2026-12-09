import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./client";
import { adminError } from "./adminApi";
import { ADMIN_SECTIONS, OL_ADMIN_START_KEY, OL_ADMIN_THEME_KEY } from "./sections";

// Settings for the person using the admin pages: start page, appearance,
// password, two-step status (read-only) and a connection check. Ported from
// Zerøbyte's AdminSettings.
//
// Start page and appearance are remembered on this device only, under the
// keys the shell owns (sections.ts: OL_ADMIN_START_KEY /
// OL_ADMIN_THEME_KEY). The shell reads the start page when the admin signs
// in. Appearance is saved the same way; the admin pages currently follow the
// device setting, so a light/dark choice only takes effect once the shell
// applies it — the note below says so.
//
// Two-step sign-in is NOT set up here: enrolment happens at sign-in, in
// AdminApp. This screen only shows whether it is set up, the same way
// Zerøbyte's AdminTwoFactorCard reads the status.

// The start page is a section id from the registry; Profile and Settings
// are left out — nobody starts the console there.
const START_OPTIONS = ADMIN_SECTIONS.filter((s) => s.id !== "profile" && s.id !== "settings");

const startLabel = (id: string) => ADMIN_SECTIONS.find((s) => s.id === id)?.label ?? "Landlords";

const readStored = (key: string) => {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};

const store = (key: string, value: string) => {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage may be blocked; the setting just won't be remembered.
  }
};

export default function AdminSettings() {
  const [email, setEmail] = useState("");
  const [start, setStart] = useState(() => readStored(OL_ADMIN_START_KEY));
  const [theme, setTheme] = useState(() => readStored(OL_ADMIN_THEME_KEY) || "system");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [connection, setConnection] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void (async () => {
      const [{ data: userData }, { data: factors }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.mfa.listFactors(),
      ]);
      setEmail(userData.user?.email ?? "");
      setEnrolled((factors?.totp.length ?? 0) > 0);
    })();
  }, []);

  function chooseStart(value: string) {
    setStart(value);
    store(OL_ADMIN_START_KEY, value);
    setMessage(value ? `The admin pages will open on ${startLabel(value)} next time you sign in.` : "The admin pages will open on Landlords next time you sign in.");
  }

  function chooseTheme(value: string) {
    setTheme(value);
    store(OL_ADMIN_THEME_KEY, value === "system" ? "" : value);
    // Best effort until the shell applies the choice: colorScheme only steers
    // the browser's own controls, the pages themselves follow the device.
    document.documentElement.style.colorScheme = value === "system" ? "" : value;
    setMessage(
      value === "system"
        ? "Appearance follows your device setting."
        : `Appearance saved as ${value}. The admin pages still follow your device setting until the shell applies this choice.`,
    );
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < 10) return setMessage("Use at least 10 characters for the new password.");
    if (password !== confirm) return setMessage("The two passwords are not the same.");
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMessage(adminError(error) === "Something went wrong. Please try again." ? "The password could not be changed. Sign out and in again, then try again." : adminError(error));
    setPassword("");
    setConfirm("");
    setMessage("Password changed. Use the new one the next time you sign in.");
  }

  async function checkConnection() {
    setChecking(true);
    setConnection("");
    const started = performance.now();
    const { data, error } = await supabase.rpc("is_admin");
    const ms = Math.round(performance.now() - started);
    setChecking(false);
    if (error) return setConnection("Couldn’t reach the database. Check your connection and try again.");
    setConnection(data === true ? `Connected. Your admin access is working (answered in ${ms} ms).` : "Connected, but this account is not listed as an admin.");
  }

  return (
    <>
      <p className="adm-note">Signed in as {email || "—"}. These choices are remembered on this device only.</p>
      <p className="msg" role="status">{message}</p>
      <div className="adm-grid">
        <section className="adm-card" aria-labelledby="set-start">
          <div className="adm-head"><h2 id="set-start">Start page</h2></div>
          <label>Open this section when I sign in
            <select value={start} onChange={(e) => chooseStart(e.target.value)}>
              <option value="">Landlords (first section)</option>
              {START_OPTIONS.filter((s) => s.id !== "landlords").map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
          <p className="adm-note">This choice is remembered on this device only.</p>
        </section>

        <section className="adm-card" aria-labelledby="set-look">
          <div className="adm-head"><h2 id="set-look">Appearance</h2></div>
          <label>Theme
            <select value={theme} onChange={(e) => chooseTheme(e.target.value)}>
              <option value="system">Follow my device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <p className="adm-note">The admin pages follow your device setting for now; a light or dark choice is saved and will apply once the shell reads it.</p>
        </section>

        <section className="adm-card" aria-labelledby="set-password">
          <div className="adm-head"><h2 id="set-password">Password</h2></div>
          <form onSubmit={changePassword}>
            <label>New password
              <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>Type it again
              <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            <div className="acts">
              <button className="bt dark" type="submit" disabled={busy || !password}>{busy ? "Saving…" : "Change password"}</button>
            </div>
          </form>
        </section>

        <section className="adm-card" aria-labelledby="set-2fa">
          <div className="adm-head"><h2 id="set-2fa">Two-step sign-in</h2></div>
          <p className="adm-note">
            {enrolled === null
              ? "Checking…"
              : enrolled
                ? "An authenticator app is set up on your account. You will be asked for a code each time you sign in."
                : "Not set up yet. A stolen password alone should never be enough to open the admin pages — set it up when you sign in."}
          </p>
          <p className="adm-note">Two-step sign-in is set up at sign-in, not here.</p>
        </section>

        <section className="adm-card" aria-labelledby="set-connection">
          <div className="adm-head"><h2 id="set-connection">Connection</h2></div>
          <p className="adm-note">Checks that the admin pages can reach the database and that this account is listed as an admin.</p>
          <div className="acts">
            <button className="bt" type="button" disabled={checking} onClick={() => void checkConnection()}>
              {checking ? "Checking…" : "Check connection"}
            </button>
          </div>
          {connection && <p className="msg" role="status">{connection}</p>}
        </section>
      </div>
    </>
  );
}
