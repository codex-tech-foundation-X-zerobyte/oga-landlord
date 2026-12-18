// Run: node scripts/check-access.mjs   (bundles src/app/lib/access.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "access.mjs");
await build({ input: "src/app/lib/access.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const a = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const conn = (o) => ({ owner_id: "L1", property_id: null, status: "active", my_role: "agent", other_name: "Chinedu Okeke", can_record_payments: true, can_manage_tenants: false, can_edit_rent: false, ...o });

ok("all-properties connection covers every property of that landlord only", () => {
  const c = [conn({})];
  assert.equal(a.agentCan(c, "L1", "P1", "payments"), true);
  assert.equal(a.agentCan(c, "L1", "P2", "payments"), true);
  assert.equal(a.agentCan(c, "L2", "P1", "payments"), false);
});
ok("a one-property connection covers just that property", () => {
  const c = [conn({ property_id: "P1" })];
  assert.equal(a.agentCan(c, "L1", "P1", "payments"), true);
  assert.equal(a.agentCan(c, "L1", "P2", "payments"), false);
});
ok("only the permissions that were given", () => {
  const c = [conn({})];
  assert.equal(a.agentCan(c, "L1", "P1", "tenants"), false);
  assert.equal(a.agentCan(c, "L1", "P1", "rent"), false);
});
ok("paused connections give nothing", () => assert.equal(a.agentCan([conn({ status: "paused" })], "L1", "P1", "payments"), false));
ok("permissions from different connections are not mixed", () => {
  const c = [conn({ property_id: "P1", can_record_payments: true }), conn({ property_id: "P2", can_record_payments: false, can_manage_tenants: true })];
  assert.equal(a.agentCan(c, "L1", "P1", "tenants"), false);
  assert.equal(a.agentCan(c, "L1", "P2", "payments"), false);
  assert.equal(a.agentCan(c, "L1", "P2", "tenants"), true);
});
ok("anyAgentCan needs every listed permission on the same connection", () => {
  const split = [conn({ can_manage_tenants: true, can_record_payments: false }), conn({ owner_id: "L2", can_edit_rent: true, can_manage_tenants: false, can_record_payments: false })];
  assert.equal(a.anyAgentCan(split, "tenants"), true);
  assert.equal(a.anyAgentCan(split, "tenants", "rent"), false);
  assert.equal(a.anyAgentCan([conn({ can_manage_tenants: true, can_edit_rent: true })], "tenants", "rent"), true);
  assert.equal(a.anyAgentCan([], "payments"), false);
});
ok("sender names", () => {
  const c = [conn({})];
  assert.equal(a.senderName("Ifeanyi Obi", true, c, "L1"), "Ifeanyi Obi for Chinedu Okeke");
  assert.equal(a.senderName("Ifeanyi Obi", true, c, "L9"), "Ifeanyi Obi");
  assert.equal(a.senderName("Chinedu Okeke", false, [], "L1"), "Chinedu Okeke");
});
ok("adding photos is its own permission, off unless the landlord ticked it", () => {
  assert.equal(a.agentCan([conn({})], "L1", "P1", "media"), false);
  assert.equal(a.agentCan([conn({ can_upload_media: true })], "L1", "P1", "media"), true);
  assert.equal(a.agentCan([conn({ can_upload_media: true, property_id: "P1" })], "L1", "P2", "media"), false);
  assert.equal(a.agentCan([conn({ can_upload_media: true, status: "paused" })], "L1", "P1", "media"), false);
  assert.equal(a.agentCan([conn({ can_upload_media: true })], "L2", "P1", "media"), false);
  assert.equal(a.anyAgentCan([conn({ can_upload_media: true })], "media"), true);
});

console.log(`\nALL ${n} ACCESS CHECKS PASSED`);
