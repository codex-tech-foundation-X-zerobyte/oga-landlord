// Proves vercel.json sets the same security headers as public/_headers (Netlify and Cloudflare Pages), so the two cannot drift apart.
// Run: node scripts/check-headers.mjs
import { readFileSync } from "node:fs";

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "ok  " : "FAIL"} ${label}`); if (!ok) failed += 1; };

// public/_headers: a path line, then indented "Name: value" lines
const blocks = {};
let current = null;
for (const raw of readFileSync("public/_headers", "utf8").split("\n")) {
  const line = raw.replace(/\s+$/, "");
  if (!line || line.trimStart().startsWith("#")) continue;
  if (!/^\s/.test(line)) { current = line.trim(); blocks[current] = {}; continue; }
  const i = line.indexOf(":");
  if (current && i > 0) blocks[current][line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
}

const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
const rule = (source) => {
  const r = (vercel.headers ?? []).find((h) => h.source === source);
  return r ? Object.fromEntries(r.headers.map((h) => [h.key.toLowerCase(), h.value])) : null;
};

const fallback = (vercel.rewrites ?? []).find((r) => r.destination === "/index.html");
check(Boolean(fallback) && fallback.source.includes("api/") && fallback.source.includes("assets/") && fallback.source.includes("sw"),
  "single-page fallback rewrite is there and leaves api, assets and sw.js alone");
const all = rule("/(.*)");
check(all !== null, "vercel.json has a headers rule for every path");
for (const name of ["x-frame-options", "x-content-type-options", "referrer-policy", "permissions-policy"]) {
  check(all?.[name] === blocks["/*"]?.[name] && Boolean(all?.[name]), `${name} matches public/_headers`);
}
check(all?.["x-frame-options"] === "DENY", "pages cannot be framed by other sites (X-Frame-Options: DENY)");
check(all?.["x-content-type-options"] === "nosniff", "browsers may not guess file types (nosniff)");
const assets = rule("/assets/(.*)");
check(assets?.["cache-control"] === blocks["/assets/*"]?.["cache-control"] && Boolean(assets), "hashed assets cache for a year, matching public/_headers");
check(!("cache-control" in (all ?? {})), "the long cache is NOT applied to index.html or other pages");
const sw = rule("/sw.js");
check((sw?.["cache-control"] ?? "").includes("no-store"), "service worker is never cached, so update prompts see new releases");

console.log(failed ? `\n${failed} FAILED` : "\nALL HEADER CHECKS PASSED");
process.exit(failed ? 1 : 0);
