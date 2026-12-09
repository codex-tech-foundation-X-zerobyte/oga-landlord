// Run: node scripts/check-superadmin.mjs
// Proves the admin helpers behave, and that the template rules in the app (src/app/lib/agreement.ts) and in the database
// (supabase/migrations/0014_superadmin.sql) cannot drift apart.
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(path.join(tmpdir(), "oga-sa-"));
async function load(entry, name) {
  const out = path.join(dir, name + ".mjs");
  await build({ input: entry, platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
  return import(pathToFileURL(out).href);
}
const a = await load("src/app/lib/agreement.ts", "agreement");
const api = await load("src/admin/adminApi.ts", "adminapi");
const sql = readFileSync("supabase/migrations/0014_superadmin.sql", "utf8");
const seed = readFileSync("supabase/seed/agreement_draft.sql", "utf8");

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const sqlList = (fnName) => {
  const m = new RegExp(`function app\\.${fnName}\\(\\)[\\s\\S]*?select array\\[([\\s\\S]*?)\\]`).exec(sql);
  assert.ok(m, "could not find " + fnName + " in the migration");
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
};

ok("the database and the app know exactly the same details", () => {
  assert.deepEqual([...sqlList("template_known_names")].sort(), [...a.KNOWN_NAMES].sort());
});
ok("the database and the app require exactly the same details", () => {
  assert.deepEqual([...sqlList("template_required_names")].sort(), [...a.REQUIRED_NAMES].sort());
});
ok("every required detail is a known one", () => {
  for (const r of a.REQUIRED_NAMES) assert.ok(a.KNOWN_NAMES.includes(r), r);
});
ok("the database looks for reviewer notes the same way the editor does", () => {
  assert.ok(sql.includes("'\\[\\s*(?:LAWYER|TODO)', 'gi'"));
  assert.deepEqual(a.templateProblems("a [LAWYER: x] b [ todo ] c [Lawyer").notes, 3);
});
ok("the database and the editor find placeholders with the same pattern", () => {
  assert.ok(sql.includes("'\\{\\{\\s*([A-Za-z0-9_]+)\\s*\\}\\}'"));
});

const good = "# 1\n{{landlord_name}} {{tenant_name}} {{property_address}} {{annual_rent}} {{start_date}} {{end_date}}";
ok("a complete template has no problems", () => {
  assert.deepEqual(a.templateProblems(good), { notes: 0, unknown: [], missing: [] });
});
ok("spaces inside braces still count", () => {
  assert.deepEqual(a.templateProblems(good.replace("{{landlord_name}}", "{{ landlord_name }}")).missing, []);
});
ok("unknown and missing details are reported by name", () => {
  const p = a.templateProblems("{{landlord_name}} {{nickname}} {{Tenant_Name}}");
  assert.deepEqual(p.unknown, ["Tenant_Name", "nickname"]);
  assert.deepEqual(p.missing, ["annual_rent", "end_date", "property_address", "start_date", "tenant_name"]);
});
ok("a note anywhere blocks, even an unclosed one", () => {
  assert.equal(a.templateProblems(good + "\n[LAWYER: confirm notice").notes, 1);
  assert.equal(a.templateProblems(good + "\n[TODO").notes, 1);
  assert.equal(a.templateProblems(good + "\n[Lawyering is fine? no").notes, 1);
  assert.equal(a.templateProblems(good + "\n[1] [see clause]").notes, 0);
});
ok("every seeded draft uses only known details and still has notes to clear", () => {
  const bodies = [...seed.matchAll(/\$body\$([\s\S]*?)\$body\$/g)].map((m) => m[1]);
  assert.ok(bodies.length >= 1, "no seed body found");
  for (const b of bodies) {
    const p = a.templateProblems(b);
    assert.deepEqual(p.unknown, [], "seed uses an unknown detail");
    assert.deepEqual(p.missing, [], "seed leaves out a required detail");
    assert.ok(p.notes > 0, "a seeded draft must not be publishable until a lawyer has cleared it");
  }
});

ok("limits: empty is unlimited, junk is refused", () => {
  assert.equal(api.parseLimit("", 1), null);
  assert.equal(api.parseLimit("  ", 1), null);
  assert.equal(api.parseLimit("25", 1), 25);
  assert.equal(api.parseLimit(" 7 ", 0), 7);
  assert.equal(api.parseLimit("0", 1), undefined);
  assert.equal(api.parseLimit("0", 0), 0);
  for (const bad of ["-1", "1.5", "ten", "1e3", "1,000", "9999999"]) assert.equal(api.parseLimit(bad, 0), undefined, bad);
});
ok("errors are plain words, never raw text", () => {
  assert.match(api.adminError({ message: "template_has_notes" }), /reviewer notes/);
  assert.match(api.adminError({ message: "paystack_code_in_use" }), /already uses/);
  assert.match(api.adminError({ code: "42501", message: "permission denied for table plans" }), /permission/);
  const generic = api.adminError({ message: "relation \"x\" does not exist at character 14" });
  assert.equal(generic, "Something went wrong. Please try again.");
  assert.ok(!/relation|character/.test(generic));
});
ok("every error code the migration raises has a plain message", () => {
  const codes = new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]));
  codes.delete("template_is_final");
  for (const c of codes) {
    assert.notEqual(api.adminError({ message: c }), "Something went wrong. Please try again.", c + " has no message");
  }
  assert.notEqual(api.adminError({ message: "template_is_final" }), "Something went wrong. Please try again.");
});
ok("next step for a template reads in plain words", () => {
  const base = { out_status: "draft", out_notes: 0, out_unknown: [], out_missing: [] };
  assert.equal(api.templateNextStep({ ...base, out_notes: 1 }), "1 reviewer note left");
  assert.equal(api.templateNextStep({ ...base, out_notes: 4 }), "4 reviewer notes left");
  assert.equal(api.templateNextStep({ ...base, out_unknown: ["x"] }), "Unknown detail in the text");
  assert.equal(api.templateNextStep({ ...base, out_missing: ["x"] }), "Missing required details");
  assert.equal(api.templateNextStep(base), "Ready to publish");
  assert.equal(api.templateNextStep({ ...base, out_status: "published" }), "In use");
  assert.equal(api.templateNextStep({ ...base, out_status: "withdrawn" }), "Withdrawn: start a new version");
});
ok("the log describes a plan change by what changed", () => {
  const d = { before: { name: "Starter", max_units: 10, max_agents: 1, tenant_portal: false, paystack_plan_code: null, active: true }, after: { name: "Starter", max_units: null, max_agents: 1, tenant_portal: true, paystack_plan_code: "PLN_abc123", active: true } };
  assert.equal(api.describeAction("plan_updated", d), "unit limit: 10 → unlimited/none; tenant portal: no → yes; Paystack plan: unlimited/none → PLN_abc123");
  assert.equal(api.describeAction("plan_updated", { before: d.before, after: d.before }), "No change");
  assert.equal(api.describeAction("template_published", { reviewed_by: "Barr. Ada Obi" }), "Reviewed by Barr. Ada Obi");
  assert.equal(api.describeAction("something_new", {}), "");
});
ok("a preview with sample details leaves nothing unfilled", () => {
  const f = a.fillTemplate(good + "{{caution_amount}} {{agreement_date}} {{landlord_address}} {{tenant_address}}", api.SAMPLE_VALUES);
  assert.deepEqual(f.missing, []);
  assert.ok(!/\[[a-z_]+ (missing|unknown)\]/.test(f.text));
  for (const k of a.KNOWN_NAMES) assert.ok(api.SAMPLE_VALUES[k], "no sample for " + k);
});

console.log(`\n${n} checks passed`);
