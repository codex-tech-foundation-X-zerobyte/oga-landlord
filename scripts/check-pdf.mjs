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
const logoOut = path.join(dir, "logo.mjs");
await build({ input: "src/app/lib/logoData.ts", platform: "node", logLevel: "silent", output: { file: logoOut, format: "esm" } });
const logo = await import(pathToFileURL(logoOut).href);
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
ok("file structure: header, trailer, xref offsets point at the objects (a page without the crest is plain ASCII)", () => {
  const page = new m.Page();
  page.text(50, 700, "Hello", { size: 12 });
  const bytes = m.buildPdf(page, "Plain");
  assert.ok(bytes.every((b) => b < 128), "without the crest the whole file is plain ASCII");
  const s = Buffer.from(bytes).toString("latin1");
  assert.ok(!s.includes("/Image"), "no picture is embedded when nothing draws it");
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
ok("the crest is embedded byte for byte, once, and every offset still points at its object", () => {
  const bytes = m.buildReceiptPdf(base);
  const s = Buffer.from(bytes).toString("latin1");
  assert.equal((s.match(/\/Subtype \/Image/g) ?? []).length, 1, "one picture");
  const start = Number(/startxref\n(\d+)\n/.exec(s)[1]);
  assert.equal(s.slice(start, start + 4), "xref");
  const rows = s.slice(start).split("\n").filter((l) => /^\d{10} 00000 n/.test(l));
  assert.equal(rows.length, 8, "5 fixed objects, the crest, the page and its content");
  rows.forEach((r, i) => assert.equal(s.slice(Number(r.slice(0, 10))).startsWith(`${i + 1} 0 obj`), true));
  // the picture stream is exactly the JPEG in logoData.ts
  const jpeg = Buffer.from(logo.LOGO_JPEG_BASE64, "base64");
  assert.equal(jpeg[0], 0xff); assert.equal(jpeg[1], 0xd8); assert.equal(jpeg[jpeg.length - 2], 0xff); assert.equal(jpeg[jpeg.length - 1], 0xd9);
  const img = s.slice(s.indexOf("6 0 obj"));
  const len = Number(/\/Length (\d+)/.exec(img.slice(0, 300))[1]);
  assert.equal(len, jpeg.length);
  const from = img.indexOf("stream\n") + 7;
  assert.ok(Buffer.from(img.slice(from, from + len), "latin1").equals(jpeg), "the embedded bytes equal the JPEG");
  // the JPEG says it is LOGO_PX square and 3 colour channels (baseline, so every reader opens it)
  let i = 2, dims = null;
  while (i < jpeg.length) {
    const marker = jpeg[i + 1]; const size = jpeg.readUInt16BE(i + 2);
    if (marker === 0xc0 || marker === 0xc2) { dims = { h: jpeg.readUInt16BE(i + 5), w: jpeg.readUInt16BE(i + 7), c: jpeg[i + 9], progressive: marker === 0xc2 }; break; }
    i += 2 + size;
  }
  assert.deepEqual(dims, { h: logo.LOGO_PX, w: logo.LOGO_PX, c: 3, progressive: false });
  assert.ok(jpeg.length < 30000, "the crest stays small (" + jpeg.length + " bytes)");
});
ok("unusual input does not break the file", () => {
  const bytes = m.buildReceiptPdf({ ...base, tenantName: "Ọlá (Jr.) \\ Obi \u6c49", note: "x ".repeat(300), reference: "TRF(123)", remaining: "₦0" });
  assert.ok(Buffer.from(bytes).toString("latin1").startsWith("%PDF-1.4"));
  assert.ok(!Buffer.from(bytes).toString("latin1").includes("\u6c49"), "no raw non-Latin text reached the file");
});
if (has("qpdf") && has("pdftotext")) {
  ok("qpdf accepts it and pdftotext reads the words back", () => {
    const f = path.join(dir, "r.pdf");
    writeFileSync(f, m.buildReceiptPdf({ ...base, reference: "TRF123", note: "Paid at the office", remaining: "₦400,000" }));
    execFileSync("qpdf", ["--check", f], { stdio: "pipe" });
    const text = execFileSync("pdftotext", ["-layout", f, "-"]).toString();
    const listing = execFileSync("pdfimages", ["-list", f]).toString();
    assert.ok(/\b176\s+176\b/.test(listing) && /jpeg/i.test(listing), "pdfimages sees the 176 x 176 crest as a JPEG: " + listing);
    for (const bit of ["RECEIPT", "R-000007", "600,000", "Mrs. Ada Okafor", "Flat 1, Okeke Court", "Bank transfer", "TRF123", "Paid at the office", "400,000"])
      assert.ok(text.includes(bit), `expected “${bit}” in the PDF text`);
  });
} else console.log("skip qpdf / pdftotext not installed");
console.log(`\nALL ${n} PDF CHECKS PASSED`);
console.log("sample written to", path.join(dir, "r.pdf"));
