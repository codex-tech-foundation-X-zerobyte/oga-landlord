// Run: node --experimental-strip-types scripts/check-csv.mjs
import assert from "node:assert/strict";
import { parseCsv, toRecords } from "../src/app/lib/csv.ts";

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const rows = (s) => { const r = parseCsv(s); assert.equal(r.ok, true); return r.rows; };

ok("simple rows", () => assert.deepEqual(rows("a,b,c\n1,2,3\n"), [["a", "b", "c"], ["1", "2", "3"]]));
ok("CRLF and CR line endings", () => {
  assert.deepEqual(rows("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(rows("a,b\r1,2\r"), [["a", "b"], ["1", "2"]]);
});
ok("UTF-8 BOM is removed", () => assert.deepEqual(rows("\uFEFFproperty,unit\nA,1"), [["property", "unit"], ["A", "1"]]));
ok("quoted commas, quotes and line breaks", () => {
  assert.deepEqual(rows('name,addr\n"Obi, Chika","12 ""Park"" Ave"\n'), [["name", "addr"], ["Obi, Chika", '12 "Park" Ave']]);
  assert.deepEqual(rows('a,b\n"line1\nline2",x'), [["a", "b"], ["line1\nline2", "x"]]);
});
ok("blank rows and rows of only commas are skipped", () => assert.deepEqual(rows("a,b\n\n,\n  , \n1,2\n\n"), [["a", "b"], ["1", "2"]]));
ok("no trailing newline", () => assert.deepEqual(rows("a,b\n1,2"), [["a", "b"], ["1", "2"]]));
ok("empty cells are kept", () => assert.deepEqual(rows("a,b,c\n1,,3\n,2,"), [["a", "b", "c"], ["1", "", "3"], ["", "2", ""]]));
ok("empty file gives no rows", () => assert.deepEqual(rows(""), []));
ok("unclosed quote is an error, not a crash", () => assert.equal(parseCsv('a,b\n"oops,1').ok, false));
ok("headers are normalised and records built", () => {
  const { headers, records } = toRecords(rows("Property, Tenant Name ,Yearly-Rent\nA,Ada,600000,extra\nB,Bayo"));
  assert.deepEqual(headers, ["property", "tenant_name", "yearly_rent"]);
  assert.deepEqual(records, [{ property: "A", tenant_name: "Ada", yearly_rent: "600000" }, { property: "B", tenant_name: "Bayo", yearly_rent: "" }]);
});
console.log(`\nALL ${n} CSV CHECKS PASSED`);
