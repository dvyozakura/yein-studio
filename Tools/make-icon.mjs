// node Tools/make-icon.mjs : generate the placeholder yein Studio icon (studio/build/icon.ico + icon.png).
// No image tools or packages: draws with simple shapes (4x4 supersampling), encodes PNG with node:zlib,
// wraps 256/48/32/16 px PNGs in an .ico. Replace studio/build/icon.ico with a real design any time.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BG = [0x16, 0x18, 0x2c]; // app panel colour
const ACCENT = [0xff, 0x7a, 0xa8]; // app accent (pink)
const DOT = [0xee, 0xf0, 0xff];

/** Shape test in unit coordinates (0..1). Returns [r,g,b] or null (transparent). */
function shade(x, y) {
  // rounded square
  const r = 0.2, m = 0.03;
  const qx = Math.max(Math.abs(x - 0.5) - (0.5 - m - r), 0);
  const qy = Math.max(Math.abs(y - 0.5) - (0.5 - m - r), 0);
  if (qx * qx + qy * qy > r * r) return null;
  // three "players" around a table: dots on a ring + an accent ring
  const dx = x - 0.5, dy = y - 0.52;
  const d = Math.hypot(dx, dy);
  for (const a of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
    const cx = 0.5 + Math.cos(a) * 0.26, cy = 0.52 + Math.sin(a) * 0.26;
    if (Math.hypot(x - cx, y - cy) < 0.11) return DOT;
  }
  if (d > 0.12 && d < 0.17) return ACCENT;
  if (d <= 0.08) return ACCENT;
  return BG;
}

export function drawRgba(size) {
  const px = Buffer.alloc(size * size * 4);
  const S = 4;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const c = shade((i + (sx + 0.5) / S) / size, (j + (sy + 0.5) / S) / size);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      const o = (j * size + i) * 4;
      if (a) { px[o] = Math.round(r / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); }
      px[o + 3] = Math.round((a / (S * S)) * 255);
    }
  }
  return px;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

export function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function encodeIco(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, k) => {
    const e = 6 + 16 * k;
    head[e] = size >= 256 ? 0 : size; head[e + 1] = size >= 256 ? 0 : size;
    head[e + 2] = 0; head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

export function buildIcon() {
  const pngs = [256, 48, 32, 16].map((size) => ({ size, data: encodePng(size, drawRgba(size)) }));
  return { ico: encodeIco(pngs), png256: pngs[0].data };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const out = path.join(root, 'studio', 'build');
  fs.mkdirSync(out, { recursive: true });
  const { ico, png256 } = buildIcon();
  fs.writeFileSync(path.join(out, 'icon.ico'), ico);
  fs.writeFileSync(path.join(out, 'icon.png'), png256);
  console.log(`wrote studio/build/icon.ico (${ico.length} bytes) and icon.png`);
}
