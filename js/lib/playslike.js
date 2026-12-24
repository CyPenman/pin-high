// "Plays like": how far a shot really plays once the air, the wind and the slope are counted,
// expressed as the stock carry of the club that would land exactly on the target.
import { simulate } from './flight.js';
import { airState } from './air.js';

const DEG = Math.PI / 180;

/**
 * Wind in the shot frame from a meteorological wind (direction it blows FROM, degrees from
 * north) and the direction of the shot (bearing to target, degrees from north).
 * @returns {{x:number, y:number, along:number, across:number}} x/y for the flight model
 *   (x = helping, y = air moving to the left); along = helping (+) / into (−); across = moving
 *   the ball right (+) / left (−), all m/s.
 */
export function shotWind(speedMs, fromDeg, bearingDeg) {
  const toward = fromDeg + 180;
  const a = (toward - bearingDeg) * DEG;
  const along = speedMs * Math.cos(a);
  const across = speedMs * Math.sin(a);
  return { x: along, y: -across, along, across };
}

/** Wind direction relative to the shot as a clock face: 12 = straight into you, 6 = behind. */
export function windClock(fromDeg, bearingDeg) {
  let rel = (((fromDeg - bearingDeg) % 360) + 360) % 360; // 0 = blowing from the target
  const h = Math.round(rel / 30) % 12;
  return h === 0 ? 12 : h;
}

/** Plain-words wind description relative to the shot. */
export function windWords(speedMs, fromDeg, bearingDeg) {
  if (speedMs < 0.9) return 'Calm';
  const w = shotWind(speedMs, fromDeg, bearingDeg);
  const ratio = Math.abs(w.across) / speedMs;
  const along = w.along < 0 ? 'into' : 'helping';
  const side = w.across > 0 ? 'left to right' : 'right to left';
  if (ratio < 0.38) return along === 'into' ? 'Into you' : 'Helping';
  if (ratio > 0.92) return `Across, ${side}`;
  return `${along === 'into' ? 'Into' : 'Helping'}, ${side}`;
}

function carriesToday(clubs, env, targetZ) {
  return clubs.map((c) => {
    const r = simulate(c.launch, env, { targetZ });
    return { club: c, carry: r.carry, lateral: r.lateral, reached: r.reached, apex: r.apex, landAngle: r.landAngle };
  });
}

/**
 * Stock-carry equivalent of a target D given each club's (today, stock) carry pair.
 * Interpolates between the two clubs either side; beyond the bag it scales by the nearest club.
 */
export function equivalentStock(pairs, D) {
  const s = pairs.filter((p) => p.carry > 0).sort((a, b) => a.carry - b.carry);
  if (!s.length) return D;
  if (D <= s[0].carry) return (D * s[0].club.stockCarry) / s[0].carry;
  const last = s[s.length - 1];
  if (D >= last.carry) return (D * last.club.stockCarry) / last.carry;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    if (D >= a.carry && D <= b.carry) {
      const t = (D - a.carry) / (b.carry - a.carry || 1);
      return a.club.stockCarry + t * (b.club.stockCarry - a.club.stockCarry);
    }
  }
  return D;
}

/**
 * Full plays-like calculation.
 * @param {Array} clubs fitted clubs (clubs.js fitBag)
 * @param {{tempC:number, pressureHpa:number, rhPct?:number, windMs?:number, gustMs?:number, windFromDeg?:number}} cond
 * @param {{distanceM:number, elevM?:number, bearingDeg?:number}} shot
 * @param {{z0?:number, windScale?:number}} [opts] windScale lets the player say the wind feels stronger/weaker than forecast
 */
export function playsLike(clubs, cond, shot, opts = {}) {
  const air = airState(cond);
  const D = shot.distanceM;
  const elev = shot.elevM || 0;
  const scale = opts.windScale ?? 1;
  const windMs = (cond.windMs || 0) * scale;
  const gustMs = Math.max(windMs, (cond.gustMs || 0) * scale);
  const bearing = shot.bearingDeg ?? 0;
  const from = cond.windFromDeg ?? 0;
  const z0 = opts.z0;

  const envCalm = { ...air, z0 };
  const w = shotWind(windMs, from, bearing);
  const envWind = { ...air, z0, wind: { x: w.x, y: w.y } };

  // successive layers for the breakdown: air → + slope → + wind
  const airOnly = carriesToday(clubs, envCalm, 0);
  const withSlope = carriesToday(clubs, envCalm, elev);
  const full = carriesToday(clubs, envWind, elev);

  const plAir = equivalentStock(airOnly, D);
  const plSlope = equivalentStock(withSlope, D);
  const pl = equivalentStock(full, D);

  let gust = null;
  if (gustMs - windMs > 1) {
    const g = shotWind(gustMs, from, bearing);
    const fullG = carriesToday(clubs, { ...air, z0, wind: { x: g.x, y: g.y } }, elev);
    gust = { playsLike: equivalentStock(fullG, D), options: fullG };
  }

  // club choice: the club whose carry today is nearest the target, plus its neighbours
  const ranked = full
    .filter((r) => r.carry > 0)
    .map((r) => ({ ...r, diff: r.carry - D }))
    .sort((a, b) => a.club.stockCarry - b.club.stockCarry);
  let best = null;
  for (const r of ranked) if (!best || Math.abs(r.diff) < Math.abs(best.diff)) best = r;
  const i = ranked.indexOf(best);
  const shorter = i > 0 ? ranked[i - 1] : null;
  const longer = i >= 0 && i < ranked.length - 1 ? ranked[i + 1] : null;

  const longest = ranked.length ? ranked[ranked.length - 1] : null;
  const outOfReach = !!(best && longest && best === longest && best.diff < -20 * 0.9144);
  return {
    target: D,
    playsLike: pl,
    outOfReach,
    effect: { air: plAir - D, slope: plSlope - plAir, wind: pl - plSlope, total: pl - D },
    wind: { ...w, speedMs: windMs, gustMs, fromDeg: from },
    gust,
    best,
    shorter,
    longer,
    aim: best ? -best.lateral : 0, // + = aim right of target
    options: full,
    air,
  };
}

/**
 * How each club carries today in still air, and with the current wind straight into and
 * straight behind. For the conditions card.
 */
export function todayCard(clubs, cond, refAirRho, opts = {}) {
  const air = airState(cond);
  const z0 = opts.z0;
  const windMs = (cond.windMs || 0) * (opts.windScale ?? 1);
  const calm = carriesToday(clubs, { ...air, z0 }, 0);
  const into = carriesToday(clubs, { ...air, z0, wind: { x: -windMs, y: 0 } }, 0);
  const help = carriesToday(clubs, { ...air, z0, wind: { x: windMs, y: 0 } }, 0);
  const cross = carriesToday(clubs, { ...air, z0, wind: { x: 0, y: -windMs } }, 0);
  return {
    air,
    densityChange: refAirRho ? air.rho / refAirRho - 1 : 0,
    rows: clubs.map((c, i) => ({
      club: c,
      stock: c.stockCarry,
      calm: calm[i].carry,
      into: into[i].carry,
      help: help[i].carry,
      drift: cross[i].lateral,
    })),
  };
}
