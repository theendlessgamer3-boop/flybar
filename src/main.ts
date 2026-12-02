import { device } from "@shared/device";
import { loadValues } from "@shared/settings";
import manifest from "./appmeta/manifest.json";
import { airlineColor, shortAirline, wantsDarkText } from "./airlines";
import { aircraftName } from "./aircraft";
import { BRAND_IATA, badgeText, brandOf, logoPath } from "./logos";
import { FAIR, skyTickMs, skyXpm, weatherOf, weatherWord, type SkyPlane, type Weather } from "./sky";


/**
 * FlyBar: the planes flying over you right now.
 *
 * Live positions come from adsb.fi's open data API (no key), routes and airline names from adsbdb.com.
 * Front display: airline color tile with its code, the route (HKG>YYZ) and a line that pages through flight,
 * altitude/speed and where the plane is. Back display: the full story for the selected plane.
 * It stays on the plane over you until that plane has passed, then shows the next one (or a plane about to come over).
 * Wheel: next/previous plane. OK: next info page. Start: refresh now. Back: quit.
 */

const APP = manifest.id;
const TAG = "flybar";
/** Calls to the BUSY Bar without busy-lib's own timer (see draw()). */
const NO_TIMEOUT = { timeout: 0 };

const POLL_MS = 15_000;
const POLL_MAX_MS = 120_000;
const PAGE_MS = 3_000;
/** After a wheel turn, stay on the chosen plane this long. */
const MANUAL_HOLD_MS = 30_000;
/** How often the app asks the bar for its settings: a local request, cheap. */
const SETTINGS_MS = 3_000;
const MAX_PLANES = 5;
/** A plane due over you within this many seconds is shown as coming up. */
const HEADS_UP_S = 120;
/** How far out to look for planes coming up, beyond the overhead radius (nm). */
const HEADS_UP_NM = 8;
const DAY_KEY = "today";
const DAY_SAVE_MS = 10 * 60_000;
const ROUTE_CACHE_MAX = 40;

const WHITE = "#FFFFFFFF";
const DIM = "#FFFFFF90";
const FAINT = "#FFFFFF40";
const NONE = "#00000000";

// ---------------------------------------------------------------- data

interface Plane {
  hex: string;
  call: string; // trimmed callsign, may be ""
  reg: string;
  type: string; // ICAO type code, e.g. B788
  desc: string; // e.g. BOEING 787-8 Dreamliner
  alt: number | null; // ft
  gs: number | null; // kt
  rate: number | null; // ft/min
  track: number | null;
  dst: number; // nm from you
  dir: number | null; // bearing from you to the plane
  squawk: string;
  emergency: string; // "none", "general", "minfuel"...
  cat: string; // ADS-B emitter category: A1 light ... A5 heavy, A7 helicopter
  mil: boolean;
  /** When a plane not yet overhead is due over you (ms clock); null for planes overhead now. */
  etaAt: number | null;
}

/** Every plane in range, for the back display's radar: where it is, in nm east and north of you. */
interface Blip {
  hex: string;
  x: number;
  y: number;
  track: number | null;
}

interface Route {
  airline: string;
  iata: string; // airline IATA code
  flight: string; // e.g. AC1287
  from: string;
  fromCity: string;
  to: string;
  toCity: string;
  /** Airport positions, for how far along its trip the plane is; null when unknown. */
  fromPos: [number, number] | null;
  toPos: [number, number] | null;
}

interface Config {
  lat: number;
  lon: number;
  radius: number;
  maxAlt: number;
  metric: boolean;
  /** Show the airline's symbol at the left of the front display. */
  logo: boolean;
  /** Where the location came from, for the back display: "Springfield (auto)", or the name picked in settings. */
  place: string;
  /** False when no location could be found at all: the app asks for one instead of watching. */
  located: boolean;
  /** Blink the status light in the airline's color when a new plane arrives. */
  blink: boolean;
  /** Which planes to show: everything, airline flights only, or no small planes and helicopters. */
  show: "all" | "airlines" | "big";
  /** Show planes about to pass over, with a countdown. */
  headsUp: boolean;
  /** Tag rare and military planes (emergencies are always tagged). */
  rare: boolean;
  /** A short chime from the bar's speaker for rare and military planes and emergencies. */
  chime: boolean;
  /** How loud the chime is: one of the three chime files. */
  chimeVolume: "soft" | "medium" | "loud";
  /** No chime between these times (minutes after midnight), for nights: the screen is left as it is. */
  chimeNight: boolean;
  chimeFrom: number;
  chimeTo: number;
  /** Quiet hours: no blinking and a dimmed screen between these times (minutes after midnight). */
  quiet: boolean;
  quietFrom: number;
  quietTo: number;
  /** The sky behind the front display: with the real weather, the sky alone (always fair), or none. */
  sky: "weather" | "sky" | "off";
}

function defaultConfig(): Config {
  return {
    lat: 0,
    lon: 0,
    radius: 4,
    maxAlt: 45000,
    metric: false,
    logo: true,
    place: "",
    located: false,
    blink: true,
    show: "all",
    headsUp: true,
    rare: true,
    chime: false,
    chimeVolume: "medium",
    chimeNight: true,
    chimeFrom: 22 * 60,
    chimeTo: 8 * 60,
    quiet: false,
    quietFrom: 23 * 60,
    quietTo: 7 * 60,
    sky: "weather",
  };
}

/** "23:30" -> 1410; the fallback when it is not a time. */
function minutes(v: unknown, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? ""));
  if (!m) return fallback;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return n >= 0 && n < 24 * 60 ? n : fallback;
}

/** Everything in the settings except where you are. */
function applyPrefs(cfg: Config, values: Record<string, unknown>): void {
  const radius = Number(values.radius_nm);
  const maxAlt = Number(values.max_alt_ft);
  cfg.radius = isFinite(radius) && radius > 0 ? Math.min(25, radius) : 4;
  cfg.maxAlt = isFinite(maxAlt) && maxAlt > 0 ? maxAlt : 45000;
  cfg.metric = values.metric === true;
  cfg.logo = values.show_logo !== false;
  cfg.blink = values.blink_new !== false;
  cfg.show = values.show_planes === "airlines" ? "airlines" : values.show_planes === "big" ? "big" : "all";
  cfg.headsUp = values.heads_up !== false;
  cfg.rare = values.rare_alerts !== false;
  cfg.chime = values.chime === true;
  cfg.chimeVolume = values.chime_volume === "soft" ? "soft" : values.chime_volume === "loud" ? "loud" : "medium";
  cfg.chimeNight = values.chime_night !== false;
  cfg.chimeFrom = minutes(values.chime_from, 22 * 60);
  cfg.chimeTo = minutes(values.chime_to, 8 * 60);
  cfg.quiet = values.quiet_hours === true;
  cfg.quietFrom = minutes(values.quiet_from, 23 * 60);
  cfg.quietTo = minutes(values.quiet_to, 7 * 60);
  cfg.sky = values.sky === false ? "off" : values.sky_weather === false ? "sky" : "weather";
}

/** Whether the time now falls between two times of day (minutes after midnight); the span may cross midnight. */
function nowBetween(from: number, to: number): boolean {
  if (from === to) return false;
  const d = new Date();
  const now = d.getHours() * 60 + d.getMinutes();
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** Whether it is quiet hours now. */
function isQuiet(cfg: Config): boolean {
  return cfg.quiet && nowBetween(cfg.quietFrom, cfg.quietTo);
}

/** Whether the chime may sound now: switched on, and neither quiet hours nor its own no-chime hours. */
function mayChime(cfg: Config): boolean {
  return cfg.chime && !isQuiet(cfg) && !(cfg.chimeNight && nowBetween(cfg.chimeFrom, cfg.chimeTo));
}

/** How far out to ask for planes: the overhead radius, plus room for the ones coming up. */
function lookRadius(cfg: Config): number {
  return cfg.headsUp ? Math.min(25, cfg.radius + HEADS_UP_NM) : cfg.radius;
}

/**
 * Seconds until a plane outside the radius passes closest to you, when that closest point is inside the radius:
 * straight-line flight from where it is now. Null when it is not heading over you.
 */
function secondsToOverhead(p: Plane, radius: number): number | null {
  if (p.track === null || p.gs === null || p.dir === null || p.gs < 60) return null;
  const rad = Math.PI / 180;
  const px = p.dst * Math.sin(p.dir * rad);
  const py = p.dst * Math.cos(p.dir * rad);
  const vx = (p.gs * Math.sin(p.track * rad)) / 3600; // nm per second
  const vy = (p.gs * Math.cos(p.track * rad)) / 3600;
  const t = -(px * vx + py * vy) / (vx * vx + vy * vy);
  if (!(t > 0)) return null;
  const cx = px + vx * t;
  const cy = py + vy * t;
  return Math.sqrt(cx * cx + cy * cy) <= radius ? t : null;
}

/** Small planes and helicopters, by their emitter category. */
function isSmall(p: Plane): boolean {
  return p.cat === "A1" || p.cat === "A7" || p.cat.charAt(0) === "B" || aircraftName(p.type) === "HELICOPTER";
}

/** Reads a field's raw value from one aircraft's JSON line, without parsing the whole line. */
function field(line: string, key: string): string | null {
  const at = line.indexOf(`"${key}":`);
  if (at < 0) return null;
  let i = at + key.length + 3;
  if (line.charAt(i) === '"') {
    const end = line.indexOf('"', i + 1);
    return end < 0 ? null : line.slice(i + 1, end);
  }
  let end = i;
  while (end < line.length) {
    const c = line.charAt(end);
    if (c === "," || c === "}" || c === "]") break;
    end++;
  }
  return line.slice(i, end);
}

function num(v: string | null): number | null {
  if (v === null || v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

/** Keeps only printable ASCII: the bar's fonts draw a box for anything else. */
/** Letters with accents as plain ones (Montréal -> Montreal, São Paulo -> Sao Paulo); other characters dropped. */
const LATIN1 = "A,A,A,A,A,A,AE,C,E,E,E,E,I,I,I,I,D,N,O,O,O,O,O,,O,U,U,U,U,Y,TH,ss,a,a,a,a,a,a,ae,c,e,e,e,e,i,i,i,i,d,n,o,o,o,o,o,,o,u,u,u,u,y,th,y".split(",");
const EXT_A = "AaAaAaCcCcCcCcDdDdEeEeEeEeEeGgGgGgGgHhHhIiIiIiIiIiIiJjKkkLlLlLlLlLlNnNnNnnNnOoOoOoOoRrRrRrSsSsSsSsTtTtTtUuUuUuUuUuUuWwYyYZzZzZzs";
function ascii(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 32 && c < 127) out += s.charAt(i);
    else if (c >= 0xc0 && c <= 0xff) out += LATIN1[c - 0xc0];
    else if (c >= 0x100 && c < 0x100 + EXT_A.length) out += EXT_A.charAt(c - 0x100);
    else if (c === 0x2019 || c === 0x2018) out += "'";
    else if (c === 0x2013 || c === 0x2014) out += "-";
  }
  return out.trim();
}

function parsePlane(line: string, cfg: Config): Plane | null {
  const hex = field(line, "hex");
  if (!hex) return null;
  const altRaw = field(line, "alt_baro");
  if (altRaw === "ground") return null;
  // Distance and direction from your exact spot, worked out here: adsb.fi is only told the area, to a kilometre.
  const plat = num(field(line, "lat"));
  const plon = num(field(line, "lon"));
  let dst = num(field(line, "dst"));
  let dir = num(field(line, "dir"));
  if (plat !== null && plon !== null) {
    dst = km([cfg.lat, cfg.lon], [plat, plon]) / 1.852;
    dir = bearing([cfg.lat, cfg.lon], [plat, plon]);
  }
  if (dst === null || dst > lookRadius(cfg)) return null;
  const alt = num(altRaw);
  if (alt !== null && alt > cfg.maxAlt) return null;
  // Taxiing and parked planes still send an altitude (the airport's own height): slower than this is on the ground.
  const gs = num(field(line, "gs"));
  if (gs !== null && gs < 50) return null;
  return {
    hex,
    call: ascii(field(line, "flight") ?? ""),
    reg: ascii(field(line, "r") ?? ""),
    type: ascii(field(line, "t") ?? ""),
    desc: ascii(field(line, "desc") ?? ""),
    alt,
    gs,
    rate: num(field(line, "baro_rate")) ?? num(field(line, "geom_rate")),
    track: num(field(line, "track")),
    dst,
    dir,
    squawk: ascii(field(line, "squawk") ?? ""),
    emergency: ascii(field(line, "emergency") ?? "none"),
    cat: ascii(field(line, "category") ?? ""),
    mil: ((num(field(line, "dbFlags")) ?? 0) & 1) === 1,
    etaAt: null,
  };
}

/** A piece of a streamed answer as text: the bar gives strings or bytes. Letters beyond ASCII are dropped later. */
function chunkText(value: unknown): string {
  if (typeof value === "string") return value;
  const bytes = value as ArrayLike<number> | undefined;
  if (!bytes || !bytes.length) return "";
  let out = "";
  for (let i = 0; i < bytes.length; i += 512) {
    const part: number[] = [];
    for (let k = i; k < Math.min(bytes.length, i + 512); k++) part.push(bytes[k]);
    out += String.fromCharCode.apply(null, part);
  }
  return out;
}

/** Fetches the aircraft near you. One aircraft is one line of the answer, so only the lines are parsed, never the whole JSON. */
async function fetchPlanes(cfg: Config): Promise<{ planes: Plane[]; blips: Blip[] }> {
  // The area is asked for to about a kilometre (two decimals), never the exact spot: the radius is far wider anyway.
  const url =
    `https://opendata.adsb.fi/api/v2/lat/${cfg.lat.toFixed(2)}` +
    `/lon/${cfg.lon.toFixed(2)}/dist/${lookRadius(cfg) + 1}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`adsb.fi HTTP ${res.status}`);

  const planes: Plane[] = [];
  const coming: Plane[] = [];
  const blips: Blip[] = [];
  const now = Date.now();
  const take = (line: string) => {
    if (line.indexOf('"hex"') < 0) return;
    const p = parsePlane(line, cfg);
    if (!p) return;
    if (cfg.show === "airlines" && !isAirlineCall(p.call)) return;
    if (cfg.show === "big" && isSmall(p)) return;
    if (p.dir !== null && blips.length < 40) {
      const a = (p.dir * Math.PI) / 180;
      blips.push({ hex: p.hex, x: p.dst * Math.sin(a), y: p.dst * Math.cos(a), track: p.track });
    }
    if (p.dst <= cfg.radius) {
      planes.push(p);
      return;
    }
    const t = cfg.headsUp ? secondsToOverhead(p, cfg.radius) : null;
    if (t !== null && t <= HEADS_UP_S) {
      p.etaAt = now + t * 1000;
      coming.push(p);
    }
  };

  // Read the answer a piece at a time and handle each finished line as it comes: the whole answer is often 20 KB
  // or more, too much to hold at once next to everything else.
  const body = (res as unknown as { body: { getReader(): { read(): Promise<{ done: boolean; value?: unknown }> } } }).body;
  const reader = body.getReader();
  let carry = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      if (typeof value === "string" && value) throw new Error(value);
      break;
    }
    carry += chunkText(value);
    let start = 0;
    let end = carry.indexOf("\n");
    while (end >= 0) {
      if (carry.charAt(start) === "{") take(carry.slice(start, end));
      start = end + 1;
      end = carry.indexOf("\n", start);
    }
    carry = carry.slice(start);
  }
  if (carry.charAt(0) === "{") take(carry);

  // Overhead now, nearest first; then the ones coming up, soonest first.
  planes.sort((a, b) => a.dst - b.dst);
  coming.sort((a, b) => (a.etaAt ?? 0) - (b.etaAt ?? 0));
  return { planes: planes.concat(coming).slice(0, MAX_PLANES), blips };
}

/** Route cache: callsign -> route, or null when adsbdb does not know it. Bounded, oldest out first. */
const routes: Record<string, Route | null> = {};
const routeOrder: string[] = [];

function cacheRoute(call: string, r: Route | null): void {
  if (!(call in routes)) {
    routeOrder.push(call);
    while (routeOrder.length > ROUTE_CACHE_MAX) {
      const old = routeOrder.shift();
      if (old !== undefined) delete routes[old];
    }
  }
  routes[call] = r;
}

/** Airline names looked up by ICAO code (adsbdb), for airlines not in the short list. Bounded. */
const airlineNames: Record<string, string | null> = {};
const airlineOrder: string[] = [];

function cacheAirline(icao: string, name: string | null): void {
  if (!(icao in airlineNames)) {
    airlineOrder.push(icao);
    while (airlineOrder.length > 30) {
      const old = airlineOrder.shift();
      if (old !== undefined) delete airlineNames[old];
    }
  }
  airlineNames[icao] = name;
}

async function fetchAirlineName(icao: string): Promise<string | null> {
  const res = await fetch(`https://api.adsbdb.com/v0/airline/${icao}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`adsbdb HTTP ${res.status}`);
  const d = (await res.json()) as { response?: Array<{ name?: string }> | string };
  const first = Array.isArray(d.response) ? d.response[0] : undefined;
  return first && first.name ? ascii(first.name) : null;
}

/** Airline flights look like ACA1287; private ones are registrations (N740XJ, CGHPX). */
function isAirlineCall(call: string): boolean {
  return /^[A-Z]{3}[0-9]/.test(call);
}

interface AdsbdbAirport {
  iata_code?: string;
  icao_code?: string;
  municipality?: string;
  name?: string;
  latitude?: number;
  longitude?: number;
}

function pos(a: AdsbdbAirport): [number, number] | null {
  return typeof a.latitude === "number" && typeof a.longitude === "number" ? [a.latitude, a.longitude] : null;
}

async function fetchRoute(call: string): Promise<Route | null> {
  const res = await fetch(`https://api.adsbdb.com/v0/callsign/${call}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`adsbdb HTTP ${res.status}`);
  const data = (await res.json()) as {
    response?: {
      flightroute?: {
        callsign_iata?: string;
        airline?: { name?: string; iata?: string };
        origin?: AdsbdbAirport;
        destination?: AdsbdbAirport;
      };
    } | string;
  };
  const fr = typeof data.response === "object" ? data.response.flightroute : undefined;
  if (!fr) return null;
  const o = fr.origin ?? {};
  const d = fr.destination ?? {};
  return {
    airline: ascii(fr.airline?.name ?? ""),
    iata: ascii(fr.airline?.iata ?? ""),
    flight: ascii(fr.callsign_iata ?? ""),
    from: ascii(o.iata_code || o.icao_code || "?"),
    fromCity: ascii(o.municipality || o.name || ""),
    to: ascii(d.iata_code || d.icao_code || "?"),
    toCity: ascii(d.municipality || d.name || ""),
    fromPos: pos(o),
    toPos: pos(d),
  };
}

// ---------------------------------------------------------------- formatting

function compass(deg: number | null): string {
  if (deg === null) return "";
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

/** 35000 -> "35,000". */
function thousands(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ",";
    out += s.charAt(i);
  }
  return (n < 0 ? "-" : "") + out;
}

function fmtAlt(ft: number | null, metric: boolean, short: boolean): string {
  if (ft === null) return "";
  if (metric) return `${thousands(ft * 0.3048)}${short ? "M" : " m"}`;
  return `${thousands(ft)}${short ? "FT" : " ft"}`;
}

function fmtSpeed(kt: number | null, metric: boolean, short: boolean): string {
  if (kt === null) return "";
  if (metric) return `${Math.round(kt * 1.852)}${short ? "KMH" : " km/h"}`;
  return `${Math.round(kt)}${short ? "KT" : " kt"}`;
}

function fmtDist(nm: number, metric: boolean, short: boolean): string {
  if (metric) return `${(nm * 1.852).toFixed(1)}${short ? "KM" : " km"}`;
  return `${nm.toFixed(1)}${short ? "NM" : " nm"}`;
}

function vertical(rate: number | null): string {
  if (rate === null || Math.abs(rate) < 300) return "level";
  return rate > 0 ? "climbing" : "descending";
}

/** Great-circle distance in km. */
function km(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from a to b, 0..360. */
function bearing(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLon = (b[1] - a[1]) * rad;
  const y = Math.sin(dLon) * Math.cos(b[0] * rad);
  const x = Math.cos(a[0] * rad) * Math.sin(b[0] * rad) - Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos(dLon);
  return (((Math.atan2(y, x) / rad) % 360) + 360) % 360;
}

/** Where to look for a plane: its compass direction and how many degrees above the horizon. */
function lookOf(p: Plane): { dir: string; elev: number } | null {
  if (p.dir === null || p.alt === null) return null;
  const elev = Math.round((Math.atan2(p.alt * 0.3048, Math.max(0.05, p.dst) * 1852) * 180) / Math.PI);
  return { dir: compass(p.dir), elev };
}

/** "LOOK NE HIGH", "LOOK SW LOW", or "LOOK UP" when it is nearly straight above. */
function lookText(p: Plane, max: number): string | null {
  const l = lookOf(p);
  if (!l) return null;
  if (l.elev >= 70) return max >= 16 ? "LOOK STRAIGHT UP" : "LOOK UP";
  return `LOOK ${l.dir} ${l.elev >= 35 ? "HIGH" : "LOW"}`;
}

/** How far along its trip a plane over you is, 0..1; null without airport positions. */
function progress(r: Route, here: [number, number]): number | null {
  if (!r.fromPos || !r.toPos) return null;
  const done = km(r.fromPos, here);
  const left = km(here, r.toPos);
  // Far off the way between the two airports (a wrong or multi-leg route): no progress rather than a made-up one.
  if (done + left > km(r.fromPos, r.toPos) * 1.25 + 100) return null;
  return done + left > 0 ? Math.max(0, Math.min(1, done / (done + left))) : null;
}

/**
 * The route a plane is flying now. adsbdb keys routes by flight number, and some numbers are used both ways, so
 * a plane climbing away from its "destination" (or descending toward its "origin") near you has it backwards.
 */
function routeFor(p: Plane, cfg: Config): Route | null | undefined {
  const r = routes[p.call];
  if (!r || !r.fromPos || !r.toPos) return r;
  const here: [number, number] = [cfg.lat, cfg.lon];
  const dFrom = km(r.fromPos, here);
  const dTo = km(here, r.toPos);
  // A wrong route (the flight number's other trip, or an old schedule) is worse than none:
  // a low plane is landing or leaving near you, so one end must be near; any plane must be roughly on the way.
  if (p.alt !== null && p.alt < 10000 && Math.min(dFrom, dTo) > 80) return null;
  if (dFrom + dTo > km(r.fromPos, r.toPos) * 1.25 + 150) return null;
  if (p.rate === null || Math.abs(p.rate) < 500) return r;
  const backwards = p.rate > 0 ? dTo < 60 && dTo < dFrom : dFrom < 60 && dFrom < dTo;
  if (!backwards) return r;
  return {
    airline: r.airline,
    iata: r.iata,
    flight: r.flight,
    from: r.to,
    fromCity: r.toCity,
    to: r.from,
    toCity: r.fromCity,
    fromPos: r.toPos,
    toPos: r.fromPos,
  };
}

/** Planes worth looking up for. */
const RARE: Record<string, boolean> = {};
"A388 A124 A225 AN22 BLCF A3ST A337 B741 B742 B743 B744 B748 B74S B74R B74D CONC L101 DC10 MD11 B52 C5 C5M B2 U2 E3TF E3CF E6 A400 IL76 IL96 A342 A343 A345 A346 B703 DC86 DC87 B721 B722 VC10 VC25 A30B A306 A310 DC3 C47 B17 B29 SPIT P51 MD80 MD82 MD83 MD87 MD88 B461 B462 B463 AN12 AN26 CL2T CL41 F18 F35 F16 F15 F22 KC10 K35R C17 C130 C30J P8 V22 H47 H60"
  .split(" ")
  .forEach((t) => {
    RARE[t] = true;
  });

const EMERGENCIES: Record<string, string> = {
  general: "EMERGENCY",
  lifeguard: "MEDICAL",
  minfuel: "LOW FUEL",
  nordo: "NO RADIO",
  unlawful: "SQUAWK 7500",
  downed: "EMERGENCY",
};

const C_EMERG = "#FF4040FF";
const C_RARE = "#FFD23FFF";
const C_MIL = "#A8D45AFF";

/** An emergency (always), or a rare or military plane (when the setting is on). */
function alertOf(p: Plane, cfg: Config): { kind: "emergency" | "rare" | "military"; text: string; color: string } | null {
  const em =
    (p.emergency !== "none" && EMERGENCIES[p.emergency]) ||
    (p.squawk === "7700" ? "EMERGENCY" : p.squawk === "7600" ? "NO RADIO" : p.squawk === "7500" ? "SQUAWK 7500" : "");
  if (em) return { kind: "emergency", text: em, color: C_EMERG };
  if (!cfg.rare) return null;
  if (p.mil) return { kind: "military", text: "MILITARY", color: C_MIL };
  if (RARE[p.type]) return { kind: "rare", text: "RARE", color: C_RARE };
  return null;
}

/** "LANDING YYZ" or "DEPARTED YYZ" for low planes on their way in or out of an airport near you. */
function phaseOf(p: Plane, r: Route | null | undefined, cfg: Config): { word: string; code: string; mins: number | null } | null {
  if (!r || p.alt === null || p.alt > 12000 || p.rate === null) return null;
  const here: [number, number] = [cfg.lat, cfg.lon];
  if (p.rate < -300 && r.toPos && km(here, r.toPos) < 45) {
    const mins = p.gs ? Math.max(1, Math.round(km(here, r.toPos) / ((p.gs * 1.852) / 60))) : null;
    return { word: "LANDING", code: r.to, mins };
  }
  if (p.rate > 300 && r.fromPos && km(here, r.fromPos) < 45) return { word: "DEPARTED", code: r.from, mins: null };
  return null;
}

/** Seconds until a plane coming up is over you, never below 0. */
function secondsLeft(p: Plane): number {
  return p.etaAt === null ? 0 : Math.max(0, Math.round((p.etaAt - Date.now()) / 1000));
}

/** "0:45", "1:30". */
function fmtWait(sec: number): string {
  const s2 = sec % 60;
  return `${Math.floor(sec / 60)}:${s2 < 10 ? "0" : ""}${s2}`;
}

function cut(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "." : s;
}

/**
 * Republic and SkyWest fly as United Express, American Eagle and Delta Connection at once. Which one a flight is,
 * from a hub only one of those airlines has at either end of its route; left as itself when that does not tell.
 */
const MULTI_BRAND = " RPA SKW ";
const HUBS: Record<string, string> = {};
[
  ["UAL", "EWR IAD DEN IAH SFO"],
  ["AAL", "DFW CLT PHL MIA DCA PHX"],
  ["DAL", "ATL DTW MSP SLC"],
].forEach(([airline, codes]) => codes.split(" ").forEach((c) => (HUBS[c] = airline)));

/** ICAO prefix of the airline a flight flies as (Jazz as Air Canada), or null for private ones. */
function prefix(p: Plane): string | null {
  if (!isAirlineCall(p.call)) return null;
  const own = p.call.slice(0, 3);
  const r = MULTI_BRAND.indexOf(` ${own} `) >= 0 ? routes[p.call] : null;
  if (r) {
    const a = HUBS[r.from];
    const b = HUBS[r.to];
    const pick = a && b && a !== b ? null : a || b;
    if (pick) return pick;
  }
  return brandOf(own);
}

/** The airline's short name ("AIR CANADA", "DELTA"), or null for private flights and unknown airlines. */
function airlineName(p: Plane, r: Route | null | undefined): string | null {
  if (!isAirlineCall(p.call)) return null;
  const own = p.call.slice(0, 3);
  // The airline from the route database is right even when its route is not.
  const raw = routes[p.call] ?? r;
  const full = (raw && raw.airline) || airlineNames[own] || null;
  return brandOf(own) === "DHL" && full ? shortAirline(null, full) : shortAirline(prefix(p), full);
}

/** The number part of a flight: "AC603" -> "603", callsign "HRT510" -> "510". */
function flightNumber(p: Plane, r: Route | null | undefined): string {
  const f = flightName(p, r);
  const m = /^(?:[A-Z]{3}|[A-Z0-9]{2})([0-9]+[A-Z]?)$/.exec(f);
  return m ? m[1] : f;
}

/** "AC1287" when adsbdb knows the flight, else the callsign, else the registration. */
function flightName(p: Plane, r: Route | null | undefined): string {
  if (r && /^[0-9]+$/.test(r.flight)) {
    // Regional flights come without an airline code: give them the one they fly for (AA3606).
    const pre = prefix(p);
    const iata = pre ? BRAND_IATA[pre] : undefined;
    return iata ? iata + r.flight : p.call;
  }
  return (r && r.flight) || p.call || p.reg || p.hex.toUpperCase();
}

// ---------------------------------------------------------------- drawing

type El = Record<string, unknown> & { id: string };

function text(id: string, x: number, y: number, s: string, font: string, color: string, align = "top_left", back = false): El {
  const el: El = { id, type: "text", text: s || " ", font, color, x, y, align, z_index: 2 };
  if (back) el.display = "back";
  return el;
}

function rect(id: string, x: number, y: number, w: number, h: number, color: string, back = false): El {
  const el: El = { id, type: "rectangle", x, y, width: w, height: h, fill: "solid", fill_colors: [color], border_width: 0, align: "top_left", z_index: 1 };
  if (back) el.display = "back";
  return el;
}

/** Pixel art from rows of "#" (color) and "." (clear), sent as an XPM2 bitmap. */
function pixels(id: string, x: number, y: number, rows: string[], color: string, z = 3, back = false, visible = true): El {
  const data = `! XPM2\n${rows[0].length} ${rows.length} 2 1\n. c none\n# c ${color.slice(0, 7)}\n${rows.join("\n")}`;
  const el: El = { id, type: "xpmbitmap", data, x, y, align: "top_left", z_index: z, opacity: visible ? 100 : 0 };
  if (back) el.display = "back";
  return el;
}

/** The airline symbol at the left; hidden (but kept, so it is not redrawn each time) when there is none. */
let lastLogo = "images/logo_ACA.png";
function logoEl(path: string | null): El {
  if (path) lastLogo = path;
  return { id: "logo", type: "image", path: path || lastLogo, x: 0, y: 0, align: "top_left", z_index: 1, opacity: path ? 100 : 0 };
}

/** The sky behind everything on the front display; its picture is kept until the sky moves on. */
let skyCache = { key: "", data: "" };
function skyEl(v: View): El {
  const on = v.cfg.sky !== "off" && v.cfg.located;
  const weather = v.cfg.sky === "weather" && v.weather ? v.weather : FAIR;
  if (on) {
    const now = Date.now();
    const p = v.planes[v.index];
    const plane: SkyPlane | null =
      p && p.dir !== null && p.alt !== null && p.gs !== null && p.track !== null
        ? {
            east: p.dst * Math.sin((p.dir * Math.PI) / 180),
            north: p.dst * Math.cos((p.dir * Math.PI) / 180),
            alt: p.alt,
            gs: p.gs,
            track: p.track,
            at: v.polledAt,
            range: lookRadius(v.cfg),
          }
        : null;
    const key = `${Math.floor(now / skyTickMs(weather))}|${v.cfg.lat}|${v.cfg.lon}|${JSON.stringify(weather)}|${p ? p.hex : ""}|${v.polledAt}`;
    if (skyCache.key !== key) {
      skyCache = { key: "", data: "" };
      skyCache = { key, data: skyXpm({ lat: v.cfg.lat, lon: v.cfg.lon, at: now, weather, plane }) };
    }
  } else if (!skyCache.data) skyCache = { key: "none", data: "! XPM2\n1 1 1 1\n. c none\n." };
  return { id: "sky", type: "xpmbitmap", data: skyCache.data, x: 0, y: 0, align: "top_left", z_index: 0, opacity: on ? 100 : 0 };
}

/** A 16x16 badge with rounded corners. */
const TILE = [
  "..############..",
  ".##############.",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  "################",
  ".##############.",
  "..############..",
];

/** A small plane pointing right, 7x5, for the route line. */
const PLANE_S = ["..#....", "#..##..", "#######", "#..##..", "..#...."];

/** A larger plane, 11x9, for the badge of private flights and the empty sky. */
const PLANE_M = [
  "....#......",
  "....##.....",
  "#....##....",
  "##...###...",
  "###########",
  "##...###...",
  "#....##....",
  "....##.....",
  "....#......",
];

const UP = ["..#..", ".###.", "#.#.#", "..#..", "..#.."];
const DOWN = ["..#..", "..#..", "#.#.#", ".###.", "..#.."];
const LEVEL = [".....", "...#.", "#####", "...#.", "....."];
const BLANK5 = [".....", ".....", ".....", ".....", "....."];
const INCOMING = ["#....", "##...", "###..", "##...", "#...."];

const C_ROUTE = "#FFFFFFFF";
const C_PLANE = "#FFC23DFF";
const C_FLIGHT = "#8FD8FFFF";
const C_CLIMB = "#6CF08AFF";
const C_DESC = "#FFA552FF";
const C_LEVEL = "#D8DEE6FF";
const C_CITY = "#FFE3A3FF";
const C_DIST = "#C9B8FFFF";
const C_LOOK = "#9CF0B0FF";
const C_IDLE = "#1C3A5EFF";

interface View {
  cfg: Config;
  planes: Plane[];
  index: number;
  page: number;
  status: "loading" | "ok" | "error";
  error: string;
  /** The last plane that flew over, for the quiet screen. */
  last: { plane: Plane; at: number } | null;
  /** How many different planes flew over today. */
  today: number;
  /** Today's highlights for the back display. */
  day: Day;
  /** Every plane in range, and where each was on the last few polls, for the radar. */
  blips: Blip[];
  trails: Record<string, Array<[number, number]>>;
  /** Polls so far: the radar is drawn again only when this or the shown plane changes. */
  polls: number;
  /** When the app started, to explain an automatic location for its first minutes. */
  started: number;
  /** The weather outside, for the sky; null until it is known (or when it is not looked up). */
  weather: Weather | null;
  /** When the planes were last reported, for drawing the shown one moving on between reports. */
  polledAt: number;
}

/** Today's highlights, kept across launches of the same day. */
interface Day {
  date: string;
  count: number;
  airlines: Record<string, number>;
  far: { city: string; flight: string; km: number } | null;
  big: { name: string; rank: number } | null;
}

function newDay(): Day {
  return { date: new Date().toDateString(), count: 0, airlines: {}, far: null, big: null };
}

/** Rough size class of an aircraft type, for "biggest today": 10 is an A380. */
const SIZES: Record<string, number> = {};
"A388:10 B748:9 B744:9 B742:9 B741:9 A124:9 A225:10 BLCF:9 A35K:8 B77W:8 B77L:8 B773:8 B778:8 B779:8 A346:8 A345:8 A359:7 B772:7 B789:7 B78X:7 A333:7 A332:7 A339:7 A338:7 A343:7 A342:7 MD11:7 DC10:7 L101:7 IL96:7 B788:6 B762:6 B763:6 B764:6 A310:6 A306:6 B752:5 B753:5 A321:4 A21N:4 B739:4 B39M:4 B3XM:4 A320:3 A20N:3 B738:3 B38M:3 B737:3 B37M:3 A319:3 A19N:3 A318:3 B734:3 B733:3 B712:3 BCS3:3 BCS1:3 E195:3 E295:3 E190:3 E290:3 E75L:2 E75S:2 E170:2 CRJ9:2 CRJX:2 CRJ7:2 CRJ2:2 DH8D:2 DH8C:2 AT76:2 AT75:2 AT72:2 E145:2"
  .split(" ")
  .forEach((pair) => {
    const kv = pair.split(":");
    SIZES[kv[0]] = Number(kv[1]);
  });

function sizeRank(type: string): number {
  return SIZES[type] ?? 1;
}

/** "NOW", "4M", "2H". */
function ago(at: number): string {
  const min = Math.floor((Date.now() - at) / 60000);
  if (min < 1) return "NOW";
  if (min < 60) return `${min}M`;
  return `${Math.floor(min / 60)}H`;
}

interface Page {
  icon: string[] | null;
  iconColor: string;
  text: string;
  color: string;
}

function climbIcon(rate: number | null): { rows: string[]; color: string } {
  if (rate === null || Math.abs(rate) < 300) return { rows: LEVEL, color: C_LEVEL };
  return rate > 0 ? { rows: UP, color: C_CLIMB } : { rows: DOWN, color: C_DESC };
}

/**
 * The aircraft in plain words, as long as fits: "BOEING 787-8 Dreamliner" -> "BOEING 787-8",
 * "DASSAULT Falcon 2000" -> "Falcon 2000"; its type code (B788) when nothing fits.
 */
function modelName(p: Plane, max: number): string {
  const known = aircraftName(p.type);
  if (known && known.length <= max) return known;
  const words = p.desc.split(" ").filter((w) => w.length > 0);
  const rest = words.length > 1 && /^[A-Z-]+$/.test(words[0]) ? words.slice(1) : [];
  const tries = [words, rest];
  for (let t = 0; t < tries.length; t++) {
    for (let n = tries[t].length; n > 0; n--) {
      const name = tries[t].slice(0, n).join(" ");
      // A manufacturer alone ("BOEING") says too little.
      if (name.length <= max && (n > 1 || t === 1)) return name;
    }
  }
  return p.type || "AIRCRAFT";
}

/**
 * The second line of the front display: an alert first (emergency, rare, military), the landing or departure, then the
 * usual pages; a plane coming up shows its countdown every other page.
 */
function pagesFor(p: Plane, r: Route | null | undefined, cfg: Config): Page[] {
  const max = cfg.logo ? 12 : 16;
  const pages = basePages(p, r, cfg);
  const look = lookText(p, max);
  if (look) pages.splice(Math.min(1, pages.length), 0, { icon: null, iconColor: NONE, text: look, color: C_LOOK });
  const phase = phaseOf(p, r, cfg);
  if (phase) {
    let t = `${phase.word} ${phase.code}`;
    if (phase.mins !== null && `${t} ${phase.mins}M`.length <= max) t += ` ${phase.mins}M`;
    pages.splice(Math.min(1, pages.length), 0, { icon: null, iconColor: NONE, text: t, color: C_CITY });
  }
  const alert = alertOf(p, cfg);
  if (alert) {
    // "RARE A380", "RARE 747": the model without its maker when the whole name is too long.
    const known = aircraftName(p.type);
    const short = known && known.length > max - 5 ? known.split(" ").slice(-1)[0] : null;
    const t = alert.kind === "rare" ? `RARE ${short && short.length <= max - 5 ? short : modelName(p, max - 5)}` : alert.text;
    pages.unshift({ icon: null, iconColor: NONE, text: t, color: alert.color });
  }
  if (p.etaAt === null) return pages;
  const left = secondsLeft(p);
  const when = left <= 5 ? "ANY SECOND" : (max > 12 ? "OVERHEAD " : "OVER ") + fmtWait(left);
  const cd: Page = { icon: INCOMING, iconColor: C_PLANE, text: when, color: C_PLANE };
  const out: Page[] = [];
  for (let i = 0; i < pages.length && i < 4; i++) {
    out.push(cd);
    out.push(pages[i]);
  }
  return out;
}

function basePages(p: Plane, r: Route | null | undefined, cfg: Config): Page[] {
  const pages: Page[] = [];
  const climb = climbIcon(p.rate);
  const alt = fmtAlt(p.alt, cfg.metric, true) || "ALT ?";
  const priv = !isAirlineCall(p.call);
  const dist = `${fmtDist(p.dst, cfg.metric, true)} ${compass(p.dir)}`;
  const page = (text: string, color: string): Page => ({ icon: null, iconColor: NONE, text, color });
  const altPage = (text: string): Page => ({ icon: climb.rows, iconColor: climb.color, text, color: climb.color });

  // The airline with the flight number: "DELTA 8842", or "AIR CANADA" then "AC603" when both do not fit.
  const name = airlineName(p, r);
  const airlinePages = (max: number): Page[] => {
    const both = name ? `${name} ${flightNumber(p, r)}` : "";
    if (name && both.length <= max) return [page(both, C_FLIGHT)];
    if (name) return [page(name, C_FLIGHT), page(flightName(p, r), C_FLIGHT)];
    return r ? [page(flightName(p, r), C_FLIGHT)] : [];
  };

  if (!cfg.logo) {
    // Wide: 16 characters a line; the flight number is already at the top right.
    pages.push(altPage(`${alt} ${fmtSpeed(p.gs, cfg.metric, true)}`));
    if (name) pages.push(page(name, C_FLIGHT));
    pages.push(page(modelName(p, 16), C_FLIGHT));
    if (r && r.toCity) pages.push(page(`TO ${r.toCity}`, C_CITY));
    if (r && r.fromCity) pages.push(page(`FROM ${r.fromCity}`, C_CITY));
    if (priv) pages.push(page("PRIVATE FLIGHT", C_CITY));
    pages.push(page(dist, C_DIST));
    return pages;
  }
  // Beside the logo: 12 characters a line.
  const ap = airlinePages(12);
  for (let i = 0; i < ap.length; i++) pages.push(ap[i]);
  if (priv) pages.push(page("PRIVATE", C_CITY));
  pages.push(page(modelName(p, 12), C_FLIGHT));
  if (r && r.toCity) pages.push(page(`TO ${r.toCity}`, C_CITY));
  pages.push(altPage(alt));
  pages.push(page(dist, C_DIST));
  return pages;
}

/** Where FlyBar is watching, without how it found out: "Centretown". */
function placeName(cfg: Config): string {
  return cfg.located ? cfg.place.replace(/ \((auto|address)\)$/, "") : "";
}

/** "LIGHT SNOW -3C", "CLEAR 72F": the weather outside, for the title card. */
function weatherLine(w: Weather, metric: boolean): string {
  const word = weatherWord(w);
  if (w.temp === null) return word;
  const t = Math.round(metric ? w.temp : (w.temp * 9) / 5 + 32);
  return `${word} ${t}${metric ? "C" : "F"}`;
}

/** The title card's second line: scanning the sky, and now and then the last plane and how many passed today. */
function quietLine(v: View, wide: boolean): string {
  const phase = v.page % 15;
  if (v.weather && v.cfg.sky === "weather" && phase >= 12) return cut(weatherLine(v.weather, v.cfg.metric), wide ? 16 : 12);
  const place = placeName(v.cfg);
  if (place && phase >= 3 && phase < 6) {
    const max = wide ? 16 : 12;
    const near = `NEAR ${place.toUpperCase()}`;
    return near.length <= max ? near : cut(place.toUpperCase(), max);
  }
  if (v.last && phase >= 6 && phase < 9) {
    const name = flightName(v.last.plane, routeFor(v.last.plane, v.cfg));
    return cut(`LAST ${name} ${ago(v.last.at)}`, wide ? 16 : 12);
  }
  if (v.today > 0 && phase >= 9) return `${v.today} TODAY`;
  return wide ? "SCANNING THE SKY" : "SCANNING SKY";
}

/** Same ids in every state, so nothing is left behind when the screen changes. */
function frontFrame(v: View): El[] {
  const els: El[] = [];
  const p = v.planes[v.index];
  const wide = !v.cfg.logo;
  /** Where the text starts: after the badge, or at the left edge without it. */
  const L = wide ? 0 : 19;
  const trackW = 69 - L;
  els.push(skyEl(v));

  // A thin bar per plane overhead on the right edge, the shown one bright.
  const n = v.planes.length > 1 ? Math.min(v.planes.length, MAX_PLANES) : 0;
  for (let i = 0; i < MAX_PLANES; i++) {
    const coming = i < n && v.planes[i].etaAt !== null;
    els.push(rect(`dot${i}`, 71, 1 + i * 3, 1, 2, i < n ? (i === v.index ? (coming ? C_PLANE : WHITE) : coming ? "#FFC23D50" : FAINT) : NONE));
  }

  if (!p) {
    const err = v.status === "error";
    // The title card: the amber plane of the app's icon and its name, with what it is doing underneath.
    els.push(pixels("tile", 0, 0, TILE, C_IDLE, 1, false, false));
    els.push(logoEl(null));
    els.push(pixels("badge", 3, 4, PLANE_M, err ? "#FF7070FF" : C_PLANE, 3, false, !wide));
    els.push(text("code", 8, 8, " ", "small", WHITE, "center"));
    els.push(text("from", L, 0, "FLYBAR", "small", WHITE));
    els.push(pixels("plane", 40, 2, PLANE_S, C_PLANE, 3, false, false));
    els.push(text("to", 68, 0, " ", "small", WHITE, "top_right"));
    els.push(text("flight", 69, 0, " ", "small", C_FLIGHT, "top_right"));
    els.push(pixels("icon", L, 10, BLANK5, NONE, 3, false, false));
    els.push(rect("track", L, 8, trackW, 1, NONE));
    els.push(rect("trackfill", L, 8, 1, 1, NONE));
    els.push(
      text("l2", L, 10, !v.cfg.located ? "SET LOCATION" : err ? cut(v.error.toUpperCase(), wide ? 15 : 11) : quietLine(v, wide), "tiny", err ? "#FF9090FF" : DIM),
    );
    return els;
  }

  const r = routeFor(p, v.cfg);
  const pre = prefix(p);
  const color = airlineColor(pre);
  const code = (r && r.iata) || pre || "";
  const logo = wide ? null : logoPath(pre);
  els.push(logoEl(logo));
  if (logo) {
    // The airline's badge in its livery colors, with its two-letter code on it.
    const bt = badgeText(pre);
    els.push(pixels("tile", 0, 0, TILE, color, 1, false, false));
    els.push(pixels("badge", 3, 4, PLANE_M, WHITE, 3, false, false));
    els.push(text("code", 8, 8, bt ? bt.code : " ", bt && bt.code.length > 2 ? "tiny" : "small", bt ? bt.color : WHITE, "center"));
  } else {
    els.push(pixels("tile", 0, 0, TILE, color, 1, false, !wide));
    els.push(pixels("badge", 3, 4, PLANE_M, WHITE, 3, false, !wide && !code));
    els.push(text("code", 8, 8, wide ? " " : code, code.length > 2 ? "tiny" : "small", wantsDarkText(color) ? "#000000FF" : WHITE, "center"));
  }

  if (wide) {
    // Full width: YYZ (plane) TPA on the left, the flight number on the right.
    if (r) {
      els.push(text("from", 0, 0, r.from, "small", C_ROUTE, "top_left"));
      els.push(pixels("plane", r.from.length * 5 + 1, 2, PLANE_S, C_PLANE, 3, false, true));
      els.push(text("to", r.from.length * 5 + 10, 0, r.to, "small", C_ROUTE, "top_left"));
      els.push(text("flight", 68, 1, cut(flightName(p, r), 7), "tiny", C_FLIGHT, "top_right"));
    } else {
      els.push(text("from", 0, 0, cut(flightName(p, r), 8), "small", C_ROUTE));
      els.push(pixels("plane", 40, 2, PLANE_S, C_PLANE, 3, false, false));
      els.push(text("to", 68, 0, " ", "small", C_ROUTE, "top_right"));
      els.push(text("flight", 68, 1, cut(p.type, 5), "tiny", C_FLIGHT, "top_right"));
    }
  } else if (r) {
    // Beside the logo: YYZ (plane) TPA, centered on the plane.
    els.push(text("from", 37, 0, r.from, "small", C_ROUTE, "top_right"));
    els.push(pixels("plane", 40, 2, PLANE_S, C_PLANE, 3, false, true));
    els.push(text("to", 49, 0, r.to, "small", C_ROUTE, "top_left"));
    els.push(text("flight", 69, 0, " ", "small", C_FLIGHT, "top_right"));
  } else {
    els.push(text("from", 19, 0, cut(flightName(p, r), 9), "small", C_ROUTE));
    els.push(pixels("plane", 40, 2, PLANE_S, C_PLANE, 3, false, false));
    els.push(text("to", 68, 0, " ", "small", C_ROUTE, "top_right"));
    els.push(text("flight", 69, 0, " ", "small", C_FLIGHT, "top_right"));
  }

  // Trip progress under the route: a faint track, filled in amber up to where the plane is now.
  const done = r ? progress(r, [v.cfg.lat, v.cfg.lon]) : null;
  const fill = done === null ? 1 : Math.max(1, Math.round(done * trackW));
  els.push(rect("track", L, 8, trackW, 1, done === null ? NONE : "#FFFFFF30"));
  els.push(rect("trackfill", L, 8, fill, 1, done === null ? NONE : C_PLANE));

  const pages = pagesFor(p, r, v.cfg);
  const pg = pages[v.page % pages.length];
  els.push(pixels("icon", L, 10, pg.icon ?? BLANK5, pg.iconColor, 3, false, pg.icon !== null));
  const room = (wide ? 16 : 12) - (pg.icon ? 2 : 0);
  els.push(text("l2", pg.icon ? L + 7 : L, 10, cut(pg.text.trim().toUpperCase(), room), "tiny", pg.color));
  return els;
}

/** "BOEING 787-8 Dreamliner" -> "Boeing 787-8 Dreamliner". */
/** Quiet hours: the front display at about a third of its brightness. */
function dimFront(els: El[]): void {
  const dim = (c: unknown): unknown => {
    if (typeof c !== "string" || c.length !== 9) return c;
    const a = parseInt(c.slice(7, 9), 16);
    const n = Math.round(a * 0.35);
    return c.slice(0, 7) + (n < 16 ? "0" : "") + n.toString(16).toUpperCase();
  };
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (el.color !== undefined) el.color = dim(el.color);
    if (Array.isArray(el.fill_colors)) el.fill_colors = (el.fill_colors as unknown[]).map(dim);
    if (typeof el.opacity === "number") el.opacity = Math.min(el.opacity as number, 35);
  }
}

/** Names said letter by letter, which stay in capitals. */
const ACRONYMS = " UPS DHL KLM ANA JAL SAS TAP LOT PAL PIA EVA ITA ATR CRJ ERJ MD ";

function niceCase(s: string): string {
  return s
    .split(" ")
    .map((w) => (/^[A-Z]{3,}$/.test(w) && ACRONYMS.indexOf(` ${w} `) < 0 ? w.charAt(0) + w.slice(1).toLowerCase() : w))
    .join(" ");
}

/** The radar: an 80x80 square at the right of the back display (its last 12 pixels are the bar's status bar). */
const RADAR_X = 67;
const RADAR_N = 80;
const RADAR_C = 39.5;
const RADAR_R = 38;
let radarCache = { key: "", data: "" };

/** Where something nm east and north of you falls on the radar. */
function radarAt(v: View, xNm: number, yNm: number): [number, number] {
  const scale = RADAR_R / lookRadius(v.cfg);
  return [RADAR_C + xNm * scale, RADAR_C - yNm * scale];
}

/** The airports at either end of the shown plane's trip that fall on the radar, nearest first. */
function radarAirports(v: View): Array<{ code: string; x: number; y: number }> {
  const p = v.planes[v.index];
  const r = p ? routeFor(p, v.cfg) : null;
  if (!r) return [];
  const here: [number, number] = [v.cfg.lat, v.cfg.lon];
  const out: Array<{ code: string; x: number; y: number; d: number }> = [];
  const ends: Array<[string, [number, number] | null]> = [
    [r.from, r.fromPos],
    [r.to, r.toPos],
  ];
  for (let k = 0; k < ends.length; k++) {
    const e = ends[k][1];
    if (!e) continue;
    const d = km(here, e) / 1.852;
    if (d > lookRadius(v.cfg)) continue;
    const b = (bearing(here, e) * Math.PI) / 180;
    const [x, y] = radarAt(v, d * Math.sin(b), d * Math.cos(b));
    out.push({ code: ends[k][0], x, y, d });
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

/** Drawn as a grayscale bitmap: the watched area, the overhead ring, you in the middle, trails and planes, north up. */
function radarXpm(v: View): string {
  const p = v.planes[v.index];
  const key = `${v.polls}|${p ? p.hex : ""}|${v.cfg.radius}|${lookRadius(v.cfg)}|${v.cfg.lat}|${v.cfg.lon}`;
  if (radarCache.key === key) return radarCache.data;
  const N = RADAR_N;
  const C = RADAR_C;
  const R = RADAR_R;
  // 0 clear, 1 faint, 2 gray, 3 light, 4 white.
  const px = new Uint8Array(N * N);
  const set = (x: number, y: number, c: number): void => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi >= 0 && xi < N && yi >= 0 && yi < N && px[yi * N + xi] < c) px[yi * N + xi] = c;
  };
  const dot = (x: number, y: number, size: number, c: number): void => {
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) set(x - (size - 1) / 2 + dx, y - (size - 1) / 2 + dy, c);
  };

  // The edge of the watched area, and the overhead radius dotted inside it (north is labelled at the top).
  const inner = (v.cfg.radius * R) / lookRadius(v.cfg);
  for (let a = 0; a < 360; a += 2) {
    const t = (a * Math.PI) / 180;
    set(C + R * Math.sin(t), C - R * Math.cos(t), 1);
    if (a % 8 === 0 && inner < R - 2) set(C + inner * Math.sin(t), C - inner * Math.cos(t), 2);
  }
  // You: a small cross.
  for (let i = -2; i <= 2; i++) {
    set(C + i, C, 4);
    set(C, C + i, 4);
  }
  // The airports of the shown plane's trip, when they are on the map: a hollow square.
  const aps = radarAirports(v);
  for (let k = 0; k < aps.length; k++) {
    const { x, y } = aps[k];
    for (let i = -2; i <= 2; i++) {
      set(x + i, y - 2, 3);
      set(x + i, y + 2, 3);
      set(x - 2, y + i, 3);
      set(x + 2, y + i, 3);
    }
  }
  // Where each plane has been, faint.
  for (const hex in v.trails) {
    const t = v.trails[hex];
    for (let i = 0; i + 1 < t.length; i++) {
      const [x, y] = radarAt(v, t[i][0], t[i][1]);
      set(x, y, 1);
    }
  }
  // The planes: the shown one large with a line where it is heading, the ones coming up brighter than the rest.
  for (let i = 0; i < v.blips.length; i++) {
    const b = v.blips[i];
    const [x, y] = radarAt(v, b.x, b.y);
    let coming = false;
    for (let j = 0; j < v.planes.length; j++) if (v.planes[j].hex === b.hex && v.planes[j].etaAt !== null) coming = true;
    if (p && b.hex === p.hex) {
      if (b.track !== null) {
        const t = (b.track * Math.PI) / 180;
        for (let k = 2; k <= 6; k++) set(x + k * Math.sin(t), y - k * Math.cos(t), 3);
      }
      dot(x, y, 3, 4);
    } else dot(x, y, 2, coming ? 3 : 2);
  }

  const keys = ".abcd";
  const rows: string[] = [];
  const line: number[] = [];
  for (let y = 0; y < N; y++) {
    line.length = 0;
    for (let x = 0; x < N; x++) line.push(keys.charCodeAt(px[y * N + x]));
    rows.push(String.fromCharCode.apply(null, line));
  }
  // Let go of the old picture before making the new one.
  radarCache = { key: "", data: "" };
  const out = `! XPM2\n${N} ${N} 5 1\n. c none\na c #3C3C3C\nb c #787878\nc c #B4B4B4\nd c #FFFFFF\n` + rows.join("\n");
  radarCache = { key, data: out };
  return out;
}

function backFrame(v: View): El[] {
  const B = true;
  const p = v.planes[v.index];
  const r = p ? routeFor(p, v.cfg) : undefined;
  const els: El[] = [];
  /** The left column holds 13 small letters a line; the radar takes the rest. */
  const W = 13;

  let title: string;
  let big = "";
  let cities: string;
  let l0: string;
  let l1: string;
  let l2 = "";
  let count = "";

  if (!p) {
    const near = v.blips.length;
    title = v.status === "error" ? "No signal" : v.status === "loading" ? "Scanning..." : v.day.count > 0 ? `Today: ${v.day.count}` : "No planes";
    big = v.status === "error" ? "OFFLINE" : v.status === "loading" ? "" : near ? `${near} NEAR` : "CLEAR";
    const auto = / \(auto\)$/.test(v.cfg.place);
    const typed = / \(address\)$/.test(v.cfg.place);
    cities = !v.cfg.located ? "No location" : `Near ${placeName(v.cfg)}`.length <= W ? `Near ${placeName(v.cfg)}` : placeName(v.cfg);
    const a = v.last ? ago(v.last.at) : "";
    l0 = v.last ? `Last ${flightName(v.last.plane, routeFor(v.last.plane, v.cfg))}` : "Start: refresh";
    l1 = v.last ? (a === "NOW" ? "just now" : a.slice(-1) === "M" ? `${a.slice(0, -1)} min ago` : `${a.slice(0, -1)} h ago`) : "Back: quit";
    if (v.status === "error") {
      l0 = cut(v.error, W);
      l1 = "Trying again";
      l2 = "on its own";
    } else if (!v.cfg.located) {
      l0 = "Set a postal";
      l1 = "code or place";
      l2 = "in settings";
    } else if (auto && Date.now() - v.started < 3 * 60_000) {
      // The first minutes after starting: where the automatic location came from, and how to fix it.
      l0 = "Found online.";
      l1 = "Wrong? Add a";
      l2 = "postal code";
    } else if (typed && Date.now() - v.started < 3 * 60_000) {
      // The first minutes after an address is set: the place it matched is named above.
      l0 = "Is that you?";
      l1 = "If not, check";
      l2 = "the address";
    } else if (v.day.count > 0) {
      // Today's highlights, one at a time.
      const d = v.day;
      let top = "";
      let most = 0;
      for (const k in d.airlines) {
        if (d.airlines[k] > most) {
          most = d.airlines[k];
          top = k;
        }
      }
      const topName = top ? niceCase(shortAirline(top, airlineNames[top] ?? null) ?? top) : "";
      const lines: string[][] = [];
      if (d.far) lines.push(["Farthest:", d.far.city, d.far.flight]);
      if (d.big) lines.push(["Biggest:", niceCase(d.big.name), ""]);
      if (topName) lines.push(["Most seen:", topName, `${most} time${most === 1 ? "" : "s"}`]);
      if (lines.length) {
        const pick = lines[Math.floor(v.page / 2) % lines.length];
        l0 = pick[0];
        l1 = pick[1];
        l2 = pick[2];
      }
    }
  } else {
    title = niceCase(airlineName(p, r) ?? (isAirlineCall(p.call) ? p.call.slice(0, 3) : "Private"));
    if (v.planes.length > 1) count = `${v.index + 1}/${v.planes.length}`;
    if (!r) big = cut(flightName(p, r), 7);
    const dest = r ? r.toCity || r.to : "";
    cities = r ? (dest.length + 3 <= W ? `to ${dest}` : dest) : r === null ? "Route unknown" : isAirlineCall(p.call) ? "Looking up..." : "Private flight";
    const both = `${flightName(p, r)} ${p.reg}`;
    l0 = r && p.reg && both.length <= W ? both : r ? flightName(p, r) : p.reg || flightName(p, r);
    // The plane, and every other moment what is going on with it.
    const alert = alertOf(p, v.cfg);
    const phase = phaseOf(p, r, v.cfg);
    const status = alert
      ? alert.kind === "rare"
        ? "Rare plane!"
        : niceCase(alert.text)
      : p.etaAt !== null
        ? `Over in ${fmtWait(secondsLeft(p))}`
        : phase
          ? phase.word === "LANDING"
            ? phase.mins !== null
              ? `Lands in ${phase.mins}m`
              : `Landing ${phase.code}`
            : `Left ${phase.code}`
          : "";
    const model = niceCase(modelName(p, W));
    l1 = status && v.page % 2 === 1 ? status : model;
    // Where to look, how high, how fast and how far, in turn.
    const look = lookOf(p);
    const climb = vertical(p.rate) === "level" ? "" : vertical(p.rate) === "climbing" ? " up" : " down";
    const facts = [
      look ? (look.elev >= 70 ? "Look up!" : `Look ${look.dir} ${look.elev}deg`) : "",
      `${fmtAlt(p.alt, v.cfg.metric, false).replace(" ", "")}${climb}`,
      `${fmtSpeed(p.gs, v.cfg.metric, false).replace(" ", "")} ${fmtDist(p.dst, v.cfg.metric, false).replace(" ", "")}`,
    ].filter((x) => x.trim() !== "");
    l2 = facts.length ? facts[v.page % facts.length] : "";
  }

  els.push(text("b_title", 0, 0, cut(title, 10), "bold", WHITE, "top_left", B));

  // The route in large letters around a small plane; four-letter codes in a smaller font so they fit.
  const font = r && (r.from.length > 3 || r.to.length > 3) ? "bold" : "large";
  els.push(text("b_from", 0, 13, r ? r.from : "", font, WHITE, "top_left", B));
  els.push(pixels("b_plane", 28, 16, PLANE_S, WHITE, 3, B, !!r));
  els.push(text("b_to", 38, 13, r ? r.to : "", font, WHITE, "top_left", B));
  els.push(text("b_big", 0, 13, big, big.length > 6 ? "bold" : "large", WHITE, "top_left", B));

  els.push(text("b_cities", 0, 28, cut(cities, W), "small", DIM, "top_left", B));
  els.push(rect("b_rule", 0, 39, 64, 1, "#FFFFFF50", B));
  els.push(text("b_l0", 0, 42, cut(l0, W), "small", WHITE, "top_left", B));
  els.push(text("b_l1", 0, 53, cut(l1, W), "small", DIM, "top_left", B));
  els.push(text("b_l2", 0, 64, cut(l2, W), "small", DIM, "top_left", B));

  // The radar, with north marked, the nearest airport of the trip named, and which plane of how many is shown.
  const radar: El = { id: "b_radar", type: "xpmbitmap", data: radarXpm(v), x: RADAR_X, y: 0, align: "top_left", z_index: 1 };
  radar.display = "back";
  els.push(radar);
  els.push(text("b_north", RADAR_X + 38, 0, "N", "tiny", DIM, "top_left", B));
  // The label goes on the side of the square away from the middle, so it does not cover you.
  const ap = radarAirports(v)[0];
  let apX = RADAR_X;
  let apY = 0;
  if (ap) {
    const left = ap.x < RADAR_C;
    const nearMiddle = Math.abs(ap.x - RADAR_C) < 8 && Math.abs(ap.y - RADAR_C) < 8;
    apX = Math.round(RADAR_X + (left ? ap.x - 4 - 4 * ap.code.length : ap.x + 4));
    apY = Math.round(nearMiddle ? (ap.y < RADAR_C ? ap.y - 10 : ap.y + 4) : ap.y - 3);
    apX = Math.max(RADAR_X, Math.min(RADAR_X + RADAR_N - 4 * ap.code.length - 2, apX));
    apY = Math.max(0, Math.min(73, apY));
  }
  els.push(text("b_ap", apX, apY, ap ? ap.code : "", "tiny", DIM, "top_left", B));
  els.push(text("b_count", RADAR_X + RADAR_N - 1, 74, count, "tiny", DIM, "top_right", B));
  return els;
}


// ---------------------------------------------------------------- app

interface Found {
  lat: number;
  lon: number;
  city: string;
}

function validCoords(lat: number, lon: number): boolean {
  return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}

/** Your approximate location from your internet connection, from free services that need no account, all over HTTPS. */
async function locateByIp(): Promise<Found | null> {
  const sources: Array<{ url: string; read: (d: Record<string, unknown>) => Found | null }> = [
    {
      url: "https://ipwho.is/?fields=success,latitude,longitude,city",
      read: (d) => (d.success === true ? { lat: Number(d.latitude), lon: Number(d.longitude), city: ascii(String(d.city ?? "")) } : null),
    },
    {
      url: "https://ipapi.co/json/",
      read: (d) => (d.latitude !== undefined && !d.error ? { lat: Number(d.latitude), lon: Number(d.longitude), city: ascii(String(d.city ?? "")) } : null),
    },
  ];
  for (let i = 0; i < sources.length; i++) {
    try {
      const res = await fetch(sources[i].url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const found = sources[i].read((await res.json()) as Record<string, unknown>);
      if (found && validCoords(found.lat, found.lon)) return found;
      throw new Error("no location in the answer");
    } catch (err) {
      console.error(`${TAG}: locate ${sources[i].url.split("/")[2]}: ${String((err as { message?: unknown })?.message ?? err)}`);
    }
  }
  return null;
}

const LOC_KEY = "auto_location";

/** The last location found automatically, so a day when both services are down still works. */
function cachedLocation(): Found | null {
  try {
    const raw = localStorage.getItem(LOC_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Found;
    return validCoords(Number(d.lat), Number(d.lon)) ? d : null;
  } catch {
    return null;
  }
}

function rememberLocation(f: Found): void {
  const old = cachedLocation();
  // Every write rewrites flash: only when the place really changed.
  if (old && Math.abs(old.lat - f.lat) < 0.01 && Math.abs(old.lon - f.lon) < 0.01) return;
  try {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: f.lat, lon: f.lon, city: f.city }));
  } catch {
    // Not remembering it only costs a lookup next time.
  }
}

const GEO_KEY = "address_location_v2";

/**
 * Finds an address or postal code: Photon (OpenStreetMap) first, biased toward `near` so a bare postal code picks the
 * local match; Nominatim second. The answer is remembered per address, so it is looked up only once.
 */
async function geocode(address: string, near: Found | null): Promise<Found | null> {
  try {
    const raw = localStorage.getItem(GEO_KEY);
    if (raw) {
      const c = JSON.parse(raw) as Found & { q: string };
      if (c.q === address && validCoords(Number(c.lat), Number(c.lon))) return c;
    }
  } catch {
    // Look it up again.
  }

  // A US ZIP code alone (90210, 02108-1234) is looked up as one, since other countries use five-digit postcodes too
  // and a plain search can land in Spain or Finland. Canadian postal codes (K1A 0B1) are unique: the search finds them.
  const zip = /^\s*(\d{5})(?:-\d{4})?\s*$/.exec(address);
  let found: Found | null = null;
  if (zip) {
    try {
      // Zippopotam.us: the centre of every US ZIP code, free and without a key.
      const res = await fetch(`https://api.zippopotam.us/us/${zip[1]}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()) as { places?: Array<{ latitude?: string; longitude?: string; "place name"?: string }> };
      const f = d.places && d.places[0];
      if (f && validCoords(Number(f.latitude), Number(f.longitude))) {
        found = { lat: Number(f.latitude), lon: Number(f.longitude), city: ascii(f["place name"] || zip[1]) };
      }
    } catch (err) {
      console.error(`${TAG}: ZIP code lookup: ${String((err as { message?: unknown })?.message ?? err)}`);
    }
  }

  const q = encodeURIComponent(zip ? `${zip[1]}, USA` : address);
  const bias = near ? `&lat=${near.lat.toFixed(2)}&lon=${near.lon.toFixed(2)}` : "";
  if (!found) try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${q}&limit=1${bias}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: number[] };
        properties?: { name?: string; city?: string; street?: string; district?: string; locality?: string };
      }>;
    };
    const f = d.features && d.features[0];
    const c = f && f.geometry && f.geometry.coordinates;
    if (c && validCoords(Number(c[1]), Number(c[0]))) {
      const pr = f.properties ?? {};
      // The neighbourhood when there is one (Centretown), else the city: what is shown to say where it looked.
      found = { lat: Number(c[1]), lon: Number(c[0]), city: ascii(pr.district || pr.locality || pr.city || pr.name || pr.street || address) };
    }
  } catch (err) {
    console.error(`${TAG}: address lookup (photon): ${String((err as { message?: unknown })?.message ?? err)}`);
  }
  if (!found) {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`, {
        headers: { "User-Agent": "FlyBar BUSY Bar app" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()) as Array<{ lat?: string; lon?: string; name?: string; display_name?: string }>;
      const f = d[0];
      if (f && validCoords(Number(f.lat), Number(f.lon))) {
        // "K1A 0B1, Centretown, Ottawa, ..." -> "Centretown".
        const parts = String(f.display_name ?? "").split(",").map((x) => x.trim());
        found = { lat: Number(f.lat), lon: Number(f.lon), city: ascii(parts[1] || f.name || address) };
      }
    } catch (err) {
      console.error(`${TAG}: address lookup (nominatim): ${String((err as { message?: unknown })?.message ?? err)}`);
    }
  }
  if (found) {
    try {
      localStorage.setItem(GEO_KEY, JSON.stringify({ q: address, lat: found.lat, lon: found.lon, city: found.city }));
    } catch {
      // Only costs a lookup next time.
    }
  }
  return found;
}

async function readConfig(): Promise<Config> {
  const values = (await loadValues()) ?? {};
  const loc = (values.location ?? {}) as Record<string, unknown>;
  const lat = Number(loc.lat ?? loc.latitude);
  const lon = Number(loc.lon ?? loc.longitude);
  const cfg = defaultConfig();
  applyPrefs(cfg, values);

  // 1. An address or postal code typed in settings wins.
  const address = ascii(String(values.address ?? ""));
  if (address) {
    const near = cachedLocation() ?? (await locateByIp());
    const found = await geocode(address, near);
    if (found) {
      cfg.lat = found.lat;
      cfg.lon = found.lon;
      cfg.place = `${found.city || address} (address)`;
      cfg.located = true;
      return cfg;
    }
    console.error(`${TAG}: could not find the address "${address}": using the location setting instead`);
  }

  // 2. A place picked on the map in settings (or filled in by the bar in auto mode).
  if (validCoords(lat, lon)) {
    cfg.lat = lat;
    cfg.lon = lon;
    cfg.place = ascii(String(loc.name ?? "")) || `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
    cfg.located = true;
    return cfg;
  }

  // 3. Otherwise find it automatically.
  const found = (await locateByIp()) ?? cachedLocation();
  if (found) {
    rememberLocation(found);
    cfg.lat = found.lat;
    cfg.lon = found.lon;
    cfg.place = `${found.city || "your area"} (auto)`;
    cfg.located = true;
  }
  return cfg;
}

/** The weather outside from Open-Meteo (free, no key), for the sky: asked for your area rounded to about 1 km. */
async function fetchWeather(cfg: Config): Promise<Weather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${cfg.lat.toFixed(2)}&longitude=${cfg.lon.toFixed(2)}` +
    `&current=weather_code,cloud_cover,wind_speed_10m,temperature_2m`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = (await res.json()) as { current?: Record<string, unknown> };
  const c = d.current;
  if (!c || typeof c.weather_code !== "number") throw new Error("no weather in the answer");
  const n = (x: unknown, f: number): number => (typeof x === "number" && isFinite(x) ? x : f);
  return weatherOf(c.weather_code, n(c.cloud_cover, 0), n(c.wind_speed_10m, 8), typeof c.temperature_2m === "number" ? c.temperature_2m : null);
}

function main(): void {
  const report = (where: string) => (err: unknown) =>
    console.error(`${TAG}: ${where}: ${String((err as { message?: unknown })?.message ?? err)}`);

  const view: View = {
    cfg: defaultConfig(),
    planes: [],
    index: 0,
    page: 0,
    status: "loading",
    error: "",
    last: null,
    today: 0,
    day: newDay(),
    blips: [],
    trails: {},
    polls: 0,
    started: Date.now(),
    weather: null,
    polledAt: 0,
  };
  view.cfg.located = true;
  view.cfg.blink = false;

  // Today's highlights from an earlier launch today.
  try {
    const raw = localStorage.getItem(DAY_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Day;
      if (d && d.date === view.day.date && typeof d.count === "number") {
        view.day = { date: d.date, count: d.count, airlines: d.airlines || {}, far: d.far || null, big: d.big || null };
        view.today = d.count;
      }
    }
  } catch {
    // Start the day afresh.
  }
  let daySaved = Date.now();
  let dayChanged = false;
  const saveDay = (force: boolean): void => {
    if (!dayChanged || (!force && Date.now() - daySaved < DAY_SAVE_MS)) return;
    try {
      localStorage.setItem(DAY_KEY, JSON.stringify(view.day));
      daySaved = Date.now();
      dayChanged = false;
    } catch (err) {
      report("save day")(err);
    }
  };
  /** The farthest trip of the day, once routes are known. */
  const noteRoutes = (): void => {
    const here: [number, number] = [view.cfg.lat, view.cfg.lon];
    for (let i = 0; i < view.planes.length; i++) {
      const pl = view.planes[i];
      if (pl.etaAt !== null) continue;
      const r = routeFor(pl, view.cfg);
      if (!r) continue;
      const dFrom = r.fromPos ? km(r.fromPos, here) : 0;
      const dTo = r.toPos ? km(here, r.toPos) : 0;
      const far = Math.max(dFrom, dTo);
      const city = dFrom >= dTo ? r.fromCity || r.from : r.toCity || r.to;
      if (far > 0 && (!view.day.far || far > view.day.far.km)) {
        view.day.far = { city: cut(city, 14), flight: flightName(pl, r), km: Math.round(far) };
        dayChanged = true;
      }
    }
  };

  let stopped = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let pollDelay = POLL_MS;
  let polling = false;
  let manualUntil = 0;
  let firstPoll = true;
  /** The planes seen today (by their ICAO address), bounded; cleared at midnight. */
  let seenDay = new Date().toDateString();
  let seen: string[] = [];
  /** A color the next frame blinks the status light in, once. */
  let blinkColor: string | null = null;
  let lookingUp = false;
  /** Planes already chimed for, so each one chimes once. */
  const chimed: string[] = [];

  // Only changed elements are sent; one draw at a time, a newer frame waits for the one in flight.
  const sent: Record<string, string> = {};
  let drawing = false;
  let dirty = false;

  const draw = (): void => {
    if (stopped) return;
    if (drawing) {
      dirty = true;
      return;
    }
    const front = frontFrame(view);
    if (isQuiet(view.cfg)) dimFront(front);
    const all = front.concat(backFrame(view));
    const changed: El[] = [];
    for (let i = 0; i < all.length; i++) {
      // The radar's picture is big: compare it by what it was drawn from, not by a copy of it.
      const id = all[i].id;
      const key =
        id === "b_radar" ? radarCache.key : id === "sky" ? `${skyCache.key}|${String(all[i].opacity)}` : JSON.stringify(all[i]);
      if (sent[all[i].id] !== key) {
        changed.push(all[i]);
        sent[all[i].id] = key;
      }
    }
    const blink = isQuiet(view.cfg) ? null : blinkColor;
    blinkColor = null;
    if (!changed.length && !blink) return;
    if (!changed.length) changed.push(all[0]);
    drawing = true;
    const request: Record<string, unknown> = { application_name: APP, priority: 50, elements: changed };
    if (blink) request.led_notification_color = blink;
    // No timeout from busy-lib: its timer cannot cancel a request on the BUSY Bar (no DOMException there), and when
    // a slow draw outlives it, it only throws "Expected a function". One draw is in flight at a time anyway.
    device
      .DisplayDraw(request as never, NO_TIMEOUT)
      .catch((err: unknown) => {
        // Forget what failed so the next frame sends it again.
        for (let i = 0; i < changed.length; i++) delete sent[changed[i].id];
        report("draw")(err);
      })
      .then(() => {
        drawing = false;
        if (dirty) {
          dirty = false;
          draw();
        }
      });
  };

  const selected = (): Plane | undefined => view.planes[view.index];

  /** Looks up routes for the planes on screen, one request at a time, nearest first. */
  const lookupRoutes = async (): Promise<void> => {
    if (lookingUp) return;
    lookingUp = true;
    try {
      for (let i = 0; i < view.planes.length && !stopped; i++) {
        const call = view.planes[i].call;
        if (!isAirlineCall(call)) continue;
        try {
          if (!(call in routes)) {
            cacheRoute(call, await fetchRoute(call));
            noteRoutes();
            draw();
          }
          // Charter and smaller airlines: their name, when neither the short list nor the route has it.
          const icao = call.slice(0, 3);
          const r = routes[call];
          if (!(r && r.airline) && shortAirline(brandOf(icao), null) === null && !(icao in airlineNames)) {
            cacheAirline(icao, await fetchAirlineName(icao));
            draw();
          }
        } catch (err) {
          report(`lookup ${call}`)(err);
          break; // try the rest on the next poll
        }
      }
    } finally {
      lookingUp = false;
    }
  };

  const schedulePoll = (ms: number): void => {
    if (stopped) return;
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, ms);
  };

  const poll = (): void => {
    pollTimer = null;
    if (stopped || polling || !view.cfg.located) return;
    polling = true;
    fetchPlanes(view.cfg)
      .then((got) => {
        const planes = got.planes;
        const shown = selected();
        // The radar: every plane in range, and the last few places each was.
        const trails: Record<string, Array<[number, number]>> = {};
        for (let i = 0; i < got.blips.length; i++) {
          const b = got.blips[i];
          const t = view.trails[b.hex] || [];
          t.push([b.x, b.y]);
          if (t.length > 6) t.shift();
          trails[b.hex] = t;
        }
        view.blips = got.blips;
        view.trails = trails;
        view.polls += 1;
        view.polledAt = Date.now();
        const before = view.planes;
        view.planes = planes;

        const today = new Date().toDateString();
        if (today !== seenDay) {
          seenDay = today;
          seen = [];
          view.day = newDay();
          dayChanged = true;
        }
        // Count each plane once, when it is over you; and today's highlights.
        for (let i = 0; i < planes.length; i++) {
          const pl = planes[i];
          if (pl.etaAt !== null || seen.indexOf(pl.hex) >= 0) continue;
          seen.push(pl.hex);
          if (seen.length > 1000) seen.shift();
          view.day.count += 1;
          const pre = prefix(pl);
          if (pre) view.day.airlines[pre] = (view.day.airlines[pre] ?? 0) + 1;
          const rank = sizeRank(pl.type);
          if (rank > 1 && (!view.day.big || rank > view.day.big.rank)) view.day.big = { name: modelName(pl, 16), rank };
          dayChanged = true;
        }
        view.today = view.day.count;
        noteRoutes();

        // Blink for planes new to the list: the first one, in its airline's color (or its alert's).
        let fresh: Plane | null = null;
        for (let i = 0; i < planes.length && !fresh; i++) {
          let known = false;
          for (let j = 0; j < before.length; j++) if (before[j].hex === planes[i].hex) known = true;
          if (!known) fresh = planes[i];
        }
        // A chime, once a plane, for anything worth looking up for (when it is switched on, never at night).
        if (mayChime(view.cfg)) {
          for (let i = 0; i < planes.length; i++) {
            if (!alertOf(planes[i], view.cfg) || chimed.indexOf(planes[i].hex) >= 0) continue;
            chimed.push(planes[i].hex);
            if (chimed.length > 50) chimed.shift();
            device.AudioPlay({ application_name: APP, path: `sounds/chime_${view.cfg.chimeVolume}.snd` } as never, NO_TIMEOUT).catch(report("chime"));
            break;
          }
        }
        if (firstPoll) firstPoll = false;
        else if (fresh) {
          const alert = alertOf(fresh, view.cfg);
          if (alert || view.cfg.blink) {
            const pre = prefix(fresh);
            blinkColor = alert ? alert.color : (pre ? airlineColor(pre) : "#FFFFFF") + "FF";
          }
        }

        // Stay on the plane shown while it is still over you (or still coming, while nothing is over you);
        // otherwise the nearest plane overhead, else the one coming soonest.
        let idx = -1;
        for (let i = 0; i < planes.length; i++) if (shown && planes[i].hex === shown.hex) idx = i;
        const overheadNow = planes.length > 0 && planes[0].etaAt === null;
        const manual = Date.now() < manualUntil;
        if (idx >= 0 && planes[idx].etaAt !== null && overheadNow && !manual) idx = -1;
        if (idx < 0) {
          idx = 0;
          view.page = 0;
        } else if (shown && shown.etaAt !== null && planes[idx].etaAt === null) {
          view.page = 0; // it just came over you: start again from its first page
        }
        view.index = idx;
        view.status = "ok";
        pollDelay = POLL_MS;
        saveDay(false);
        if (planes.length) {
          if (planes[0].etaAt === null) view.last = { plane: planes[0], at: Date.now() };
          const name = (p: Plane): string => p.call || p.reg || p.hex;
          const over = planes.filter((p) => p.etaAt === null).map(name);
          const soon = planes.filter((p) => p.etaAt !== null).map((p) => `${name(p)} in ${secondsLeft(p)}s`);
          console.log(`${TAG}: overhead: ${over.join(", ") || "none"}${soon.length ? `; coming: ${soon.join(", ")}` : ""}`);
        }
        draw();
        void lookupRoutes().catch(report("routes"));
      })
      .catch((err: unknown) => {
        view.status = "error";
        view.error = String((err as { message?: unknown })?.message ?? err);
        report("planes")(err);
        pollDelay = Math.min(POLL_MAX_MS, pollDelay * 2);
        draw();
      })
      .then(() => {
        polling = false;
        schedulePoll(pollDelay);
      });
  };

  // Pages the second line. The plane itself changes only when it has passed (or with the wheel).
  const pageTimer = setInterval(() => {
    view.page += 1;
    draw();
  }, PAGE_MS);

  // The sky moves on its own: a frame is sent only when its picture changes.
  const skyTimer = setInterval(() => {
    if (view.cfg.sky !== "off") draw();
  }, 500);

  // The weather for the sky, every quarter of an hour (sooner again after a failure or a move).
  let weatherTimer: ReturnType<typeof setTimeout> | null = null;
  let weatherFor = "";
  const checkWeather = (): void => {
    weatherTimer = null;
    if (stopped) return;
    if (view.cfg.sky !== "weather" || !view.cfg.located) {
      weatherTimer = setTimeout(checkWeather, 60_000);
      return;
    }
    weatherFor = `${view.cfg.lat.toFixed(2)},${view.cfg.lon.toFixed(2)}`;
    fetchWeather(view.cfg)
      .then((w) => {
        view.weather = w;
        console.log(`${TAG}: weather: ${weatherWord(w)}, ${w.cover}% cloud`);
        draw();
        return 15 * 60_000;
      })
      .catch((err: unknown) => {
        report("weather")(err);
        return 5 * 60_000;
      })
      .then((ms) => {
        if (!stopped) weatherTimer = setTimeout(checkWeather, ms);
      });
  };
  const weatherNow = (): void => {
    if (weatherTimer === null) return; // a lookup is under way
    clearTimeout(weatherTimer);
    checkWeather();
  };

  // Settings changed on the bar or its web page apply within a few seconds, without restarting the app.
  let settingsKey = "";
  let checkingSettings = false;
  const checkSettings = async (): Promise<void> => {
    if (stopped || checkingSettings) return;
    checkingSettings = true;
    try {
      const values = await loadValues();
      if (!values) return;
      const key = JSON.stringify(values);
      if (settingsKey === "" || key === settingsKey) {
        settingsKey = key;
        return;
      }
      const before = settingsKey;
      settingsKey = key;
      // Only the location fields need a lookup; the rest (logo, units, blink...) apply on the spot.
      const where = (v: Record<string, unknown>): string => JSON.stringify([v.location, v.address]);
      const old = JSON.parse(before) as Record<string, unknown>;
      let cfg: Config;
      if (where(old) === where(values)) {
        const o = view.cfg;
        cfg = defaultConfig();
        cfg.lat = o.lat;
        cfg.lon = o.lon;
        cfg.place = o.place;
        cfg.located = o.located;
        applyPrefs(cfg, values);
      } else cfg = await readConfig();
      const moved =
        cfg.lat !== view.cfg.lat ||
        cfg.lon !== view.cfg.lon ||
        cfg.radius !== view.cfg.radius ||
        cfg.maxAlt !== view.cfg.maxAlt ||
        cfg.headsUp !== view.cfg.headsUp ||
        cfg.show !== view.cfg.show;
      if (cfg.lat !== view.cfg.lat || cfg.lon !== view.cfg.lon) view.started = Date.now();
      const skyWas = view.cfg.sky;
      view.cfg = cfg;
      if ((cfg.sky === "weather" && skyWas !== "weather") || `${cfg.lat.toFixed(2)},${cfg.lon.toFixed(2)}` !== weatherFor) {
        view.weather = null;
        weatherNow();
      }
      console.log(`${TAG}: settings changed: watching ${cfg.place} within ${cfg.radius} nm, logo ${cfg.logo ? "on" : "off"}`);
      if (!cfg.located) {
        view.status = "error";
        view.error = "SET LOCATION";
      } else if (view.status === "error" && view.error === "SET LOCATION") {
        view.status = "loading";
        view.error = "";
      }
      draw();
      if (moved && cfg.located) {
        pollDelay = POLL_MS;
        if (!polling) schedulePoll(0);
      }
    } finally {
      checkingSettings = false;
    }
  };
  const settingsTimer = setInterval(() => {
    void checkSettings().catch(report("settings"));
  }, SETTINGS_MS);

  const quit = (): void => {
    stopped = true;
    saveDay(true);
    clearInterval(settingsTimer);
    clearInterval(pageTimer);
    clearInterval(skyTimer);
    if (weatherTimer !== null) clearTimeout(weatherTimer);
    if (pollTimer !== null) clearTimeout(pollTimer);
    // Not detached inside the handler itself: with nothing else left that stops the app mid-callback.
    setTimeout(unbind, 0);
  };

  const unbind = listen("input", (event) => {
    if (stopped) return;
    if (event.key === "encoder") {
      if (view.planes.length > 1) {
        view.index = (view.index + event.delta + view.planes.length) % view.planes.length;
        view.page = 0;
        manualUntil = Date.now() + MANUAL_HOLD_MS;
        draw();
      }
      return;
    }
    if (event.action !== "short") return;
    if (event.key === "back") quit();
    else if (event.key === "ok") {
      view.page += 1;
      draw();
    } else if (event.key === "start") {
      pollDelay = POLL_MS;
      if (!polling) schedulePoll(0);
    }
  });

  draw();
  readConfig()
    .catch((err: unknown) => {
      report("settings")(err);
      return view.cfg;
    })
    .then((cfg) => {
      view.cfg = cfg;
      if (!cfg.located) {
        view.status = "error";
        view.error = "SET LOCATION";
        console.error(`${TAG}: no location: set one in the app's settings`);
        draw();
        return;
      }
      console.log(`${TAG}: watching ${cfg.place} within ${cfg.radius} nm`);
      draw();
      schedulePoll(0);
      checkWeather();
    })
    .then(() => checkSettings())
    .catch(report("start"));
}

main();
