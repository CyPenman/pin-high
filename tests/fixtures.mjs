// Synthetic responses in the exact shapes Overpass and Open-Meteo return, for tests and for
// driving the app in a browser without network access.
import { projector } from '../js/lib/geo.js';
import { DEMO_ORIGIN, demoCourseResponse } from '../js/lib/demo.js';

export const ORIGIN = DEMO_ORIGIN;
export const courseResponse = demoCourseResponse;
const pr = projector(ORIGIN);
const ll = (x, y) => {
  const p = pr.ll([x, y]);
  return { lat: +p.lat.toFixed(7), lon: +p.lon.toFixed(7) };
};

export function courseListResponse() {
  return {
    version: 0.6,
    elements: [
      { type: 'way', id: 4242, center: ll(250, 500), tags: { leisure: 'golf_course', name: 'Seaward Links', 'addr:city': 'Kingsbarns' } },
      { type: 'relation', id: 77, center: ll(4000, 2500), tags: { leisure: 'golf_course', name: 'Hilltop Golf Club', holes: '18' } },
    ],
  };
}

/** Open-Meteo forecast response (current + 3 days hourly). */
export function forecastResponse(now = Date.now()) {
  const off = 0; // UTC in winter in the UK
  const base = new Date(now);
  base.setUTCMinutes(0, 0, 0);
  const start = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
  const fmt = (ms) => new Date(ms + off * 1000).toISOString().slice(0, 16);
  const time = Array.from({ length: 72 }, (_, i) => fmt(start + i * 3600e3));
  const wave = (a, b, i) => +(a + b * Math.sin((i / 24) * 2 * Math.PI - 1.8)).toFixed(1);
  return {
    latitude: ORIGIN.lat,
    longitude: ORIGIN.lon,
    generationtime_ms: 0.1,
    utc_offset_seconds: off,
    timezone: 'Europe/London',
    timezone_abbreviation: 'GMT',
    elevation: 18,
    current_units: { time: 'iso8601', interval: 'seconds', temperature_2m: '°C', wind_speed_10m: 'm/s' },
    current: {
      time: fmt(Math.floor(now / 900e3) * 900e3),
      interval: 900,
      temperature_2m: 6.4,
      relative_humidity_2m: 82,
      surface_pressure: 1004.8,
      wind_speed_10m: 7.2,
      wind_direction_10m: 236,
      wind_gusts_10m: 12.9,
      weather_code: 3,
      precipitation: 0,
    },
    hourly_units: { time: 'iso8601' },
    hourly: {
      time,
      temperature_2m: time.map((_, i) => wave(5, 3, i)),
      relative_humidity_2m: time.map((_, i) => Math.round(wave(82, 8, i + 12))),
      surface_pressure: time.map((_, i) => +(1004 + i * 0.1).toFixed(1)),
      wind_speed_10m: time.map((_, i) => wave(7, 2.5, i)),
      wind_direction_10m: time.map((_, i) => 230 + (i % 12)),
      wind_gusts_10m: time.map((_, i) => wave(12, 4, i)),
      weather_code: time.map((_, i) => (i % 9 === 0 ? 61 : 3)),
      precipitation: time.map((_, i) => (i % 9 === 0 ? 0.4 : 0)),
      precipitation_probability: time.map((_, i) => (i % 9 === 0 ? 60 : 15)),
    },
  };
}

/** Elevation: a gentle rise inland (north-west) from the sea. */
export function elevationResponse(lats, lons) {
  return { elevation: lats.map((la, i) => +(12 + (la - ORIGIN.lat) * 4000 - (lons[i] - ORIGIN.lon) * 1500).toFixed(1)) };
}

export function geocodeResponse() {
  return { results: [{ name: 'Kingsbarns', latitude: ORIGIN.lat + 0.002, longitude: ORIGIN.lon + 0.003, country: 'United Kingdom', admin1: 'Scotland', admin2: 'Fife' }] };
}
