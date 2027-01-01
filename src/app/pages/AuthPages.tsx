import { ThemeToggle } from "../../components/ThemeToggle";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icons";
import { LogoCrest, LogoMark } from "../../components/Logo";
import { useAuth } from "../AuthProvider";
import { authError, friendlyError } from "../lib/errors";
import { cleanCode, codeFromHash, groupCode, looksLikeCode } from "../lib/tenantPortal";
import { supabase } from "../supabase";
import { DexSignInButton } from "../DexSignIn";
import { Turnstile } from "../../components/Turnstile";

function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="ap authsplit">
      <span className="themecorner"><ThemeToggle /></span>
      <aside className="authside">
        <Link className="authcrest" to="/" aria-label="Oga Landlord home"><LogoCrest size={200} /></Link>
        <div>
          <h2>Rent, without the <em>awkward calls.</em></h2>
          <ul>
            <li><span className="sic gold"><Icon name="wallet" size={18} /></span>Track every flat, payment and balance</li>
            <li><span className="sic gold"><Icon name="receipt" size={18} /></span>Numbered receipts in one tap</li>
            <li><span className="sic gold"><Icon name="bell" size={18} /></span>Friendly reminders, ready for WhatsApp</li>
          </ul>
        </div>
        <p>Free during beta. Made in Enugu, Nigeria.</p>
      </aside>
      <div className="authmain">
        <div className="card auth">
          <Link className="logo only-mobile" to="/"><LogoMark size={44} />Oga Landlord</Link>
          <h1>{title}</h1>
          {children}
          {footer && <p className="alt">{footer}</p>}
        </div>
      </div>
    </div>
  );
}

function useRedirectIfSignedIn() {
  const { loading, session } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && session) navigate("/app", { replace: true });
  }, [loading, session, navigate]);
}

const strongEnough = (p: string) => p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p);

export function Login() {
  useRedirectIfSignedIn();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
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
    if (error) { setCaptchaReset((k) => k + 1); setMsg(authError(error)); }
  }

  return (
    <AuthLayout title="Welcome back" footer={<>New here? <Link to="/signup">Create an account</Link></>}>
      <form onSubmit={onSubmit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
        <button className="bt dark" type="submit" disabled={busy || !captcha}>{busy ? "Signing in…" : "Log in"}</button>
        <p className="msg" role="status">{msg}</p>
      </form>
      <DexSignInButton returnPath="/app" />
      <p className="alt"><Link to="/forgot">Forgot your password?</Link></p>
    </AuthLayout>
  );
}

function CheckEmail({ email, onWrongAddress }: { email: string; onWrongAddress: () => void }) {
  const [wait, setWait] = useState(60);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setNote("");
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/login`, captchaToken: captcha } });
    setBusy(false);
    setCaptchaReset((k) => k + 1);
    if (error) return setNote(authError(error));
    setNote("Sent again. It can take a minute to arrive.");
    setWait(60);
  }

  return (
    <AuthLayout title="Check your email" footer={<>Already confirmed? <Link to="/login">Log in</Link></>}>
      <p>We sent a confirmation link to <strong>{email}</strong>. Open it, then log in.</p>
      <ul className="tips">
        <li>It can take a minute or two to arrive.</li>
        <li>Look in your spam, junk or promotions folder.</li>
        <li>If you already have an account with this email, <Link to="/login">log in</Link> or <Link to="/forgot">reset your password</Link> instead. No new email is sent in that case.</li>
      </ul>
      {note && <p className="msg ok" role="status">{note}</p>}
      <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
      <div className="row">
        <button className="bt dark" type="button" onClick={() => void resend()} disabled={busy || wait > 0 || !captcha}>
          {wait > 0 ? `Send again in ${wait}s` : busy ? "Sending…" : "Send the email again"}
        </button>
        <button className="bt" type="button" onClick={onWrongAddress}>Use a different email</button>
      </div>
    </AuthLayout>
  );
}

export function Signup() {
  useRedirectIfSignedIn();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const role = String(f.get("role"));
    const name = String(f.get("name") ?? "").trim().replace(/\s+/g, " ");
    const password = String(f.get("password") ?? "");
    if (role !== "landlord" && role !== "agent") return setMsg("Please choose landlord or agent.");
    if (name.length < 2 || name.length > 120) return setMsg("Please enter your full name.");
    if (!strongEnough(password)) return setMsg("Use at least 10 characters, with letters and numbers.");
    if (password !== String(f.get("confirm"))) return setMsg("The two passwords don’t match.");
    if (f.get("agree") !== "on") return setMsg("Please agree to the terms and the privacy policy to continue.");

    setBusy(true);
    setMsg("");
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { role, full_name: name }, emailRedirectTo: `${window.location.origin}/login`, captchaToken: captcha },
    });
    setBusy(false);
    if (error) { setCaptchaReset((k) => k + 1); return setMsg(authError(error)); }
    setSentTo(email);
  }

  if (sentTo) return <CheckEmail email={sentTo} onWrongAddress={() => setSentTo(null)} />;
  return (
    <AuthLayout title="Create your account" footer={<>Already have an account? <Link to="/login">Log in</Link></>}>
      <form onSubmit={onSubmit}>
        <fieldset>
          <legend>I am a</legend>
          <div className="rolepick">
            <label><input type="radio" name="role" value="landlord" defaultChecked /><span><b>Landlord</b><span>I own or manage my own properties and tenants. Free during beta.</span></span></label>
            <label><input type="radio" name="role" value="agent" /><span><b>Agent or caretaker</b><span>I manage properties for landlords who connect me with a Connect ID.</span></span></label>
          </div>
          <p className="muted">Tenants join with an invite code from their landlord, on the <Link to="/join">tenant join page</Link>.</p>
        </fieldset>
        <label>Full name<input name="name" autoComplete="name" maxLength={120} required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required /></label>
        <label className="radio"><input type="checkbox" name="agree" /> <span>I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">terms</a> and the <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>.</span></label>
        <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
        <button className="bt dark" type="submit" disabled={busy || !captcha}>{busy ? "Creating…" : "Create account"}</button>
        <p className="msg" role="status">{msg}</p>
      </form>
    </AuthLayout>
  );
}

const CODE_KEY = "oga.joincode";
function rememberedCode(): string {
  try { return localStorage.getItem(CODE_KEY) ?? ""; } catch { return ""; }
}
function rememberCode(code: string) {
  try { if (code) localStorage.setItem(CODE_KEY, code); else localStorage.removeItem(CODE_KEY); } catch { /* storage may be blocked; the person can type the code again */ }
}

/** Tenants create a login here with the invite code their landlord sent. The code is checked after they sign in. */
export function Join() {
  useRedirectIfSignedIn();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const [code] = useState(() => {
    const fromLink = codeFromHash(window.location.hash);
    if (fromLink) {
      rememberCode(fromLink);
      window.history.replaceState(null, "", window.location.pathname); // take the code out of the address bar
      return fromLink;
    }
    return cleanCode(rememberedCode());
  });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const name = String(f.get("name") ?? "").trim().replace(/\s+/g, " ");
    const password = String(f.get("password") ?? "");
    const typed = String(f.get("code") ?? "");
    if (!looksLikeCode(typed)) return setMsg("Enter the 16-character invite code your landlord sent you.");
    if (name.length < 2 || name.length > 120) return setMsg("Please enter your full name.");
    if (!strongEnough(password)) return setMsg("Use at least 10 characters, with letters and numbers.");
    if (password !== String(f.get("confirm"))) return setMsg("The two passwords don’t match.");
    if (f.get("agree") !== "on") return setMsg("Please agree to the terms and the privacy policy to continue.");

    setBusy(true);
    setMsg("");
    rememberCode(cleanCode(typed));
    // No role is sent: a tenant account gets no profile until a valid invite code is accepted.
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}/login`, captchaToken: captcha },
    });
    setBusy(false);
    if (error) { setCaptchaReset((k) => k + 1); return setMsg(authError(error)); }
    setSentTo(email);
  }

  if (sentTo) return <CheckEmail email={sentTo} onWrongAddress={() => setSentTo(null)} />;
  return (
    <AuthLayout title="Join as a tenant" footer={<>Already have a login? <Link to="/login">Log in</Link></>}>
      <p className="muted">Your landlord sent you an invite code. Use it to create your login.</p>
      <form onSubmit={onSubmit}>
        <label>Invite code<input name="code" defaultValue={groupCode(code)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" required /></label>
        <label>Full name<input name="name" autoComplete="name" maxLength={120} required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required /></label>
        <label className="radio"><input type="checkbox" name="agree" /> <span>I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">terms</a> and the <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>.</span></label>
        <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
        <button className="bt dark" type="submit" disabled={busy || !captcha}>{busy ? "Creating…" : "Create my login"}</button>
        <p className="msg" role="status">{msg}</p>
      </form>
    </AuthLayout>
  );
}

/** Shown to a signed-in person who has no profile yet: this is where a tenant enters their invite code. */
export function ClaimInvite() {
  const { refresh, signOut } = useAuth();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const saved = cleanCode(rememberedCode());

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typed = String(new FormData(e.currentTarget).get("code") ?? "");
    if (!looksLikeCode(typed)) return setMsg("Enter the 16-character invite code your landlord sent you.");
    setBusy(true);
    setMsg("");
    const { data, error } = await supabase.rpc("claim_tenant_invite", { p_code: cleanCode(typed) });
    if (error) { setBusy(false); return setMsg(friendlyError(error)); }
    if (data !== true) {
      setBusy(false);
      return setMsg("That code didn’t work. It may have been used, replaced by a newer one, or expired. Ask your landlord for a new code.");
    }
    rememberCode("");
    await refresh();
    setBusy(false);
  }

  return (
    <AuthLayout title="Enter your invite code" footer={<>Not a tenant? <button className="linkbtn" type="button" onClick={() => void signOut()}>Sign out</button></>}>
      <p className="muted">Your login is ready. One last step: enter the invite code your landlord sent you.</p>
      <form onSubmit={onSubmit}>
        <label>Invite code<input name="code" defaultValue={groupCode(saved)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" required /></label>
        <button className="bt dark" type="submit" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
        <p className="msg" role="status">{msg}</p>
      </form>
      <p className="alt"><Link to="/admin">Administrator? Go to the admin page.</Link></p>
    </AuthLayout>
  );
}

export function Forgot() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset`, captchaToken: captcha });
    setBusy(false);
    setSent(true); // same message whether or not the email exists
  }

  if (sent) {
    return (
      <AuthLayout title="Check your email">
        <p>If that email has an account, we’ve sent a link to choose a new password.</p>
        <p className="alt"><Link to="/login">Back to log in</Link></p>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Reset your password" footer={<Link to="/login">Back to log in</Link>}>
      <form onSubmit={onSubmit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <Turnstile onToken={setCaptcha} />
        <button className="bt dark" type="submit" disabled={busy || !captcha}>Send reset link</button>
      </form>
    </AuthLayout>
  );
}

export function Reset() {
  const { loading, session } = useAuth();
  const navigate = useNavigate();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password") ?? "");
    if (!strongEnough(password)) return setMsg("Use at least 10 characters, with letters and numbers.");
    if (password !== String(f.get("confirm"))) return setMsg("The two passwords don’t match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg(authError(error));
    navigate("/app", { replace: true });
  }

  if (loading) return <AuthLayout title="One moment…"><p>Checking your link…</p></AuthLayout>;
  if (!session) {
    return (
      <AuthLayout title="This link has expired" footer={<Link to="/forgot">Request a new link</Link>}>
        <p>Reset links work once and expire after a short time.</p>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={onSubmit}>
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required /></label>
        <button className="bt dark" type="submit" disabled={busy}>Save password</button>
        <p className="msg" role="status">{msg}</p>
      </form>
    </AuthLayout>
  );
}
