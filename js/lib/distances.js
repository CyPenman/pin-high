// Smart distances: how far each club really goes, from shots logged with GPS, put back into
// still air with the flight model so a windy day doesn't skew the numbers.
import { distance, bearing } from './geo.js';
import { simulate, YD } from './flight.js';
import { airState } from './air.js';
import { shotWind } from './playslike.js';

// Share of a shot's total distance that is roll, by club group and ground firmness.
// Rough values for UK turf: a guide for turning GPS totals into carries.
const ROLL = {
  wood: { soft: 0.07, normal: 0.11, firm: 0.16 },
  long: { soft: 0.05, normal: 0.08, firm: 0.12 },
  mid: { soft: 0.03, normal: 0.05, firm: 0.08 },
  short: { soft: 0.02, normal: 0.03, firm: 0.05 },
  wedge: { soft: 0.01, normal: 0.02, firm: 0.03 },
};
export function rollShare(typeId, firmness = 'normal') {
  const g = /^(dr|\dw)$/.test(typeId) ? 'wood' : /^(\dh|2i|3i|4i)$/.test(typeId) ? 'long' : /^(5i|6i|7i)$/.test(typeId) ? 'mid' : /^(8i|9i|pw)$/.test(typeId) ? 'short' : 'wedge';
  return (ROLL[g] || ROLL.mid)[firmness] ?? ROLL[g].normal;
}

/**
 * Every measurable full shot: from a fairway, rough or tee with a club and a GPS position,
 * to where the next stroke was played (also with a GPS position).
 */
export function measuredShots(rounds) {
  const out = [];
  for (const r of rounds) {
    if (r.sample) continue;
    for (const hole of r.holes || []) {
      const shots = hole.marks || hole.shots || [];
      for (let i = 0; i < shots.length - 1; i++) {
        const a = shots[i];
        const b = shots[i + 1];
        if (!a.club || !a.pos || !b.pos || a.penalty) continue;
        if (!['tee', 'fairway', 'rough'].includes(a.lie)) continue;
        if ((a.pos.acc ?? 0) > 15 || (b.pos.acc ?? 0) > 15) continue;
        out.push({ club: a.club, total: distance(a.pos, b.pos), bearing: bearing(a.pos, b.pos), wx: a.wx || null, date: r.date });
      }
    }
  }
  return out;
}

/**
 * What a measured total would have been in the player's reference conditions: scale it by
 * how far the club carries in reference air versus the air and wind on the day.
 */
export function normalise(shot, club, refAir) {
  if (!shot.wx || !club) return shot.total;
  const air = airState(shot.wx);
  const w = shotWind(shot.wx.windMs || 0, shot.wx.windFromDeg || 0, shot.bearing);
  const today = simulate(club.launch, { ...air, wind: { x: w.x, y: w.y } }).carry;
  const ref = simulate(club.launch, refAir).carry;
  return today > 0 ? (shot.total * ref) / today : shot.total;
}

function median(xs) {
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Per club: shots counted, median GPS total, median still-air total, estimated carry, and a
 * suggested stock carry when it differs from the bag's number.
 * clubs: fitted clubs (with typeId, stockCarry, launch); refAir from the player's reference.
 */
export function smartDistances(rounds, clubs, refAir, firmness = 'normal') {
  const byClub = new Map(clubs.map((c) => [c.typeId, c]));
  const groups = new Map();
  for (const s of measuredShots(rounds)) {
    const c = byClub.get(s.club);
    if (!c) continue;
    // drop mishits and GPS slips: far outside what the club normally does
    if (s.total < c.stockCarry * 0.6 || s.total > c.stockCarry * 1.35) {
      if (!groups.has(s.club)) groups.set(s.club, { kept: [], dropped: 0 });
      groups.get(s.club).dropped++;
      continue;
    }
    if (!groups.has(s.club)) groups.set(s.club, { kept: [], dropped: 0 });
    groups.get(s.club).kept.push({ ...s, still: normalise(s, c, refAir) });
  }
  const rows = [];
  for (const c of clubs) {
    const g = groups.get(c.typeId);
    if (!g) continue;
    const n = g.kept.length;
    const total = n ? median(g.kept.map((x) => x.total)) : null;
    const still = n ? median(g.kept.map((x) => x.still)) : null;
    const carry = still == null ? null : still * (1 - rollShare(c.typeId, firmness));
    const diff = carry == null ? 0 : carry - c.stockCarry;
    rows.push({
      club: c,
      shots: n,
      dropped: g.dropped,
      total,
      still,
      carry,
      suggest: n >= 3 && Math.abs(diff) >= Math.max(3 * YD, c.stockCarry * 0.025) ? carry : null,
    });
  }
  return rows;
}
