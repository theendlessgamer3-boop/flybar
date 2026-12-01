/**
 * Airline badges for the front display: 16x16 PNGs in images/, in each airline's livery colors, drawn by
 * tools/draw-logos.mjs (run `node tools/draw-logos.mjs` after changing one there); the app writes the airline's code
 * on top. They show colors only, no airline's logo. Airlines without one get a plain badge in a color of their own.
 */
import { BADGES } from "./logo-list";

/**
 * Regional airlines that fly under a bigger airline's name and colors: an Envoy flight (ENY) is American Eagle.
 * SkyWest and Republic fly for several airlines at once, so they keep their own badge.
 */
const BRANDS: Record<string, string> = {
  ENY: "AAL", // Envoy: American Eagle
  PDT: "AAL", // Piedmont: American Eagle
  JIA: "AAL", // PSA: American Eagle
  AWI: "AAL", // Air Wisconsin: American Eagle
  EDV: "DAL", // Endeavor: Delta Connection
  ASH: "UAL", // Mesa: United Express
  GJS: "UAL", // GoJet: United Express
  UCA: "UAL", // CommuteAir: United Express
  JZA: "ACA", // Jazz: Air Canada Express
  ROU: "ACA", // Air Canada Rouge
  WEN: "WJA", // WestJet Encore
  QXE: "ASA", // Horizon: Alaska
  BCS: "DHL", // European Air Transport: DHL
  DHK: "DHL", // DHL Air UK
  DAE: "DHL", // DHL Aero Expreso
  DHX: "DHL", // DHL International
  BOX: "DHL", // AeroLogic: DHL
};

/** The airline whose name and colors a flight carries. */
export function brandOf(icao: string | null): string | null {
  return icao ? BRANDS[icao] ?? icao : null;
}

/** IATA codes of the airlines regional flights fly for, for flight numbers like "AA3606". */
export const BRAND_IATA: Record<string, string> = { AAL: "AA", DAL: "DL", UAL: "UA", ACA: "AC", WJA: "WS" };

/** The airline's badge, a 16x16 PNG drawn by tools/draw-logos.mjs, or null when there is none. */
export function logoPath(icao: string | null): string | null {
  if (!icao || !/^[A-Z0-9]{3}$/.test(icao) || !BADGES[icao]) return null;
  return `images/logo_${icao}.png`;
}

/** The letters written on an airline's badge, its initials as people know it (AC, SW, WJ, UPS) and its color, or null without a badge. */
export function badgeText(icao: string | null): { code: string; color: string } | null {
  const b = icao ? BADGES[icao] : undefined;
  return b ? { code: b[0], color: b[1] } : null;
}
