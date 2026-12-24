// On-device storage. Everything lives in this browser's localStorage; nothing is uploaded.
import { DEFAULT_UNITS } from './units.js';
import { REF_PRESETS, SAMPLE_BAG, fitBag } from './clubs.js';
import { YD } from './flight.js';

const P = 'pinhigh.';
const mem = {}; // fallback when storage is unavailable (private mode, sandboxed frames)

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(P + key);
    if (raw == null) return key in mem ? mem[key] : fallback;
    return JSON.parse(raw);
  } catch {
    return key in mem ? mem[key] : fallback;
  }
}
function write(key, value) {
  mem[key] = value;
  try {
    localStorage.setItem(P + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: keep the in-memory copy */
  }
  emit(key);
}

const subs = new Map();
export function on(key, fn) {
  if (!subs.has(key)) subs.set(key, new Set());
  subs.get(key).add(fn);
  return () => subs.get(key).delete(fn);
}
function emit(key) {
  for (const fn of subs.get(key) || []) fn();
}

// ---- settings ----
export const DEFAULT_SETTINGS = {
  units: DEFAULT_UNITS,
  ref: { preset: 'mild', ...REF_PRESETS.mild },
  exposure: 1, // wind scale: 1 open/links, 0.85 some shelter, 0.7 sheltered
  onboarded: false,
  myName: 'You',
  myIndex: null, // official Handicap Index, if the player enters it
  firmness: 'normal', // ground: soft, normal or firm (for roll in smart distances)
};
export function settings() {
  const s = read('settings', null) || {};
  return { ...DEFAULT_SETTINGS, ...s, units: { ...DEFAULT_SETTINGS.units, ...(s.units || {}) }, ref: { ...DEFAULT_SETTINGS.ref, ...(s.ref || {}) } };
}
export function saveSettings(patch) {
  write('settings', { ...settings(), ...patch });
}

// ---- bag: [{typeId, carryM, measured?}] ----
export function bag() {
  const b = read('bag', null);
  if (b && b.length) return b;
  return SAMPLE_BAG.map(([typeId, yd]) => ({ typeId, carryM: yd * YD }));
}
export function bagIsSample() {
  const b = read('bag', null);
  return !b || !b.length;
}
export function saveBag(b) {
  fittedCache = null;
  write('bag', b);
}

let fittedCache = null;
/** Fitted clubs for the flight model, cached until the bag or reference conditions change. */
export function fitted() {
  const s = settings();
  const key = JSON.stringify([bag(), s.ref]);
  if (fittedCache && fittedCache.key === key) return fittedCache.clubs;
  const clubs = fitBag(bag(), s.ref);
  fittedCache = { key, clubs };
  return clubs;
}

// ---- generic keyed records ----
export const get = read;
export const set = write;

// ---- rounds ----
export function rounds() {
  return read('rounds', []);
}
export function saveRound(r) {
  const all = rounds();
  const i = all.findIndex((x) => x.id === r.id);
  if (i >= 0) all[i] = r;
  else all.unshift(r);
  write('rounds', all);
}
export function deleteRound(id) {
  write(
    'rounds',
    rounds().filter((r) => r.id !== id),
  );
}

// ---- courses (OSM data cached for offline play) ----
export function courses() {
  return read('courses', {});
}
export function saveCourse(c) {
  const all = courses();
  all[c.id] = c;
  write('courses', all);
}
export function deleteCourse(id) {
  const all = courses();
  delete all[id];
  write('courses', all);
}

// ---- backup ----
const BACKUP_KEYS = ['settings', 'bag', 'rounds', 'courses', 'shot', 'weather', 'cards', 'active'];
export function exportAll() {
  return { app: 'pin-high', version: 1, savedAt: new Date().toISOString(), data: Object.fromEntries(BACKUP_KEYS.map((k) => [k, read(k, null)])) };
}
export function importAll(obj) {
  if (!obj || obj.app !== 'pin-high' || !obj.data) throw new Error('This is not a Pin High backup file.');
  for (const k of BACKUP_KEYS) if (obj.data[k] != null) write(k, obj.data[k]);
  fittedCache = null;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
