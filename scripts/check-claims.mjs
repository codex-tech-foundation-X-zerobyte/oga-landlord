// Run: node scripts/check-claims.mjs   (bundles src/app/lib/claims.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "claims.mjs");
await build({ input: "src/app/lib/claims.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const c = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("a photo or a pdf can be sent; other files cannot", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", "application/pdf"]) assert.equal(c.checkProofFile({ type, size: 1000 }).ok, true, type);
  for (const type of ["image/gif", "text/html", "video/mp4", "application/zip", ""]) assert.equal(c.checkProofFile({ type, size: 1000 }).ok, false, type);
});
ok("an empty file is refused with a plain reason", () => {
  const r = c.checkProofFile({ type: "image/jpeg", size: 0 });
  assert.equal(r.ok, false); assert.match(r.reason, /empty/i);
});
ok("a big PDF is refused, a big photo is fine because photos are shrunk first", () => {
  assert.equal(c.checkProofFile({ type: "application/pdf", size: c.CLAIM_MAX_BYTES + 1 }).ok, false);
  assert.equal(c.checkProofFile({ type: "application/pdf", size: c.CLAIM_MAX_BYTES }).ok, true);
  assert.equal(c.checkProofFile({ type: "image/jpeg", size: 12 * 1024 * 1024 }).ok, true);
});
ok("the tenant reads where each notice stands", () => {
  assert.equal(c.claimStatusText({ status: "pending", decline_reason: null }).tone, "wait");
  assert.equal(c.claimStatusText({ status: "confirmed", decline_reason: null }).tone, "good");
  const d = c.claimStatusText({ status: "declined", decline_reason: "No such transfer" });
  assert.equal(d.tone, "bad"); assert.match(d.text, /No such transfer/);
  assert.match(c.claimStatusText({ status: "declined", decline_reason: null }).text, /couldn.t confirm/);
  assert.equal(c.claimStatusText({ status: "withdrawn", decline_reason: null }).tone, "quiet");
});
ok("only unfinished and waiting notices are open", () => {
  assert.equal(c.claimIsOpen({ status: "uploading" }), true); assert.equal(c.claimIsOpen({ status: "pending" }), true);
  for (const status of ["confirmed", "declined", "withdrawn"]) assert.equal(c.claimIsOpen({ status }), false, status);
});

console.log(`\nALL ${n} CLAIM CHECKS PASSED`);
