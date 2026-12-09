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
const billing = await load("src/app/lib/billing.ts", "billing");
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
  assert.match(api.adminError({ message: "plan_price_invalid" }), /whole number of naira/);
  assert.match(api.adminError({ message: "free_plan_no_price" }), /no price to set/);
  assert.match(api.adminError({ code: "42501", message: "permission denied for table plans" }), /permission/);
  const generic = api.adminError({ message: "relation \"x\" does not exist at character 14" });
  assert.equal(generic, "Something went wrong. Please try again.");
  assert.ok(!/relation|character/.test(generic));
});
ok("every error code the migration raises has a plain message", () => {
  const codes = new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]));
  codes.delete("template_is_final");
  // 0019 dropped and recreated admin_update_plan without Paystack plan codes, so these four are only
  // raised by the old 0014 version and can never reach the admin page any more.
  for (const retired of ["free_plan_has_no_paystack", "paystack_code_in_use", "paystack_code_invalid", "paystack_code_required"]) codes.delete(retired);
  const sql19 = readFileSync("supabase/migrations/0019_admin_plan_price.sql", "utf8");
  for (const m of sql19.matchAll(/raise exception '([a-z_]+)'/g)) codes.add(m[1]);
  for (const c of codes) {
    // A code counts as covered if either page that can hear it has a plain message for it:
    // admin words through adminError, checkout words (billing_create_checkout) through checkoutMessage.
    const adminMsg = api.adminError({ message: c });
    const billingMsg = billing.checkoutMessage(c);
    assert.ok(adminMsg !== "Something went wrong. Please try again." || billingMsg !== "Something went wrong. Nothing was charged. Please try again.", c + " has no message");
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
  const d = { before: { name: "Starter", max_units: 10, max_agents: 1, tenant_portal: false, active: true }, after: { name: "Starter", max_units: null, max_agents: 1, tenant_portal: true, active: true } };
  assert.equal(api.describeAction("plan_updated", d), "unit limit: 10 → unlimited/none; tenant portal: no → yes");
  assert.equal(api.describeAction("plan_updated", { before: d.before, after: d.before }), "No change");
  assert.equal(api.describeAction("plan_price_set", { before_kobo: 750000, after_kobo: 1000000 }), "₦7,500 → ₦10,000");
  assert.equal(api.actionWord("plan_price_set"), "Price changed");
  assert.equal(api.describeAction("template_published", { reviewed_by: "Barr. Ada Obi" }), "Reviewed by Barr. Ada Obi");
  assert.equal(api.describeAction("something_new", {}), "");
});
ok("a price typed in naira becomes kobo, and junk or a too-small or absurd price is refused", () => {
  assert.equal(api.parsePriceNaira("7500"), 750000);
  assert.equal(api.parsePriceNaira(" 100 "), 10000);
  assert.equal(api.parsePriceNaira("10000000"), 1000000000);
  for (const bad of ["", "99", "10000001", "7.5", "-100", "abc", "1e3", "7500NGN", "000000000"]) assert.equal(api.parsePriceNaira(bad), undefined, bad);
});
ok("a preview with sample details leaves nothing unfilled", () => {
  const f = a.fillTemplate(good + "{{caution_amount}} {{agreement_date}} {{landlord_address}} {{tenant_address}}", api.SAMPLE_VALUES);
  assert.deepEqual(f.missing, []);
  assert.ok(!/\[[a-z_]+ (missing|unknown)\]/.test(f.text));
  for (const k of a.KNOWN_NAMES) assert.ok(api.SAMPLE_VALUES[k], "no sample for " + k);
});

// ---- changing a landlord's plan by hand (migration 0016) ----
const sql16 = readFileSync("supabase/migrations/0016_admin_set_subscription.sql", "utf8");
ok("every error the override function can raise has a plain-language message", () => {
  const raised = new Set([...sql16.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]));
  raised.delete("not_allowed");
  assert.ok(raised.size >= 6);
  for (const code of raised) {
    const text = api.adminError({ message: code });
    assert.notEqual(text, "Something went wrong. Please try again.", "no plain message for " + code);
    assert.ok(!text.includes(code), "message shows the raw code " + code);
  }
});
ok("the override form refuses a missing, short or long reason and a badly formed date", () => {
  assert.ok(api.overrideProblem("", ""));
  assert.ok(api.overrideProblem("   abc  ", ""));
  assert.ok(api.overrideProblem("x".repeat(301), ""));
  assert.ok(api.overrideProblem("Beta ended", "31/03/2027"));
  assert.equal(api.overrideProblem("Beta ended", ""), null);
  assert.equal(api.overrideProblem("Beta ended", "2027-03-31"), null);
});
ok("an empty end date means no end date; a date means the end of that day", () => {
  assert.equal(api.endDateToIso(""), null);
  const iso = api.endDateToIso("2027-03-31");
  assert.ok(iso && new Date(iso).getFullYear() === 2027);
  assert.equal(api.endDateToIso("2027-13-45"), null);
});
ok("a landlord paying through Paystack cannot be changed by hand, unless cancelled", () => {
  assert.equal(api.canOverride({ out_paystack_linked: true, out_status: "active" }), false);
  assert.equal(api.canOverride({ out_paystack_linked: true, out_status: "past_due" }), false);
  assert.equal(api.canOverride({ out_paystack_linked: true, out_status: "cancelled" }), true);
  assert.equal(api.canOverride({ out_paystack_linked: false, out_status: "trialing" }), true);
});
ok("the status choices are exactly the ones the database accepts", () => {
  const dbStatuses = [...sql16.matchAll(/p_status not in \(([^)]*)\)/g)][0][1].match(/'([a-z_]+)'/g).map((x) => x.replaceAll("'", "")).sort();
  assert.deepEqual(api.SET_STATUS_CHOICES.map((c) => c.value).sort(), dbStatuses);
});
ok("the activity log describes a plan change in words", () => {
  assert.equal(api.actionWord("subscription_set"), "Landlord's plan changed");
  const t = api.describeAction("subscription_set", {
    reason: "Beta ended", agents_paused: 2,
    before: { plan: "beta", status: "trialing", period_end: null }, after: { plan: "starter", status: "active", period_end: "2027-03-31T22:59:59Z" },
  });
  assert.ok(t.includes("plan: beta → starter") && t.includes("status: Free beta → Active") && t.includes("2 agents paused") && t.includes("reason: Beta ended"), t);
  assert.ok(api.describeAction("subscription_set", { before: {}, after: {}, reason: "x y z w v" }).includes("reason"));
});

// ---- photo space per plan (migration 0018) ----
ok("the photo space field accepts whole megabytes from 50 to 20000 and nothing else", () => {
  assert.equal(api.parseMediaMb("250"), 250); assert.equal(api.parseMediaMb(" 50 "), 50); assert.equal(api.parseMediaMb("20000"), 20000);
  for (const bad of ["", "49", "20001", "1.5", "-100", "abc", "1e3", "250MB", "000000"]) assert.equal(api.parseMediaMb(bad), undefined, bad);
});
ok("the app's photo space range is the database's", () => {
  const sql18 = readFileSync("supabase/migrations/0018_media_by_plan.sql", "utf8");
  assert.ok(sql18.includes("media_mb between 50 and 20000") && sql18.includes("p_mb < 50 or p_mb > 20000"));
  assert.ok(sql18.includes("raise exception 'media_limit_invalid'"));
  assert.ok(!api.adminError({ message: "media_limit_invalid" }).includes("media_limit_invalid"));
  assert.equal(api.actionWord("plan_media_set"), "Photo space changed");
  assert.equal(api.describeAction("plan_media_set", { before_mb: 100, after_mb: 500 }), "100 MB → 500 MB");
});

console.log(`\n${n} checks passed`);
