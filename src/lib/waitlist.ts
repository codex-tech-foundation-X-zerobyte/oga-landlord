import type { Role } from "./validation";

export interface WaitlistInput {
  name: string;
  phone: string;
  email?: string;
  role: Role;
  consent: true;
  website: string; // honeypot: real users leave this empty
  turnstileToken: string;
}

export type WaitlistResult = { ok: true } | { ok: false; message: string };

const URL_BASE = import.meta.env.VITE_SUPABASE_URL;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export async function joinWaitlist(input: WaitlistInput): Promise<WaitlistResult> {
  if (!URL_BASE || !ANON_KEY) {
    return { ok: false, message: "The waitlist isn’t available right now. Please try again later." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${URL_BASE}/functions/v1/join-waitlist`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
      },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    if (res.ok) return { ok: true };
    if (res.status === 429) return { ok: false, message: "Too many attempts. Please try again in an hour." };
    if (res.status === 400) return { ok: false, message: "Please check your details and try again." };
    return { ok: false, message: "Something went wrong. Please try again." };
  } catch {
    return { ok: false, message: "We couldn’t reach the server. Check your connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}
