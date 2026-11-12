// Supabase Edge Function (Deno): join-waitlist
// Secrets required: ALLOWED_ORIGINS (comma-separated), IP_HASH_SALT, TURNSTILE_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const SALT = Deno.env.get("IP_HASH_SALT") ?? "";
const TS_SECRET = Deno.env.get("TURNSTILE_SECRET") ?? "";
const TS_ACTION = "waitlist";
// Hostnames Turnstile may report, taken from the allowed origins (e.g. "oga.ng", "localhost").
const ALLOWED_HOSTS = ALLOWED.map((o) => {
  try { return new URL(o).hostname; } catch { return ""; }
}).filter(Boolean);
const MAX_BODY_BYTES = 2048;
const MAX_PER_HOUR = 5;
const ROLES = ["landlord", "agent", "tenant"];

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function headers(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

function reply(origin: string, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}

function cleanName(raw: string): string | null {
  const n = raw.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return n.length >= 2 && n.length <= 80 ? n : null;
}

function normalizePhone(raw: string): string | null {
  const d = raw.replace(/[\s\-()]/g, "");
  let n: string;
  if (d.startsWith("+234")) n = d;
  else if (d.startsWith("234")) n = `+${d}`;
  else if (d.startsWith("0")) n = `+234${d.slice(1)}`;
  else return null;
  return /^\+234[789][01]\d{8}$/.test(n) ? n : null;
}

/** undefined = invalid, null = not provided, string = valid. */
function cleanEmail(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  const e = raw.normalize("NFKC").trim().toLowerCase();
  return e.length <= 254 && /^[^\s@\u0000-\u001f]+@[^\s@\u0000-\u001f]+\.[^\s@\u0000-\u001f]{2,}$/.test(e) ? e : undefined;
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verifies the Turnstile token with Cloudflare. Fails closed on any problem. */
async function verifyTurnstile(token: unknown, ip: string): Promise<boolean> {
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;
  const form = new URLSearchParams({ secret: TS_SECRET, response: token });
  if (ip !== "unknown") form.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const out = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
    // The hostname and action checks matter if the widget or secret is shared with another project.
    return out.success === true && out.action === TS_ACTION &&
      typeof out.hostname === "string" && ALLOWED_HOSTS.includes(out.hostname);
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED.includes(origin)) {
    return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
  }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== "POST") return reply(origin, 405, { error: "method_not_allowed" });
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    return reply(origin, 415, { error: "unsupported_media_type" });
  }
  if (!SALT || !TS_SECRET) {
    console.error("IP_HASH_SALT or TURNSTILE_SECRET is not set");
    return reply(origin, 500, { error: "server_error" });
  }

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return reply(origin, 413, { error: "too_large" });

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(origin, 400, { error: "invalid" });
  }

  // Honeypot: bots fill the hidden field. Pretend it worked, store nothing.
  if (typeof body.website === "string" && body.website.length > 0) return reply(origin, 200, { ok: true });

  const name = typeof body.name === "string" ? cleanName(body.name) : null;
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  const role = typeof body.role === "string" && ROLES.includes(body.role) ? body.role : null;
  const email = cleanEmail(body.email);
  if (!name || !phone || !role || email === undefined || body.consent !== true) return reply(origin, 400, { error: "invalid" });

  // Bot check first, so bots never reach the database. cf-connecting-ip is set by the platform edge, not the client.
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "unknown";
  if (!(await verifyTurnstile(body.turnstileToken, ip))) return reply(origin, 400, { error: "invalid" });

  // Rate limit per hashed IP.
  const ipHash = await sha256(`${SALT}:${ip}`);
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db
    .from("waitlist")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since);
  if (countError) {
    console.error("rate_limit_check_failed", countError.code);
    return reply(origin, 500, { error: "server_error" });
  }
  if ((count ?? 0) >= MAX_PER_HOUR) return reply(origin, 429, { error: "rate_limited" });

  const { error } = await db.from("waitlist").insert({ name, phone, email, role, ip_hash: ipHash });
  // Duplicate phone: report success so nobody can test which numbers are already registered.
  if (error && error.code !== "23505") {
    console.error("insert_failed", error.code);
    return reply(origin, 500, { error: "server_error" });
  }
  return reply(origin, 200, { ok: true });
});
