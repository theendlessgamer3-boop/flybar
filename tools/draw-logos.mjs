// Draws FlyBar's airline badges as 16x16 PNGs: a rounded badge in the airline's livery colors with an accent stripe
// across one corner. The app writes the airline's two-letter code on top. No airline's logo or mark is drawn: only
// colors, the way departure boards show airlines.
//
// Each pixel is sampled 8x8 times and takes the average color, so the round corners and the stripe have smooth edges.
//
//   node tools/draw-logos.mjs            writes src/images/logo_XXX.png for every airline and src/logo-list.ts
//   node tools/draw-logos.mjs --sheet    also writes logo-sheet.png, every badge enlarged, next to the project folder

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src", "images");

/**
 * ICAO code: [the letters shown on the badge (the airline's initials as people know it, not its official code), badge color, stripe color, optional thin line between them, text color].
 * Text is white unless given.
 */
const LIVERIES = {
  // Canada
  ACA: ["AC", "#D52B1E", "#1A1A1A"],
  WJA: ["WJ", "#00A3AD", "#1C2D5A"],
  POE: ["PO", "#1C2D5A", "#C9A86A"],
  FLE: ["FL", "#A4CC1C", "#111111", null, "#111111"],
  TSC: ["AT", "#1B7FC4", "#49C3E8"],
  SWG: ["SU", "#FF7A00", "#FFC20E"],
  // USA
  DAL: ["DL", "#0B2343", "#E3132C"],
  UAL: ["UA", "#0033A0", "#6CACE4"],
  AAL: ["AA", "#0078D2", "#C30019", "#FFFFFF"],
  SWA: ["SW", "#304CB2", "#FFBF27", "#C8102E"],
  SCX: ["SC", "#F58220", "#1F3A5F"],
  ASA: ["AS", "#01426A", "#48A9C5"],
  JBU: ["JB", "#003876", "#0088CE"],
  // Cargo
  FDX: ["FX", "#4D148C", "#FF6200"],
  UPS: ["UPS", "#5C3A1E", "#FFB500"],
  DHL: ["DHL", "#FFCC00", "#D40511", null, "#D40511"],
  // Europe
  KLM: ["KL", "#00A1DE", "#FFFFFF"],
  BAW: ["BA", "#0E2A5C", "#E4002B", "#FFFFFF"],
  DLH: ["LH", "#05164D", "#F9BA00"],
  LOT: ["LO", "#11397E", "#FFFFFF"],
  AFR: ["AF", "#002157", "#E2001A", "#FFFFFF"],
  SWR: ["CH", "#E2001A", "#FFFFFF"],
  AUA: ["AU", "#E2001A", "#FFFFFF"],
  EDW: ["ED", "#D5001C", "#F2C200"],
  EIN: ["AL", "#00876D", "#7BC143"],
  ICE: ["IC", "#002D62", "#FFB81C"],
  FIN: ["FI", "#0B1560", "#FFFFFF"],
  VIR: ["VA", "#DA0530", "#4B1F6F"],
  IBE: ["IB", "#D7192D", "#FFC600"],
  // Middle East, Africa, South Asia
  THY: ["TK", "#C70A0C", "#FFFFFF"],
  UAE: ["EM", "#D71921", "#00843D", "#FFFFFF"],
  SVA: ["SA", "#006C35", "#E3B04B"],
  RJA: ["RJ", "#8E2433", "#E3B04B"],
  ELY: ["EA", "#0038B8", "#FFFFFF"],
  ETH: ["ET", "#078930", "#DA121A", "#FCDD09"],
  PIA: ["PI", "#01411C", "#FFFFFF"],
  AIC: ["AI", "#B5121B", "#E8B649"],
  // Asia and the Pacific
  CPA: ["CP", "#00645A", "#FFFFFF"],
  CAL: ["CI", "#1D3E7A", "#F4A6C4"],
  KAL: ["KA", "#5DB3E4", "#E0242E", null, "#0B2343"],
  JAL: ["JA", "#FFFFFF", "#E60012", null, "#E60012"],
  ANA: ["AN", "#13448F", "#00A0E9"],
  SIA: ["SI", "#00266B", "#F2A900"],
  QFA: ["QA", "#E0001B", "#FFFFFF"],
  ANZ: ["NZ", "#111111", "#FFFFFF"],
  CCA: ["CA", "#E30613", "#FFD200"],
  CSN: ["CS", "#2B87D8", "#E30613"],
  CES: ["CE", "#1F3F8F", "#D7192D"],
  HVN: ["VN", "#00616E", "#E8B649"],
  EVA: ["EV", "#00843D", "#F7941D"],
  // Latin America
  LAN: ["LA", "#1B0088", "#ED1650"],
  TAM: ["LA", "#1B0088", "#ED1650"],
  AMX: ["AM", "#0B2343", "#8FA3B8"],
  CMP: ["CO", "#1A4BA0", "#C8A24A"],
  AVA: ["AV", "#E30613", "#1A1A1A"],
};

// ---------------------------------------------------------------- drawing

const rrect = (x0, y0, x1, y1, r) => (x, y) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0;
  const cy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0;
  return cx * cx + cy * cy <= r * r;
};
const BADGE = rrect(0.05, 0.05, 15.95, 15.95, 3.4);

/** The badge's color at a point: the badge, a stripe across the bottom right corner, and an optional thin line. */
function colorAt([, bg, stripe, line], x, y) {
  if (!BADGE(x, y)) return null;
  const d = x + y;
  if (line && d >= 22.6 && d < 24) return line;
  if (d >= (line ? 24 : 23)) return stripe;
  return bg;
}

const SS = 8;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

function render(livery) {
  const px = new Uint8Array(16 * 16 * 3);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt(livery, x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
          if (!c) continue;
          const [r, g, b] = hex(c);
          sum[0] += r;
          sum[1] += g;
          sum[2] += b;
        }
      }
      for (let k = 0; k < 3; k++) px[(y * 16 + x) * 3 + k] = Math.round(sum[k] / (SS * SS));
    }
  }
  return px;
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
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Every badge enlarged, each pixel a separate dot as on the LED panel (without the code the app writes on top). */
function sheet(codes, file) {
  const S = 9;
  const COLS = 10;
  const cell = 16 * S + 8;
  const W = COLS * cell + 8;
  const H = Math.ceil(codes.length / COLS) * cell + 8;
  const out = new Uint8Array(W * H * 3).fill(0x30);
  codes.forEach((code, k) => {
    const px = render(LIVERIES[code]);
    const ox = 8 + (k % COLS) * cell;
    const oy = 8 + Math.floor(k / COLS) * cell;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++)
        for (let dy = 0; dy < S - 1; dy++)
          for (let dx = 0; dx < S - 1; dx++) {
            const o = ((oy + y * S + dy) * W + ox + x * S + dx) * 3;
            const i = (y * 16 + x) * 3;
            out[o] = px[i];
            out[o + 1] = px[i + 1];
            out[o + 2] = px[i + 2];
          }
  });
  fs.writeFileSync(file, png(W, H, out));
}

const codes = Object.keys(LIVERIES);
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (/^logo_[A-Z0-9]+\.png$/.test(f)) fs.unlinkSync(path.join(OUT, f));
for (const code of codes) fs.writeFileSync(path.join(OUT, `logo_${code}.png`), png(16, 16, render(LIVERIES[code])));
const text = codes.map((c) => `  ${c}: ["${LIVERIES[c][0]}", "${(LIVERIES[c][4] || "#FFFFFF").toUpperCase()}FF"],`).join("\n");
fs.writeFileSync(
  path.join(ROOT, "src", "logo-list.ts"),
  `// Written by tools/draw-logos.mjs: the airlines with a badge in images/logo_XXX.png, and the code and its color\n// written on it.\nexport const BADGES: Record<string, [string, string]> = {\n${text}\n};\n`,
);
console.log(`${codes.length} badges written to src/images`);
if (process.argv.includes("--sheet")) {
  sheet(codes, path.join(ROOT, "..", "logo-sheet.png"));
  console.log("sheet: logo-sheet.png");
}
