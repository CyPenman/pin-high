// The conditions every screen plays in: live (Open-Meteo at your position) or set by hand.
import * as store from './store.js';
import { getWeather, cachedWeather, conditionsNow, describeCode } from './weather.js';
import { getPosition } from './sensors.js';
import { standardPressure } from './air.js';

const DEFAULT = {
  mode: 'manual',
  manual: { tempC: 12, altitudeM: 0, rhPct: 75, windMs: 4.5, gustMs: 0, windFromDeg: 225 },
  lastPos: null,
};

export function state() {
  const s = store.get('cond', null) || {};
  return { ...DEFAULT, ...s, manual: { ...DEFAULT.manual, ...(s.manual || {}) } };
}
function save(patch) {
  store.set('cond', { ...state(), ...patch });
}

export function setMode(mode) {
  save({ mode });
}
export function setManual(patch) {
  save({ manual: { ...state().manual, ...patch } });
}
export function setLastPos(p) {
  save({ lastPos: { lat: p.lat, lon: p.lon, t: Date.now() } });
}

/**
 * The conditions now: {tempC, pressureHpa, rhPct, windMs, gustMs, windFromDeg, source,
 * label, at, code}. Live mode falls back to the cached forecast hour, then to manual.
 */
export function current() {
  const s = state();
  if (s.mode === 'live') {
    const c = conditionsNow(cachedWeather());
    if (c) return { ...c, label: c.source === 'live' ? 'Live' : 'Forecast', desc: describeCode(c.code) };
  }
  const m = s.manual;
  return {
    tempC: m.tempC,
    pressureHpa: standardPressure(m.altitudeM || 0),
    rhPct: m.rhPct,
    windMs: m.windMs,
    gustMs: m.gustMs || 0,
    windFromDeg: m.windFromDeg,
    source: 'manual',
    label: 'Set by hand',
    altitudeM: m.altitudeM || 0,
  };
}

/** Get a position and fetch live weather. Switches to live mode on success. */
export async function goLive({ force = false, pos = null } = {}) {
  const p = pos || (await getPosition());
  setLastPos(p);
  const w = await getWeather(p.lat, p.lon, { force });
  setMode('live');
  return w;
}

/** On start: quietly refresh live weather if in live mode and a recent position is known. */
export async function refreshQuietly() {
  const s = state();
  if (s.mode !== 'live') return null;
  try {
    const p = s.lastPos && Date.now() - s.lastPos.t < 6 * 3600e3 ? s.lastPos : await getPosition(8000);
    return await getWeather(p.lat, p.lon);
  } catch {
    return null;
  }
}

/** Fill the manual values from the live ones (so editing starts from today's numbers). */
export function copyLiveToManual() {
  const c = current();
  if (c.source === 'manual') return;
  const w = cachedWeather();
  setManual({ tempC: Math.round(c.tempC), rhPct: Math.round(c.rhPct), windMs: c.windMs, gustMs: c.gustMs, windFromDeg: c.windFromDeg, altitudeM: w && Number.isFinite(w.elevation) ? w.elevation : state().manual.altitudeM });
}
