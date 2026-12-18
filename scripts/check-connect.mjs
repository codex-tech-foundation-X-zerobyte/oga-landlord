// Run: node scripts/check-connect.mjs   (bundles src/app/lib/connect.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "connect.mjs");
await build({ input: "src/app/lib/connect.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const c = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("connect IDs: any case, spaces and missing dashes are accepted", () => {
  assert.equal(c.normalizeConnectId("OGA-A-K7M2PQ9R"), "OGA-A-K7M2PQ9R");
  assert.equal(c.normalizeConnectId("  oga-a-k7m2pq9r "), "OGA-A-K7M2PQ9R");
  assert.equal(c.normalizeConnectId("oga a k7m2 pq9r"), "OGA-A-K7M2PQ9R");
  assert.equal(c.normalizeConnectId("OGAAK7M2PQ9R"), "OGA-A-K7M2PQ9R");
  assert.equal(c.normalizeConnectId("OGA-L-K7M2PQ9R"), "OGA-L-K7M2PQ9R");
});
ok("connect IDs: look-alike characters, wrong length and wrong prefix are rejected", () => {
  assert.equal(c.normalizeConnectId("OGA-A-K7M2PQ90"), null); // 0 is never used
  assert.equal(c.normalizeConnectId("OGA-A-K7M2PQ9I"), null); // I is never used
  assert.equal(c.normalizeConnectId("OGA-A-K7M2PQ9"), null);
  assert.equal(c.normalizeConnectId("OGA-A-K7M2PQ9RX"), null);
  assert.equal(c.normalizeConnectId("XYZ-A-K7M2PQ9R"), null);
  assert.equal(c.normalizeConnectId("OGA-T-K7M2PQ9R"), null);
  assert.equal(c.normalizeConnectId(""), null);
});
ok("expiry wording", () => {
  const now = new Date("2027-06-10T12:00:00Z");
  assert.equal(c.expiryText("2027-06-10T18:00:00Z", now), "expires today");
  assert.equal(c.expiryText("2027-06-11T12:00:00Z", now), "expires today");
  assert.equal(c.expiryText("2027-06-12T00:00:00Z", now), "expires tomorrow");
  assert.equal(c.expiryText("2027-06-17T12:00:00Z", now), "expires in 7 days"); // a brand-new request
  assert.equal(c.expiryText("2027-06-14T12:00:00Z", now), "expires in 4 days");
  assert.equal(c.expiryText("2027-06-10T11:59:00Z", now), "expired");
  assert.equal(c.expiryText("not a date", now), "expired");
});
ok("permission wording", () => {
  assert.deepEqual(c.permissionList({ can_record_payments: true, can_manage_tenants: false, can_edit_rent: false }), ["View everything in scope", "Record payments"]);
  assert.deepEqual(c.permissionList({ can_record_payments: true, can_manage_tenants: true, can_edit_rent: true }), ["View everything in scope", "Record payments", "Manage tenants", "Change rent"]);
});
ok("the permission list says when an agent may add photos and videos", () => {
  assert.deepEqual(c.permissionList({ can_record_payments: false, can_manage_tenants: false, can_edit_rent: false, can_upload_media: true }), ["View everything in scope", "Add photos and videos"]);
  assert.deepEqual(c.permissionList({ can_record_payments: false, can_manage_tenants: false, can_edit_rent: false }), ["View everything in scope"]);
});

console.log(`\nALL ${n} CONNECT CHECKS PASSED`);
