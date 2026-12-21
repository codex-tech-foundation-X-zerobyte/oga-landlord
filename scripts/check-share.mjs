// Run: node scripts/check-share.mjs
// Checks what shows when someone shares the link: the tags in index.html and the sharing image itself.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const tag = (re) => (html.match(re) ?? [])[1];
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  " + name); };

const site = tag(/<link rel="canonical" href="([^"]+)"/);
ok("the page has one address to be shared, written in full with https", () => {
  assert.match(site, /^https:\/\/[a-z0-9.-]+\/$/);
  assert.equal(tag(/property="og:url" content="([^"]+)"/), site);
});
ok("the sharing image is named in full on the same site, for Facebook, WhatsApp and X", () => {
  assert.equal(tag(/property="og:image" content="([^"]+)"/), site + "og-image.png");
  assert.equal(tag(/name="twitter:image" content="([^"]+)"/), site + "og-image.png");
  assert.equal(tag(/name="twitter:card" content="([^"]+)"/), "summary_large_image");
});
ok("there is a title, a description and a plain-words description of the picture", () => {
  assert.ok(tag(/property="og:title" content="([^"]+)"/).length >= 10);
  const d = tag(/property="og:description" content="([^"]+)"/); assert.ok(d.length >= 40 && d.length <= 200);
  assert.ok(tag(/property="og:image:alt" content="([^"]+)"/).length >= 10);
  assert.equal(tag(/property="og:title" content="([^"]+)"/), tag(/name="twitter:title" content="([^"]+)"/));
});
ok("the image is a 1200 by 630 PNG under 1 MB, as sharing sites like it", () => {
  const png = readFileSync("public/og-image.png");
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1200); assert.equal(png.readUInt32BE(20), 630);
  assert.ok(statSync("public/og-image.png").size < 1_000_000);
  assert.equal(tag(/property="og:image:width" content="(\d+)"/), "1200"); assert.equal(tag(/property="og:image:height" content="(\d+)"/), "630");
});

console.log(`\nALL ${n} SHARING CHECKS PASSED`);
