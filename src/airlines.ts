/** Airline brand colors by ICAO prefix (the first three letters of a callsign), used for the front display's tile. */
const COLORS: Record<string, string> = {
  // Canada
  ACA: "#E31837", // Air Canada
  JZA: "#E31837", // Air Canada Express (Jazz)
  ROU: "#E31837", // Air Canada Rouge
  CKS: "#B0132B",
  WJA: "#00A3AD", // WestJet
  WEN: "#00A3AD", // WestJet Encore
  POE: "#1C2D5A", // Porter
  TSC: "#1B7FC4", // Air Transat
  SWG: "#F58220", // Sunwing
  FLE: "#9DC11E", // Flair
  WSW: "#E60073", // Swoop
  PVL: "#3A5BA0", // PAL
  // USA
  UAL: "#1A4BA0",
  AAL: "#9DA6AB",
  DAL: "#C8102E",
  SWA: "#304CB2",
  JBU: "#003876",
  ASA: "#01426A",
  NKS: "#FFEC00",
  FFT: "#0F6B3E",
  SKW: "#2A4D8F",
  RPA: "#2A4D8F",
  ENY: "#9DA6AB",
  EDV: "#C8102E",
  FDX: "#4D148C",
  UPS: "#7B4A12",
  GTI: "#C8102E",
  // Europe & Middle East
  BAW: "#2E5C99",
  VIR: "#E10A0A",
  AFR: "#002157",
  KLM: "#00A1DE",
  DLH: "#05164D",
  SWR: "#E2001A",
  AUA: "#E2001A",
  IBE: "#D7192D",
  TAP: "#2E8540",
  AZA: "#00594F",
  EIN: "#00876D",
  ICE: "#1A4BA0",
  THY: "#C70A0C",
  LOT: "#11397E",
  UAE: "#D71921",
  QTR: "#5C0632",
  ETD: "#BD8B13",
  ELY: "#2F5D9E",
  RJA: "#8E2433",
  SVA: "#006C35",
  // Asia & Pacific
  CPA: "#00645A",
  CCA: "#E30613",
  CES: "#1F3F8F",
  CSN: "#2B87D8",
  CAL: "#7FA7D8",
  EVA: "#00843D",
  JAL: "#CC0000",
  ANA: "#13448F",
  KAL: "#5DB3E4",
  AAR: "#B5121B",
  SIA: "#F2A900",
  AIC: "#C8102E",
  PAL: "#0033A0",
  QFA: "#E0001B",
  ANZ: "#111111",
  HVN: "#00616E",
  // Latin America
  AMX: "#0B2343",
  CMP: "#1A4BA0",
  AVA: "#E30613",
  LAN: "#1B0088",
  VOI: "#A6CE39",
  ARE: "#E30613",
  TAM: "#1B0088",
  GLO: "#FF6600",
  BWA: "#002D72",
  CAY: "#0D4C92",
  // More badges, for airlines drawn as their code
  AAY: "#F7941D", // Allegiant
  MXY: "#1F8AC9", // Breeze
  BHS: "#00A3AD", // Bahamasair
  MSR: "#00265D", // EgyptAir
  SAS: "#000F9F", // SAS
  BEL: "#C8102E", // Brussels
  EWG: "#A5027D", // Eurowings
  CFG: "#F9B200", // Condor
  ITY: "#0067B1", // ITA Airways
  CJT: "#D7192D", // Cargojet
  PCO: "#1C4E8C", // Pacific Coastal
  ASH: "#1A4BA0",
};

/** Hash a code into a pleasant fallback color, so unknown airlines still get a steady color of their own. */
function hashColor(code: string): string {
  const palette = ["#3B6FB6", "#7A4FB0", "#2F8F6B", "#B5652B", "#A23B5B", "#4E7F2E", "#2C7A8C", "#8C6D1F"];
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) & 0xffff;
  return palette[h % palette.length];
}

/** Tile color for an airline ICAO prefix: brand color, or a gray for private flights. */
export function airlineColor(icao: string | null): string {
  if (!icao) return "#4A4F57";
  return COLORS[icao] ?? hashColor(icao);
}

/** Whether text on this color should be black (bright tiles) rather than white. */
export function wantsDarkText(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 160;
}

/** Short airline names for the front display, at most 12 characters, by ICAO code. */
const SHORT_NAMES: Record<string, string> = {
  ACA: "AIR CANADA",
  WJA: "WESTJET",
  POE: "PORTER",
  FLE: "FLAIR",
  TSC: "AIR TRANSAT",
  SWG: "SUNWING",
  PVL: "PAL",
  CJT: "CARGOJET",
  PCO: "PAC COASTAL",
  UAL: "UNITED",
  AAL: "AMERICAN",
  DAL: "DELTA",
  SWA: "SOUTHWEST",
  JBU: "JETBLUE",
  ASA: "ALASKA",
  NKS: "SPIRIT",
  FFT: "FRONTIER",
  AAY: "ALLEGIANT",
  SCX: "SUN COUNTRY",
  MXY: "BREEZE",
  SKW: "SKYWEST",
  RPA: "REPUBLIC",
  FDX: "FEDEX",
  UPS: "UPS",
  GTI: "ATLAS AIR",
  DHL: "DHL",
  BAW: "BRITISH",
  VIR: "VIRGIN ATL",
  AFR: "AIR FRANCE",
  KLM: "KLM",
  DLH: "LUFTHANSA",
  SWR: "SWISS",
  AUA: "AUSTRIAN",
  EDW: "EDELWEISS",
  CFG: "CONDOR",
  IBE: "IBERIA",
  TAP: "TAP",
  ITY: "ITA",
  EIN: "AER LINGUS",
  ICE: "ICELANDAIR",
  FIN: "FINNAIR",
  SAS: "SAS",
  BEL: "BRUSSELS",
  EWG: "EUROWINGS",
  LOT: "LOT",
  THY: "TURKISH",
  UAE: "EMIRATES",
  QTR: "QATAR",
  ETD: "ETIHAD",
  ELY: "EL AL",
  RJA: "ROYAL JORDAN",
  SVA: "SAUDIA",
  MSR: "EGYPTAIR",
  ETH: "ETHIOPIAN",
  PIA: "PIA",
  AIC: "AIR INDIA",
  CPA: "CATHAY",
  CCA: "AIR CHINA",
  CES: "CHINA EAST",
  CSN: "CHINA SOUTH",
  CAL: "CHINA AIR",
  EVA: "EVA AIR",
  JAL: "JAL",
  ANA: "ANA",
  KAL: "KOREAN AIR",
  SIA: "SINGAPORE",
  QFA: "QANTAS",
  ANZ: "AIR NZ",
  HVN: "VIETNAM",
  AMX: "AEROMEXICO",
  CMP: "COPA",
  AVA: "AVIANCA",
  LAN: "LATAM",
  TAM: "LATAM",
  BWA: "CARIBBEAN",
  CAY: "CAYMAN",
  BHS: "BAHAMASAIR",
};

/** A short name for an airline: from the list, else its full name trimmed of words like "Airlines". */
export function shortAirline(icao: string | null, fullName: string | null): string | null {
  if (icao && SHORT_NAMES[icao]) return SHORT_NAMES[icao];
  if (!fullName) return null;
  let n = fullName.toUpperCase().replace(/[.,]/g, "").trim();
  const suffixes = [" INC", " LTD", " LIMITED", " CORP", " CORPORATION", " LLC", " AIRLINES", " AIR LINES", " AIRWAYS", " AVIATION", " INTERNATIONAL", " AIR SERVICES", " AIR SERVICE", " CHARTER", " AIR"];
  for (let pass = 0; pass < 3 && n.length > 12; pass++) {
    for (let i = 0; i < suffixes.length; i++) {
      if (n.length > 12 && n.slice(-suffixes[i].length) === suffixes[i]) n = n.slice(0, -suffixes[i].length).trim();
    }
  }
  return n.length > 12 ? n.slice(0, 12).trim() : n;
}
