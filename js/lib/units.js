// Unit conversion and formatting. Everything is stored in SI; settings pick what is shown.
import { YD, FT, MPH } from './flight.js';

export const DIST = {
  yd: { label: 'yds', short: 'y', toM: YD },
  m: { label: 'm', short: 'm', toM: 1 },
};
export const ELEV = {
  ft: { label: 'ft', toM: FT },
  m: { label: 'm', toM: 1 },
};
export const WIND = {
  mph: { label: 'mph', toMs: MPH },
  kmh: { label: 'km/h', toMs: 1 / 3.6 },
  kn: { label: 'kn', toMs: 0.514444 },
  ms: { label: 'm/s', toMs: 1 },
};

export const DEFAULT_UNITS = { dist: 'yd', elev: 'ft', wind: 'mph', temp: 'C' };

export function makeUnits(u = DEFAULT_UNITS) {
  const d = DIST[u.dist] || DIST.yd;
  const e = ELEV[u.elev] || ELEV.ft;
  const w = WIND[u.wind] || WIND.mph;
  const f = u.temp === 'F';
  return {
    u,
    d: (m) => m / d.toM,
    dM: (v) => v * d.toM,
    dl: d.label,
    dist: (m, dp = 0) => `${(m / d.toM).toFixed(dp)}`,
    e: (m) => m / e.toM,
    eM: (v) => v * e.toM,
    el: e.label,
    w: (ms) => ms / w.toMs,
    wMs: (v) => v * w.toMs,
    wl: w.label,
    t: (c) => (f ? (c * 9) / 5 + 32 : c),
    tC: (v) => (f ? ((v - 32) * 5) / 9 : v),
    tl: f ? '°F' : '°C',
    signed: (m, dp = 0) => {
      const v = +(m / d.toM).toFixed(dp);
      return v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '0';
    },
  };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compassPoint(deg) {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
