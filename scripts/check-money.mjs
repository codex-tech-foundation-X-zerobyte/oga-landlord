// Run: node scripts/check-money.mjs   (bundles src/app/lib/money.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "money.mjs");
await build({ input: "src/app/lib/money.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const m = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("today is the device's local date, zero padded", () => assert.equal(m.todayIso(new Date(2027, 0, 5, 23, 59)), "2027-01-05"));
ok("days between dates, across month and leap-year ends", () => {
  assert.equal(m.daysBetween("2027-01-01", "2027-01-31"), 30);
  assert.equal(m.daysBetween("2028-02-28", "2028-03-01"), 2);
  assert.equal(m.daysBetween("2027-03-01", "2027-02-01"), -28);
});
ok("charge status: paid, due, overdue, part paid", () => {
  assert.deepEqual(m.chargeStatus("2027-01-01", 1000, 1000, "2027-06-01"), { remainingKobo: 0, state: "paid", partial: false, daysOverdue: 0 });
  assert.equal(m.chargeStatus("2027-06-10", 1000, 0, "2027-06-01").state, "due");
  assert.equal(m.chargeStatus("2027-06-01", 1000, 0, "2027-06-01").state, "due"); // due today is not late
  const late = m.chargeStatus("2027-05-01", 1000, 400, "2027-06-01");
  assert.deepEqual(late, { remainingKobo: 600, state: "overdue", partial: true, daysOverdue: 31 });
  assert.equal(m.statusText(late), "31 days overdue, part paid");
  assert.equal(m.statusText(m.chargeStatus("2027-05-31", 1000, 0, "2027-06-01")), "1 day overdue");
  assert.equal(m.statusText(m.chargeStatus("2027-06-10", 1000, 300, "2027-06-01")), "Part paid");
});
ok("overpaid never shows a negative remainder", () => assert.equal(m.chargeStatus("2027-01-01", 1000, 1500, "2027-06-01").remainingKobo, 0));
ok("receipt numbers", () => { assert.equal(m.receiptNo(1), "R-000001"); assert.equal(m.receiptNo(1234567), "R-1234567"); });
ok("summary splits overdue, next 30 days and later", () => {
  const s = m.summarise([
    { dueDate: "2027-05-01", remainingKobo: 100 }, { dueDate: "2027-05-31", remainingKobo: 50 },
    { dueDate: "2027-06-01", remainingKobo: 10 }, { dueDate: "2027-07-01", remainingKobo: 20 },
    { dueDate: "2027-07-02", remainingKobo: 999 }, { dueDate: "2027-01-01", remainingKobo: 0 },
  ], "2027-06-01");
  assert.deepEqual(s, { overdueKobo: 150, overdueCount: 2, soonKobo: 30, soonCount: 2 });
});
ok("charge labels", () => {
  assert.equal(m.chargeLabel("rent", null), "Rent");
  assert.equal(m.chargeLabel("caution", "Caution fee"), "Caution fee");
  assert.equal(m.chargeLabel("other", "Generator levy"), "Generator levy");
});
ok("receipt message states only facts", () => {
  const base = { landlordName: "Obi Landlord", tenantName: "Ada Obi", receiptNumber: 7, amountKobo: 20000000, paidOn: "2027-01-05", forLabel: "Rent", unitLabel: "Flat 1", propertyName: "Palm Court" };
  const part = m.receiptMessage({ ...base, remainingKobo: 40000000 });
  assert.equal(part, "Hello Ada, we have received ₦200,000 on 5 Jan 2027 for Rent (Flat 1, Palm Court).\nReceipt number: R-000007.\nStill to pay on this charge: ₦400,000.\nThank you.\nObi Landlord");
  assert.ok(m.receiptMessage({ ...base, remainingKobo: 0 }).includes("fully paid"));
  assert.ok(!m.receiptMessage({ ...base, remainingKobo: null }).includes("Still to pay"));
});
ok("end of month and greeting", () => {
  assert.equal(m.endOfMonthIso("2027-02-10"), "2027-02-28");
  assert.equal(m.endOfMonthIso("2028-02-10"), "2028-02-29");
  assert.equal(m.endOfMonthIso("2027-12-31"), "2027-12-31");
  assert.equal(m.endOfMonthIso("2027-04-01"), "2027-04-30");
  assert.equal(m.greeting(new Date(2027, 0, 1, 7)), "Good morning");
  assert.equal(m.greeting(new Date(2027, 0, 1, 12)), "Good afternoon");
  assert.equal(m.greeting(new Date(2027, 0, 1, 19)), "Good evening");
});
ok("greeting name: titles keep the surname, plain names use the first name", () => {
  assert.equal(m.greetingName("Ada Okafor"), "Ada");
  assert.equal(m.greetingName("Mrs. Ada Okafor"), "Mrs. Okafor");
  assert.equal(m.greetingName("Miss Ngozi Bello"), "Miss Bello");
  assert.equal(m.greetingName("chief Emeka Eze"), "chief Eze");
  assert.equal(m.greetingName("Dr Amaka Dike"), "Dr Dike");
  assert.equal(m.greetingName("Mr. Eze"), "Mr. Eze");
  assert.equal(m.greetingName("Dr."), "Dr.");
  assert.equal(m.greetingName("Chukwuemeka"), "Chukwuemeka");
  assert.equal(m.greetingName("  Bola   Tinubu  "), "Bola");
  assert.equal(m.greetingName(""), "");
  const msg = m.receiptMessage({ landlordName: "L", tenantName: "Mr. Emeka Eze", receiptNumber: 1, amountKobo: 100, paidOn: "2027-01-05", forLabel: "Rent", unitLabel: "", propertyName: "", remainingKobo: null });
  assert.ok(msg.startsWith("Hello Mr. Eze, "));
});
ok("a receipt says what a payment is for, even when it has no charge", () => {
  assert.equal(m.paymentForLabel({ kind: "rent", description: null }, "ignored"), m.chargeLabel("rent", null));
  assert.equal(m.paymentForLabel(null, "  caution   fee top-up "), "a payment: caution fee top-up");
  assert.equal(m.paymentForLabel(null, null), "a payment");
  assert.equal(m.paymentForLabel(undefined, "   "), "a payment");
  assert.ok(m.paymentForLabel(null, "x".repeat(200)).length <= 75);
});
console.log(`\nALL ${n} MONEY CHECKS PASSED`);
