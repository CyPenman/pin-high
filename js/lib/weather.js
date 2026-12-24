// Live conditions from Open-Meteo (free, no key, CC-BY-4.0), cached for offline use.
import * as store from './store.js';

const API = 'https://api.open-meteo.com/v1/forecast';
const VARS = 'temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,precipitation';

export function weatherUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: VARS,
    hourly: `${VARS},precipitation_probability`,
    wind_speed_unit: 'ms',
    timezone: 'auto',
    forecast_days: '3',
  });
  return `${API}?${p}`;
}

/** Parse an Open-Meteo forecast response into the app's shape. */
export function parseWeather(j, now = Date.now()) {
  if (!j || !j.current || !j.hourly) throw new Error('Unexpected weather response');
  const off = (j.utc_offset_seconds || 0) * 1000;
  // Open-Meteo local times are "YYYY-MM-DDTHH:MM" in the location's zone
  const toMs = (t) => Date.parse(`${t}:00Z`) - off;
  const c = j.current;
  const H = j.hourly;
  const hourly = H.time.map((t, i) => ({
    t: toMs(t),
    tempC: H.temperature_2m[i],
    rhPct: H.relative_humidity_2m[i],
    pressureHpa: H.surface_pressure[i],
    windMs: H.wind_speed_10m[i],
    windFromDeg: H.wind_direction_10m[i],
    gustMs: H.wind_gusts_10m[i],
    code: H.weather_code[i],
    precip: H.precipitation?.[i] ?? 0,
    pop: H.precipitation_probability?.[i] ?? null,
  }));
  return {
    fetchedAt: now,
    lat: j.latitude,
    lon: j.longitude,
    elevation: j.elevation,
    timezone: j.timezone,
    current: {
      t: toMs(c.time),
      tempC: c.temperature_2m,
      rhPct: c.relative_humidity_2m,
      pressureHpa: c.surface_pressure,
      windMs: c.wind_speed_10m,
      windFromDeg: c.wind_direction_10m,
      gustMs: c.wind_gusts_10m,
      code: c.weather_code,
      precip: c.precipitation ?? 0,
    },
    hourly,
  };
}

/** Distance in km between two points (for deciding if cached weather is still local). */
function km(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/**
 * Conditions for "now" from a cached forecast: the current reading if fresh, else the hour
 * nearest to now (a forecast stays usable for its three days, offline).
 */
export function conditionsNow(w, now = Date.now()) {
  if (!w) return null;
  if (now - w.fetchedAt < 30 * 60000) return { ...w.current, source: 'live', at: w.fetchedAt };
  let best = null;
  for (const h of w.hourly) if (!best || Math.abs(h.t - now) < Math.abs(best.t - now)) best = h;
  if (!best || Math.abs(best.t - now) > 90 * 60000) return null;
  return { ...best, source: 'forecast', at: w.fetchedAt };
}

let inflight = null;
/** Fetch (or reuse cached) weather for a location. Resolves to the stored record. */
export async function getWeather(lat, lon, { force = false, fetchImpl = globalThis.fetch } = {}) {
  const cached = store.get('weather', null);
  const fresh = cached && Date.now() - cached.fetchedAt < 15 * 60000 && km(cached, { lat, lon }) < 8;
  if (fresh && !force) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetchImpl(weatherUrl(lat, lon));
      if (!res.ok) throw new Error(`Weather service said ${res.status}`);
      const w = parseWeather(await res.json());
      store.set('weather', w);
      return w;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function cachedWeather() {
  return store.get('weather', null);
}

const CODES = [
  [0, 'Clear'],
  [1, 'Mostly clear'],
  [2, 'Partly cloudy'],
  [3, 'Overcast'],
  [45, 'Fog'],
  [48, 'Freezing fog'],
  [51, 'Light drizzle'],
  [53, 'Drizzle'],
  [55, 'Heavy drizzle'],
  [56, 'Freezing drizzle'],
  [57, 'Freezing drizzle'],
  [61, 'Light rain'],
  [63, 'Rain'],
  [65, 'Heavy rain'],
  [66, 'Freezing rain'],
  [67, 'Freezing rain'],
  [71, 'Light snow'],
  [73, 'Snow'],
  [75, 'Heavy snow'],
  [77, 'Snow grains'],
  [80, 'Showers'],
  [81, 'Heavy showers'],
  [82, 'Violent showers'],
  [85, 'Snow showers'],
  [86, 'Heavy snow showers'],
  [95, 'Thunderstorm'],
  [96, 'Thunder and hail'],
  [99, 'Thunder and hail'],
];
const CODE_MAP = new Map(CODES);
export function describeCode(code) {
  return CODE_MAP.get(code) || '';
}

/** Elevations (m) for a list of points from Open-Meteo's 90 m terrain model. */
export async function elevations(points, fetchImpl = globalThis.fetch) {
  if (!points.length) return [];
  const lat = points.map((p) => p.lat.toFixed(5)).join(',');
  const lon = points.map((p) => p.lon.toFixed(5)).join(',');
  const res = await fetchImpl(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`);
  if (!res.ok) throw new Error(`Elevation service said ${res.status}`);
  const j = await res.json();
  if (!Array.isArray(j.elevation)) throw new Error('Unexpected elevation response');
  return j.elevation;
}

/** Place search (towns, villages) for finding courses away from home. */
export async function geocode(name, fetchImpl = globalThis.fetch) {
  const p = new URLSearchParams({ name, count: '8', language: 'en', format: 'json' });
  const res = await fetchImpl(`https://geocoding-api.open-meteo.com/v1/search?${p}`);
  if (!res.ok) throw new Error(`Place search said ${res.status}`);
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: r.name,
    detail: [r.admin2, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

/**
 * The best spells to play in the next two days: daylight hours scored on wind, gusts, rain and
 * cold, then the best three-hour window. Returns {hours, best:{start, end, ...}|null}.
 */
export function playWindows(w, now = Date.now(), { firstHour = 7, lastHour = 19 } = {}) {
  if (!w || !w.hourly) return { hours: [], best: null };
  const hours = w.hourly
    .filter((x) => x.t >= now - 3600e3 && x.t <= now + 48 * 3600e3)
    .filter((x) => {
      const hr = new Date(x.t).getHours();
      return hr >= firstHour && hr <= lastHour;
    })
    .map((x) => ({ ...x, score: 100 - x.windMs * 4 - Math.max(0, x.gustMs - x.windMs) * 1.2 - (x.pop ?? 0) * 0.35 - x.precip * 25 - Math.max(0, 10 - x.tempC) * 1.5 }));
  let best = null;
  for (let i = 0; i + 2 < hours.length; i++) {
    const a = hours[i];
    const c = hours[i + 2];
    if (c.t - a.t !== 2 * 3600e3) continue; // must be consecutive
    const score = (a.score + hours[i + 1].score + c.score) / 3;
    if (!best || score > best.score) best = { start: a.t, end: c.t + 3600e3, score, windMs: Math.max(a.windMs, hours[i + 1].windMs, c.windMs), pop: Math.max(a.pop ?? 0, hours[i + 1].pop ?? 0, c.pop ?? 0), tempC: (a.tempC + c.tempC) / 2 };
  }
  return { hours, best };
}
