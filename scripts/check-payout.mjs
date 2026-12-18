// Run: node scripts/check-payout.mjs   (bundles src/app/lib/payout.ts with rolldown, which ships with Vite 8)
import assert from "node:assert/strict";
import { build } from "rolldown";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const out = path.join(mkdtempSync(path.join(tmpdir(), "oga-")), "payout.mjs");
await build({ input: "src/app/lib/payout.ts", platform: "node", logLevel: "silent", output: { file: out, format: "esm" } });
const p = await import(pathToFileURL(out).href);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

ok("an account number is exactly ten digits", () => {
  assert.equal(p.isAccountNumber("0123456789"), true); assert.equal(p.isAccountNumber(" 0123456789 "), true);
  for (const bad of ["", "123", "01234567890", "01234abcde", "0123 456789"]) assert.equal(p.isAccountNumber(bad), false, bad);
});
ok("the landlord is told plainly where things stand", () => {
  assert.equal(p.payoutStatus(null).tone, "none");
  const w = p.payoutStatus({ status: "waiting", accept_online: false });
  assert.equal(w.tone, "wait"); assert.match(w.detail, /first payout/i); assert.match(w.detail, /next working day/i);
  const on = p.payoutStatus({ status: "verified", accept_online: true });
  assert.equal(on.headline, "Tenants can pay you online"); assert.match(on.detail, /next working day/i);
  assert.match(p.payoutStatus({ status: "verified", accept_online: false }).headline, /off/i);
});
ok("the timing sentence says working days and who pays Paystack's fee", () => {
  assert.match(p.PAYOUT_TIMING, /next working day/); assert.match(p.PAYOUT_TIMING, /public holidays/);
  assert.match(p.PAYOUT_TIMING, /tenant pays Paystack's fee on top/); assert.match(p.PAYOUT_TIMING, /full rent/);
});
ok("the tenant is charged rent + Paystack's fee, so the landlord receives the full rent", () => {
  // [rent, total charged] in kobo; mirrors app.rent_total_kobo in migration 0029
  const cases = [[10000, 10153], [246000, 249747], [247000, 260914], [5000000, 5086295], [10000000, 10162437], [20000000, 20200000], [120000000, 120200000]];
  for (const [rent, total] of cases) {
    assert.equal(p.rentTotalKobo(rent), total, `rent ${rent}`);
    assert.equal(total - p.paystackFeeKobo(total) >= rent, true, `landlord nets the full rent ${rent}`);
  }
  assert.equal(p.paystackFeeKobo(20200000), 200000);        // fee capped at ₦2,000
  assert.equal(p.paystackFeeKobo(10153), 153);              // ₦100 flat part waived under ₦2,500
});
ok("the account is shown with only its last four digits", () => {
  assert.equal(p.maskedAccount({ bank_name: "GTBank", account_number: "0123456789" }), "GTBank ····6789");
});
ok("the amount a tenant may pay online", () => {
  assert.equal(p.onlineAmountProblem(null, 5000000) !== null, true);
  assert.equal(p.onlineAmountProblem(0, 5000000) !== null, true);
  assert.equal(p.onlineAmountProblem(1.5, 5000000) !== null, true);
  assert.match(p.onlineAmountProblem(5000001, 5000000), /more than/);
  assert.match(p.onlineAmountProblem(5000, 5000000), /₦100/);
  assert.equal(p.onlineAmountProblem(10000, 5000000), null);
  assert.equal(p.onlineAmountProblem(5000000, 5000000), null);
  assert.equal(p.onlineAmountProblem(5000, 5000), null);        // all that is left may be below the smallest payment
});

console.log(`\nALL ${n} PAYOUT CHECKS PASSED`);
