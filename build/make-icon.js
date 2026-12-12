// يولّد أيقونة البرنامج build/icon.png (512×512) بدون أي مكتبات خارجية
// التشغيل: node build/make-icon.js
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { hsv } from '../public/shared/effects.js';

const S = 512, R = 96; // المقاس ونصف قطر الحواف
const px = Buffer.alloc(S * S * 4);
const grid = 8, cell = S / grid;

for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const i = (y * S + x) * 4;
  // مربع بحواف دائرية
  const dx = Math.max(R - x, 0, x - (S - 1 - R)), dy = Math.max(R - y, 0, y - (S - 1 - R));
  const alpha = Math.max(0, Math.min(1, R - Math.hypot(dx, dy) + 0.5));
  // شبكة لمبات LED ملونة بقوس قزح دائري
  const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
  const lx = (x % cell) - cell / 2, ly = (y % cell) - cell / 2;
  const d = Math.hypot(lx, ly) / (cell * 0.36);
  const ang = Math.atan2(cy - grid / 2 + 0.5, cx - grid / 2 + 0.5) / (Math.PI * 2);
  const [r, g, b] = hsv(ang, 0.9, 1);
  const led = Math.max(0, Math.min(1, (1 - d) * 3));
  const glow = Math.max(0, 1 - d / 1.6) * 0.35;
  const k = Math.min(1, led + glow);
  const bg = [13, 15, 20];
  px[i] = bg[0] + (r * 255 - bg[0]) * k;
  px[i + 1] = bg[1] + (g * 255 - bg[1]) * k;
  px[i + 2] = bg[2] + (b * 255 - bg[2]) * k;
  px[i + 3] = alpha * 255;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'icon.png');
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
