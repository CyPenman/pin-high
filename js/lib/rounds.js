// The round being played, kept separately until it is finished.
import * as store from './store.js';
import { YD, FT } from './flight.js';

export function active() {
  return store.get('active', null);
}
export function saveActive(r) {
  store.set('active', r);
}
/**
 * Start a round.
 * holes: [{number, par, si}]; players: [{id, name, index}] with 'me' first;
 * mode: 'score' (scorecard and stats) or 'shots' (also each stroke's GPS position, for
 * strokes gained and smart distances).
 */
export function start({ courseId = null, courseName = 'Round', holes, tee = null, format = 'stableford', mode = 'score', players = null, allowance = 0.95 }) {
  const r = {
    v: 3,
    id: store.uid(),
    date: new Date().toISOString(),
    courseId,
    courseName,
    tee,
    format,
    mode,
    allowance,
    players: players || [{ id: 'me', name: 'You', index: null }],
    holes: holes.map((x) => ({ number: x.number, par: x.par || 4, si: x.si || null, lengthM: x.lengthM || null, marks: [], scores: {} })),
    current: holes[0]?.number ?? 1,
  };
  saveActive(r);
  return r;
}
export function finish() {
  const r = active();
  if (!r) return null;
  // keep the holes that were played
  const out = { ...r, holes: r.holes.filter((x) => (x.shots && x.shots.length) || (x.marks && x.marks.length) || Object.values(x.scores || {}).some((v) => v && v.strokes != null)) };
  delete out.current;
  if (out.holes.length) store.saveRound(out);
  store.set('active', null);
  return out;
}
export function abandon() {
  store.set('active', null);
}
export function hole(r, number) {
  return r.holes.find((x) => x.number === number) || null;
}

/**
 * A believable sample round for a golfer of about 12 handicap, so the stats screens can be
 * explored before playing. Shot outcomes are drawn from simple amateur dispersion rules.
 */
export function sampleRound(seed = 7) {
  let a = seed * 2654435761;
  const rnd = () => {
    // mulberry32
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const MAKE = [
    [1, 1],
    [2, 0.97],
    [3, 0.88],
    [4, 0.76],
    [5, 0.64],
    [6, 0.54],
    [8, 0.4],
    [10, 0.3],
    [15, 0.17],
    [20, 0.11],
    [30, 0.06],
    [50, 0.02],
    [90, 0.01],
  ];
  const make = (ft) => {
    for (let i = 1; i < MAKE.length; i++) if (ft <= MAKE[i][0]) return MAKE[i - 1][1] + ((ft - MAKE[i - 1][0]) / (MAKE[i][0] - MAKE[i - 1][0])) * (MAKE[i][1] - MAKE[i - 1][1]);
    return 0.01;
  };
  const pars = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
  const lens = [380, 405, 165, 510, 360, 420, 185, 395, 495, 370, 150, 410, 530, 345, 430, 175, 390, 505];
  const holes = pars.map((par, i) => {
    const shots = [];
    let lie = 'tee';
    let yd = lens[i] + Math.round(normal() * 6);
    let ft = 0;
    for (let guard = 0; guard < 14; guard++) {
      if (lie === 'green') {
        shots.push({ lie, distM: ft * FT });
        if (rnd() < make(ft)) break;
        ft = Math.max(1, ft * (0.06 + rnd() * 0.09) + Math.abs(normal()) * 0.9);
        continue;
      }
      const shot = { lie, distM: yd * YD, penalty: 0 };
      shots.push(shot);
      if (lie === 'tee' && par > 3) {
        // drive: about half the fairways, some rough, the odd bunker, trouble or lost ball
        const total = 228 + normal() * 18;
        yd = Math.max(25, yd - total);
        const r = rnd();
        lie = r < 0.48 ? 'fairway' : r < 0.8 ? 'rough' : r < 0.87 ? 'sand' : r < 0.94 ? 'recovery' : 'rough';
        if (r >= 0.94) shot.penalty = 1;
        continue;
      }
      if (lie === 'recovery') {
        yd = Math.max(20, yd * 0.45 + rnd() * 20);
        lie = rnd() < 0.6 ? 'fairway' : 'rough';
        continue;
      }
      if (yd > 235) {
        // long second on a par 5: advance it
        yd = Math.max(30, yd - (195 + normal() * 20));
        lie = rnd() < 0.55 ? 'fairway' : 'rough';
        continue;
      }
      if (yd > 45) {
        // approach: miss distance grows with range and with a worse lie
        const k = { tee: 0.11, fairway: 0.13, rough: 0.18, sand: 0.24 }[lie] || 0.18;
        const miss = Math.abs(normal()) * yd * k + rnd() * 4;
        if (rnd() < 0.05) shot.penalty = 1; // water or out of bounds
        if (miss < 11) {
          lie = 'green';
          ft = Math.max(3, miss * 3);
        } else {
          lie = rnd() < 0.78 ? 'rough' : 'sand';
          yd = Math.max(5, miss - 6 + rnd() * 6);
        }
        continue;
      }
      // short game from inside 45 yards
      if (lie === 'sand' && rnd() < 0.12) continue; // left it in the bunker
      if (lie !== 'sand' && rnd() < 0.08) {
        yd = Math.max(4, yd * 0.4);
        lie = 'rough'; // duffed chip
        continue;
      }
      ft = Math.max(2, Math.abs(normal()) * (lie === 'sand' ? 20 : 6 + yd * 0.5) + 3);
      lie = 'green';
    }
    return { number: i + 1, par, shots, done: true, pin: null };
  });
  const sis = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 16, 2, 12, 4, 6, 18, 10, 14];
  holes.forEach((x, i) => Object.assign(x, { si: sis[i], scores: {} }));
  return {
    v: 2,
    id: `sample-${seed}`,
    sample: true,
    date: new Date(Date.now() - seed * 6 * 864e5).toISOString(),
    courseId: null,
    courseName: 'Sample round',
    tee: { name: 'White', rating: 71.2, slope: 129, par: 72 },
    format: 'stableford',
    allowance: 0.95,
    mode: 'shots',
    players: [{ id: 'me', name: 'You', index: 12.4 }],
    holes,
  };
}
