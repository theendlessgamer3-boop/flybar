// A sheet of the front display's sky at different times of day (columns) and in different weather (rows), enlarged
// with each pixel a dot as on the LED panel. For checking the look without waiting for the weather.
//   node tools/sky-preview.mjs        writes sky-sheet.png next to the project folder
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { renderSky, weatherOf, FAIR, SKY_W, SKY_H } from "../src/sky.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LAT = 34.05; // Los Angeles
const LON = -118.25;
// Local times (UTC-8) on 1 December 2026: night, dawn, golden hour, noon, sunset, dusk, moonlit late evening.
const TIMES = ["03:00", "06:25", "07:20", "12:00", "16:42", "17:05", "21:30"].map((t) => {
  const [h, m] = t.split(":").map(Number);
  return Date.UTC(2026, 11, 1, h + 8, m, 7);
});
const WEATHERS = [
  FAIR,
  weatherOf(0, 0, 5, 20),
  weatherOf(2, 55, 18, 15),
  weatherOf(3, 100, 12, 12),
  weatherOf(53, 90, 10, 11),
  weatherOf(63, 95, 25, 10),
  weatherOf(73, 95, 10, -3),
  weatherOf(45, 100, 3, 4),
  weatherOf(95, 100, 30, 18),
  FAIR,
  weatherOf(2, 55, 18, 15),
];
// The last two rows: a plane at cruise crossing the sky, with its contrail.
const planeFor = (row, at) =>
  row >= WEATHERS.length - 2
    ? row === WEATHERS.length - 1
      ? { east: 0.4, north: -3, alt: 37000, gs: 450, track: 355, at: at - 40000, range: 12 } // heading north, straight over
      : { east: 3, north: 1.5, alt: 36000, gs: 460, track: 250, at: at - 60000, range: 12 }
    : null;

const S = 6;
const GAP = 10;
const W = TIMES.length * (SKY_W * S + GAP) + GAP;
const H = WEATHERS.length * (SKY_H * S + GAP) + GAP;
const img = new Uint8Array(W * H * 3).fill(30);
WEATHERS.forEach((w, row) =>
  TIMES.forEach((at, col) => {
    // A storm frame with its lightning, to see it.
    const t = w.kind === "storm" && col === 6 ? findFlash(at, w) : at;
    const px = renderSky({ lat: LAT, lon: LON, at: t, weather: w, plane: planeFor(row, t) });
    const ox = GAP + col * (SKY_W * S + GAP);
    const oy = GAP + row * (SKY_H * S + GAP);
    for (let y = 0; y < SKY_H; y++)
      for (let x = 0; x < SKY_W; x++)
        for (let dy = 0; dy < S - 1; dy++)
          for (let dx = 0; dx < S - 1; dx++) {
            const i = ((oy + y * S + dy) * W + ox + x * S + dx) * 3;
            const j = (y * SKY_W + x) * 3;
            img[i] = Math.min(255, px[j]);
            img[i + 1] = Math.min(255, px[j + 1]);
            img[i + 2] = Math.min(255, px[j + 2]);
          }
  }),
);

function findFlash(at, w) {
  for (let k = 0; k < 2000; k++) {
    const t = at + k * 500;
    const p = renderSky({ lat: LAT, lon: LON, at: t, weather: w });
    if (p[0] > 40) return t;
  }
  return at;
}

function crc32(buf) {
  let c = -1;
  for (const v of buf) {
    c ^= v;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ -1) >>> 0;
}
function png(w, h, rgb) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const file = path.join(ROOT, "..", "sky-sheet.png");
fs.writeFileSync(file, png(W, H, img));
console.log(`wrote ${file}`);
