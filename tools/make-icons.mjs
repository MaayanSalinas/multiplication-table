// מייצר את קובצי האייקון (PNG) בלי ספריות ובלי דפדפן: node tools/make-icons.mjs
// הציור זהה ל-icons/icon.svg: רקע אינדיגו מלא ו-3x3 נקודות בצבעי השליטה.
// כלי פיתוח בלבד. האפליקציה עצמה לא משתמשת בו.

import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const BG = [0x34, 0x48, 0xC5];
const GREEN = [0x2D, 0x9F, 0x6B];
const ORANGE = [0xEC, 0xA8, 0x34];
const RED = [0xE0, 0x57, 0x4C];
const WHITE = [0xFF, 0xFF, 0xFF];

// ביחידות של viewBox 100: מרכזים ב-30/50/70, רדיוס 7.5 (בתוך האזור הבטוח של maskable)
const R = 7.5;
const DOTS = [
  [30, 30, GREEN], [50, 30, GREEN], [70, 30, ORANGE],
  [30, 50, GREEN], [50, 50, ORANGE], [70, 50, RED],
  [30, 70, ORANGE], [50, 70, RED], [70, 70, WHITE],
];

const SS = 4;   // דגימת-על 4x4 לכל פיקסל, כדי שקצות העיגולים יהיו חלקים

function colorAt(u, v) {
  for (const [cx, cy, color] of DOTS) {
    if ((u - cx) ** 2 + (v - cy) ** 2 <= R * R) return color;
  }
  return BG;
}

function render(size) {
  const stride = size * 3 + 1;              // בייט מסנן בתחילת כל שורה
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt(((x + (sx + 0.5) / SS) / size) * 100, ((y + (sy + 0.5) / SS) / size) * 100);
          sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
        }
      }
      const o = y * stride + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(sum[k] / (SS * SS));
    }
  }
  return raw;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;    // 8 ביט לערוץ
  ihdr[9] = 2;    // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(render(size), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = new URL('../icons/', import.meta.url);
for (const size of [192, 512]) {
  const file = png(size);
  // אותו ציור משמש גם כאייקון רגיל וגם כ-maskable: הרקע מלא והנקודות באזור הבטוח
  writeFileSync(new URL(`icon-${size}.png`, dir), file);
  writeFileSync(new URL(`maskable-${size}.png`, dir), file);
  console.log(`icons/icon-${size}.png + icons/maskable-${size}.png  ${size}x${size}  ${file.length} bytes`);
}
