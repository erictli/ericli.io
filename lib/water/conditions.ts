
/** Where the scene is. The weather lookup and the sun and moon use these. */
export const PIER = {
  name: "Brooklyn Bridge Park",
  latitude: 40.70152,
  longitude: -73.99812,
  timeZone: "America/New_York",
  /** Compass heading the camera faces: out across the harbor toward the Statue of Liberty and Jersey City. */
  heading: 258,
  /** Eye height above the water, meters. */
  eyeHeight: 3.35,
};

export type PrecipitationType = "rain" | "snow";

/**
 * Weather at the pier, in the units weather APIs report (Open-Meteo's
 * `current` block maps onto this one to one; see lib/water/open-meteo.ts).
 */
export interface WaterConditions {
  /** The instant to light the scene for. The sun and moon are placed for it. */
  time: Date;
  /** Sustained wind 10 m above the water, m/s. */
  windSpeed: number;
  /** Direction the wind blows from, degrees clockwise from north. */
  windDirection: number;
  /** Peak gust, m/s. */
  windGusts: number;
  /** Percent of the sky covered, 0–100. */
  cloudCover: number;
  /** mm/h */
  precipitation: number;
  precipitationType: PrecipitationType;
  /** Meters. */
  visibility: number;
  /** Instantaneous direct normal irradiance at the surface, W/m². */
  directNormal?: number;
  /** The Battery, meters above mean sea level. */
  waterLevel?: number;
  /** Predicted tidal current at Brooklyn Bridge in m/s. */
  current?: { east: number; north: number };
  /** A thunderstorm is in progress (WMO weather codes 95–99). */
  thunderstorm: boolean;
}

// ---- Harbor geography --------------------------------------------------------

/**
 * Effective fetch in meters every 10° clockwise from north. Cast rays from
 * 20 m out along the view to the NYC shoreline (NYC Borough Boundaries,
 * water excluded), capped at 4.4 km toward NJ. Average over ±15° with
 * triangular weights so a narrow opening between piers isn't open sea.
 * https://a841-dotweb01.nyc.gov/arcgis/rest/services/GAZETTEER/Borough_Boundaries/MapServer/0
 */
const FETCH_M = [
  765, 832, 913, 978, 653, 163, 35, 23, 21,
  25, 37, 85, 142, 158, 169, 195, 207, 191,
  173, 162, 157, 747, 1826, 1900, 2650, 3821, 2928,
  1243, 751, 690, 650, 573, 520, 511, 601, 698,
];

export function fetchForWind(fromDegrees: number): number {
  const sector = (((fromDegrees % 360) + 360) % 360) / 10;
  const i = Math.floor(sector);
  const a = FETCH_M[i], b = FETCH_M[(i + 1) % FETCH_M.length];
  return a * Math.pow(b / a, sector - i);
}

// ---- Units and labels --------------------------------------------------------

export const MS_TO_MPH = 2.236936;

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

export function compassPoint(degrees: number): string {
  const i = Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16;
  return COMPASS[i];
}

export function describeSky(c: Pick<WaterConditions, "cloudCover" | "precipitation" | "precipitationType" | "thunderstorm" | "visibility">): string {
  if (c.thunderstorm) return "Thunderstorm";
  if (c.precipitation > 0.05) {
    const kind = c.precipitationType === "snow" ? "snow" : "rain";
    if (c.precipitation < 1) return `Light ${kind}`;
    if (c.precipitation < 5) return kind === "snow" ? "Snow" : "Rain";
    return `Heavy ${kind}`;
  }
  if (c.visibility < 1000) return "Fog";
  if (c.visibility < 4000) return "Mist";
  if (c.cloudCover < 12) return "Clear";
  if (c.cloudCover < 40) return "Mostly clear";
  if (c.cloudCover < 70) return "Partly cloudy";
  if (c.cloudCover < 90) return "Mostly cloudy";
  return "Overcast";
}

// ---- Time at the pier --------------------------------------------------------

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: PIER.timeZone,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function pierParts(date: Date) {
  const parts = partsFormatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Minutes since local midnight at the pier. */
export function pierMinutes(date: Date): number {
  const p = pierParts(date);
  return p.hour * 60 + p.minute + p.second / 60;
}

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: PIER.timeZone,
  hour: "numeric",
  minute: "2-digit",
});

export function formatPierTime(date: Date): string {
  return timeFormatter.format(date);
}

// ---- Without a reading ---------------------------------------------------------

/**
 * An ordinary day at the pier for the hour, for when there's no reading at
 * all: still in the early morning, a sea breeze filling in over the
 * afternoon and easing after dark, a few clouds, dry. The caption never
 * states it; it only keeps the water plausible.
 */
export function defaultConditions(time: Date): WaterConditions {
  const hour = pierMinutes(time) / 60;
  const windSpeed = hour < 6 ? 2 : hour < 10 ? 1.6 : hour < 13 ? 3 : hour < 18 ? 4 : hour < 21 ? 3 : 2.2;
  return {
    time,
    windSpeed,
    windDirection: 225,
    windGusts: windSpeed * 1.4,
    cloudCover: 30,
    precipitation: 0,
    precipitationType: "rain",
    visibility: 16000,
    thunderstorm: false,
  };
}
