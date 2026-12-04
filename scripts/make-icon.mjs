// Draws the launcher icon (a small heatmap) into launcher/icon.png and launcher/icon.ico.
// Run: node scripts/make-icon.mjs
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const S = 256;
const px = Buffer.alloc(S * S * 4);
const BG = [35, 38, 44];
// Heat levels per cell (4 rows x 5 columns), 0 = empty
const GRID = [
  [0, 1, 3, 1, 0],
  [1, 2, 4, 2, 1],
  [0, 3, 4, 3, 0],
  [2, 1, 2, 4, 1],
];
const HEAT = [null, [64, 110, 160], [70, 170, 140], [240, 180, 60], [235, 90, 60]];

const inRounded = (x, y, r) => {
  const cx = Math.min(Math.max(x, r), S - 1 - r);
  const cy = Math.min(Math.max(y, r), S - 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const pad = 30, gap = 8;
const cw = (S - 2 * pad - 4 * gap) / 5, ch = (S - 2 * pad - 3 * gap) / 4;
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (!inRounded(x, y, 44)) continue; // transparent corner
    let c = BG;
    const col = Math.floor((x - pad) / (cw + gap)), row = Math.floor((y - pad) / (ch + gap));
    const ox = x - pad - col * (cw + gap), oy = y - pad - row * (ch + gap);
    if (col >= 0 && col < 5 && row >= 0 && row < 4 && ox < cw && oy < ch) {
      const h = HEAT[GRID[row][col]];
      c = h ?? [48, 52, 60];
    }
    px.set([...c, 255], i);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

// ICO with one 256x256 PNG entry
const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.set([0, 0, 0, 0], 6); // 256x256, no palette
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);

const dir = new URL("../launcher/", import.meta.url);
writeFileSync(new URL("icon.png", dir), png);
writeFileSync(new URL("icon.ico", dir), Buffer.concat([ico, png]));
console.log("launcher/icon.png and launcher/icon.ico written");
