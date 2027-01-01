// Generates the Calm Ledger app icons (indigo tile, brass roofline and door,
// paper walls) as PNGs into public/. Runs before every build, so the icons
// in the repo never need to be committed as binaries.
// Run: node scripts/make-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const INDIGO = [0x25, 0x21, 0x5e];
const BRASS = [0xd9, 0xa4, 0x41];
const PAPER = [0xfa, 0xf7, 0xf0];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Distance from point to segment, in unit space.
function seg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function draw(size, maskable) {
  const SS = 4; // supersample
  const rgba = Buffer.alloc(size * size * 4);
  const pad = maskable ? 0.1 : 0; // safe zone for maskable icons
  const scale = 1 - pad * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const u = (x + (sx + 0.5) / SS) / size;
        const v = (y + (sy + 0.5) / SS) / size;
        // rounded tile (full-bleed square for maskable)
        const rad = maskable ? 0 : 0.22;
        const qx = Math.max(Math.abs(u - 0.5) - (0.5 - rad), 0);
        const qy = Math.max(Math.abs(v - 0.5) - (0.5 - rad), 0);
        if (Math.hypot(qx, qy) > rad) continue;
        const px = (u - pad) / scale, py = (v - pad) / scale;
        let col = INDIGO;
        const roof = Math.min(seg(px, py, 0.19, 0.47, 0.5, 0.2), seg(px, py, 0.5, 0.2, 0.81, 0.47));
        const walls = Math.min(
          seg(px, py, 0.3, 0.44, 0.3, 0.76), seg(px, py, 0.3, 0.76, 0.7, 0.76), seg(px, py, 0.7, 0.76, 0.7, 0.44));
        const door = Math.min(
          seg(px, py, 0.44, 0.76, 0.44, 0.58), seg(px, py, 0.44, 0.58, 0.56, 0.58), seg(px, py, 0.56, 0.58, 0.56, 0.76));
        if (walls < 0.035) col = PAPER;
        if (roof < 0.04) col = BRASS;
        if (door < 0.032) col = BRASS;
        r += col[0]; g += col[1]; b += col[2]; a += 255;
      }
      const n = SS * SS, i = (y * size + x) * 4;
      rgba[i] = r / n; rgba[i + 1] = g / n; rgba[i + 2] = b / n; rgba[i + 3] = a / n;
    }
  }
  return png(size, rgba);
}

const files = [
  ["icon-512-v2.png", 512, false],
  ["icon-192-v2.png", 192, false],
  ["icon-maskable-512-v2.png", 512, true],
  ["apple-touch-icon-v2.png", 180, false],
  ["favicon-48-v2.png", 48, false],
  ["favicon-32-v2.png", 32, false],
];
for (const [name, size, maskable] of files) {
  writeFileSync(join(OUT, name), draw(size, maskable));
  console.log("wrote", name);
}
