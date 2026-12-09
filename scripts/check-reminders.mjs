// Run: node scripts/check-reminders.mjs   (bundles src/app/lib/reminders.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "reminders.mjs");
await build({ input: "src/app/lib/reminders.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const r = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const vars = { tenantName: "Ada Obi", amountKobo: 40000000, forLabel: "Rent", unitLabel: "Flat 1", propertyName: "Palm Court", dueDate: "2027-01-01", payment: "", landlordName: "Obi Landlord" };

ok("payment block uses what is set and nothing else", () => {
  assert.equal(r.paymentBlock(null), "");
  assert.equal(r.paymentBlock({ pay_bank_name: null, pay_account_name: null, pay_account_number: null, pay_note: null }), "");
  assert.equal(r.paymentBlock({ pay_bank_name: "GTBank", pay_account_name: "Obi Properties", pay_account_number: "0123456789", pay_note: "Use your flat as the reference." }),
    "Please pay to: GTBank, account name Obi Properties, account number 0123456789. Use your flat as the reference.");
  assert.equal(r.paymentBlock({ pay_bank_name: null, pay_account_name: null, pay_account_number: null, pay_note: "Cash at the office." }), "Cash at the office.");
});
ok("default wording fills in every field", () => {
  const msg = r.renderReminder(null, { ...vars, payment: "Please pay to: GTBank, account number 0123456789." });
  assert.equal(msg, "Hello Ada, this is a friendly reminder that ₦400,000 for Rent (Flat 1, Palm Court) was due on 1 Jan 2027.\nPlease pay to: GTBank, account number 0123456789.\nPlease send your payment confirmation once it is done. Thank you.\nObi Landlord");
});
ok("no payment instructions leaves no empty line", () => {
  const msg = r.renderReminder("", vars);
  assert.ok(!msg.includes("\n\n"));
  assert.ok(!/\{|\}/.test(msg));
  assert.equal(msg.split("\n").length, 3);
});
ok("a custom template and repeated placeholders", () => {
  assert.equal(r.renderReminder("{name}, {name}: {amount} due {due}.", vars), "Ada, Ada: ₦400,000 due 1 Jan 2027.");
});
ok("unknown placeholders are left visible", () => assert.equal(r.renderReminder("Hi {nmae}", vars), "Hi {nmae}"));
ok("empty unit and property do not leave empty brackets", () => {
  const msg = r.renderReminder("Rent ({unit}, {property}) due.", { ...vars, unitLabel: "", propertyName: "" });
  assert.equal(msg, "Rent due.");
});
ok("whatsapp and email links", () => {
  assert.equal(r.whatsappReminderLink("+2348031234567", "Hi there\nbye"), "https://wa.me/2348031234567?text=Hi%20there%0Abye");
  assert.equal(r.whatsappReminderLink(null, "x"), null);
  assert.equal(r.whatsappReminderLink("08031234567", "x"), null); // only normalised numbers
  assert.equal(r.mailtoLink("a@b.com", "Rent & more", "Line 1\nLine 2"), "mailto:a@b.com?subject=Rent%20%26%20more&body=Line%201%0ALine%202");
  assert.equal(r.mailtoLink("", "s", "b"), null);
  assert.equal(r.reminderSubject("Rent", "2027-01-01"), "Rent reminder: Rent due 1 Jan 2027");
});
ok("last reminded wording", () => {
  const now = new Date(2027, 5, 10, 12, 0);
  assert.equal(r.agoText(new Date(2027, 5, 10, 8, 0).toISOString(), now), "today");
  assert.equal(r.agoText(new Date(2027, 5, 9, 23, 0).toISOString(), now), "yesterday");
  assert.equal(r.agoText(new Date(2027, 5, 3, 9, 0).toISOString(), now), "7 days ago");
});
ok("a titled tenant is greeted by title and surname, never by the title alone", () => {
  assert.ok(r.renderReminder("Hello {name},", { ...vars, tenantName: "Mrs. Ada Okafor" }).startsWith("Hello Mrs. Okafor,"));
  assert.ok(r.renderReminder("Hello {name},", { ...vars, tenantName: "Miss Ngozi Bello" }).startsWith("Hello Miss Bello,"));
});
console.log(`\nALL ${n} REMINDER CHECKS PASSED`);
