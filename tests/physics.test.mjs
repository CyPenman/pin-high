import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airDensity, airState, standardPressure } from '../js/lib/air.js';
import { simulate, MPH, YD, FT, windFactor } from '../js/lib/flight.js';
import { PGA, LPGA, TABLE_AIR } from '../js/lib/launchdata.js';
import { fitBag, fitClub, refAirFrom, REF_PRESETS, SAMPLE_BAG, launchFor, CLUB_BY_ID } from '../js/lib/clubs.js';
import { playsLike, shotWind, windClock, windWords, equivalentStock, todayCard } from '../js/lib/playslike.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(2)} vs ${b} (±${tol})`);

test('air density matches the standard atmosphere', () => {
  near(airDensity(15, 1013.25, 0), 1.225, 0.002, 'ISA sea level');
  assert.ok(airDensity(15, 1013.25, 100) < airDensity(15, 1013.25, 0), 'humid air is lighter');
  assert.ok(airDensity(0, 1013.25, 50) > airDensity(30, 1013.25, 50), 'cold air is denser');
  near(standardPressure(1609), 835, 3, 'pressure at 1 mile');
});

test('wind is weaker near the ground and stronger above 10 m', () => {
  near(windFactor(10), 1, 1e-9, 'reference height');
  assert.ok(windFactor(2) < 0.8);
  assert.ok(windFactor(30) > 1.1);
});

test('flight model reproduces the TrackMan tour tables', () => {
  const env = airState(TABLE_AIR);
  const errs = [];
  for (const row of [...PGA, ...LPGA]) {
    const r = simulate({ speed: row.ball * MPH, launchDeg: row.launch, spinRpm: row.spin }, env);
    const carry = r.carry / YD;
    errs.push(Math.abs(carry - row.carry));
    near(carry, row.carry, 12, `${row.club} carry`);
    near(r.apex / YD, row.height, 5, `${row.club} max height`);
    near(r.landAngle, row.land, 8, `${row.club} land angle`);
  }
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  assert.ok(mean < 4.5, `mean carry error ${mean.toFixed(2)} yd`);
});

test('time step does not change the answer', () => {
  const env = airState(TABLE_AIR);
  const L = { speed: 120 * MPH, launchDeg: 16.3, spinRpm: 7097 };
  near(simulate(L, env, { dt: 0.005 }).carry, simulate(L, env, { dt: 0.02 }).carry, 0.3, '7-iron carry');
});

test('fitting a club reproduces its stock carry', () => {
  const air = refAirFrom(REF_PRESETS.mild);
  for (const [id, yd] of SAMPLE_BAG) {
    const c = fitClub(id, yd * YD, air);
    const r = simulate(c.launch, air);
    near(r.carry / YD, yd, 0.3, `${id} refit`);
  }
});

test('launch and spin move between slow and fast players', () => {
  const slow = launchFor(CLUB_BY_ID['7i'], 100);
  const fast = launchFor(CLUB_BY_ID['7i'], 125);
  assert.ok(slow.launchDeg > fast.launchDeg);
  assert.ok(slow.spinRpm < fast.spinRpm);
});

const bag = fitBag(
  SAMPLE_BAG.map(([typeId, yd]) => ({ typeId, carryM: yd * YD })),
  REF_PRESETS.mild,
);
const refCond = { tempC: 15, pressureHpa: 1013.25, rhPct: 70, windMs: 0, windFromDeg: 0 };

test('in reference conditions a shot plays its own length', () => {
  for (const yd of [80, 120, 150, 175, 210]) {
    const r = playsLike(bag, refCond, { distanceM: yd * YD, elevM: 0, bearingDeg: 0 });
    near(r.playsLike / YD, yd, 0.6, `${yd} yd`);
  }
});

test('the 150 yd shot picks the 150-ish club', () => {
  const r = playsLike(bag, refCond, { distanceM: 148 * YD });
  assert.equal(r.best.club.typeId, '7i');
});

test('wind, slope, temperature and altitude move the number the right way', () => {
  const base = { distanceM: 150 * YD, elevM: 0, bearingDeg: 0 };
  const pl = (cond, shot = base) => playsLike(bag, { ...refCond, ...cond }, shot).playsLike / YD;
  const into = pl({ windMs: 10 * MPH, windFromDeg: 0 });
  const help = pl({ windMs: 10 * MPH, windFromDeg: 180 });
  assert.ok(into > 160 && into < 175, `10 mph into: ${into}`);
  assert.ok(help < 145 && help > 132, `10 mph helping: ${help}`);
  assert.ok(into - 150 > 150 - help, 'into hurts more than helping helps');
  const up = pl({}, { ...base, elevM: 10 * FT * 3 }); // 30 ft up
  const down = pl({}, { ...base, elevM: -10 * FT * 3 });
  assert.ok(up > 155 && down < 145, `slope ${up} / ${down}`);
  assert.ok(pl({ tempC: 0 }) > 151.5, 'cold plays longer');
  assert.ok(pl({ tempC: 30 }) < 148.5, 'heat plays shorter');
  assert.ok(pl({ pressureHpa: standardPressure(1600) }) < 140, 'altitude plays much shorter');
});

test('a left-to-right wind pushes the ball right, so aim left', () => {
  // shot to the north, wind from the west
  const r = playsLike(bag, { ...refCond, windMs: 6, windFromDeg: 270 }, { distanceM: 150 * YD, bearingDeg: 0 });
  assert.ok(r.best.lateral > 3, `drift ${r.best.lateral}`);
  assert.ok(r.aim < -3, `aim ${r.aim}`);
  near(r.wind.across, 6, 1e-9, 'across component');
  near(r.wind.along, 0, 1e-9, 'along component');
});

test('wind words and clock read from the golfer', () => {
  assert.equal(windClock(0, 0), 12);
  assert.equal(windClock(180, 0), 6);
  assert.equal(windClock(90, 0), 3);
  assert.equal(windWords(5, 0, 0), 'Into you');
  assert.equal(windWords(5, 180, 0), 'Helping');
  assert.equal(windWords(5, 270, 0), 'Across, left to right');
  assert.equal(windWords(5, 315, 0), 'Into, left to right');
  assert.equal(windWords(0.2, 315, 0), 'Calm');
  const w = shotWind(5, 0, 0);
  near(w.along, -5, 1e-9, 'into');
});

test('equivalent stock carry interpolates between clubs', () => {
  const pairs = [
    { carry: 100, club: { stockCarry: 110 } },
    { carry: 120, club: { stockCarry: 130 } },
  ];
  assert.equal(equivalentStock(pairs, 110), 120);
  near(equivalentStock(pairs, 140), 140 * (130 / 120), 1e-9, 'beyond the bag');
});

test('gusts give a longer plays-like into the wind', () => {
  const r = playsLike(bag, { ...refCond, windMs: 5, gustMs: 10, windFromDeg: 0 }, { distanceM: 150 * YD });
  assert.ok(r.gust && r.gust.playsLike > r.playsLike);
});

test('today card: calm carries fall in cold air', () => {
  const card = todayCard(bag, { ...refCond, tempC: 2, windMs: 5 }, refAirFrom(REF_PRESETS.mild).rho);
  assert.ok(card.densityChange > 0.03);
  for (const row of card.rows) {
    assert.ok(row.calm < row.stock);
    assert.ok(row.into < row.calm && row.help > row.calm);
  }
});

test('wind effect matches published studies (uniform wind, tour 7-iron and driver)', () => {
  const env = airState(TABLE_AIR);
  const c = (row, w) => simulate({ speed: row.ball * MPH, launchDeg: row.launch, spinRpm: row.spin }, { ...env, profile: false, wind: { x: w * MPH, y: 0 } }).carry / YD;
  const seven = PGA.find((r) => r.club === '7-iron');
  const driver = PGA.find((r) => r.club === 'Driver');
  // Golf Digest simulation: 10 mph into −17 yd, behind +13 yd; Golf Australia testing: −17 / +15 (7-iron), −18 (driver)
  near(c(seven, -10) - c(seven, 0), -17, 2.5, '7-iron 10 mph into');
  near(c(seven, 10) - c(seven, 0), 13.5, 2.5, '7-iron 10 mph behind');
  near(c(driver, -10) - c(driver, 0), -18, 2.5, 'driver 10 mph into');
  // TrackMan: at 20 mph a headwind hurts almost twice as much as a tailwind helps
  const ratio = (c(seven, 0) - c(seven, -20)) / (c(seven, 20) - c(seven, 0));
  assert.ok(ratio > 1.6 && ratio < 2.2, `20 mph into/behind ratio ${ratio.toFixed(2)}`);
});
