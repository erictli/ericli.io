// https://api.tidesandcurrents.noaa.gov/api/prod/
// These are two independent products. The Battery measures elevation relative
// to mean sea level. At Brooklyn Bridge we have a tidal prediction at 2.4 m
// depth, not a measurement of the velocity against the pier.
const API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";

async function data(params: Record<string, string>, ttl: number) {
  const query = new URLSearchParams({
    time_zone: "gmt",
    units: "metric",
    format: "json",
    application: "ericli.io",
    ...params,
  });
  const response = await fetch(`${API}?${query}`, {
    next: { revalidate: ttl },
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`NOAA responded ${response.status}`);
  return response.json();
}

function utc(time: string) {
  return Date.parse(time.replace(" ", "T") + "Z");
}

export function levelAt(row: { t: string; v: string } | undefined, now: number) {
  if (!row?.v?.trim() || !(Math.abs(now - utc(row.t)) < 45 * 60_000)) return undefined;
  const meters = Number(row.v);
  return Number.isFinite(meters) ? meters : undefined;
}

interface Prediction {
  Time: string;
  Direction: number;
  Speed: string;
}

export function currentAt(rows: Prediction[], now: number) {
  // Speed is in cm/s, direction is the heading the current flows TOWARD.
  // Interpolate velocities across slack water and the north crossing.
  const index = rows.findIndex((row) => utc(row.Time) >= now);
  if (index < 0) return;
  const b = rows[index];
  const a = rows[Math.max(0, index - 1)];
  const start = utc(a.Time),
    end = utc(b.Time);
  if (!Number.isFinite(start) || start > now || end - start > 15 * 60_000) return;
  const fraction = end === start ? 0 : (now - start) / (end - start);
  let east = 0,
    north = 0;
  for (const [row, weight] of [
    [a, 1 - fraction],
    [b, fraction],
  ] as const) {
    if (!row.Speed?.trim() || !(row.Direction >= 0 && row.Direction <= 360) || !Number.isFinite(row.Direction)) return;
    const speed = Number(row.Speed) / 100;
    if (!(speed >= 0 && speed < 5)) return;
    const angle = (row.Direction * Math.PI) / 180;
    east += weight * speed * Math.sin(angle);
    north += weight * speed * Math.cos(angle);
  }
  return { east, north };
}

export async function fetchTides(now: number, ttl: number) {
  const date = new Date(now).toISOString().slice(0, 10).replaceAll("-", "");
  const [waterLevel, current] = await Promise.all([
    data({ station: "8518750", product: "water_level", datum: "MSL", date: "latest" }, ttl)
      .then((result) => levelAt(result.data?.[0], now))
      .catch(() => undefined),
    data(
      {
        station: "NYH1920",
        product: "currents_predictions",
        bin: "12",
        begin_date: date,
        range: "25",
        interval: "10",
        vel_type: "speed_dir",
      },
      86400,
    )
      .then((result) => currentAt(result.current_predictions.cp, now))
      .catch(() => undefined),
  ]);
  return { waterLevel, current };
}
