// Fit the flight model's aerodynamic constants to the TrackMan tour tables.
//   node tools/calibrate.mjs          fit and print new AERO values
//   node tools/calibrate.mjs --check  print the fit of the current AERO only
import { simulate, AERO, MPH, YD } from '../js/lib/flight.js';
import { airState } from '../js/lib/air.js';
import { PGA, LPGA, TABLE_AIR } from '../js/lib/launchdata.js';

const env = { ...airState(TABLE_AIR), wind: { x: 0, y: 0 } };
const KEYS = ['cd0', 'cdS', 'cdS2', 'cl1', 'cl2']; // tau is held fixed

function run(row, aero) {
  const r = simulate({ speed: row.ball * MPH, launchDeg: row.launch, spinRpm: row.spin }, env, { aero, dt: 0.02 });
  return { carry: r.carry / YD, height: r.apex / YD, land: r.landAngle };
}

function cost(aero) {
  if (aero.cl2 <= 0.01 || aero.cl1 <= 0 || aero.cd0 <= 0.05) return 1e9;
  let c = 0;
  for (const [table, w] of [
    [PGA, 1],
    [LPGA, 0.5],
  ]) {
    for (const row of table) {
      const s = run(row, aero);
      c += w * (((s.carry - row.carry) / 3) ** 2 + ((s.height - row.height) / 2) ** 2 + ((s.land - row.land) / 2.5) ** 2);
    }
  }
  return c;
}

function nelderMead(f, x0, step, iters = 1500) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) {
    const p = x0.slice();
    p[i] += step[i];
    pts.push(p);
  }
  let vals = pts.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = idx.map((i) => pts[i]);
    vals = idx.map((i) => vals[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n;
    const worst = pts[n];
    const xr = c.map((v, j) => v + (v - worst[j]));
    const fr = f(xr);
    if (fr < vals[0]) {
      const xe = c.map((v, j) => v + 2 * (v - worst[j]));
      const fe = f(xe);
      if (fe < fr) {
        pts[n] = xe;
        vals[n] = fe;
      } else {
        pts[n] = xr;
        vals[n] = fr;
      }
    } else if (fr < vals[n - 1]) {
      pts[n] = xr;
      vals[n] = fr;
    } else {
      const xc = c.map((v, j) => v + 0.5 * (worst[j] - v));
      const fc = f(xc);
      if (fc < vals[n]) {
        pts[n] = xc;
        vals[n] = fc;
      } else {
        for (let i = 1; i <= n; i++) {
          pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j]));
          vals[i] = f(pts[i]);
        }
      }
    }
    if (it % 100 === 0) process.stderr.write(`iter ${it} cost ${vals[0].toFixed(3)}\n`);
  }
  return { x: pts[0], v: vals[0] };
}

function report(aero) {
  for (const [name, table] of [
    ['PGA', PGA],
    ['LPGA', LPGA],
  ]) {
    console.log(`\n${name}: club      carry sim/real   height sim/real   land sim/real`);
    for (const row of table) {
      const s = run(row, aero);
      console.log(
        `  ${row.club.padEnd(8)} ${s.carry.toFixed(0).padStart(4)} / ${String(row.carry).padStart(3)}  ${s.height
          .toFixed(0)
          .padStart(4)} / ${String(row.height).padStart(2)}   ${s.land.toFixed(0).padStart(4)} / ${row.land}`,
      );
    }
  }
  console.log('\ncost', cost(aero).toFixed(3));
}

if (process.argv.includes('--check')) {
  report(AERO);
} else {
  const x0 = KEYS.map((k) => AERO[k]);
  const step = [0.03, 0.1, 0.1, 0.05, 0.05];
  const mk = (x) => ({ ...Object.fromEntries(KEYS.map((k, i) => [k, x[i]])), tau: AERO.tau });
  let best = nelderMead((x) => cost(mk(x)), x0, step);
  // restart once from the best point to escape a collapsed simplex
  best = nelderMead((x) => cost(mk(x)), best.x, step.map((s) => s / 3));
  const aero = { ...Object.fromEntries(KEYS.map((k, i) => [k, +best.x[i].toFixed(4)])), tau: AERO.tau };
  console.log('AERO =', JSON.stringify(aero));
  report(aero);
}
