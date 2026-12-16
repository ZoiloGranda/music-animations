#!/usr/bin/env node
// Generate the 1024x1024 app icon source PNG (rounded dark tile, lime gradient, 3 bars).
// Pure Node (zlib) — no image libraries needed. `npx tauri icon` turns it into all sizes.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const S = 1024;

function crc32(buf) {
  let c,
    crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

const px = Buffer.alloc(S * S * 4);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

// rounded-rect signed distance
function rrect(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

// three bars (like the in-app app-icon): x-center, top, bottom
const bars = [
  { x: 328, y0: 430, y1: 700 },
  { x: 512, y0: 250, y1: 700 },
  { x: 696, y0: 360, y1: 700 },
];
const BH = 88;

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    // transparent outside the rounded tile
    const tile = rrect(x + 0.5, y + 0.5, 512, 512, 440, 440, 190);
    const tileA = clamp(0.5 - tile);
    // drop shadow / halo of lime behind tile
    const halo = clamp(1 - Math.max(0, tile + 10) / 90);

    // tile gradient: #d7ff66 -> #8be24b, diagonal
    const g = clamp((x + y) / (2 * S));
    let r = mix(0xd9, 0x86, g),
      gr = mix(0xff, 0xe4, g),
      b = mix(0x6e, 0x40, g);
    // subtle top highlight
    const hl = clamp(1 - y / 140) * 0.18;
    r = mix(r, 255, hl);
    gr = mix(gr, 255, hl);
    b = mix(b, 255, hl);
    // inner border darkening
    const edge = clamp((-tile) / 26);
    r *= mix(0.72, 1, edge);
    gr *= mix(0.72, 1, edge);
    b *= mix(0.72, 1, edge);

    // bars with glow
    let barMask = 0;
    for (const bar of bars) {
      const d = rrect(x + 0.5, y + 0.5, bar.x, (bar.y0 + bar.y1) / 2, BH / 2, (bar.y1 - bar.y0) / 2, 26);
      barMask = Math.max(barMask, clamp(0.5 - d));
    }
    // dark ink color
    r = mix(r, 0x05, barMask);
    gr = mix(gr, 0x07, barMask);
    b = mix(b, 0x0c, barMask);

    // compose: transparent bg -> halo -> tile
    let a = tileA;
    let outR = r,
      outG = gr,
      outB = b;
    if (tileA < 1) {
      // halo color lime with low alpha, then tile over it
      const haloA = halo * 0.35;
      const underR = 0x05,
        underG = 0x07,
        underB = 0x0c;
      const tA = tileA + haloA * (1 - tileA);
      if (tA > 0) {
        outR = (r * tileA + (0xc6 * haloA + underR * (1 - haloA)) * (1 - tileA)) / tA;
        outG = (gr * tileA + (0xff * haloA + underG * (1 - haloA)) * (1 - tileA)) / tA;
        outB = (b * tileA + (0x3d * haloA + underB * (1 - haloA)) * (1 - tileA)) / tA;
      }
      a = tA;
    }
    px[i] = Math.round(clamp(outR, 0, 255));
    px[i + 1] = Math.round(clamp(outG, 0, 255));
    px[i + 2] = Math.round(clamp(outB, 0, 255));
    px[i + 3] = Math.round(clamp(a) * 255);
  }
}

// PNG scanlines (filter 0)
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outPath = path.join(root, "src-tauri", "icon-source.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`[icon] wrote ${path.relative(root, outPath)} (${(png.length / 1024).toFixed(1)} KB)`);
