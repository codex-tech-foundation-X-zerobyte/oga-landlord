// Run: node --experimental-strip-types scripts/check-schedule.mjs
// Mirrors the cases in supabase/tests/03_schedule_audit.sql plus edge cases.
import assert from "node:assert/strict";
import { addMonthsIso, defaultLeaseEnd, previewCharges, termMonths } from "../src/app/lib/schedule.ts";

const rent = 60000000; // 600,000 naira a year, in kobo
const sum = (rows) => rows.reduce((a, r) => a + r.amountKobo, 0);
const flat = (rows) => rows.map((r) => `${r.dueDate}:${r.amountKobo}`).join(",");
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("annual with caution makes 2 charges (rent + caution)", () => {
  const r = previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: rent, cycle: "annual", cautionKobo: 5000000 });
  assert.equal(r.length, 2);
  assert.equal(r.find((x) => x.kind === "rent").amountKobo, rent);
  assert.equal(r.find((x) => x.kind === "caution").amountKobo, 5000000);
});
ok("annual without caution makes 1 charge", () => {
  assert.equal(previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: rent, cycle: "annual", cautionKobo: 0 }).length, 1);
});
ok("bi-annual: 2 charges of 30,000,000 on 2027-01-01 and 2027-07-01", () => {
  const r = previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: rent, cycle: "biannual", cautionKobo: 0 });
  assert.equal(flat(r), "2027-01-01:30000000,2027-07-01:30000000");
});
ok("monthly: 12 charges, sum equals annual rent, last due 2027-12-01", () => {
  const r = previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: rent, cycle: "monthly", cautionKobo: 0 });
  assert.equal(r.length, 12);
  assert.equal(sum(r), rent);
  assert.equal(r[11].dueDate, "2027-12-01");
});
ok("two-year annual: 2 charges", () => {
  assert.equal(previewCharges({ start: "2027-01-01", end: "2028-12-31", annualRentKobo: rent, cycle: "annual", cautionKobo: 0 }).length, 2);
});
ok("two-year bi-annual: 4 charges", () => {
  assert.equal(previewCharges({ start: "2027-01-01", end: "2028-12-31", annualRentKobo: rent, cycle: "biannual", cautionKobo: 0 }).length, 4);
});
ok("zero rent makes no rent charges", () => {
  assert.equal(previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: 0, cycle: "annual", cautionKobo: 0 }).length, 0);
});
ok("month-end due dates are clamped (31 Jan start, monthly)", () => {
  const r = previewCharges({ start: "2027-01-31", end: "2027-12-30", annualRentKobo: 1200000, cycle: "monthly", cautionKobo: 0 });
  assert.equal(r[1].dueDate, "2027-02-28");
  assert.equal(r[2].dueDate, "2027-03-31");
  assert.equal(r[3].dueDate, "2027-04-30");
});
ok("leap-year clamp (31 Jan 2028 + 1 month = 29 Feb)", () => {
  assert.equal(addMonthsIso("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonthsIso("2028-02-29", 12), "2029-02-28");
});
ok("short lease (under a cycle) still makes 1 charge", () => {
  assert.equal(previewCharges({ start: "2027-01-31", end: "2027-02-27", annualRentKobo: 1200000, cycle: "monthly", cautionKobo: 0 }).length, 1);
  assert.equal(termMonths("2027-01-31", "2027-02-27"), 0);
});
ok("rounding: rent 100001 kobo monthly rounds half up per charge", () => {
  const r = previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: 100001, cycle: "monthly", cautionKobo: 0 });
  assert.equal(r[0].amountKobo, 8333); // 8333.4166 -> 8333
  const h = previewCharges({ start: "2027-01-01", end: "2027-12-31", annualRentKobo: 18, cycle: "monthly", cautionKobo: 0 });
  assert.equal(h[0].amountKobo, 2); // 1.5 -> 2 (half rounds up, like PostgreSQL numeric round)
});
ok("default lease end is start + 12 months - 1 day", () => {
  assert.equal(defaultLeaseEnd("2027-01-01"), "2027-12-31");
  assert.equal(defaultLeaseEnd("2027-03-15"), "2028-03-14");
  assert.equal(defaultLeaseEnd("2028-02-29"), "2029-02-27");
});
ok("invalid input returns null", () => {
  assert.equal(previewCharges({ start: "2027-02-30", end: "2027-12-31", annualRentKobo: rent, cycle: "annual", cautionKobo: 0 }), null);
  assert.equal(previewCharges({ start: "2027-06-01", end: "2027-06-01", annualRentKobo: rent, cycle: "annual", cautionKobo: 0 }), null);
  assert.equal(previewCharges({ start: "2027-06-01", end: "2027-01-01", annualRentKobo: rent, cycle: "annual", cautionKobo: 0 }), null);
});
console.log(`\nALL ${n} SCHEDULE CHECKS PASSED`);
