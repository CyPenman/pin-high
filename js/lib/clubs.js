// Club catalogue and fitting: turn "my 7-iron carries 150" into launch conditions the flight
// model can fly in any weather.
//
// Each club type has two anchors, a slower and a faster player (TrackMan's LPGA and PGA Tour
// averages where they exist, interpolated or estimated where they don't). For a player's club
// the launch angle and spin are read off the line between the anchors at the ball speed, and
// the ball speed is solved so the club carries its stock distance in the reference conditions.
import { simulate, MPH } from './flight.js';
import { airState } from './air.js';

/**
 * slow / fast: [ball mph, launch°, spin rpm]
 * Sources: PGA and LPGA rows of launchdata.js; rows marked est. are estimates between or beyond
 * the published rows (see docs/SPEC.md).
 */
export const CLUB_TYPES = [
  { id: 'dr', name: 'Driver', short: 'Dr', loft: 10.5, slow: [140, 13.2, 2611], fast: [167, 10.9, 2686] },
  { id: '3w', name: '3-wood', short: '3W', loft: 15, slow: [134, 12.6, 3500], fast: [158, 9.2, 3655] }, // slow est.
  { id: '4w', name: '4-wood', short: '4W', loft: 16.5, slow: [131, 12.4, 4000], fast: [155, 9.3, 4000] }, // est.
  { id: '5w', name: '5-wood', short: '5W', loft: 18, slow: [128, 12.1, 4501], fast: [152, 9.4, 4350] },
  { id: '7w', name: '7-wood', short: '7W', loft: 21, slow: [123, 12.7, 4693], fast: [148, 10.5, 4550] }, // fast est.
  { id: '9w', name: '9-wood', short: '9W', loft: 24, slow: [118, 14.0, 5000], fast: [142, 12.0, 5000] }, // est.
  { id: '2h', name: '2-hybrid', short: '2H', loft: 17, slow: [126, 12.0, 4000], fast: [150, 9.6, 4100] }, // est.
  { id: '3h', name: '3-hybrid', short: '3H', loft: 19, slow: [122, 12.8, 4300], fast: [146, 10.2, 4437] }, // slow est.
  { id: '4h', name: '4-hybrid', short: '4H', loft: 22, slow: [118, 13.6, 4600], fast: [142, 11.0, 4700] }, // est.
  { id: '5h', name: '5-hybrid', short: '5H', loft: 25, slow: [114, 14.6, 4900], fast: [137, 12.0, 5000] }, // est.
  { id: '2i', name: '2-iron', short: '2i', loft: 18, slow: [121, 12.6, 4400], fast: [146, 9.8, 4400] }, // est.
  { id: '3i', name: '3-iron', short: '3i', loft: 21, slow: [119, 13.5, 4600], fast: [142, 10.4, 4630] }, // slow est.
  { id: '4i', name: '4-iron', short: '4i', loft: 24, slow: [116, 14.3, 4801], fast: [137, 11.0, 4836] },
  { id: '5i', name: '5-iron', short: '5i', loft: 27, slow: [112, 14.8, 5081], fast: [132, 12.1, 5361] },
  { id: '6i', name: '6-iron', short: '6i', loft: 30, slow: [109, 17.1, 5943], fast: [127, 14.1, 6231] },
  { id: '7i', name: '7-iron', short: '7i', loft: 34, slow: [104, 19.0, 6699], fast: [120, 16.3, 7097] },
  { id: '8i', name: '8-iron', short: '8i', loft: 38, slow: [100, 20.8, 7494], fast: [115, 18.1, 7998] },
  { id: '9i', name: '9-iron', short: '9i', loft: 42, slow: [93, 23.9, 7589], fast: [109, 20.4, 8647] },
  { id: 'pw', name: 'Pitching wedge', short: 'PW', loft: 46, slow: [86, 25.6, 8403], fast: [102, 24.2, 9304] },
  { id: 'gw', name: 'Gap wedge', short: 'GW', loft: 50, slow: [80, 28.0, 8600], fast: [96, 27.0, 9600] }, // est.
  { id: 'sw', name: 'Sand wedge', short: 'SW', loft: 56, slow: [74, 31.0, 8800], fast: [90, 30.0, 10000] }, // est.
  { id: 'lw', name: 'Lob wedge', short: 'LW', loft: 60, slow: [68, 33.0, 8800], fast: [84, 32.0, 10200] }, // est.
];

export const CLUB_BY_ID = Object.fromEntries(CLUB_TYPES.map((c) => [c.id, c]));

/** A typical mid-handicap bag, carries in yards, used until the player enters their own. */
export const SAMPLE_BAG = [
  ['dr', 225],
  ['3w', 205],
  ['5w', 190],
  ['4h', 178],
  ['5i', 168],
  ['6i', 158],
  ['7i', 148],
  ['8i', 137],
  ['9i', 126],
  ['pw', 115],
  ['gw', 102],
  ['sw', 88],
  ['lw', 72],
];

/** Reference conditions the player's stock carries were measured in. */
export const REF_PRESETS = {
  mild: { label: 'A mild, still day at sea level', tempC: 15, altitudeM: 0, rhPct: 70 },
  indoor: { label: 'Indoors on a launch monitor', tempC: 20, altitudeM: 0, rhPct: 50 },
  summer: { label: 'A warm summer day at sea level', tempC: 22, altitudeM: 0, rhPct: 60 },
};

const lerp = (a, b, t) => a + (b - a) * t;

/** Launch angle and spin a club type gives at a ball speed (mph), from its two anchors. */
export function launchFor(type, ballMph) {
  const [s0, l0, r0] = type.slow;
  const [s1, l1, r1] = type.fast;
  // allow some extrapolation either side, then hold
  const t = Math.max(-1.2, Math.min(1.5, (ballMph - s0) / (s1 - s0)));
  return {
    launchDeg: Math.max(6, Math.min(40, lerp(l0, l1, t))),
    spinRpm: Math.max(1500, Math.min(11500, lerp(r0, r1, t))),
  };
}

function launchAt(type, speedMs) {
  const lt = launchFor(type, speedMs / MPH);
  return { speed: speedMs, launchDeg: lt.launchDeg, spinRpm: lt.spinRpm };
}

/**
 * Fit one club: solve ball speed so its carry in the reference air equals stockCarryM.
 * @param {string} typeId
 * @param {number} stockCarryM
 * @param {{rho:number, mu:number}} refAir
 * @param {{speedMph?:number, launchDeg?:number, spinRpm?:number}} [measured] launch-monitor numbers, if known
 */
export function fitClub(typeId, stockCarryM, refAir, measured) {
  const type = CLUB_BY_ID[typeId];
  if (!type) throw new Error(`unknown club ${typeId}`);
  const env = { rho: refAir.rho, mu: refAir.mu };
  const make = (v) => {
    const l = launchAt(type, v);
    if (measured?.launchDeg) l.launchDeg = measured.launchDeg;
    if (measured?.spinRpm) l.spinRpm = measured.spinRpm;
    return l;
  };
  let lo = 10;
  let hi = 100;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const c = simulate(make(mid), env).carry;
    if (c < stockCarryM) lo = mid;
    else hi = mid;
    if (hi - lo < 0.005) break;
  }
  const launch = make((lo + hi) / 2);
  return { typeId, name: type.name, short: type.short, stockCarry: stockCarryM, launch };
}

/** Reference air from a reference-conditions record {tempC, altitudeM, rhPct}. */
export function refAirFrom(ref) {
  const p = 1013.25 * Math.pow(1 - 2.25577e-5 * (ref.altitudeM || 0), 5.25588);
  return airState({ tempC: ref.tempC, pressureHpa: p, rhPct: ref.rhPct ?? 60 });
}

/**
 * Fit a whole bag. bag: [{typeId, carryM, measured?}] (any order). Returns clubs sorted
 * longest first, skipping entries without a carry.
 */
export function fitBag(bag, ref) {
  const air = refAirFrom(ref);
  return bag
    .filter((c) => c.carryM > 0 && CLUB_BY_ID[c.typeId])
    .map((c) => fitClub(c.typeId, c.carryM, air, c.measured))
    .sort((a, b) => b.stockCarry - a.stockCarry);
}
