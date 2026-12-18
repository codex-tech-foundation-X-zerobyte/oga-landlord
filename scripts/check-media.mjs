// Run: node scripts/check-media.mjs
// Checks the rules for photos and videos that the app applies before uploading, and that they match the database limits in
// supabase/migrations/0015_property_media.sql, so the two cannot drift apart.
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(path.join(tmpdir(), "oga-media-"));
const out = path.join(dir, "media.mjs");
await build({ input: "src/app/lib/media.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const m = await import(pathToFileURL(out).href);
const sql = readFileSync("supabase/migrations/0015_property_media.sql", "utf8");
const errors = readFileSync("src/app/lib/errors.ts", "utf8");

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const MB = 1024 * 1024;

ok("the app's limits are the database's limits", () => {
  assert.equal(m.LIMITS.photoBytes, 5242880); assert.ok(sql.includes("5242880"));
  assert.equal(m.LIMITS.videoBytes, 41943040); assert.ok(sql.includes("41943040"));
  assert.equal(m.LIMITS.ownerBytes, 262144000); assert.ok(sql.includes("262144000"));
  assert.equal(m.LIMITS.perProperty, 60); assert.ok(sql.includes(">= 60"));
  assert.equal(m.LIMITS.videosPerProperty, 6); assert.ok(sql.includes(">= 6"));
  assert.equal(m.LIMITS.captionMax, 140); assert.ok(sql.includes("<= 140") && sql.includes("> 140"));
});
ok("the allowed file types are the database's", () => {
  for (const t of [...m.PHOTO_TYPES, ...m.VIDEO_TYPES]) assert.ok(sql.includes(`'${t}'`), t);
  assert.equal(m.ACCEPT.split(",").length, 6);
});
ok("every error the database can raise has a plain message in the app", () => {
  for (const code of new Set([...sql.matchAll(/raise exception '(media_[a-z_]+)'/g)].map((x) => x[1]))) assert.ok(errors.includes(code + ":"), code);
});
ok("a good photo and a good video are accepted", () => {
  assert.deepEqual(m.classifyFile({ type: "image/jpeg", size: 3 * MB, name: "a.jpg" }), { ok: true, kind: "photo" });
  assert.deepEqual(m.classifyFile({ type: "video/quicktime", size: 30 * MB, name: "a.mov" }), { ok: true, kind: "video" });
  assert.deepEqual(m.classifyFile({ type: "IMAGE/PNG", size: 1000, name: "a.png" }), { ok: true, kind: "photo" });
});
ok("a big raw phone photo is accepted, because it gets shrunk", () => {
  assert.equal(m.classifyFile({ type: "image/jpeg", size: 12 * MB, name: "a.jpg" }).ok, true);
  assert.equal(m.classifyFile({ type: "image/jpeg", size: 31 * MB, name: "a.jpg" }).ok, false);
});
ok("videos over 40 MB, empty files, other types and HEIC are refused, each with a reason", () => {
  for (const f of [{ type: "video/mp4", size: 41 * MB, name: "a.mp4" }, { type: "image/jpeg", size: 0, name: "a.jpg" }, { type: "application/pdf", size: 10, name: "a.pdf" },
    { type: "image/gif", size: 10, name: "a.gif" }, { type: "image/heic", size: 10, name: "a.heic" }, { type: "", size: 10, name: "a.heif" }, { type: "text/plain", size: 10, name: "a.txt" }]) {
    const r = m.classifyFile(f); assert.equal(r.ok, false, JSON.stringify(f)); assert.ok(r.reason.length > 10);
  }
  assert.match(m.classifyFile({ type: "image/heic", size: 10, name: "a.heic" }).reason, /HEIC/);
});
ok("shrinking never makes a picture bigger and keeps its shape", () => {
  assert.deepEqual(m.fitWithin(4000, 3000, 1600), { w: 1600, h: 1200 });
  assert.deepEqual(m.fitWithin(3000, 4000, 1600), { w: 1200, h: 1600 });
  assert.deepEqual(m.fitWithin(800, 600, 1600), { w: 800, h: 600 });
  assert.deepEqual(m.fitWithin(1600, 1600, 1600), { w: 1600, h: 1600 });
  assert.deepEqual(m.fitWithin(10000, 1, 480), { w: 480, h: 1 });
});
ok("room is checked for count, videos and total space", () => {
  const u = { propertyFiles: 59, propertyVideos: 5, ownerBytes: 100 * MB };
  assert.equal(m.roomFor(u, "photo", { files: 1, videos: 0, bytes: MB }).ok, true);
  assert.equal(m.roomFor(u, "photo", { files: 2, videos: 0, bytes: MB }).ok, false);
  assert.equal(m.roomFor(u, "video", { files: 1, videos: 1, bytes: MB }).ok, true);
  assert.equal(m.roomFor({ ...u, propertyVideos: 6 }, "video", { files: 1, videos: 1, bytes: MB }).ok, false);
  assert.equal(m.roomFor({ ...u, ownerBytes: 249 * MB }, "photo", { files: 1, videos: 0, bytes: 2 * MB }).ok, false);
  assert.equal(m.roomFor({ ...u, ownerBytes: 249 * MB }, "photo", { files: 1, videos: 0, bytes: MB / 2 }).ok, true);
});
ok("captions are tidied and cut", () => {
  assert.equal(m.cleanCaption("  Rear   view \n "), "Rear view");
  assert.equal(m.cleanCaption("   "), null);
  assert.equal(m.cleanCaption("x".repeat(200))?.length, 140);
});
ok("files in a scope come out in order, finished ones only unless asked", () => {
  const r = (id, unit, order, status = "ready", at = "2026-01-01") => ({ id, unit_id: unit, sort_order: order, status, created_at: at, kind: "photo", caption: null });
  const rows = [r("c", null, 2), r("a", null, 1), r("p", null, 0, "pending"), r("u", "U1", 1), r("b", null, 1, "ready", "2026-02-01")];
  assert.deepEqual(m.inScope(rows, null).map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(m.inScope(rows, null, true).map((x) => x.id), ["p", "a", "b", "c"]);
  assert.deepEqual(m.inScope(rows, "U1").map((x) => x.id), ["u"]);
  assert.equal(m.firstSortValue(m.inScope(rows, null, true)), -1);
  assert.equal(m.firstSortValue([]), 0);
});
ok("the viewer wraps round and counts are readable", () => {
  assert.equal(m.stepIndex(2, 1, 3), 0); assert.equal(m.stepIndex(0, -1, 3), 2); assert.equal(m.stepIndex(1, 1, 3), 2); assert.equal(m.stepIndex(0, 1, 0), 0);
  assert.equal(m.countLabel([{ kind: "photo" }, { kind: "photo" }, { kind: "video" }]), "2 photos, 1 video");
  assert.equal(m.countLabel([{ kind: "photo" }]), "1 photo");
  assert.equal(m.countLabel([]), "No photos or videos");
  assert.equal(m.formatBytes(500), "1 KB"); assert.equal(m.formatBytes(1536 * 1024), "1.5 MB"); assert.equal(m.formatBytes(40 * MB), "40 MB");
  assert.equal(m.clock(100), "1:40"); assert.equal(m.clock(7), "0:07");
});
ok("alt text says something useful", () => {
  assert.equal(m.altText({ caption: "Kitchen", kind: "photo" }, "Okeke Court"), "Kitchen");
  assert.equal(m.altText({ caption: null, kind: "video" }, "Okeke Court, Flat 2"), "Video of Okeke Court, Flat 2");
});

// ---- space by plan (migration 0018) ----
const sql18 = readFileSync("supabase/migrations/0018_media_by_plan.sql", "utf8");
ok("the allowance follows the plan: the database and the app agree on the starting 250 MB", () => {
  assert.ok(sql18.includes("coalesce((select pl.media_mb::bigint * 1048576") && sql18.includes("262144000::bigint"));
  assert.equal(m.LIMITS.ownerBytes, 262144000);
  assert.ok(sql18.includes("media_mb int not null default 250"));
  assert.equal((sql18.match(/app\.owner_media_bytes\(v_uid\)/g) ?? []).length, 2, "both reserving and confirming use the plan's allowance");
  assert.ok(!sql18.includes("> 262144000"), "no fixed 250 MB check is left in the functions");
});
ok("the app checks against the landlord's own allowance", () => {
  const u = { propertyFiles: 1, propertyVideos: 0, ownerBytes: 80 * MB };
  assert.equal(m.roomFor({ ...u, ownerLimit: 100 * MB }, "video", { files: 1, videos: 1, bytes: 30 * MB }).ok, false);
  assert.equal(m.roomFor({ ...u, ownerLimit: 500 * MB }, "video", { files: 1, videos: 1, bytes: 30 * MB }).ok, true);
  assert.equal(m.roomFor(u, "video", { files: 1, videos: 1, bytes: 30 * MB }).ok, true, "no allowance given means the beta's 250 MB");
  const r = m.roomFor({ ...u, ownerLimit: 100 * MB }, "video", { files: 1, videos: 1, bytes: 30 * MB });
  assert.ok(!r.ok && r.reason.includes("100 MB"), "the message names the landlord's own allowance");
});

const row = (o) => ({ property_id: "P1", unit_id: null, kind: "photo", thumb_path: "t", status: "ready", sort_order: 1, created_at: "2026-12-01", ...o });
ok("a property's cover is its first building photo, else the first unit photo, else nothing", () => {
  assert.equal(m.propertyCoverPath([row({ unit_id: "U1", thumb_path: "u", sort_order: 1 }), row({ thumb_path: "b", sort_order: 5 })], "P1"), "b");
  assert.equal(m.propertyCoverPath([row({ unit_id: "U1", thumb_path: "u2", sort_order: 2 }), row({ unit_id: "U2", thumb_path: "u1", sort_order: 1 })], "P1"), "u1");
  assert.equal(m.propertyCoverPath([row({ property_id: "P2" })], "P1"), null);
  assert.equal(m.propertyCoverPath([], "P1"), null);
});
ok("covers ignore videos, unfinished uploads and photos with no preview", () => {
  assert.equal(m.propertyCoverPath([row({ kind: "video", thumb_path: null }), row({ status: "pending", thumb_path: "p" }), row({ thumb_path: null })], "P1"), null);
});
ok("a unit's cover is its own photo, else the building's, never another unit's", () => {
  const rows = [row({ unit_id: "U2", thumb_path: "other" }), row({ thumb_path: "building", sort_order: 3 })];
  assert.equal(m.unitCoverPath(rows, "P1", "U1"), "building");
  assert.equal(m.unitCoverPath(rows, "P1", "U2"), "other");
  assert.equal(m.unitCoverPath([row({ unit_id: "U2", thumb_path: "other" })], "P1", "U1"), null);
  assert.equal(m.unitCoverPath([row({ unit_id: "U1", thumb_path: "mine", sort_order: 2 }), row({ unit_id: "U1", thumb_path: "first", sort_order: 1 })], "P1", "U1"), "first");
});
ok("the space-full message tells an agent it is the landlord's space", () => {
  const full = { propertyFiles: 0, propertyVideos: 0, ownerBytes: 100, ownerLimit: 100, byAgent: true };
  const r = m.roomFor(full, "photo", { files: 1, videos: 0, bytes: 10 });
  assert.equal(r.ok, false); assert.match(r.reason, /landlord/i);
  assert.doesNotMatch(m.roomFor({ ...full, byAgent: false }, "photo", { files: 1, videos: 0, bytes: 10 }).reason, /landlord/i);
});

console.log(`\n${n} checks passed`);
