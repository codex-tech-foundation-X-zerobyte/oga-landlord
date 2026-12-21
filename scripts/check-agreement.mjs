// Run: node scripts/check-agreement.mjs   (bundles the agreement and words libraries with rolldown, which ships with Vite 8)
// If qpdf and pdftotext are installed they are used to check the PDF with real tools too.
import assert from "node:assert/strict";
import { build } from "rolldown";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(path.join(tmpdir(), "oga-agr-"));
async function load(entry, name) {
  const out = path.join(dir, name + ".mjs");
  await build({ input: entry, platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
  return import(pathToFileURL(out).href);
}
const w = await load("src/app/lib/words.ts", "words");
const a = await load("src/app/lib/agreement.ts", "agreement");
const sv = await load("src/app/lib/savedAgreement.ts", "saved");
const has = (cmd) => { try { execFileSync("which", [cmd], { stdio: "ignore" }); return true; } catch { return false; } };

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("naira in words: small, round and awkward amounts", () => {
  assert.equal(w.nairaInWords(0), "Nil");
  assert.equal(w.nairaInWords(100), "One Naira Only");
  assert.equal(w.nairaInWords(2100), "Twenty-One Naira Only");
  assert.equal(w.nairaInWords(10500), "One Hundred and Five Naira Only");
  assert.equal(w.nairaInWords(100000), "One Thousand Naira Only");
  assert.equal(w.nairaInWords(105000), "One Thousand and Fifty Naira Only");
  assert.equal(w.nairaInWords(110100), "One Thousand One Hundred and One Naira Only");
  assert.equal(w.nairaInWords(60000000), "Six Hundred Thousand Naira Only");
  assert.equal(w.nairaInWords(55000000), "Five Hundred and Fifty Thousand Naira Only");
  assert.equal(w.nairaInWords(250000000), "Two Million Five Hundred Thousand Naira Only");
  assert.equal(w.nairaInWords(100000000000), "One Billion Naira Only");
  assert.equal(w.nairaInWords(100200000), "One Million Two Thousand Naira Only");
});
ok("naira in words: kobo, and bad input", () => {
  assert.equal(w.nairaInWords(50), "Fifty Kobo Only");
  assert.equal(w.nairaInWords(1), "One Kobo Only");
  assert.equal(w.nairaInWords(60000050), "Six Hundred Thousand Naira and Fifty Kobo Only");
  assert.equal(w.nairaInWords(-5), "");
  assert.equal(w.nairaInWords(1.5), "");
  assert.equal(w.nairaInWords(Number.NaN), "");
});
ok("long dates, including 11th 12th 13th and bad dates", () => {
  assert.equal(a.longDate("2027-01-01"), "1st January 2027");
  assert.equal(a.longDate("2027-01-02"), "2nd January 2027");
  assert.equal(a.longDate("2027-01-03"), "3rd January 2027");
  assert.equal(a.longDate("2027-01-04"), "4th January 2027");
  assert.equal(a.longDate("2027-03-11"), "11th March 2027");
  assert.equal(a.longDate("2027-03-12"), "12th March 2027");
  assert.equal(a.longDate("2027-03-13"), "13th March 2027");
  assert.equal(a.longDate("2027-03-21"), "21st March 2027");
  assert.equal(a.longDate("2027-03-22"), "22nd March 2027");
  assert.equal(a.longDate("2027-03-23"), "23rd March 2027");
  assert.equal(a.longDate("2028-02-29"), "29th February 2028");
  assert.equal(a.longDate("2027-02-29"), "");
  assert.equal(a.longDate("nonsense"), "");
});

const input = {
  today: "2027-01-12", landlordName: "Chinedu Okeke", tenantName: "Mrs. Ada Okafor", tenantPhone: "+2348031110001",
  propertyName: "Okeke Court", propertyAddress: "14 Zik Avenue, GRA, Enugu", unitLabel: "Flat 3", state: "Enugu",
  rentKobo: 60000000, rentCycle: "biannual", startDate: "2027-02-01", endDate: "2028-01-31", cautionKobo: 5000000,
  manual: { landlord_address: "5 Market Road, Enugu", tenant_address: "Flat 3, Okeke Court" },
};
ok("values come out right for a normal lease", () => {
  const v = a.agreementValues(input);
  assert.equal(v.agreement_date, "12th January 2027");
  assert.equal(v.annual_rent, "₦600,000");
  assert.equal(v.annual_rent_words, "Six Hundred Thousand Naira Only");
  assert.equal(v.payment_frequency, "twice a year (half-yearly)");
  assert.equal(v.start_date, "1st February 2027");
  assert.equal(v.caution_amount, "₦50,000");
  assert.equal(v.caution_amount_words, "Fifty Thousand Naira Only");
  assert.equal(a.agreementValues({ ...input, cautionKobo: 0 }).caution_amount, "Nil");
  assert.equal(a.agreementValues({ ...input, rentKobo: 123456 }).annual_rent, "₦1,234.56");
});
ok("a template is filled and nothing is left missing", () => {
  const f = a.fillTemplate("This agreement is made on {{agreement_date}} between {{landlord_name}} of {{ landlord_address }} and {{tenant_name}}.", a.agreementValues(input));
  assert.equal(f.text, "This agreement is made on 12th January 2027 between Chinedu Okeke of 5 Market Road, Enugu and Mrs. Ada Okafor.");
  assert.deepEqual([f.unknown, f.missing, f.unresolved], [[], [], false]);
  assert.equal(a.blockingProblem(f), null);
});
ok("missing details are named and block the document", () => {
  const f = a.fillTemplate("Tenant lives at {{tenant_address}}.", a.agreementValues({ ...input, manual: {} }));
  assert.deepEqual(f.missing, ["tenant_address"]);
  assert.ok(f.text.includes("[tenant_address missing]"));
  assert.match(a.blockingProblem(f), /Tenant's address/);
});
ok("a name the app does not know is a template fault, never silently blank", () => {
  const f = a.fillTemplate("Rent is {{anual_rent}}.", a.agreementValues(input));
  assert.deepEqual(f.unknown, ["anual_rent"]);
  assert.ok(f.text.includes("[anual_rent unknown]"));
  assert.match(a.blockingProblem(f), /anual_rent/);
});
ok("a reviewer note left in a template blocks it", () => {
  const f = a.fillTemplate("Notice: [LAWYER TO CONFIRM statutory period] days.", a.agreementValues(input));
  assert.equal(f.unresolved, true);
  assert.match(a.blockingProblem(f), /reviewer's note/);
  assert.equal(a.fillTemplate("[todo: fix]", {}).unresolved, true);
});
ok("a hostile name cannot inject placeholders, headings or line breaks", () => {
  const evil = a.agreementValues({ ...input, tenantName: "{{annual_rent}}\n\n# FREE RENT\n[LAWYER ok]" });
  const f = a.fillTemplate("{{tenant_name}} will pay {{annual_rent}}.", evil);
  assert.equal(f.text, "{{annual_rent}} # FREE RENT [LAWYER ok] will pay ₦600,000."); // one line, filled once: the braces in the name stay plain text
  assert.ok(!f.text.includes("\n"));
  assert.equal(a.parseBlocks(f.text).filter((b) => b.kind === "heading").length, 0);
  const lead = a.fillTemplate("{{tenant_name}}", { ...evil, tenant_name: "# Heading attempt" });
  assert.equal(lead.text, "Heading attempt");
  assert.equal(a.parseBlocks(lead.text)[0].kind, "para");
});
ok("placeholders are listed once, in order", () => {
  assert.deepEqual(a.placeholdersIn("{{b}} {{a}} {{ b }} {{c_1}} {x} {{}}"), ["b", "a", "c_1"]);
});
ok("blocks: blank lines split paragraphs, # makes a heading, lines stay together", () => {
  const b = a.parseBlocks("# 1. PARTIES\n\nFirst line\nsecond line\n\n\n  # not a heading (indented)\r\n\n# 2. TERM  \nText");
  assert.deepEqual(b.map((x) => x.kind), ["heading", "para", "para", "heading", "para"]);
  assert.equal(b[1].text, "First line\nsecond line");
  assert.equal(b[3].text, "2. TERM");
});

const sections = Array.from({ length: 24 }, (_, i) => `# ${i + 1}. CLAUSE NUMBER ${i + 1}\n\n` + `The Tenant agrees to keep the premises, known as {{unit_label}}, {{property_name}}, in good and tenantable condition and to pay the rent of {{annual_rent}} ({{annual_rent_words}}) as set out in this agreement. `.repeat(3)).join("\n\n");
const filled = a.fillTemplate(sections, a.agreementValues(input));
const pdfInput = { title: "Tenancy Agreement", text: filled.text, place: "Flat 3, Okeke Court", landlordName: input.landlordName, tenantName: "Mrs. Ọlá Okafor", templateVersion: 2, reviewedOn: "3rd December 2026" };

ok("a long agreement becomes a valid multi-page PDF", () => {
  const bytes = a.buildAgreementPdf(pdfInput);
  const s = Buffer.from(bytes).toString("latin1");
  // everything except the crest's picture bytes (and the marker line that announces binary data) must be plain ASCII
  const imgAt = s.indexOf("stream\n", s.indexOf("6 0 obj")) + 7;
  const imgLen = Number(/\/Length (\d+)/.exec(s.slice(s.indexOf("6 0 obj"), imgAt))[1]);
  const rest = s.slice(0, imgAt) + s.slice(imgAt + imgLen);
  assert.ok([...rest.split("\n").filter((_, i) => i !== 1).join("\n")].every((ch) => ch.charCodeAt(0) < 128), "apart from the crest the file must be plain ASCII");
  assert.equal((s.match(/\/Subtype \/Image/g) ?? []).length, 1, "the crest is stored once, however many pages use it");
  assert.equal((s.match(/\/Im1 Do/g) ?? []).length, (s.match(/\/Type \/Page /g) ?? []).length, "every page draws the crest");
  const pages = (s.match(/\/Type \/Page /g) ?? []).length;
  assert.ok(pages >= 3, `expected several pages, got ${pages}`);
  assert.match(s, new RegExp(`/Count ${pages}`));
  assert.ok(s.startsWith("%PDF-1.4") && s.trimEnd().endsWith("%%EOF"));
  const xrefPos = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.ok(s.slice(xrefPos).startsWith("xref"));
  const objCount = Number(/\/Size (\d+)/.exec(s)[1]);
  const offs = [...s.slice(xrefPos).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(offs.length, objCount - 1);
  offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1} offset`));
});
ok("a short agreement is one page with the signature block on it", () => {
  const bytes = a.buildAgreementPdf({ ...pdfInput, text: "# 1. PARTIES\n\nShort." });
  assert.equal((Buffer.from(bytes).toString("latin1").match(/\/Type \/Page /g) ?? []).length, 1);
});
if (has("qpdf") && has("pdftotext")) {
  ok("real PDF tools accept it and show the right words on the right pages", () => {
    const f = path.join(dir, "agreement.pdf");
    writeFileSync(f, a.buildAgreementPdf(pdfInput));
    execFileSync("qpdf", ["--check", f], { stdio: "pipe" });
    const text = execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" });
    assert.ok(text.includes("TENANCY AGREEMENT"));
    assert.ok(text.includes("Six Hundred Thousand Naira Only"));
    assert.ok(text.includes("Flat 3, Okeke Court"));
    assert.ok(text.includes("Mrs. Olá Okafor"), "letters the font lacks lose their mark (Ọ becomes O) and the name stays readable");
    assert.ok(text.includes("LANDLORD") && text.includes("TENANT") && text.includes("WITNESS FOR LANDLORD"));
    assert.ok(text.includes("Template version 2, reviewed 3rd December 2026"));
    const total = Number(/Page 1 of (\d+)/.exec(text)[1]);
    assert.ok(text.includes(`Page ${total} of ${total}`));
    assert.ok(!/\{\{|missing\]|unknown\]/.test(text));
    const pages = text.split("\f").filter((p) => p.trim());
    const last = pages[pages.length - 1];
    assert.ok(last.includes("SIGNED by the parties"), "the signature block is on the last page");
    assert.ok(last.split("\n").filter((l) => l.trim() && !/Template version|Both parties|Tenancy agreement|Page \d+ of/.test(l)).length > 4, "the last page is not just a lone signature block header");
    for (const p of pages) assert.ok(!/^\s*\d+\.\s+CLAUSE NUMBER \d+\s*\n\s*(Template version|Both parties)/m.test(p), "no heading stranded at the foot of a page");
  });
  ok("layout holds for 60 different document lengths: no stranded heading, signature always has text above it", () => {
    for (let k = 1; k <= 60; k++) {
      const body = Array.from({ length: k }, (_, i) => `# ${i + 1}. CLAUSE NUMBER ${i + 1}\n\n` + "The Tenant agrees to pay the rent and keep the premises in good condition. ".repeat(1 + ((i * 7 + k) % 6))).join("\n\n");
      const f = path.join(dir, `sweep${k}.pdf`);
      writeFileSync(f, a.buildAgreementPdf({ ...pdfInput, text: body }));
      execFileSync("qpdf", ["--check", f], { stdio: "pipe" });
      const pages = execFileSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" }).split("\f").filter((x) => x.trim());
      pages.forEach((pg, idx) => {
        const lines = pg.split("\n").filter((l) => l.trim() && !/^\s*(Template version|Both parties)/.test(l) && !/Tenancy agreement\s*$/.test(l) && !/Flat 3, Okeke Court\s+Tenancy agreement/.test(l));
        const lastLine = lines[lines.length - 1] ?? "";
        const content = lines.filter((l) => !/^\s*Page \d+ of/.test(l));
        const tail = content[content.length - 1] ?? "";
        assert.ok(!/^\s*\d+\. CLAUSE NUMBER \d+\s*$/.test(tail), `k=${k} page ${idx + 1}: heading stranded at the foot (${tail.trim()})`);
        if (idx === pages.length - 1) {
          const at = content.findIndex((l) => l.includes("SIGNED by the parties"));
          assert.ok(at > 1, `k=${k}: the signature block is missing or first on the last page`);
          assert.ok(content.slice(0, at).some((l) => /CLAUSE NUMBER|Tenant agrees|Tenant agr|premises/.test(l)), `k=${k}: signature block has no agreement text above it`);
        }
        void lastLine;
      });
    }
  });
} else {
  console.log("skip real-tool PDF check (qpdf or pdftotext not installed)");
}

import { readFileSync } from "node:fs";
const seedSql = readFileSync("supabase/seed/agreement_draft.sql", "utf8");
const draft = seedSql.slice(seedSql.indexOf("$body$") + 6, seedSql.lastIndexOf("$body$")).trim();
ok("the draft template only uses details the app knows, and is blocked while it has lawyer notes", () => {
  const names = a.placeholdersIn(draft);
  assert.ok(names.length >= 12);
  const f = a.fillTemplate(draft, a.agreementValues(input));
  assert.deepEqual(f.unknown, []);
  assert.deepEqual(f.missing, []);
  assert.equal(f.unresolved, true);
  assert.match(a.blockingProblem(f), /reviewer's note/);
});
ok("once the notes are replaced, the draft becomes a real document", () => {
  const reviewed = draft.replace(/\[LAWYER[^\]]*\]/g, "Reviewed wording goes here.");
  const f = a.fillTemplate(reviewed, a.agreementValues(input));
  assert.equal(a.blockingProblem(f), null);
  assert.ok(f.text.includes("Chinedu Okeke of 5 Market Road, Enugu"));
  assert.ok(f.text.includes("₦600,000 (Six Hundred Thousand Naira Only) a year, payable twice a year (half-yearly)"));
  assert.ok(f.text.includes("1st February 2027") && f.text.includes("31st January 2028"));
  assert.ok(f.text.includes("in Enugu State, Nigeria"));
  assert.ok(!/\{\{|\[[a-z_]+ (missing|unknown)\]/.test(f.text));
  const bytes = a.buildAgreementPdf({ ...pdfInput, text: f.text });
  assert.ok(bytes.length > 2000);
  if (has("pdftotext")) {
    const file = path.join(dir, "draft.pdf");
    writeFileSync(file, bytes);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    assert.ok(text.includes("1. THE PARTIES") && text.includes("13. GENERAL") && text.includes("SIGNED by the parties"));
  }
});

const savedBody = "This Tenancy Agreement is made on {{agreement_date}}.\n\n# 1. PARTIES\n\n{{landlord_name}} of {{landlord_address}} and {{tenant_name}} of {{tenant_address}}.\n\n# 2. PREMISES\n\n{{property_address}}, {{unit_label}}.\n\n# 3. RENT\n\n{{annual_rent}} from {{start_date}} to {{end_date}}.";
const savedValues = a.agreementValues({ today: "2027-01-12", landlordName: "Ada Landlord", tenantName: "Tamuno Tenant", tenantPhone: "+2348011111111", propertyName: "Delta Court",
  propertyAddress: "5 Delta Road, Yenagoa", unitLabel: "Flat 2", state: "Bayelsa", rentKobo: 90000000, rentCycle: "annual", startDate: "2027-01-01", endDate: "2027-12-31", cautionKobo: null,
  manual: { landlord_address: "1 Landlord Way", tenant_address: "2 Tenant Close" } });
const savedRow = { id: "x", lease_id: "l", version: 2, template_state: "Bayelsa", template_version: 1, template_title: "Bayelsa tenancy agreement", template_body: savedBody, reviewed_on: "2027-01-05", filled_values: savedValues, created_at: "2027-01-12T10:00:00Z" };
ok("saved agreement: the tenant's copy is word for word what the landlord downloaded", () => {
  const original = a.fillTemplate(savedBody, savedValues).text;
  assert.equal(sv.savedText(savedRow), original);
  assert.ok(original.includes("Tamuno Tenant") && original.includes("Ada Landlord") && original.includes("5 Delta Road, Yenagoa"));
  assert.ok(!/\{\{|\}\}/.test(original), "no placeholder is left in the text");
});
ok("saved agreement: it becomes a real PDF without the template still being published", () => {
  const pdf = sv.savedPdf(savedRow);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  assert.ok(pdf.length > 1500);
  assert.ok(Buffer.from(pdf.slice(-8)).toString().includes("%%EOF"));
});
ok("saved agreement: a failed save is always explained in words, never silent", () => {
  for (const m of ["plan_inactive", "no_template", "not_allowed", "something else entirely"]) assert.ok(sv.saveFailure(m).length > 20, m);
  assert.notEqual(sv.saveFailure("plan_inactive"), sv.saveFailure("no_template"));
  assert.ok(!sv.saveFailure("raw database text P0001").includes("P0001"));
});

const clauses = [{ id: "no-pets", title: "No pets", body: "The Tenant shall not keep any animal." }, { id: "generator", title: "Generator\nrules", body: "Caution of {{caution_amount}} applies." }];
ok("with no clauses ticked the text is exactly the template", () => assert.equal(a.withClauses("Body text.", []), "Body text."));
ok("ticked clauses go after the numbered clauses, lettered, under one heading", () => {
  const t = a.withClauses("# 1. ONE\n\nFirst.\n\n", clauses);
  assert.match(t, /^# 1\. ONE\n\nFirst\.\n\n# ADDITIONAL TERMS AGREED BY BOTH PARTIES\n\n# A\. No pets\n\nThe Tenant shall not keep any animal\./);
  assert.match(t, /# B\. Generator rules\n\nCaution of \{\{caution_amount\}\} applies\.$/);
  const blocks = a.parseBlocks(t);
  assert.deepEqual(blocks.filter((b) => b.kind === "heading").map((b) => b.text), ["1. ONE", "ADDITIONAL TERMS AGREED BY BOTH PARTIES", "A. No pets", "B. Generator rules"]);
});
ok("a detail used inside a clause is asked for and filled like any other", () => {
  const t = a.withClauses("Made {{agreement_date}}.", clauses);
  assert.ok(a.placeholdersIn(t).includes("caution_amount"));
  const f = a.fillTemplate(t, { agreement_date: "1 January 2027" });
  assert.deepEqual(f.missing, ["caution_amount"]);
  assert.match(a.fillTemplate(t, { agreement_date: "1 January 2027", caution_amount: "₦50,000" }).text, /Caution of ₦50,000 applies\./);
});
ok("a clause id is made from its title and is never one already taken", () => {
  assert.equal(a.clauseId("No pets!", []), "no-pets");
  assert.equal(a.clauseId("No pets!", ["no-pets"]), "no-pets-2");
  assert.equal(a.clauseId("  ", []), "clause");
  assert.match(a.clauseId("A very long title that goes on and on and on for ever", []), /^[a-z0-9-]{2,30}$/);
  assert.match(a.clauseId("###", ["clause"]), /^[a-z0-9][a-z0-9-]{1,29}$/);
});
ok("clauses are lettered A, B, C", () => assert.deepEqual([0, 1, 2].map(a.clauseLetter), ["A", "B", "C"]));
console.log(`\nALL ${n} AGREEMENT CHECKS PASSED`);
