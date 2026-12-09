// Run: node scripts/check-import.mjs   (bundles the TypeScript with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build as rolldown } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "importRows.mjs");
const build = (input, file) => rolldown({ input, platform: "node", logLevel: "silent", output: { file, format: "esm" } });
await build("src/app/lib/importRows.ts", out);
const { planRows, parseDate, parseCycle, matchState } = await import(pathToFileURL(out).href);
const { toRecords, parseCsv } = await (async () => {
  const o = path.join(path.dirname(out), "csv.mjs");
  await build("src/app/lib/csv.ts", o);
  return import(pathToFileURL(o).href);
})();

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const empty = { properties: [], units: [], occupiedUnitIds: new Set() };
const plan = (csv, existing = empty) => planRows(toRecords(parseCsv(csv).rows).records, existing);
const H = "property,address,state,unit,yearly_rent,paid,tenant_name,tenant_phone,tenant_email,lease_start,lease_end,caution_fee\n";

ok("dates: ISO, DD/MM/YYYY and bad values", () => {
  assert.equal(parseDate("2027-1-5"), "2027-01-05");
  assert.equal(parseDate("31/12/2027"), "2027-12-31");
  assert.equal(parseDate("1.2.2027"), "2027-02-01");
  assert.equal(parseDate("31/02/2027"), null);
  assert.equal(parseDate("12/31/2027"), null);
  assert.equal(parseDate("27/12/31"), null);
});
ok("cycle aliases", () => {
  assert.equal(parseCycle(""), "annual");
  assert.equal(parseCycle("Bi-Annual"), "biannual");
  assert.equal(parseCycle(" MONTHLY "), "monthly");
  assert.equal(parseCycle("weekly"), null);
});
ok("states", () => { assert.equal(matchState("enugu"), "Enugu"); assert.equal(matchState("Abuja"), "FCT"); assert.equal(matchState("Wakanda"), null); });

ok("new property + unit + tenant is valid with defaults", () => {
  const [r] = plan(H + "Palm Court,1 Palm Rd,Enugu,Flat 1,600000,,Ada Obi,0803 123 4567,,01/01/2027,,50000\n");
  assert.deepEqual(r.errors, []);
  assert.equal(r.newProperty, true); assert.equal(r.newUnit, true);
  assert.equal(r.tenant.end, "2027-12-31");
  assert.equal(r.tenant.phone, "+2348031234567");
  assert.equal(r.tenant.rentKobo, 60000000); assert.equal(r.tenant.cautionKobo, 5000000);
  assert.equal(r.cycle, "annual");
});
ok("second row for the same new property needs no address", () => {
  const rows = plan(H + "Palm Court,1 Palm Rd,Enugu,Flat 1,600000,,,,,,,\nPalm Court,,,Flat 2,500000,,,,,,,\n");
  assert.deepEqual(rows.map((r) => r.errors.length), [0, 0]);
  assert.equal(rows[1].newProperty, false);
});
ok("property first mentioned by an INVALID row does not count as declared", () => {
  const rows = plan(H + "Palm Court,,Enugu,Flat 1,600000,,,,,,,\nPalm Court,,,Flat 2,500000,,,,,,,\n");
  assert.ok(rows[0].errors.length > 0);
  assert.ok(rows[1].errors.some((e) => e.includes("address")));
});
ok("existing property and unit matched case-insensitively; no address needed", () => {
  const ex = { properties: [{ id: "p1", name: "Palm Court" }], units: [{ id: "u1", property_id: "p1", label: "Flat 1", rent_kobo: 60000000, rent_cycle: "annual" }], occupiedUnitIds: new Set() };
  const [r] = plan(H + "palm court,,,FLAT 1,,,Ada Obi,08031234567,,2027-01-01,,\n", ex);
  assert.deepEqual(r.errors, []);
  assert.equal(r.propertyId, "p1"); assert.equal(r.unitId, "u1"); assert.equal(r.newUnit, false);
  assert.equal(r.tenant.rentKobo, 60000000);
});
ok("existing unit with an active tenant is rejected", () => {
  const ex = { properties: [{ id: "p1", name: "Palm Court" }], units: [{ id: "u1", property_id: "p1", label: "Flat 1", rent_kobo: 1, rent_cycle: "annual" }], occupiedUnitIds: new Set(["u1"]) };
  const [r] = plan(H + "Palm Court,,,Flat 1,,,Ada Obi,,,2027-01-01,,\n", ex);
  assert.ok(r.errors.some((e) => e.includes("active tenant")));
});
ok("duplicate property+unit in the file is flagged on the repeat", () => {
  const rows = plan(H + "P,1 Rd,Enugu,A,100,,,,,,,\np,,,a,100,,,,,,,\n");
  assert.equal(rows[0].errors.length, 0);
  assert.ok(rows[1].errors.some((e) => e.includes("earlier")));
});
ok("missing and invalid fields are reported in plain words", () => {
  const [r] = plan(H + ",,,,abc,weekly,A,0123,not-an-email,31/02/2027,,x\n");
  const text = r.errors.join(" | ");
  for (const bit of ["Property name is missing", "Unit name is missing", "yearly rent", "paid", "tenant name", "mobile number", "email", "valid date", "caution"])
    assert.ok(text.toLowerCase().includes(bit.toLowerCase()), `expected “${bit}” in: ${text}`);
});
ok("tenant details without a name are an error, not silently dropped", () => {
  const [r] = plan(H + "P,1 Rd,Enugu,A,100,,,08031234567,,,,\n");
  assert.ok(r.errors.some((e) => e.includes("tenant_name")));
});
ok("lease end before start, and rent needed for a lease", () => {
  const [a] = plan(H + "P,1 Rd,Enugu,A,100,,Ada,,,2027-06-01,2027-01-01,\n");
  assert.ok(a.errors.some((e) => e.includes("after")));
  const ex = { properties: [{ id: "p1", name: "P" }], units: [{ id: "u1", property_id: "p1", label: "A", rent_kobo: 0, rent_cycle: "annual" }], occupiedUnitIds: new Set() };
  const [b] = plan(H + "P,,,A,,,Ada,,,2027-01-01,,\n", ex);
  assert.ok(b.errors.some((e) => e.includes("rent")));
});
ok("tenant phone is compulsory, email is optional", () => {
  const [a] = plan(H + "P,1 Rd,Enugu,A,100000,,Ada Obi,,,2027-01-01,,\n");
  assert.ok(a.errors.some((e) => e.includes("tenant_phone")));
  assert.equal(a.tenant, null);
  const [b] = plan(H + "P,1 Rd,Enugu,A,100000,,Ada Obi,08031234567,,2027-01-01,,\n");
  assert.deepEqual(b.errors, []);
  assert.equal(b.tenant.phone, "+2348031234567"); assert.equal(b.tenant.email, null);
});
console.log(`\nALL ${n} IMPORT CHECKS PASSED`);
