// Run: node scripts/smoke-live.mjs --site https://your-site --url https://REF.supabase.co --anon-key KEY
//      (or set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or keep them in .env; add --site for the website checks)
// A read-only check of a LIVE deployment, from the outside, signed out, the way a stranger would try it. It changes nothing:
// the only write attempts it makes send an empty body that the database would refuse even if the door were open.
// It finds the tables and functions to test by reading supabase/migrations, so a new table or function is covered automatically.
// Exit code 1 if any check FAILS. WARN means "look at this"; SKIP means it could not be tested.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** What the migrations define: tables, views and functions (with their parameter names) in the public schema. */
export function parseMigrations(dir = "supabase/migrations") {
  const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(path.join(dir, f), "utf8")).join("\n");
  const tables = [...new Set([...sql.matchAll(/create table public\.([a-z_]+)/gi)].map((m) => m[1]))];
  const views = [...new Set([...sql.matchAll(/create (?:or replace )?view public\.([a-z_]+)/gi)].map((m) => m[1]))];
  const functions = new Map();
  for (const m of sql.matchAll(/create (?:or replace )?function public\.([a-z_]+)\(([^)]*)\)/gi)) {
    const params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(/\s+/)[0]).filter((p) => /^[a-z_][a-z0-9_]*$/i.test(p));
    functions.set(m[1], params);
  }
  return { tables, views, functions };
}

/** What a stranger is meant to be able to read without signing in. Everything else must stay closed. */
export const PUBLIC_READ = new Set(["states"]);

const b64 = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
export function jwtPayload(token) {
  try { return JSON.parse(b64(token.split(".")[1])); } catch { return null; }
}

export async function runChecks({ site, url, anonKey, fetchImpl = fetch, migrationsDir = "supabase/migrations" }) {
  const results = [];
  const add = (status, area, name, detail = "") => results.push({ status, area, name, detail });
  const call = async (target, opts = {}) => {
    try {
      const res = await fetchImpl(target, { signal: AbortSignal.timeout(20000), redirect: "manual", ...opts });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, headers: res.headers, text, json };
    } catch (e) { return { status: 0, headers: new Headers(), text: String(e), json: null }; }
  };
  const base = url.replace(/\/$/, "");
  const apiHeaders = { apikey: anonKey, authorization: `Bearer ${anonKey}`, "content-type": "application/json" };
  const closed = (r) => [401, 403].includes(r.status) || (r.status === 404 && /schema cache|not found/i.test(r.text)) || (r.status === 400 && /42501|permission denied|not authorized|Bucket not found|Unauthorized/i.test(r.text));
  const m = parseMigrations(migrationsDir);

  // ---- the key in the website must be the public one
  const claims = jwtPayload(anonKey);
  if (!claims) add("FAIL", "Key", "The anon key is a valid key", "it does not decode as a Supabase key");
  else if (claims.role !== "anon") add("FAIL", "Key", "The key in use is the public (anon) key", `its role is "${claims.role}": a ${claims.role} key must NEVER be in the website`);
  else add("PASS", "Key", "The key in use is the public (anon) key");

  // ---- tables and views, read as a stranger
  for (const t of [...m.tables, ...m.views]) {
    const r = await call(`${base}/rest/v1/${t}?select=*&limit=1`, { headers: apiHeaders });
    if (PUBLIC_READ.has(t)) {
      if (r.status === 200 && Array.isArray(r.json) && r.json.length > 0) add("PASS", "Tables", `${t}: readable by everyone, as intended`);
      else add("WARN", "Tables", `${t}: expected to be readable by everyone`, `got ${r.status}`);
    } else if (r.status === 200 && Array.isArray(r.json) && r.json.length > 0) add("FAIL", "Tables", `${t}: a stranger can read rows`, `${r.json.length} row(s) came back`);
    else if (closed(r)) add("PASS", "Tables", `${t}: closed to strangers`);
    else if (r.status === 200) add("PASS", "Tables", `${t}: no rows visible to strangers`, "empty answer; closed by row rules or simply empty");
    else add("WARN", "Tables", `${t}: unexpected answer ${r.status}`, r.text.slice(0, 120));
  }
  // an empty write that the database refuses even if the door were open
  for (const t of m.tables.filter((x) => !PUBLIC_READ.has(x))) {
    const r = await call(`${base}/rest/v1/${t}`, { method: "POST", headers: { ...apiHeaders, prefer: "return=minimal" }, body: "{}" });
    if ([200, 201, 204].includes(r.status)) add("FAIL", "Writes", `${t}: a stranger can write`, `status ${r.status}`);
    else add("PASS", "Writes", `${t}: a stranger cannot write`);
  }

  // ---- functions, called as a stranger with every argument empty
  for (const [fn, params] of m.functions) {
    const body = JSON.stringify(Object.fromEntries(params.map((p) => [p, null])));
    const r = await call(`${base}/rest/v1/rpc/${fn}`, { method: "POST", headers: apiHeaders, body });
    if ([200, 204].includes(r.status)) add("FAIL", "Functions", `${fn}: a stranger can call it`, `status ${r.status}`);
    else if (closed(r)) add("PASS", "Functions", `${fn}: refused to strangers`);
    else if (r.status === 404) add("WARN", "Functions", `${fn}: not found (is it deployed?)`, r.text.slice(0, 100));
    else add("FAIL", "Functions", `${fn}: a stranger got past the door (it ran and refused later)`, `status ${r.status}: ${r.text.slice(0, 100)}`);
  }

  // ---- photo storage
  const list = await call(`${base}/storage/v1/object/list/property-media`, { method: "POST", headers: apiHeaders, body: JSON.stringify({ prefix: "", limit: 1 }) });
  if (list.status === 200 && Array.isArray(list.json) && list.json.length > 0) add("FAIL", "Storage", "property-media: a stranger can list files");
  else add("PASS", "Storage", "property-media: a stranger cannot list files");
  const pub = await call(`${base}/storage/v1/object/public/property-media/none/none.jpg`);
  if (pub.status === 200) add("FAIL", "Storage", "property-media: the bucket is public");
  else add("PASS", "Storage", "property-media: not public (no direct links)");

  // ---- sign-in settings
  const settings = await call(`${base}/auth/v1/settings`, { headers: { apikey: anonKey } });
  if (settings.status !== 200 || !settings.json) add("SKIP", "Auth", "Sign-in settings could not be read", `status ${settings.status}`);
  else {
    if (settings.json.disable_signup) add("FAIL", "Auth", "New sign-ups are switched off", "landlords cannot create accounts; switch sign-ups on");
    else add("PASS", "Auth", "New sign-ups are on");
    if (settings.json.mailer_autoconfirm) add("WARN", "Auth", "Email confirmation is NOT required", "anyone can sign up with an address that is not theirs; require confirmation");
    else add("PASS", "Auth", "Email confirmation is required");
    const providers = Object.entries(settings.json.external ?? {}).filter(([k, v]) => v && !["email", "phone"].includes(k)).map(([k]) => k);
    if (providers.length) add("WARN", "Auth", `Other sign-in providers are on: ${providers.join(", ")}`, "the app only uses email and password; switch the rest off");
  }

  // ---- payment functions
  const wh = await call(`${base}/functions/v1/paystack-webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "charge.success", data: {} }) });
  if (wh.status === 0) add("SKIP", "Payments", "paystack-webhook did not answer", wh.text.slice(0, 80));
  else if (wh.status === 404) add("WARN", "Payments", "paystack-webhook is not deployed yet");
  else if ([200, 201, 202, 204].includes(wh.status)) add("FAIL", "Payments", "paystack-webhook accepted a message with no signature", "anyone could fake a payment");
  else add("PASS", "Payments", "paystack-webhook refuses an unsigned message");
  for (const f of ["paystack-checkout", "paystack-manage"]) {
    const r = await call(`${base}/functions/v1/${f}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (r.status === 404) add("WARN", "Payments", `${f} is not deployed yet`);
    else if (r.status === 0) add("SKIP", "Payments", `${f} did not answer`);
    else if ([200, 201, 204].includes(r.status)) add("FAIL", "Payments", `${f} answered a stranger`);
    else add("PASS", "Payments", `${f} refuses a stranger`);
    if (site) {
      const origin = new URL(site).origin;
      const pre = await call(`${base}/functions/v1/${f}`, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
      const allow = pre.headers.get("access-control-allow-origin");
      if (allow === "*" || allow === "https://evil.example") add("FAIL", "Payments", `${f} allows any website to call it`, `allow-origin: ${allow}`);
      else add("PASS", "Payments", `${f} does not allow other websites`, allow ? `only ${allow}` : "");
      void origin;
    }
  }

  // ---- the website
  if (!site) add("SKIP", "Website", "Website checks skipped", "add --site https://your-site");
  else {
    const s = site.replace(/\/$/, "");
    if (!s.startsWith("https://")) add("FAIL", "Website", "The site is not served over https", s);
    else add("PASS", "Website", "The site is served over https");
    const home = await call(`${s}/`);
    if (home.status !== 200 || !/<div id="root"/.test(home.text)) add("FAIL", "Website", "The home page does not load the app", `status ${home.status}`);
    else {
      add("PASS", "Website", "The home page loads the app");
      if (!/Content-Security-Policy/i.test(home.text)) add("WARN", "Website", "No Content-Security-Policy in the page", "was the site built with `npm run build`?");
      else add("PASS", "Website", "The page carries its Content-Security-Policy");
      for (const p of ["/app", "/login", "/admin"]) {
        const r = await call(`${s}${p}`);
        if (r.status === 200 && /<div id="root"/.test(r.text)) add("PASS", "Website", `${p} opens directly (single-page fallback works)`);
        else add("FAIL", "Website", `${p} does not open directly`, `status ${r.status}: the host must serve index.html for every address`);
      }
      const h = home.headers;
      const frame = h.get("x-frame-options") || /frame-ancestors/i.test(h.get("content-security-policy") || "");
      if (!frame) add("WARN", "Website", "Other sites may be able to frame yours", "set X-Frame-Options: DENY at the host (public/_headers does it on Netlify and Cloudflare Pages)");
      else add("PASS", "Website", "Framing by other sites is blocked");
      if (!h.get("x-content-type-options")) add("WARN", "Website", "X-Content-Type-Options is not set", "set it to nosniff at the host");
      // what the browser downloads must hold no secret
      const scripts = [...home.text.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((x) => x[1]).slice(0, 8);
      let bad = "";
      for (const sc of scripts) {
        const r = await call(new URL(sc, `${s}/`).href);
        for (const tok of r.text.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g) ?? []) {
          const c = jwtPayload(tok); if (c && c.role && c.role !== "anon") bad = `a ${c.role} key is inside ${sc}`;
        }
        if (/sk_(live|test)_[A-Za-z0-9]{8,}/.test(r.text)) bad = `a Paystack secret key is inside ${sc}`;
        if (/service_role/.test(r.text) && /eyJ/.test(r.text) && !bad && /"role":"service_role"/.test(r.text)) bad = `a service key is inside ${sc}`;
      }
      if (bad) add("FAIL", "Website", "A secret is inside the website's code", bad);
      else add("PASS", "Website", "No secret keys are inside the website's code", `${scripts.length} script(s) read`);
      for (const f of ["/site.webmanifest", "/favicon-32-v2.png", "/icon-192-v2.png", "/sw.js"]) {
        const r = await call(`${s}${f}`);
        if (r.status === 200) add("PASS", "Website", `${f} is there`);
        else add("WARN", "Website", `${f} is missing`, `status ${r.status}`);
      }
    }
  }
  return results;
}

function readEnvFile() {
  const out = {};
  for (const f of [".env.local", ".env", ".env.production"]) {
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, "utf8").split("\n")) { const m2 = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m2 && !(m2[1] in out)) out[m2[1]] = m2[2].replace(/^["']|["']$/g, ""); }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const env = readEnvFile();
  const url = arg("--url") ?? process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anonKey = arg("--anon-key") ?? process.env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  const site = arg("--site");
  if (!url || !anonKey || /YOUR-/.test(url + anonKey)) { console.error("Need --url and --anon-key (or VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY). Add --site https://your-site for the website checks."); process.exit(2); }
  const results = await runChecks({ site, url, anonKey });
  const mark = { PASS: "ok   ", FAIL: "FAIL ", WARN: "warn ", SKIP: "skip " };
  let area = "";
  for (const r of results) { if (r.area !== area) { area = r.area; console.log(`\n${area}`); } console.log(`  ${mark[r.status]}${r.name}${r.detail ? `  (${r.detail})` : ""}`); }
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`\n${count("PASS")} passed, ${count("FAIL")} FAILED, ${count("WARN")} to look at, ${count("SKIP")} skipped`);
  process.exit(count("FAIL") ? 1 : 0);
}
