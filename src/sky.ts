/**
 * The sky behind the front display: the sky over you right now, as if you looked up from your window toward the
 * sun's side of the sky (south in the northern half of the world, north in the southern).
 *
 * - Its colors follow the real sun: night, dawn, golden hour, day, sunset and dusk, worked out from your location
 *   and the time; nothing is fetched for that.
 * - The sun and the moon stand where they really are in the sky, and the moon shows today's phase.
 * - The weather (when it is switched on) comes from Open-Meteo: clouds as thick as the real cloud cover, drifting
 *   with the wind, and rain, snow, drizzle, fog or a thunderstorm as it is outside.
 * - Stars at night when it is clear, and now and then a shooting star.
 * - The plane on the screen crosses the sky as it really flies over: high planes draw a contrail that lingers
 *   and spreads, and at night it shows its blinking lights.
 * - Along the bottom, the rooftops of a neighbourhood: windows light up in the evening, and snow settles on the roofs.
 *
 * Everything is kept dark, so the text over it stays easy to read.
 */

export const SKY_W = 72;
export const SKY_H = 16;

/** What the sky is doing, from the weather report. */
export type SkyKind = "clear" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export interface Weather {
  kind: SkyKind;
  /** Cloud cover, 0-100 %. */
  cover: number;
  /** Wind, km/h. */
  wind: number;
  /** Heavy rain or snow: 0 light, 1 moderate, 2 heavy. */
  heavy: number;
  /** Temperature, deg C. */
  temp: number | null;
}

/** The sky without a weather report: clear, with a couple of small clouds. */
export const FAIR: Weather = { kind: "clear", cover: 12, wind: 8, heavy: 0, temp: null };

/** A WMO weather code (as Open-Meteo gives it) and cloud cover, as what the sky looks like. */
export function weatherOf(code: number, cover: number, wind: number, temp: number | null): Weather {
  let kind: SkyKind = cover >= 30 ? "cloudy" : "clear";
  let heavy = 0;
  if (code === 45 || code === 48) kind = "fog";
  else if (code >= 51 && code <= 57) kind = "drizzle";
  else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    kind = "rain";
    heavy = code === 61 || code === 80 ? 0 : code === 63 || code === 81 || code === 66 ? 1 : 2;
  } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    kind = "snow";
    heavy = code === 71 || code === 77 || code === 85 ? 0 : code === 73 ? 1 : 2;
  } else if (code >= 95) {
    kind = "storm";
    heavy = 2;
  } else if (code === 3) cover = Math.max(cover, 90);
  else if (code === 2) cover = Math.max(cover, 40);
  return { kind, cover: Math.max(0, Math.min(100, cover)), wind: Math.max(0, wind), heavy, temp };
}

/** A short word for the weather, for the screens: "LIGHT SNOW", "CLOUDY". */
export function weatherWord(w: Weather): string {
  const size = w.heavy === 0 ? "LIGHT " : w.heavy === 2 ? "HEAVY " : "";
  switch (w.kind) {
    case "rain":
      return size + "RAIN";
    case "snow":
      return size + "SNOW";
    case "drizzle":
      return "DRIZZLE";
    case "fog":
      return "FOG";
    case "storm":
      return "THUNDERSTORM";
    case "cloudy":
      return w.cover >= 85 ? "OVERCAST" : "CLOUDY";
    default:
      return w.cover >= 15 ? "MOSTLY CLEAR" : "CLEAR";
  }
}

// ---------------------------------------------------------------- the sun and the moon

const RAD = Math.PI / 180;
const norm = (a: number): number => ((a % 360) + 360) % 360;

/** Where something on the sky (right ascension, declination, in degrees) stands for you: elevation and azimuth. */
function altAz(ra: number, dec: number, lat: number, lon: number, d: number): { elev: number; az: number } {
  const gmst = norm(280.46061837 + 360.98564736629 * d);
  const h = (gmst + lon - ra) * RAD;
  const la = lat * RAD;
  const de = dec * RAD;
  const elev = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(h)) / RAD;
  const az = norm(Math.atan2(-Math.sin(h) * Math.cos(de), Math.sin(de) * Math.cos(la) - Math.cos(de) * Math.sin(la) * Math.cos(h)) / RAD);
  return { elev, az };
}

/** Ecliptic longitude and latitude (degrees) to right ascension and declination. */
function equatorial(lambda: number, beta: number, d: number): { ra: number; dec: number } {
  const e = (23.439 - 0.0000004 * d) * RAD;
  const l = lambda * RAD;
  const b = beta * RAD;
  const ra = norm(Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)) / RAD);
  const dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l)) / RAD;
  return { ra, dec };
}

export interface Lights {
  sun: { elev: number; az: number };
  moon: { elev: number; az: number };
  /** How much of the moon is lit, 0 (new) to 1 (full), and whether it is growing. */
  lit: number;
  waxing: boolean;
}

/** The sun and the moon for a place and a moment (ms), to within a degree or so: plenty for 16 pixels. */
export function lights(lat: number, lon: number, at: number): Lights {
  const d = (at - 946728000000) / 86400000; // days since 2000-01-01 12:00 UTC
  const g = norm(357.528 + 0.9856003 * d) * RAD;
  const sunLon = norm(280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const s = equatorial(sunLon, 0, d);
  const ml = norm(218.316 + 13.176396 * d);
  const mm = norm(134.963 + 13.064993 * d) * RAD;
  const mf = norm(93.272 + 13.22935 * d) * RAD;
  const moonLon = norm(ml + 6.289 * Math.sin(mm));
  const m = equatorial(moonLon, 5.128 * Math.sin(mf), d);
  const elong = norm(moonLon - sunLon);
  return {
    sun: altAz(s.ra, s.dec, lat, lon, d),
    moon: altAz(m.ra, m.dec, lat, lon, d),
    lit: (1 - Math.cos(elong * RAD)) / 2,
    waxing: elong < 180,
  };
}

// ---------------------------------------------------------------- colors

type RGB = [number, number, number];

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** The sky's colors by the sun's elevation: [elevation, top of the sky, horizon]. Kept dark on purpose. */
const KEYS: Array<[number, RGB, RGB]> = [
  [-18, [1, 2, 8], [3, 5, 14]], // night
  [-11, [3, 4, 16], [12, 10, 32]], // last light
  [-5, [8, 8, 34], [56, 22, 44]], // dusk: indigo over rose
  [-1, [14, 20, 56], [110, 44, 26]], // the sun just under: deep blue over ember
  [3, [18, 34, 74], [120, 66, 24]], // golden hour
  [10, [16, 46, 96], [78, 84, 88]],
  [25, [10, 50, 110], [40, 92, 130]], // day
  [90, [8, 48, 112], [34, 90, 134]],
];

function skyColors(elev: number): { top: RGB; hor: RGB } {
  if (elev <= KEYS[0][0]) return { top: KEYS[0][1], hor: KEYS[0][2] };
  for (let i = 1; i < KEYS.length; i++) {
    if (elev <= KEYS[i][0]) {
      const t = (elev - KEYS[i - 1][0]) / (KEYS[i][0] - KEYS[i - 1][0]);
      return { top: mix(KEYS[i - 1][1], KEYS[i][1], t), hor: mix(KEYS[i - 1][2], KEYS[i][2], t) };
    }
  }
  const k = KEYS[KEYS.length - 1];
  return { top: k[1], hor: k[2] };
}

/** A grey of the same brightness. */
function grey(c: RGB): RGB {
  const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
  return [l, l, l * 1.08];
}

/** A small, repeatable random number from a few integers. */
function hash(a: number, b = 0, c = 0): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- the picture

/** How much daylight there is, 0 at night to 1. */
function light0(sunE: number): number {
  return clamp01((sunE + 6) / 14);
}

export interface SkyScene {
  lat: number;
  lon: number;
  /** The moment shown, ms. */
  at: number;
  weather: Weather;
  /** The plane on the screen, to draw crossing the sky. */
  plane?: SkyPlane | null;
}

/** A plane as last reported: where it was (nm east and north of you), how high, how fast and where to. */
export interface SkyPlane {
  east: number;
  north: number;
  /** Feet. */
  alt: number;
  /** Knots. */
  gs: number;
  /** Degrees, where it is heading. */
  track: number;
  /** When it was there, ms. */
  at: number;
  /** How far the sky spans to either side, nm: the edge of the watched area. */
  range: number;
}

/** Where a plane is on the sky picture at a moment, flying straight on from its last report. */
function planeAt(p: SkyPlane, at: number, south: boolean): { x: number; y: number; elev: number } {
  const dt = (at - p.at) / 3600000; // hours
  const go = p.gs * dt;
  const e = p.east + go * Math.sin(p.track * RAD);
  const n = p.north + go * Math.cos(p.track * RAD);
  const ground = Math.max(0.05, Math.sqrt(e * e + n * n));
  const elev = Math.atan(p.alt / 6076 / ground) / RAD;
  // Across the sky along its own path: from one side to the other as it passes, whichever way it flies. Moving
  // east goes right to left facing south (east is on the left), the other way down south; straight north or south,
  // left to right.
  const t = p.track * RAD;
  const along = e * Math.sin(t) + n * Math.cos(t); // nm past its closest point to you
  const east = Math.sin(t);
  const way = Math.abs(east) < 0.25 ? 1 : (east > 0) === south ? 1 : -1;
  const x = (SKY_W - 1) / 2 + way * (along / p.range) * (SKY_W / 2);
  // Low down by the rooftops when far, up to the clear row between the two lines of text when over you.
  const y = 7 + Math.min(1, ground / p.range) * 5;
  return { x, y, elev };
}

/** How often the sky moves: quicker in rain and snow. */
export function skyTickMs(w: Weather): number {
  return w.kind === "rain" || w.kind === "drizzle" || w.kind === "storm" ? 500 : w.kind === "snow" ? 700 : 1000;
}

// Bytes, not floats: a quarter of the memory, and values stay within 0-255 by themselves.
/** The brightest the sky may be before it is softened (0-255), so that the text over it stays easy to read. */
const KNEE = 68;
const OUT = new Uint8ClampedArray(SKY_W * SKY_H * 3);
const MASK = new Uint8Array(SKY_W * SKY_H);
const IDX = new Uint8Array(SKY_W * SKY_H);

/** The sky as 72x16 RGB values (0-255), row by row; the same buffer each time, overwritten by the next call. */
export function renderSky(s: SkyScene): Uint8ClampedArray {
  const W = SKY_W;
  const H = SKY_H;
  // One set of buffers, used again for every frame: the bar has little memory to spare.
  const out = OUT;
  out.fill(0);
  const w = s.weather;
  const L = lights(s.lat, s.lon, s.at);
  const sunE = L.sun.elev;
  const day = clamp01((sunE + 8) / 18); // 0 at night, 1 in daylight
  const tick = Math.floor(s.at / skyTickMs(w));
  const secs = s.at / 1000;
  const wet = w.kind === "rain" || w.kind === "drizzle" || w.kind === "storm" || w.kind === "snow";
  const cover = w.kind === "fog" ? 100 : wet ? Math.max(w.cover, 75) : w.cover;

  // Looking toward the sun's side of the sky: east to west, left to right (the other way round down south).
  const south = s.lat < 0;
  const xOf = (az: number): number => {
    // Facing north down south: east is then on the right by itself.
    const a = south ? norm(az + 180) : az;
    return ((a - 70) / 220) * (W - 1);
  };
  const yOf = (elev: number): number => H - 1.5 - (Math.min(elev, 60) / 60) * (H - 3);

  // 1. The sky: a gradient from the top down to the horizon, greyer and darker the more clouded over it is.
  const c = skyColors(sunE);
  const overcast = clamp01((cover - 40) / 60);
  const dull = (x: RGB): RGB => scale(mix(x, grey(x), overcast * 0.85), 1 - overcast * (wet ? 0.4 : 0.22));
  let top = dull(c.top);
  let hor = dull(c.hor);
  if (w.kind === "fog") {
    const f: RGB = scale([34, 36, 42], 0.25 + 0.75 * day);
    top = mix(top, f, 0.6);
    hor = mix(hor, f, 0.85);
  }
  const sunX = xOf(L.sun.az);
  for (let y = 0; y < H; y++) {
    const row = mix(top, hor, Math.pow(y / (H - 1), 1.6));
    for (let x = 0; x < W; x++) {
      let p = row;
      // Around the sun near the horizon, a warm glow (dawn and sunset).
      if (sunE > -8 && sunE < 10 && cover < 90) {
        const dx = (x - sunX) / 22;
        const dy = (H - 1 - y) / 10;
        const g = Math.exp(-(dx * dx + dy * dy)) * (1 - Math.abs(sunE - 1) / 10) * (1 - cover / 100);
        if (g > 0) p = mix(p, [150, 70, 28], clamp01(g) * 0.7);
      }
      const i = (y * W + x) * 3;
      out[i] = p[0];
      out[i + 1] = p[1];
      out[i + 2] = p[2];
    }
  }

  const put = (x: number, y: number, col: RGB, a = 1): void => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || xi >= W || yi < 0 || yi >= H) return;
    const i = (yi * W + xi) * 3;
    out[i] += (col[0] - out[i]) * a;
    out[i + 1] += (col[1] - out[i + 1]) * a;
    out[i + 2] += (col[2] - out[i + 2]) * a;
  };

  // 2. Stars, on clear nights: they twinkle, and now and then one shoots across.
  const starry = clamp01((-sunE - 6) / 6) * clamp01(1 - cover / 70) * (w.kind === "fog" ? 0 : 1);
  if (starry > 0) {
    for (let j = 0; j < 26; j++) {
      const x = Math.floor(hash(j, 7) * W);
      const y = Math.floor(hash(j, 11) * (H - 4));
      const tw = hash(j, tick >> 1, 3);
      const b = (hash(j, 5) < 0.25 ? 120 : 62) * (tw < 0.15 ? 0.35 : 1) * starry;
      put(x, y, [b, b, b * 1.1 + 6]);
    }
    // A shooting star about once a minute and a half, for a second or two.
    const slot = Math.floor(secs / 90);
    const into = secs - slot * 90;
    if (into < 1.6 && starry > 0.6) {
      const x0 = 8 + hash(slot, 1) * 50;
      const y0 = 1 + hash(slot, 2) * 4;
      const head = into * 14;
      for (let k = 0; k < 6; k++) {
        const d = head - k;
        if (d < 0) continue;
        put(x0 + d, y0 + d * 0.4, [200, 200, 220], (1 - k / 6) * 0.9);
      }
    }
  }

  // 3. The moon, in today's phase, where it stands.
  const veil = clamp01((cover - 70) / 25); // thick cloud hides the sun and the moon
  if (L.moon.elev > -1 && veil < 1 && sunE < 8) {
    const mx = xOf(L.moon.az);
    const my = Math.max(3, yOf(L.moon.elev));
    const bright = (1 - veil) * (sunE > -4 ? 0.55 : 1);
    const k = 1 - 2 * L.lit; // where the shadow's edge crosses, -1 (full) to 1 (new)
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const r = Math.sqrt(dx * dx * 0.8 + dy * dy);
        if (r > 3 && r < 7) put(mx + dx, my + dy, [60, 64, 80], (1 - (r - 3) / 4) * 0.35 * L.lit * bright);
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const r2 = dx * dx + dy * dy;
        if (r2 > 10) continue;
        const u = dx / 3.3;
        const edge = k * Math.sqrt(Math.max(0, 1 - (dy / 3.3) * (dy / 3.3)));
        // A growing moon is lit on the right in the northern half of the world, on the left in the southern.
        const lit = (L.waxing !== south ? u > edge : u < -edge) ? 1 : 0;
        put(mx + dx, my + dy, lit ? [190, 186, 160] : [22, 24, 34], (lit ? 1 : 0.8) * bright);
      }
    }
  }

  // 4. The sun: a small disc with a glow, redder near the horizon. Clouds pass in front of it.
  if (sunE > -1.5 && veil < 1) {
    const sx = sunX;
    const sy = Math.max(2, yOf(Math.max(sunE, 0)) + (sunE < 0 ? -sunE * 1.5 : 0));
    const warm = clamp01(1 - sunE / 15);
    // Muted on purpose: the text is drawn over it, and a full-strength sun drowned out the amber and white letters.
    const core = mix([185, 162, 98], [190, 88, 28], warm);
    const halo = mix([84, 70, 36], [96, 38, 16], warm);
    const a = 1 - veil;
    const bloom = mix([70, 60, 38], [100, 44, 16], warm);
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -12; dx <= 12; dx++) {
        const r = Math.sqrt(dx * dx * 0.55 + dy * dy);
        if (r > 2 && r < 9) put(sx + dx, sy + dy, bloom, Math.pow(1 - (r - 2) / 7, 2) * 0.55 * a);
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const r2 = dx * dx + dy * dy;
        if (r2 <= 2) put(sx + dx, sy + dy, core, a);
        else if (r2 <= 9) put(sx + dx, sy + dy, halo, a * (r2 <= 5 ? 0.7 : 0.3));
      }
    }
  }

  // 5. The plane on the screen. High up it leaves a contrail, older further back, fading and spreading out; the
  // clouds below pass in front of it. At night its lights blink.
  const pl = s.plane;
  if (pl && pl.gs > 30 && w.kind !== "fog") {
    const trailing = pl.alt >= 24000 && !wet && cover < 95;
    if (trailing) {
      let col: RGB = mix([36, 38, 52], [196, 202, 216], light0(sunE));
      if (sunE > -6 && sunE < 8) col = mix(col, [200, 118, 92], 0.6 * (1 - Math.abs(sunE - 1) / 7));
      // The last ninety seconds of its path, a dot every second; old trail spreads into a softer band.
      for (let k = 90; k >= 2; k--) {
        const q = planeAt(pl, s.at - k * 1000, south);
        const age = k / 90;
        const a = Math.min(1, (1 - age) * 1.15) * (0.88 + 0.12 * Math.sin(k * 1.7));
        put(q.x, q.y, col, a);
        if (age > 0.35) {
          put(q.x, q.y - 1, col, a * 0.35);
          put(q.x, q.y + 1, col, a * 0.35);
        }
      }
    }
    const h = planeAt(pl, s.at, south);
    const night = sunE < -4;
    if (night) {
      // A red beacon and a white strobe, each flashing in turn.
      const beat = Math.floor(s.at / 500) % 4;
      put(h.x, h.y, beat === 0 ? [255, 255, 255] : beat === 2 ? [200, 30, 30] : [40, 36, 44], beat === 1 || beat === 3 ? 0.5 : 1);
    } else {
      put(h.x, h.y, trailing ? [235, 238, 245] : [20, 22, 30], 1);
      if (trailing) put(h.x + (south ? 1 : -1) * Math.sign(Math.sin(pl.track * RAD)), h.y, [235, 238, 245], 0.5);
    }
  }

  // 6. Clouds, as many as the cloud cover says, drifting with the wind: round puffs with a flat base, lit along
  // their tops.
  const light = clamp01((sunE + 6) / 14);
  let body: RGB = mix([13, 14, 21], [66, 70, 84], light);
  let rim: RGB = mix([24, 25, 34], [122, 126, 140], light);
  if (sunE > -6 && sunE < 8) {
    // At sunrise and sunset the clouds catch the light from below: pink and amber.
    const glow = 1 - Math.abs(sunE - 1) / 7;
    body = mix(body, [92, 46, 52], 0.55 * glow);
    rim = mix(rim, [190, 98, 54], 0.65 * glow);
  }
  if (wet) {
    body = scale(body, w.kind === "storm" ? 0.6 : 0.78);
    rim = scale(rim, w.kind === "storm" ? 0.55 : 0.75);
  }
  const mask = MASK;
  mask.fill(0);
  const blob = (cx: number, cy: number, r: number, base: number): void => {
    for (let y = Math.floor(cy - r); y <= Math.min(base, Math.ceil(cy + r)); y++) {
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const dx = (x - cx) / 1.25; // pixels are square, puffs a little wide
        const dy = y - cy;
        if (x >= 0 && x < W && y >= 0 && y < H && dx * dx + dy * dy <= r * r) mask[y * W + x] = 1;
      }
    }
  };
  const many = w.kind === "fog" || cover < 10 ? 0 : Math.max(1, Math.round((cover / 100) * 7));
  const small = cover < 35 ? 0.65 : 1; // a few small clouds on a fair day
  const speed = 0.12 + Math.min(w.wind, 60) / 120; // pixels a second
  for (let j = 0; j < many; j++) {
    const puffs = (small < 1 ? 2 : 2 + Math.floor(hash(j, 21) * 3));
    const cw = puffs * 4 + 4;
    const span = W + cw + 8;
    const x0 = ((hash(j, 23) * span + secs * speed * (0.7 + hash(j, 24) * 0.6)) % span) - cw;
    const base = (many > 4 ? 3 : 4) + Math.floor(hash(j, 25) * (many > 4 ? 9 : 7));
    for (let k = 0; k < puffs; k++) {
      // Bigger puffs in the middle.
      const mid = 1 - Math.abs((k + 0.5) / puffs - 0.5) * 1.4;
      const r = (1.4 + mid * 1.6 + hash(j, 26 + k) * 0.8) * small;
      blob(x0 + 3 + k * 4 + hash(j, 30 + k) * 1.5, base - r + 0.6, r, base);
    }
  }
  // Overcast: an even layer of cloud across the top as well, with a lumpy underside.
  if (cover >= 80 && w.kind !== "fog") {
    const deep = 3 + Math.round(((cover - 80) / 20) * 3);
    for (let x = 0; x < W; x++) {
      const h = deep + Math.round(1.2 * Math.sin((x + secs * speed) / 3.3) + Math.sin((x + secs * speed) / 7.1));
      for (let y = 0; y < h && y < H; y++) mask[y * W + x] = 1;
    }
  }
  const under = scale(body, 0.7);
  const sunSide = sunX < W / 2 ? -1 : 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      const top = y > 0 && !mask[(y - 1) * W + x];
      const side = x - sunSide >= 0 && x - sunSide < W && !mask[y * W + x - sunSide] && sunE > -6;
      const bottom = y + 1 < H && !mask[(y + 1) * W + x];
      put(x, y, top ? rim : side ? mix(body, rim, 0.6) : bottom ? under : body, top ? 1 : 0.95);
    }
  }
  // Fog: slow, pale bands low down.
  if (w.kind === "fog") {
    const f: RGB = scale([84, 86, 94], 0.3 + 0.7 * day);
    for (let x = 0; x < W; x++) {
      for (let y = 3; y < H; y++) {
        const band = 0.5 + 0.5 * Math.sin((x + secs * 0.5) / 6 + y * 0.8);
        put(x, y, f, (0.15 + band * 0.45) * ((y - 2) / (H - 3)));
      }
    }
  }

  // 7. Rain, drizzle and snow, falling.
  if (w.kind === "rain" || w.kind === "storm" || w.kind === "drizzle") {
    const drops = w.kind === "drizzle" ? 10 : [14, 22, 32][w.heavy];
    const col: RGB = scale([70, 96, 140], 0.5 + 0.5 * day);
    const slant = Math.min(w.wind, 50) / 60;
    for (let j = 0; j < drops; j++) {
      const fall = H + 4;
      const y = ((hash(j, 31) * fall + tick * (w.kind === "drizzle" ? 2 : 3)) % fall) - 2;
      const x = hash(j, 32) * (W + 8) - y * slant;
      put(x, y, col, 0.9);
      if (w.kind !== "drizzle") put(x - slant, y + 1, col, 0.6);
    }
  } else if (w.kind === "snow") {
    const flakes = [16, 26, 38][w.heavy];
    const col: RGB = scale([170, 172, 184], 0.45 + 0.55 * day);
    for (let j = 0; j < flakes; j++) {
      const fall = H + 2;
      const y = ((hash(j, 41) * fall + tick * (0.35 + hash(j, 42) * 0.35)) % fall) - 1;
      const sway = Math.sin(tick / 3 + j) * 1.2 - (secs * Math.min(w.wind, 40)) / 400;
      const x = (((hash(j, 43) * W + sway) % W) + W) % W;
      put(x, y, col, hash(j, 44) < 0.3 ? 0.6 : 1);
    }
  }

  // 8. Thunderstorms: now and then the sky lights up, with a bolt.
  if (w.kind === "storm" && hash(tick, 51) < 0.04) {
    for (let i = 0; i < out.length; i += 3) {
      out[i] += 46;
      out[i + 1] += 46;
      out[i + 2] += 60;
    }
    let x = 10 + hash(tick, 52) * 52;
    for (let y = 2; y < H; y++) {
      put(x, y, [230, 230, 255]);
      x += hash(tick, y) < 0.5 ? -1 : 1;
    }
  }
  // 9. The neighbourhood: a row of rooftops, a chimney here and a tree there, dark against the sky.
  const roof = roofline();
  const dark: RGB = mix(scale(hor, 0.22), [4, 5, 9], 0.5);
  const snowed = w.kind === "snow" ? 1 : 0;
  for (let x = 0; x < W; x++) {
    const h = roof[x];
    for (let y = H - h; y < H; y++) put(x, y, dark);
    if (snowed && h > 0) put(x, H - h, scale([170, 172, 184], 0.35 + 0.5 * day));
  }
  // Windows: lit in the evening and at night, a few at a time, changing now and then.
  const evening = clamp01((-sunE + 2) / 8);
  if (evening > 0) {
    const hour = Math.floor(secs / 1200);
    for (let k = 0; k < WINDOWS.length; k++) {
      const [x, y] = WINDOWS[k];
      if (hash(k, hour, 61) < 0.42) put(x, y, [150, 104, 40], 0.75 * evening);
    }
  }
  // 10. The text is drawn over the sky: past a brightness the sky stays readable behind, anything brighter (the sun,
  // a lit cloud top, a contrail) is pressed down, so it still shows but never rivals the letters.
  for (let i = 0; i < W * H * 3; i += 3) {
    const lum = 0.3 * out[i] + 0.59 * out[i + 1] + 0.11 * out[i + 2];
    if (lum > KNEE) {
      const k = (KNEE + (lum - KNEE) * 0.3) / lum;
      out[i] *= k;
      out[i + 1] *= k;
      out[i + 2] *= k;
    }
  }
  return out;
}

/** How tall the rooftops are at each column, and where their windows are; the same every time. */
const WINDOWS: Array<[number, number]> = [];
let ROOF: Uint8Array | null = null;
function roofline(): Uint8Array {
  if (ROOF) return ROOF;
  const r = new Uint8Array(SKY_W);
  const H = SKY_H;
  let x = 0;
  let n = 3;
  while (x < SKY_W) {
    n++;
    const kind = hash(n, 71);
    if (kind < 0.2) {
      // A round tree on a short trunk.
      const w = 5 + Math.floor(hash(n, 72) * 2);
      const top = 5 + Math.floor(hash(n, 78) * 2);
      for (let i = 0; i < w && x + i < SKY_W; i++) {
        const t = (i + 0.5) / w - 0.5;
        r[x + i] = Math.max(2, Math.round(top - t * t * 10));
      }
      x += w;
    } else if (kind < 0.3) {
      x += 1 + Math.floor(hash(n, 73) * 2); // a gap between houses
    } else if (kind < 0.42) {
      // A small block of flats: flat roof, windows on two floors.
      const w = 6 + Math.floor(hash(n, 79) * 3);
      const tall = 7 + Math.floor(hash(n, 80) * 2);
      for (let i = 0; i < w && x + i < SKY_W; i++) r[x + i] = tall;
      for (let f = 0; f < 2; f++) for (let i = 1; i < w - 1; i += 2) if (x + i < SKY_W) WINDOWS.push([x + i, H - tall + 2 + f * 3]);
      x += w;
    } else {
      // A house: walls, a peaked or flat roof, sometimes a chimney, windows.
      const w = 8 + Math.floor(hash(n, 74) * 4);
      const wall = 3 + Math.floor(hash(n, 75) * 2);
      const peaked = hash(n, 76) < 0.7;
      for (let i = 0; i < w && x + i < SKY_W; i++) {
        const fromEdge = Math.min(i, w - 1 - i);
        r[x + i] = wall + (peaked ? Math.min(fromEdge, 3) : 0);
      }
      const ch = x + w - 3;
      if (hash(n, 77) < 0.55 && ch < SKY_W) r[ch] = Math.max(r[ch], wall + 4);
      for (let i = 2; i < w - 2; i += 3) if (x + i < SKY_W) WINDOWS.push([x + i, H - wall + 1]);
      x += w;
    }
  }
  ROOF = r;
  return r;
}

const KEYCHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJ";

function qz(v: number, step: number): number {
  return Math.max(0, Math.min(255, Math.round(v / step) * step));
}

/** The sky as an XPM2 picture of at most 32 colors, for an xpmbitmap element. */
export function skyXpm(s: SkyScene): string {
  const px = renderSky(s);
  const W = SKY_W;
  const H = SKY_H;
  // Rounded to coarser steps until it fits in 32 colors (most frames fit at the finest).
  let step = 3;
  for (; step < 40; step += 3) {
    const seen: Record<number, 1> = {};
    let count = 0;
    for (let i = 0; i < W * H && count <= 32; i++) {
      const k = (qz(px[i * 3], step) << 16) | (qz(px[i * 3 + 1], step) << 8) | qz(px[i * 3 + 2], step);
      if (!seen[k]) {
        seen[k] = 1;
        count++;
      }
    }
    if (count <= 32) break;
  }
  const pal: number[] = [];
  const keyOf: Record<string, number> = {};
  const idx = IDX;
  const q = (v: number): number => qz(v, step);
  for (let i = 0; i < W * H; i++) {
    const r = q(px[i * 3]);
    const g = q(px[i * 3 + 1]);
    const b = q(px[i * 3 + 2]);
    const k = (r << 16) | (g << 8) | b;
    let n = keyOf[k];
    if (n === undefined) {
      if (pal.length < 32) {
        n = pal.length;
        pal.push(k);
      } else {
        // Out of colors: the nearest one already used.
        let best = 1e9;
        n = 0;
        for (let j = 0; j < pal.length; j++) {
          const dr = ((pal[j] >> 16) & 255) - r;
          const dg = ((pal[j] >> 8) & 255) - g;
          const db = (pal[j] & 255) - b;
          const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (d < best) {
            best = d;
            n = j;
          }
        }
      }
      keyOf[k] = n;
    }
    idx[i] = n;
  }
  const hex = (n: number): string => (n < 16 ? "0" : "") + n.toString(16).toUpperCase();
  const head: string[] = [`! XPM2`, `${W} ${H} ${pal.length} 1`];
  for (let j = 0; j < pal.length; j++) {
    const k = pal[j];
    head.push(`${KEYCHARS[j]} c #${hex((k >> 16) & 255)}${hex((k >> 8) & 255)}${hex(k & 255)}`);
  }
  const rows: string[] = [];
  const line: number[] = [];
  for (let y = 0; y < H; y++) {
    line.length = 0;
    for (let x = 0; x < W; x++) line.push(KEYCHARS.charCodeAt(idx[y * W + x]));
    rows.push(String.fromCharCode.apply(null, line));
  }
  return head.join("\n") + "\n" + rows.join("\n");
}
