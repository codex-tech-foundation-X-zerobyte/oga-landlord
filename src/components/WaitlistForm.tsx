import { useState, type FormEvent } from "react";
import { LINKS } from "../content";
import { cleanEmail, cleanName, isRole, normalizePhone } from "../lib/validation";
import { joinWaitlist } from "../lib/waitlist";
import { Turnstile } from "./Turnstile";

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "done"; first: string }
  | { kind: "error"; message: string };

export function WaitlistForm() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status.kind === "sending") return;
    const f = new FormData(e.currentTarget);

    const name = cleanName(String(f.get("name") ?? ""));
    const phone = normalizePhone(String(f.get("phone") ?? ""));
    const email = cleanEmail(String(f.get("email") ?? ""));
    const role = String(f.get("role") ?? "");

    if (!name) return setStatus({ kind: "error", message: "Please enter your full name." });
    if (!phone) return setStatus({ kind: "error", message: "Enter a valid Nigerian WhatsApp number." });
    if (email === undefined) return setStatus({ kind: "error", message: "That email address doesn’t look right. You can also leave it blank." });
    if (!isRole(role)) return setStatus({ kind: "error", message: "Please choose who you are." });
    if (f.get("consent") !== "on") {
      return setStatus({ kind: "error", message: "Please agree to be contacted so we can reach you." });
    }
    if (!token) {
      return setStatus({ kind: "error", message: "Please complete the security check. If it doesn’t appear, refresh the page." });
    }

    setStatus({ kind: "sending" });
    const res = await joinWaitlist({
      name,
      phone,
      email: email ?? undefined,
      role,
      consent: true,
      website: String(f.get("website") ?? ""),
      turnstileToken: token,
    });
    if (!res.ok) setResetKey((k) => k + 1); // tokens are single-use
    setStatus(res.ok ? { kind: "done", first: name.split(" ")[0] ?? name } : { kind: "error", message: res.message });
  }

  if (status.kind === "done") {
    return (
      <div className="joined" role="status">
        <p className="done">You’re on the list, {status.first}.</p>
        <p>Want news the moment we open? Join our WhatsApp channel. It’s optional.</p>
        <a className="bt" href={LINKS.whatsappChannel} target="_blank" rel="noopener noreferrer">Join the WhatsApp channel</a>
        <p className="small">Follow Sephry Tech</p>
        <div className="follow">
          <a className="bt line" href={LINKS.x} target="_blank" rel="noopener noreferrer">X (Twitter)</a>
          <a className="bt line" href={LINKS.tiktok} target="_blank" rel="noopener noreferrer">TikTok</a>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <label>
        Full name
        <input name="name" autoComplete="name" placeholder="Chinedu Okeke" maxLength={80} required />
      </label>
      <label>
        WhatsApp number
        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 000 0000" maxLength={20} required />
      </label>
      <label>
        Email <span className="opt">(optional)</span>
        <input name="email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" maxLength={254} />
      </label>
      <label>
        I am a
        <select name="role" defaultValue="landlord">
          <option value="landlord">Landlord</option>
          <option value="agent">Agent or caretaker</option>
          <option value="tenant">Tenant</option>
        </select>
      </label>
      <div className="hp" aria-hidden="true">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <label className="check">
        <input name="consent" type="checkbox" />
        <span>I agree to be contacted about Oga Landlord on the details above. <a href="#privacy">Privacy notice</a></span>
      </label>
      <Turnstile onToken={setToken} resetKey={resetKey} />
      <button className="bt" type="submit" disabled={status.kind === "sending"}>
        {status.kind === "sending" ? "Joining…" : "Join the waitlist"}
      </button>
      <p className="msg" role="status" aria-live="polite">
        {status.kind === "error" ? status.message : ""}
      </p>
    </form>
  );
}
