// Run: node scripts/check-pdf.mjs   (bundles src/app/lib/pdf.ts with rolldown, which ships with Vite 8)
// If qpdf and pdftotext are installed they are used to check the file with real PDF tools too.
import assert from "node:assert/strict";
import { build } from "rolldown";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(path.join(tmpdir(), "oga-pdf-"));
const out = path.join(dir, "pdf.mjs");
await build({ input: "src/app/lib/pdf.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const m = await import(pathToFileURL(out).href);
const has = (cmd) => { try { execFileSync("which", [cmd], { stdio: "ignore" }); return true; } catch { return false; } };

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const base = { receiptNo: "R-000007", landlordName: "Chinedu Okeke", receivedBy: "Chinedu Okeke", tenantName: "Mrs. Ada Okafor", forLabel: "Rent", place: "Flat 1, Okeke Court", amount: "₦600,000", paidOn: "5 Jan 2027", method: "Bank transfer", issuedOn: "5 Jan 2027" };

ok("safe text: marks removed, quotes simplified, unknown characters become ?", () => {
  assert.equal(m.pdfSafe("Ọlá Ṣọla Ụzọ"), "Olá Sola Uzo");
  assert.equal(m.pdfSafe("José Müller"), "José Müller");
  assert.equal(m.pdfSafe("It’s “fine” – ok"), "It's \"fine\" - ok");
  assert.equal(m.pdfSafe("汉字"), "??");
  assert.equal(m.pdfSafe("₦5"), "₦5");
});
ok("text width and wrapping", () => {
  assert.ok(m.textWidth("iiii", 10) < m.textWidth("WWWW", 10));
  assert.ok(m.textWidth("Hello", 12, true) > m.textWidth("Hello", 12, false));
  const lines = m.wrap("one two three four five six seven eight nine ten", 12, 100);
  assert.ok(lines.length > 2 && lines.every((l) => m.textWidth(l, 12) <= 100.5));
  const cut = m.wrap("A".repeat(80), 12, 100);
  assert.ok(cut.length > 1 && cut.every((l) => m.textWidth(l, 12) <= 100.5));
  assert.deepEqual(m.wrap("", 12, 100), [""]);
});
ok("file structure: header, trailer, xref offsets point at the objects", () => {
  const bytes = m.buildReceiptPdf(base);
  assert.ok(bytes.every((b) => b < 128), "the file must be plain ASCII");
  const s = Buffer.from(bytes).toString("latin1");
  assert.ok(s.startsWith("%PDF-1.4\n") && s.trimEnd().endsWith("%%EOF"));
  const start = Number(/startxref\n(\d+)\n/.exec(s)[1]);
  assert.equal(s.slice(start, start + 4), "xref");
  const rows = s.slice(start).split("\n").filter((l) => /^\d{10} 00000 n/.test(l));
  assert.equal(rows.length, 7);
  rows.forEach((r, i) => assert.equal(s.slice(Number(r.slice(0, 10))).startsWith(`${i + 1} 0 obj`), true));
  const len = Number(/\/Length (\d+)/.exec(s)[1]);
  const body = s.slice(s.indexOf("stream\n") + 7, s.indexOf("\nendstream"));
  assert.equal(body.length, len);
});
ok("unusual input does not break the file", () => {
  const bytes = m.buildReceiptPdf({ ...base, tenantName: "Ọlá (Jr.) \\ Obi \u6c49", note: "x ".repeat(300), reference: "TRF(123)", remaining: "₦0" });
  assert.ok(bytes.every((b) => b < 128));
});
if (has("qpdf") && has("pdftotext")) {
  ok("qpdf accepts it and pdftotext reads the words back", () => {
    const f = path.join(dir, "r.pdf");
    writeFileSync(f, m.buildReceiptPdf({ ...base, reference: "TRF123", note: "Paid at the office", remaining: "₦400,000" }));
    execFileSync("qpdf", ["--check", f], { stdio: "pipe" });
    const text = execFileSync("pdftotext", ["-layout", f, "-"]).toString();
    for (const bit of ["RECEIPT", "R-000007", "600,000", "Mrs. Ada Okafor", "Flat 1, Okeke Court", "Bank transfer", "TRF123", "Paid at the office", "400,000"])
      assert.ok(text.includes(bit), `expected “${bit}” in the PDF text`);
  });
} else console.log("skip qpdf / pdftotext not installed");
console.log(`\nALL ${n} PDF CHECKS PASSED`);
console.log("sample written to", path.join(dir, "r.pdf"));
