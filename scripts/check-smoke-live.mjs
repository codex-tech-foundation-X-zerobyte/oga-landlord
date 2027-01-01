// Run: node scripts/check-smoke-live.mjs
// Proves scripts/smoke-live.mjs (the outside check of a live deployment) tells a safe deployment from an unsafe one.
// It starts a pretend Supabase project and website on this computer, once set up correctly and once with eight mistakes,
// and checks that the first passes cleanly and that every mistake in the second is caught by name.
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { parseMigrations, jwtPayload, runChecks, PUBLIC_READ } from "./smoke-live.mjs";

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ iss: "supabase", role, ref: "abc" })}.signaturesignature`;
const ANON = jwt("anon"), SERVICE = jwt("service_role");
const migrations = parseMigrations();

function server(bad) {
  const makeHtml = () => `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'"/><script type="module" src="/assets/index.js"></script></head><body><div id="root"></div></body></html>`;
  return http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"); const p = u.pathname; let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (status, obj, headers = {}) => { res.writeHead(status, { "content-type": typeof obj === "string" ? "text/html" : "application/json", ...headers }); res.end(typeof obj === "string" ? obj : JSON.stringify(obj)); };
      const denied = () => send(401, { code: "42501", message: "permission denied" });
      // ---- website
      if (p === "/assets/index.js") return send(200, bad.bundle ? `const k="${SERVICE}";const p="sk_live_abcdefghijkl";` : `const k="${ANON}";`);
      if (["/site.webmanifest", "/favicon-32-v2.png", "/icon-192-v2.png", "/sw.js"].includes(p)) return send(200, "x");
      if (["/", "/app", "/login"].includes(p) || (p === "/admin" && !bad.spa)) return send(200, makeHtml(), bad.headers ? {} : { "x-frame-options": "DENY", "x-content-type-options": "nosniff" });
      if (p === "/admin") return send(404, "not found");
      // ---- tables
      const t = /^\/rest\/v1\/([a-z_]+)$/.exec(p);
      if (t && req.method === "GET") {
        if (t[1] === "states") return send(200, [{ code: "EN" }]);
        if (bad.table && t[1] === "properties") return send(200, [{ id: "1", name: "Someone's house" }]);
        return denied();
      }
      if (t && req.method === "POST") return bad.write && t[1] === "waitlist" ? send(201, {}) : denied();
      // ---- functions
      const f = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(p);
      if (f) {
        if (bad.fn && f[1] === "admin_summary") return send(200, []);
        if (bad.fnlate && f[1] === "confirm_media") return send(400, { code: "P0001", message: "media_not_found" });
        return denied();
      }
      // ---- storage and auth
      if (p === "/storage/v1/object/list/property-media") return bad.storage ? send(200, [{ name: "a.jpg" }]) : send(400, { error: "Unauthorized" });
      if (p.startsWith("/storage/v1/object/public/")) return bad.bucket ? send(200, "image") : send(400, { error: "Bucket not found" });
      if (p === "/auth/v1/settings") return send(200, { disable_signup: !!bad.signup, mailer_autoconfirm: !!bad.confirm, external: { email: true, github: !!bad.provider } });
      // ---- payments
      if (p === "/functions/v1/paystack-webhook") return bad.webhook ? send(200, { ok: true }) : send(401, { error: "bad signature" });
      if (p === "/functions/v1/paystack-checkout" || p === "/functions/v1/paystack-manage") {
        if (req.method === "OPTIONS") return send(204, "", { "access-control-allow-origin": bad.cors ? "*" : "https://app.example" });
        return send(401, { error: "sign in" });
      }
      send(404, "nope");
    });
  });
}
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
// the pretend site must look like https to the checker, so the selftest rewrites the address it hands over
const run = async (bad) => {
  const srv = server(bad); const base = await listen(srv);
  const fetchImpl = (u, o) => fetch(String(u).replace("https://app.example", base).replace("https://abc.supabase.co", base), o);
  try { return await runChecks({ site: "https://app.example", url: "https://abc.supabase.co", anonKey: bad.key ?? ANON, fetchImpl }); }
  finally { srv.close(); }
};

let n = 0;
const ok = (name, fn) => Promise.resolve(fn()).then(() => { n++; console.log("ok  " + name); });
const has = (rs, status, text) => rs.some((r) => r.status === status && (r.name.includes(text) || r.detail.includes(text)));

await ok("the migrations are read: tables, views and functions with their arguments", () => {
  assert.ok(migrations.tables.length >= 26 && migrations.tables.includes("property_media") && migrations.tables.includes("admin_actions"));
  assert.deepEqual(migrations.views.sort(), ["available_units", "charge_balances", "lease_balances"]);
  assert.ok(migrations.functions.size >= 35);
  assert.deepEqual(migrations.functions.get("create_media"), ["p_property", "p_unit", "p_kind", "p_mime", "p_size", "p_caption"]);
  assert.deepEqual(migrations.functions.get("confirm_media"), ["p_id"]);
  assert.deepEqual(migrations.functions.get("is_admin"), []);
  for (const t of PUBLIC_READ) assert.ok(migrations.tables.includes(t), t);
});
await ok("a key is read correctly", () => {
  assert.equal(jwtPayload(ANON).role, "anon"); assert.equal(jwtPayload(SERVICE).role, "service_role"); assert.equal(jwtPayload("junk"), null);
});

const good = await run({});
await ok("a correct deployment has no failures and no warnings", () => {
  assert.deepEqual(good.filter((r) => r.status === "FAIL" || r.status === "WARN"), []);
  assert.ok(good.length > 100, `only ${good.length} checks ran`);
  for (const t of migrations.tables.filter((x) => !PUBLIC_READ.has(x))) assert.ok(good.some((r) => r.name.startsWith(`${t}: closed`)), `table ${t} was not tested`);
  for (const f of migrations.functions.keys()) assert.ok(good.some((r) => r.name.startsWith(`${f}: refused`)), `function ${f} was not tested`);
});

const cases = [
  ["a table readable by strangers", { table: true }, "FAIL", "properties: a stranger can read rows"],
  ["a table a stranger can write", { write: true }, "FAIL", "waitlist: a stranger can write"],
  ["a function a stranger can call", { fn: true }, "FAIL", "admin_summary: a stranger can call it"],
  ["a function with the door open but the lock inside", { fnlate: true }, "FAIL", "confirm_media: a stranger got past the door"],
  ["a stranger can list stored photos", { storage: true }, "FAIL", "can list files"],
  ["a public photo bucket", { bucket: true }, "FAIL", "the bucket is public"],
  ["the service key used in the website", { key: SERVICE }, "FAIL", "service_role"],
  ["a secret inside the website's code", { bundle: true }, "FAIL", "A secret is inside"],
  ["sign-ups switched off", { signup: true }, "FAIL", "sign-ups are switched off"],
  ["no email confirmation", { confirm: true }, "WARN", "Email confirmation is NOT required"],
  ["another sign-in provider on", { provider: true }, "WARN", "github"],
  ["an unsigned payment message accepted", { webhook: true }, "FAIL", "accepted a message with no signature"],
  ["any website may call the payment functions", { cors: true }, "FAIL", "allows any website"],
  ["a page that does not open directly", { spa: true }, "FAIL", "/admin does not open directly"],
  ["no protection against being framed by other sites", { headers: true }, "WARN", "frame yours"],
];
for (const [name, bad, status, text] of cases) {
  const rs = await run(bad);
  await ok(`it catches: ${name}`, () => {
    assert.ok(has(rs, status, text), `expected a ${status} mentioning "${text}"`);
    if (status === "FAIL") assert.ok(!good.some((r) => r.status === "FAIL"), "the good run must be clean");
  });
}

await ok("it makes no change: the only write attempts send an empty body", () => {
  const src = readFileSync("scripts/smoke-live.mjs", "utf8");
  assert.ok(src.includes('body: "{}"') && !/method: "(PUT|PATCH|DELETE)"/.test(src));
});
console.log(`\n${n} checks passed`);
