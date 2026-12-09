// Run: node scripts/check-maintenance.mjs   (bundles src/app/lib/maintenance.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "maint.mjs");
await build({ input: "src/app/lib/maintenance.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const m = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("reports are tidied", () => {
  assert.deepEqual(m.cleanReport("  Leaking   kitchen\n tap ", "  The tap drips\r\nall night.  "), { title: "Leaking kitchen tap", details: "The tap drips\nall night." });
});
ok("a report needs a short description and sane lengths", () => {
  assert.equal(m.reportProblem("Leaking tap", ""), null);
  assert.ok(m.reportProblem("ab", ""));
  assert.ok(m.reportProblem("", ""));
  assert.equal(m.reportProblem("x".repeat(120), ""), null);
  assert.ok(m.reportProblem("x".repeat(121), ""));
  assert.equal(m.reportProblem("Leaking tap", "y".repeat(2000)), null);
  assert.ok(m.reportProblem("Leaking tap", "y".repeat(2001)));
});
ok("work to do comes first, newest first inside each group", () => {
  const rows = [
    { id: "a", status: "done", created_at: "2027-03-01T10:00:00Z" },
    { id: "b", status: "in_progress", created_at: "2027-03-05T10:00:00Z" },
    { id: "c", status: "open", created_at: "2027-03-02T10:00:00Z" },
    { id: "d", status: "open", created_at: "2027-03-04T10:00:00Z" },
    { id: "e", status: "done", created_at: "2027-03-06T10:00:00Z" },
  ];
  assert.deepEqual(m.sortRequests(rows).map((r) => r.id), ["d", "c", "b", "e", "a"]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c", "d", "e"]); // the original list is not changed
});
ok("only unfinished requests are counted", () => {
  assert.equal(m.countTodo([{ status: "open" }, { status: "in_progress" }, { status: "done" }]), 2);
  assert.equal(m.countTodo([]), 0);
});
ok("each status offers sensible next steps and never its own status", () => {
  for (const s of ["open", "in_progress", "done"]) {
    const acts = m.actionsFor(s);
    assert.ok(acts.length >= 1);
    assert.ok(acts.every((a) => a.to !== s));
    assert.equal(acts.filter((a) => a.primary).length, s === "done" ? 0 : 1);
  }
  assert.deepEqual(m.actionsFor("open").map((a) => a.to), ["in_progress", "done"]);
  assert.deepEqual(m.actionsFor("done").map((a) => a.to), ["open"]);
});
ok("status words: tenants never see jargon", () => {
  assert.equal(m.TENANT_STATUS_LABEL.open, "Received");
  assert.equal(m.TENANT_STATUS_LABEL.in_progress, "Being handled");
  assert.equal(m.STATUS_LABEL.in_progress, "In progress");
  assert.equal(m.isReqStatus("done"), true);
  assert.equal(m.isReqStatus("finished"), false);
});
ok("the WhatsApp reply fits each status and is signed", () => {
  const base = { tenantName: "Mrs. Ada Okafor", title: "Leaking tap", senderName: "Obi Landlord" };
  const open = m.replyMessage({ ...base, status: "open" });
  const prog = m.replyMessage({ ...base, status: "in_progress" });
  const done = m.replyMessage({ ...base, status: "done" });
  assert.ok(open.startsWith("Hello Mrs. Okafor,"));
  assert.ok(open.includes("“Leaking tap”") && open.includes("looking into it"));
  assert.ok(prog.includes("has started"));
  assert.ok(done.includes("marked as done"));
  for (const t of [open, prog, done]) assert.ok(t.endsWith("Obi Landlord"));
});

console.log(`\n${n} checks passed`);
