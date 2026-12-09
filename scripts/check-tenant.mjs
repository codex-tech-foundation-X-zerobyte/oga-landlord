// Run: node scripts/check-tenant.mjs   (bundles src/app/lib/tenantPortal.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "tenant.mjs");
await build({ input: "src/app/lib/tenantPortal.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const t = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("codes are cleaned and grouped", () => {
  assert.equal(t.cleanCode(" abcd-1234 abcd-1234 "), "ABCD1234ABCD1234");
  assert.equal(t.cleanCode("ABCD1234ABCD1234EXTRA"), "ABCD1234ABCD1234");
  assert.equal(t.groupCode("abcd1234abcd1234"), "ABCD-1234-ABCD-1234");
  assert.equal(t.groupCode("abcd12"), "ABCD12");
});
ok("only a full code looks like a code", () => {
  assert.equal(t.looksLikeCode("ABCD-1234-ABCD-1234"), true);
  assert.equal(t.looksLikeCode("ABCD-1234-ABCD"), false);
  assert.equal(t.looksLikeCode("GGGG-1234-ABCD-1234"), false);
  assert.equal(t.looksLikeCode("<b>ABCD1234ABCD1234</b>"), false);
  assert.equal(t.looksLikeCode(""), false);
});
ok("the join link keeps the code after the # so servers never see it", () => {
  const link = t.joinLink("https://ogalandlord.example/", "abcd-1234-abcd-1234");
  assert.equal(link, "https://ogalandlord.example/join#code=ABCD1234ABCD1234");
  assert.ok(!link.includes("?"));
  assert.equal(t.codeFromHash("#code=ABCD1234ABCD1234"), "ABCD1234ABCD1234");
  assert.equal(t.codeFromHash("#a=1&code=abcd-1234-abcd-1234"), "ABCD1234ABCD1234");
});
ok("a bad or hostile hash gives no code", () => {
  assert.equal(t.codeFromHash(""), "");
  assert.equal(t.codeFromHash("#code=short"), "");
  assert.equal(t.codeFromHash("#code=%E0%A4%A"), "");
  assert.equal(t.codeFromHash("#code=<script>alert(1)</script>"), "");
});
ok("invite message is friendly and carries the link and code", () => {
  const m = t.inviteMessage({ senderName: "Obi Landlord", tenantName: "Mrs. Ada Okafor", code: "ABCD1234ABCD1234", link: "https://x.example/join#code=ABCD1234ABCD1234", expiresOn: "2027-01-12" });
  assert.ok(m.startsWith("Hello Mrs. Okafor,"));
  assert.ok(m.includes("https://x.example/join#code=ABCD1234ABCD1234"));
  assert.ok(m.includes("ABCD-1234-ABCD-1234"));
  assert.ok(m.includes("12 Jan 2027"));
  assert.ok(m.endsWith("Obi Landlord"));
  assert.ok(!/overdue|defaulter/i.test(m));
});
ok("tenant summary: owed, late, next due, ordered", () => {
  const s = t.tenantSummary([
    { dueDate: "2027-09-01", remainingKobo: 300, label: "Rent" },
    { dueDate: "2027-03-01", remainingKobo: 100, label: "Caution fee" },
    { dueDate: "2027-05-01", remainingKobo: 0, label: "Rent" },
    { dueDate: "2027-06-01", remainingKobo: 50, label: "Rent" },
    { dueDate: "2027-07-01", remainingKobo: 200, label: "Rent" },
  ], "2027-06-01");
  assert.equal(s.owedKobo, 650);
  assert.equal(s.overdueKobo, 100);
  assert.equal(s.overdueCount, 1);
  assert.deepEqual(s.next, { dueDate: "2027-06-01", remainingKobo: 50, label: "Rent" }); // due today is not late
  assert.deepEqual(s.unpaid.map((c) => c.dueDate), ["2027-03-01", "2027-06-01", "2027-07-01", "2027-09-01"]);
});
ok("a tenant with nothing owed has no next charge", () => {
  const s = t.tenantSummary([{ dueDate: "2027-01-01", remainingKobo: 0, label: "Rent" }], "2027-06-01");
  assert.deepEqual([s.owedKobo, s.overdueCount, s.next, s.unpaid.length], [0, 0, null, 0]);
});
ok("payment details need a ten digit account number", () => {
  assert.equal(t.hasPayDetails({ bank: "B", accountName: "N", accountNumber: "0123456789", note: null }), true);
  assert.equal(t.hasPayDetails({ bank: "B", accountName: "N", accountNumber: "12345", note: null }), false);
  assert.equal(t.hasPayDetails({ bank: null, accountName: null, accountNumber: null, note: "Pay cash" }), false);
});
ok("payment details text lists only what exists", () => {
  assert.equal(t.payDetailsText({ bank: "Test Bank", accountName: "Obi", accountNumber: "0123456789", note: null }, 5000000),
    "Bank: Test Bank\nAccount name: Obi\nAccount number: 0123456789\nAmount: ₦50,000");
  assert.equal(t.payDetailsText({ bank: null, accountName: null, accountNumber: "0123456789", note: "Use rent as the reference" }), "Account number: 0123456789\nUse rent as the reference");
});

console.log(`\n${n} checks passed`);
