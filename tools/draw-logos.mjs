// Draws FlyBar's airline symbols as 16x16 PNGs with smooth edges.
//
// Each symbol is made of shapes (circles, polygons, curves, strokes) in a 16x16 space. Every pixel is sampled 8x8
// times and takes the average color, so edges get in-between shades instead of jagged steps. The front display is
// black, so pixels are drawn onto black.
//
//   node tools/draw-logos.mjs            writes src/images/logo_XXX.png for every airline
//   node tools/draw-logos.mjs --sheet    also writes logo-sheet.png, every symbol enlarged, to look them over
//   node tools/draw-logos.mjs --sheet ACA,DAL   only these

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src", "images");

// ---------------------------------------------------------------- shapes: (x, y) => boolean, in 0..16

const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const ring = (cx, cy, r0, r1) => (x, y) => {
  const d = (x - cx) ** 2 + (y - cy) ** 2;
  return d >= r0 * r0 && d <= r1 * r1;
};
const ellipse = (cx, cy, rx, ry, deg = 0) => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
  };
};
const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const rrect = (x0, y0, x1, y1, r) => (x, y) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0;
  const cy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0;
  return cx * cx + cy * cy <= r * r;
};
const poly = (pts) => (x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const segDist = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
};
/** A line of width w along points; w may be a function of the position along the line (0..1) for tapering. */
const stroke = (pts, w) => {
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = lens[lens.length - 1] || 1;
  return (x, y) => {
    for (let i = 1; i < pts.length; i++) {
      const width = typeof w === "function" ? w((lens[i - 1] + lens[i]) / 2 / total) : w;
      if (segDist(x, y, pts[i - 1], pts[i]) <= width / 2) return true;
    }
    return false;
  };
};
/** Hand-placed pixels: the cells of 16 rows that hold `key`, drawn crisp. */
const pixels = (rows, key = "#") => (x, y) => rows[Math.floor(y)]?.charAt(Math.floor(x)) === key;
const half = (rows) => rows.map((r) => r + r.split("").reverse().join(""));
const or = (...s) => (x, y) => s.some((f) => f(x, y));
const and = (...s) => (x, y) => s.every((f) => f(x, y));
const minus = (a, ...b) => (x, y) => a(x, y) && !b.some((f) => f(x, y));

// ---------------------------------------------------------------- point helpers

const bez = (p0, p1, p2, p3, n = 20) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
};
/** Points on an arc; degrees, 0 is right, 90 is down. */
const arc = (cx, cy, r, a0, a1, n = 32) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
};
/** A right half (x >= 8, listed top to bottom) made whole by mirroring it across the middle. */
const mirrored = (right) => right.concat(right.map(([x, y]) => [16 - x, y]).reverse());
const star = (cx, cy, ro, ri, n = 5, rot = -90) => {
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    const r = i % 2 ? ri : ro;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
};
const place = (pts, cx, cy, s) => pts.map(([u, v]) => [cx + u * s, cy + v * s]);

// ---------------------------------------------------------------- shared parts

const BADGE_CIRCLE = circle(8, 8, 7.95);
const BADGE = rrect(0.05, 0.05, 15.95, 15.95, 3.4);

/** The maple leaf, right half, in -1..1 (the stem runs down). */
const LEAF_R = [
  [0, -1],
  [0.17, -0.66],
  [0.38, -0.78],
  [0.27, -0.24],
  [0.54, -0.55],
  [0.61, -0.38],
  [0.94, -0.46],
  [0.76, -0.1],
  [0.92, -0.02],
  [0.4, 0.26],
  [0.47, 0.44],
  [0.07, 0.34],
  [0.07, 0.92],
];
const leaf = (cx, cy, s) => poly(place(LEAF_R.concat(LEAF_R.map(([u, v]) => [-u, v]).reverse()), cx, cy, s));

/** A crown: KLM and Royal Jordanian. */
const crown = () =>
  or(
    and(ellipse(8, 9.2, 4.9, 4.2), rect(0, 0, 16, 9.2)),
    rect(3.1, 9.2, 12.9, 10.3),
    rect(3.1, 11.4, 12.9, 12.4),
    circle(3.4, 6.2, 0.95),
    circle(5.6, 4.4, 0.95),
    circle(10.4, 4.4, 0.95),
    circle(12.6, 6.2, 0.95),
    rect(7.5, 2.1, 8.5, 4.9),
    rect(6.6, 2.9, 9.4, 3.8),
  );

/** A crane in flight, head up and to the right. */
const crane = (k = 1) => {
  const P = (x, y) => [8 + (x - 8) * k, 8 + (y - 8) * k];
  const C = (x, y) => P(x, y);
  return or(
    poly([P(2.4, 3.2), P(5.8, 4.0), P(9.4, 7.6), P(7.8, 9.4)]),
    poly([P(5.2, 2.0), P(7.6, 3.2), P(10.0, 7.0), P(9.0, 7.8)]),
    ellipse(C(8.8, 8.6)[0], C(8.8, 8.6)[1], 2.2 * k, 1.2 * k, -42),
    stroke([P(9.8, 7.8), P(11.0, 5.6), P(11.8, 3.9)], 1.1 * k),
    circle(P(12.0, 3.7)[0], P(12.0, 3.7)[1], 0.85 * k),
    stroke([P(12.2, 3.6), P(13.8, 3.2)], 0.6 * k),
    stroke([P(9.6, 9.8), P(11.4, 12.0), P(12.8, 12.6)], 0.75 * k),
  );
};

/** A crown in pixels: KLM and Royal Jordanian. */
const CROWN_PX = () =>
  pixels(
    half([
      "........",
      "........",
      ".......#",
      "......##",
      "..#....#",
      "..#..#.#",
      "..##.###",
      "..######",
      "..######",
      "...#####",
      "........",
      "..######",
      "........",
      "........",
      "........",
      "........",
    ]),
  );

/** The crane in pixels: a raised wing, the body, the neck up to the head and beak, trailing legs. */
const CRANE_PX = [
  "................",
  "................",
  "...#...#........",
  "...##..##.......",
  "....##.###...##.",
  ".....#####..##..",
  ".....######.#...",
  "......######....",
  ".....######.....",
  "....###.........",
  "....##..........",
  "...##...........",
  "..#.............",
  "................",
  "................",
  "................",
]

/** A koru: a fern frond unfurling into a spiral. */
const koru = (flip = false) => {
  const pts = [];
  const turns = 1.55;
  for (let i = 0; i <= 80; i++) {
    const t = (i / 80) * turns * 2 * Math.PI;
    const r = 1.0 + (5.2 * t) / (turns * 2 * Math.PI);
    const a = t + Math.PI;
    pts.push([8.4 + r * Math.cos(a), 7.4 + r * Math.sin(a)]);
  }
  const last = pts[pts.length - 1];
  pts.push([last[0] - 0.2, 15.2]);
  const all = pts.map(([x, y]) => (flip ? [16 - x, y] : [x, y]));
  return or(stroke(all, (t) => 1.2 + t * 1.3), circle(flip ? 16 - 8.4 : 8.4, 7.4, 1.5));
};

const petals = (n, dist, rx, ry, cx = 8, cy = 8, rot = -90) => {
  const s = [];
  for (let k = 0; k < n; k++) {
    const a = rot + (k * 360) / n;
    const r = (a * Math.PI) / 180;
    s.push(ellipse(cx + dist * Math.cos(r), cy + dist * Math.sin(r), rx, ry, a));
  }
  return or(...s);
};

// ---------------------------------------------------------------- the symbols: layers drawn in order, later on top

const L = (color, shape) => ({ color, shape });

const LOGOS = {
  // ---- Canada
  ACA: [
    L("#E31837", BADGE_CIRCLE),
    L(
      "#FFFFFF",
      pixels(
        half([
          "........",
          "........",
          ".......#",
          "......##",
          "...#..##",
          "...##.##",
          ".#.#####",
          "..######",
          "...#####",
          "....####",
          "..######",
          "...#####",
          ".......#",
          ".......#",
          "........",
          "........",
        ]),
      ),
    ),
  ],
  WJA: [L("#1FB6D6", leaf(8, 7.2, 7.9))],
  POE: [
    L("#1C2D5A", BADGE),
    L("#FFFFFF", or(rect(4.6, 3, 6.9, 13), minus(rrect(4.6, 3, 12, 9.6, 3.3), rrect(6.9, 5.1, 9.8, 7.5, 1.3)))),
  ],
  FLE: [
    L("#A4CC1C", BADGE),
    L("#111111", or(rect(6.2, 5.6, 8.3, 13.2), stroke(bez([7.25, 6.2], [7.2, 3.2], [8.6, 2.6], [11, 2.9]), 2.1), rect(4.4, 6.2, 10.6, 8))),
  ],
  TSC: [L("#3FB4E8", poly(star(8, 8.6, 7.8, 3.2)))],
  SWG: [
    L("#FFC20E", or(...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => stroke(arc(8, 8, 5.4, a, a, 1).concat(arc(8, 8, 7.4, a, a, 1)), 1.5)))),
    L("#FF7A00", circle(8, 8, 3.9)),
  ],

  // ---- USA
  DAL: [L("#E3132C", poly([[8, 1.3], [8, 14.6], [0.6, 14.6]])), L("#9B1B30", poly([[8, 1.3], [15.4, 14.6], [8, 14.6]]))],
  UAL: [
    L("#0B3A8C", BADGE_CIRCLE),
    L(
      "#8CC4F5",
      and(
        circle(8, 8, 7.2),
        or(
          stroke(bez([0, 3.4], [4, 5.4], [12, 5.4], [16, 3.4]), 1.0),
          stroke(bez([0, 7.4], [4, 10], [12, 10], [16, 7.4]), 1.0),
          stroke(bez([0, 11.6], [4, 14.4], [12, 14.4], [16, 11.6]), 1.0),
          stroke(bez([8, 0], [3.6, 4], [3.6, 12], [8, 16]), 0.9),
        ),
      ),
    ),
  ],
  AAL: [
    L("#0078D2", BADGE),
    L("#C30019", and(BADGE, (x, y) => x - y > 1.2)),
    L("#FFFFFF", and(BADGE, (x, y) => Math.abs(x - y - 0.2) < 1.0)),
  ],
  SWA: (() => {
    const heart = or(circle(5.1, 6.2, 3.4), circle(10.9, 6.2, 3.4), poly([[1.9, 7.4], [8, 14.4], [14.1, 7.4], [8, 5]]));
    return [
      L("#304CB2", and(heart, (x) => x < 6)),
      L("#C8102E", and(heart, (x) => x >= 6 && x < 10.2)),
      L("#FFBF27", and(heart, (x) => x >= 10.2)),
    ];
  })(),
  SCX: [
    L("#F58220", and(circle(8, 8, 7.6), or(rect(0, 0, 16, 9), rect(0, 10, 16, 11), rect(0, 12, 16, 13), rect(0, 14, 16, 15)))),
  ],

  // ---- Cargo
  FDX: [
    L("#8A4FD8", or(rect(0.8, 2.4, 3.2, 13.6), rect(0.8, 2.4, 7.2, 4.6), rect(0.8, 7, 6, 9.1))),
    L("#FF6200", or(stroke([[8.4, 6.6], [14.8, 13.4]], 2.1), stroke([[14.8, 6.6], [8.4, 13.4]], 2.1))),
  ],
  UPS: (() => {
    // The shield, its top arching up, with the gold bow across the top and "ups" in gold.
    const shield = poly(mirrored([...bez([8, 0.6], [10.4, 0.6], [12.8, 1.0], [14.6, 1.8], 6), [14.6, 9.0], ...bez([14.6, 9.0], [14.6, 12.4], [11.4, 14.2], [8, 15.4], 10)]));
    const letters = pixels([
      "................",
      "................",
      "................",
      "................",
      "................",
      "................",
      "...#.#.###..##..",
      "...#.#.#.#.#....",
      "...#.#.###..##..",
      "...###.#......#.",
      ".......#....##..",
      "................",
      "................",
      "................",
      "................",
      "................",
    ]);
    return [L("#6B4226", shield), L("#FFB500", and(shield, or((x, y) => y < 4.0 - 0.035 * (x - 8) ** 2, letters)))];
  })(),
  DHL: [
    L("#FFCC00", BADGE),
    L(
      "#D40511",
      or(
        poly([[4.6, 3.8], [14.2, 3.8], [13.4, 5.6], [3.8, 5.6]]),
        poly([[3.4, 7.1], [13, 7.1], [12.2, 8.9], [2.6, 8.9]]),
        poly([[2.2, 10.4], [11.8, 10.4], [11, 12.2], [1.4, 12.2]]),
      ),
    ),
  ],

  // ---- Europe
  KLM: [L("#00A1DE", BADGE), L("#FFFFFF", CROWN_PX())],
  BAW: [
    L("#0E2A5C", BADGE),
    L("#FFFFFF", and(BADGE, stroke(bez([-1, 13.4], [5, 11.2], [10, 7], [17, 2.6]), 1.0))),
    L("#E4002B", and(BADGE, stroke(bez([-1, 15], [5, 13], [10, 8.8], [17, 4.4]), 1.8))),
  ],
  DLH: [L("#05164D", BADGE_CIRCLE), L("#FFFFFF", or(ring(8, 8, 6.6, 7.3), pixels(CRANE_PX)))],
  LOT: [L("#11397E", BADGE), L("#FFFFFF", pixels(CRANE_PX))],
  AFR: [L("#002157", BADGE), L("#E2001A", and(BADGE, stroke([[12.4, -1], [4.6, 17]], 2.6)))],
  SWR: [L("#E2001A", BADGE), L("#FFFFFF", or(rect(6.3, 3, 9.7, 13), rect(3, 6.3, 13, 9.7)))],
  AUA: [L("#E2001A", BADGE), L("#FFFFFF", rect(0, 5.4, 16, 10.6))],
  EDW: [
    L("#D5001C", BADGE),
    L("#FFFFFF", petals(8, 4.2, 2.4, 1.15)),
    L("#F2C200", or(circle(8, 8, 1.6), circle(6.4, 7, 0.7), circle(9.6, 7, 0.7), circle(8, 9.8, 0.7))),
  ],
  EIN: [
    L(
      "#00A665",
      or(
        circle(6.6, 4.2, 2.1), circle(9.4, 4.2, 2.1), poly([[4.7, 5.2], [11.3, 5.2], [8, 8.4]]),
        circle(3.4, 7.8, 2.1), circle(3.4, 10.6, 2.1), poly([[4.4, 5.9], [4.4, 12.5], [7.8, 8.6]]),
        circle(12.6, 7.8, 2.1), circle(12.6, 10.6, 2.1), poly([[11.6, 5.9], [11.6, 12.5], [8.2, 8.6]]),
        stroke(bez([8, 8.4], [8.2, 11], [9, 13.2], [10.6, 15.2]), 1.1),
      ),
    ),
  ],
  ICE: [L("#002D62", BADGE), L("#FFB81C", poly(star(8, 8, 6.8, 2.1, 4)))],
  FIN: [L("#FFFFFF", BADGE), L("#0B1560", or(rect(4.8, 2.8, 7.2, 13.2), rect(4.8, 2.8, 11.8, 5), rect(4.8, 7.1, 10.6, 9.2)))],
  VIR: [L("#DA0530", BADGE), L("#FFFFFF", or(stroke([[3.4, 3], [8, 13.2]], 2.5), stroke([[12.6, 3], [8, 13.2]], 1.6)))],
  IBE: [
    L("#D7192D", BADGE),
    L("#F57F17", and(BADGE, (x, y) => y > 14 - x * 0.78 + 1.4)),
    L("#FFC600", and(BADGE, (x, y) => Math.abs(y - (14 - x * 0.78)) < 1.5)),
  ],

  // ---- Middle East, Africa, South Asia
  THY: [
    L("#C70A0C", BADGE_CIRCLE),
    L(
      "#FFFFFF",
      or(
        poly([[1.8, 4.2], [6.8, 5.6], [10.2, 9], [8.4, 10.6]]),
        ellipse(8.8, 9.8, 3.1, 1.45, -30),
        stroke([[10.8, 8.4], [12.0, 5.8], [12.4, 4.2]], 1.2),
        ellipse(12.8, 3.8, 1.15, 0.8, -15),
        poly([[6.2, 10.8], [3.2, 12.6], [6.6, 11.9]]),
      ),
    ),
  ],
  UAE: [
    L("#00843D", BADGE),
    L("#FFFFFF", and(BADGE, rect(0, 5.4, 16, 10.6))),
    L("#2B2B2B", and(BADGE, rect(0, 10.6, 16, 16))),
    L("#D71921", and(BADGE, rect(0, 0, 4.6, 16))),
  ],
  SVA: [
    L("#006C35", BADGE),
    L(
      "#F0C25A",
      or(
        stroke([[8, 5.6], [8, 11.6]], 1.5),
        stroke(bez([8, 5.4], [6.4, 3.4], [4, 3.6], [2.6, 6]), 1.0),
        stroke(bez([8, 5.4], [9.6, 3.4], [12, 3.6], [13.4, 6]), 1.0),
        stroke(bez([8, 5.6], [6.6, 5.2], [5, 6.4], [4.6, 8.4]), 0.9),
        stroke(bez([8, 5.6], [9.4, 5.2], [11, 6.4], [11.4, 8.4]), 0.9),
        stroke(bez([8, 5.4], [7.4, 3.8], [7.6, 2.8], [8.4, 2.2]), 0.9),
        stroke(bez([3.2, 13.4], [6, 11.2], [10, 11.2], [12.8, 12.6]), 1.1),
        stroke(bez([12.8, 13.4], [10, 11.2], [6, 11.2], [3.2, 12.6]), 1.1),
      ),
    ),
  ],
  RJA: [L("#8E2433", BADGE), L("#F0C25A", CROWN_PX())],
  ELY: [
    L("#FFFFFF", BADGE),
    L(
      "#0038B8",
      or(
        rect(0, 2.2, 16, 3.6),
        rect(0, 12.4, 16, 13.8),
        stroke(arc(8, 8, 3.7, -90, 270, 3), 0.85),
        stroke(arc(8, 8, 3.7, 90, 450, 3), 0.85),
      ),
    ),
  ],
  ETH: [
    L("#078930", BADGE),
    L("#FCDD09", and(BADGE, rect(0, 5.4, 16, 10.6))),
    L("#DA121A", and(BADGE, rect(0, 10.6, 16, 16))),
  ],
  PIA: [L("#01411C", BADGE), L("#FFFFFF", or(minus(circle(7, 8.6, 4.9), circle(8.8, 7.2, 4.3)), poly(star(11.4, 4.6, 1.9, 0.75))))],
  AIC: [
    L("#B5121B", BADGE),
    L("#E8B649", stroke([[4.6, 13], [4.6, 7.2], ...bez([4.6, 7.2], [4.6, 4.4], [7, 3.4], [8, 2.2], 10), ...bez([8, 2.2], [9, 3.4], [11.4, 4.4], [11.4, 7.2], 10), [11.4, 13], [4.6, 13]], 1.3)),
  ],

  // ---- Asia and the Pacific
  CPA: [
    L("#00645A", BADGE),
    L("#FFFFFF", poly([...bez([1.6, 12.2], [4.4, 8.4], [9, 4.2], [14.6, 3.0], 16), ...bez([14.6, 3.0], [11.4, 7.4], [7, 11.2], [2.4, 13.8], 16)])),
  ],
  CAL: [L("#F4A6C4", petals(5, 4.3, 3.0, 2.7)), L("#C2185B", circle(8, 8, 1.7))],
  KAL: (() => {
    const edge = (x) => 8 + 3 * Math.sin((Math.PI * (x - 8)) / 7.9);
    return [
      L("#1F4FA0", BADGE_CIRCLE),
      L("#E0242E", and(BADGE_CIRCLE, (x, y) => y < edge(x))),
      L("#FFFFFF", ring(8, 8, 7.2, 7.95)),
    ];
  })(),
  JAL: [
    L("#E60012", or(minus(ring(8, 8, 5.0, 7.9), rect(7.1, 0, 8.9, 3.4)), ellipse(8, 3.6, 1.0, 0.8))),
  ],
  ANA: [L("#13448F", BADGE), L("#00A0E9", and(BADGE, stroke([[-1, 15], [15, -1]], 3.6)))],
  SIA: [
    L("#00266B", BADGE),
    L(
      "#F2A900",
      pixels([
        "................",
        "................",
        "................",
        ".........###....",
        "........####....",
        ".......####.....",
        "......####......",
        "..##.#####......",
        ".############...",
        "..###########...",
        "....######..###.",
        "..........#.....",
        "................",
        "................",
        "................",
        "................",
      ]),
    ),
  ],
  QFA: [
    L("#E0001B", BADGE),
    L(
      "#FFFFFF",
      poly([
        [14.4, 4.3], [11.8, 1.8], [11.3, 3.3], [10.3, 4.7], [7.6, 6.4], [5.2, 8.2], [2.6, 11.0], [0.4, 13.8],
        [3.4, 12.1], [5.9, 10.8], [7.4, 11.3], [9.4, 12.7], [13.8, 13.7], [13.6, 12.8], [10.8, 11.8], [10.0, 10.4],
        [10.9, 8.5], [12.7, 9.4], [12.9, 8.7], [11.7, 7.3], [12.4, 5.5], [13.7, 5.1],
      ]),
    ),
  ],
  ANZ: [L("#FFFFFF", koru())],
  CCA: [L("#E30613", koru(true))],
  CSN: [L("#2B87D8", BADGE), L("#E30613", petals(6, 3.8, 2.6, 1.6)), L("#FFFFFF", circle(8, 8, 1.3))],
  CES: [
    L("#1F3F8F", BADGE_CIRCLE),
    L("#D7192D", and(BADGE_CIRCLE, rect(0, 0, 16, 8))),
    L("#FFFFFF", or(stroke([[2.6, 4.8], [8, 10]], 1.3), stroke([[13.4, 4.8], [8, 10]], 1.3), stroke([[8, 10], [6.8, 13]], 0.8), stroke([[8, 10], [9.2, 13]], 0.8))),
  ],
  HVN: [
    L("#00616E", BADGE),
    L("#E8B649", or(ellipse(8, 7.6, 1.7, 4.6), ellipse(5.4, 9, 1.5, 4, -32), ellipse(10.6, 9, 1.5, 4, 32), ellipse(3.6, 11, 1.2, 3, -64), ellipse(12.4, 11, 1.2, 3, 64), rect(3, 12.4, 13, 13.4))),
  ],
  EVA: [L("#00843D", BADGE_CIRCLE), L("#F7941D", ring(8, 8, 3.4, 5.3))],

  // ---- Latin America
  LAN: [L("#1B0088", BADGE), L("#ED1650", and(BADGE, stroke(arc(1.6, 17.4, 10.8, -90, 0), 2.6)))],
};
LOGOS.TAM = LOGOS.LAN;

// ---------------------------------------------------------------- rendering

const SS = 8;

function render(layers) {
  const px = new Uint8Array(16 * 16 * 3);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const X = x + (sx + 0.5) / SS;
          const Y = y + (sy + 0.5) / SS;
          for (let i = layers.length - 1; i >= 0; i--) {
            if (layers[i].shape(X, Y)) {
              const c = layers[i].color;
              r += parseInt(c.slice(1, 3), 16);
              g += parseInt(c.slice(3, 5), 16);
              b += parseInt(c.slice(5, 7), 16);
              break;
            }
          }
        }
      }
      const n = SS * SS;
      const o = (y * 16 + x) * 3;
      px[o] = Math.round(r / n);
      px[o + 1] = Math.round(g / n);
      px[o + 2] = Math.round(b / n);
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

/** Every symbol enlarged, each pixel a separate dot as on the LED panel, with its code below. */
function sheet(codes, file) {
  const S = 9;
  const COLS = 10;
  const cell = 16 * S + 8;
  const W = COLS * cell + 8;
  const H = Math.ceil(codes.length / COLS) * cell + 8;
  const out = new Uint8Array(W * H * 3).fill(0x30);
  codes.forEach((code, k) => {
    const px = render(LOGOS[code]);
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

const args = process.argv.slice(2);
const wantSheet = args.includes("--sheet");
const only = args.find((a) => !a.startsWith("--"));
const codes = only ? only.split(",") : Object.keys(LOGOS);

fs.mkdirSync(OUT, { recursive: true });
if (!only) {
  for (const f of fs.readdirSync(OUT)) if (/^logo_[A-Z0-9]+\.png$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  for (const code of codes) fs.writeFileSync(path.join(OUT, `logo_${code}.png`), png(16, 16, render(LOGOS[code])));
  fs.writeFileSync(path.join(ROOT, "src", "logo-list.ts"), `// Written by tools/draw-logos.mjs: the airlines with a symbol in images/logo_XXX.png.\nexport const LOGO_CODES = "${codes.join(" ")}";\n`);
  console.log(`${codes.length} symbols written to src/images`);
}
if (wantSheet) {
  sheet(codes, path.join(ROOT, "..", "logo-sheet.png"));
  console.log("sheet: logo-sheet.png");
}
