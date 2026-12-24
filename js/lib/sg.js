// Strokes gained (Mark Broadie's method): every shot is worth the drop in expected strokes to
// hole out, minus the stroke itself. Baseline: PGA Tour averages, ShotLink 2004–2012, as
// published in Broadie's "Every Shot Counts" (2014).
import { YD, FT } from './flight.js';

// expected strokes to hole out by lie and distance (yards off the green, feet on it)
const T = {
  tee: [
    [60, 2.75], // est. (below the published range: taken from the fairway row)
    [80, 2.8], // est.
    [100, 2.92],
    [120, 2.99],
    [140, 2.97],
    [160, 2.99],
    [180, 3.05],
    [200, 3.12],
    [220, 3.17],
    [240, 3.25],
    [260, 3.45],
    [280, 3.65],
    [300, 3.71],
    [320, 3.79],
    [340, 3.86],
    [360, 3.92],
    [380, 3.96],
    [400, 3.99],
    [420, 4.02],
    [440, 4.08],
    [460, 4.17],
    [480, 4.28],
    [500, 4.41],
    [520, 4.54],
    [540, 4.65],
    [560, 4.74],
    [580, 4.79],
    [600, 4.82],
  ],
  fairway: [
    [0, 1.9], // est. (just off the green: between a long putt and a short chip)
    [10, 2.18], // est.
    [20, 2.4],
    [40, 2.6],
    [60, 2.7],
    [80, 2.75],
    [100, 2.8],
    [120, 2.85],
    [140, 2.91],
    [160, 2.98],
    [180, 3.08],
    [200, 3.19],
    [220, 3.32],
    [240, 3.45],
    [260, 3.58],
    [280, 3.69],
    [300, 3.78],
    [320, 3.84],
    [340, 3.88],
    [360, 3.95],
    [380, 4.03],
    [400, 4.11],
    [420, 4.15],
    [440, 4.2],
    [460, 4.29],
    [480, 4.4],
    [500, 4.53],
    [520, 4.66],
    [540, 4.78],
    [560, 4.86],
    [580, 4.91],
    [600, 4.94],
  ],
  rough: [
    [0, 2.05], // est.
    [10, 2.35], // est.
    [20, 2.59],
    [40, 2.78],
    [60, 2.91],
    [80, 2.96],
    [100, 3.02],
    [120, 3.08],
    [140, 3.15],
    [160, 3.23],
    [180, 3.31],
    [200, 3.42],
    [220, 3.53],
    [240, 3.64],
    [260, 3.74],
    [280, 3.83],
    [300, 3.9],
    [320, 3.95],
    [340, 4.02],
    [360, 4.11],
    [380, 4.21],
    [400, 4.3],
    [420, 4.34],
    [440, 4.39],
    [460, 4.48],
    [480, 4.59],
    [500, 4.72],
    [520, 4.85],
    [540, 4.97],
    [560, 5.05],
    [580, 5.1],
    [600, 5.13],
  ],
  sand: [
    [0, 2.2], // est.
    [10, 2.38], // est.
    [20, 2.53],
    [40, 2.82],
    [60, 3.15],
    [80, 3.24],
    [100, 3.23],
    [120, 3.21],
    [140, 3.22],
    [160, 3.28],
    [180, 3.4],
    [200, 3.55],
    [220, 3.7],
    [240, 3.84],
    [260, 3.93],
    [280, 4.0],
    [300, 4.04],
    [320, 4.12],
    [340, 4.26],
    [360, 4.41],
    [380, 4.55],
    [400, 4.69],
    [420, 4.73],
    [440, 4.78],
    [460, 4.87],
    [480, 4.98],
    [500, 5.11],
    [520, 5.24],
    [540, 5.36],
    [560, 5.44],
    [580, 5.49],
    [600, 5.52],
  ],
  recovery: [
    [20, 3.3], // est.
    [40, 3.45], // est.
    [60, 3.6], // est.
    [80, 3.7], // est.
    [100, 3.8],
    [120, 3.78],
    [140, 3.8],
    [160, 3.81],
    [180, 3.82],
    [200, 3.87],
    [220, 3.92],
    [240, 3.97],
    [260, 4.03],
    [280, 4.1],
    [300, 4.2],
    [320, 4.31],
    [340, 4.44],
    [360, 4.56],
    [380, 4.66],
    [400, 4.75],
    [420, 4.79],
    [440, 4.84],
    [460, 4.93],
    [480, 5.04],
    [500, 5.17],
    [520, 5.3],
    [540, 5.42],
    [560, 5.5],
    [580, 5.55],
    [600, 5.58],
  ],
  green: [
    [0, 1.0],
    [1, 1.0],
    [2, 1.01],
    [3, 1.053],
    [4, 1.147],
    [5, 1.256],
    [6, 1.357],
    [7, 1.443],
    [8, 1.515],
    [9, 1.575],
    [10, 1.626],
    [15, 1.784],
    [20, 1.878],
    [30, 1.984],
    [40, 2.058],
    [50, 2.135],
    [60, 2.211],
    [90, 2.4],
    [120, 2.55], // est.
  ],
};

export const LIES = [
  ['tee', 'Tee'],
  ['fairway', 'Fairway'],
  ['rough', 'Rough'],
  ['sand', 'Bunker'],
  ['recovery', 'Trouble'],
  ['green', 'Green'],
];

function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x <= x1) {
      const [x0, y0] = table[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  // beyond the table: extend the last slope gently
  const [xa, ya] = table[table.length - 2];
  const [xb, yb] = table[table.length - 1];
  return yb + ((x - xb) / (xb - xa)) * (yb - ya) * 0.5;
}

/** Expected strokes to hole out from a lie and distance (metres). */
export function expected(lie, distM) {
  if (lie === 'holed') return 0;
  if (lie === 'green') return interp(T.green, distM / FT);
  const tbl = T[lie] || T.rough;
  return interp(tbl, distM / YD);
}

/**
 * A hole: {par, shots:[{lie, distM, penalty?}]} where each shot is where a stroke was played
 * from, in order; the ball is holed after the last one. penalty = penalty strokes added to
 * that shot (water, out of bounds, unplayable).
 * Returns per-shot strokes gained and the category of each shot.
 */
export function holeSG(hole) {
  const out = [];
  const shots = hole.shots || [];
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const next = shots[i + 1];
    const e0 = expected(s.lie, s.distM);
    const e1 = next ? expected(next.lie, next.distM) : 0;
    const sg = e0 - e1 - 1 - (s.penalty || 0);
    out.push({ ...s, i, sg, cat: category(s, i, hole.par), bucket: bucket(s, i, hole.par) });
  }
  return out;
}

/** PGA Tour categories: off the tee, approach, around the green, putting. */
export function category(shot, i, par) {
  if (shot.lie === 'green') return 'putt';
  if (i === 0 && par >= 4) return 'ott';
  if (shot.distM <= 50 * YD && shot.lie !== 'tee') return 'atg';
  return 'app';
}

export const CATS = [
  ['ott', 'Off the tee'],
  ['app', 'Approach'],
  ['atg', 'Around the green'],
  ['putt', 'Putting'],
];

/** Finer buckets for working out what to practise. */
export function bucket(shot, i, par) {
  const c = category(shot, i, par);
  const yd = shot.distM / YD;
  if (c === 'putt') {
    const ft = shot.distM / FT;
    if (ft <= 6) return 'putt-short';
    if (ft <= 15) return 'putt-mid';
    if (ft <= 30) return 'putt-long';
    return 'putt-lag';
  }
  if (c === 'ott') return 'ott';
  if (c === 'atg') return shot.lie === 'sand' ? 'atg-sand' : 'atg-chip';
  if (shot.lie === 'sand') return 'app-sand';
  if (shot.lie === 'recovery') return 'app-trouble';
  if (yd < 100) return 'app-wedge';
  if (yd < 150) return 'app-short';
  if (yd < 200) return 'app-mid';
  return 'app-long';
}

export const BUCKETS = {
  ott: { label: 'Tee shots on par 4s and 5s', drill: 'Range: pick a fairway between two targets 30 yds apart and hit 10 drives through the gate, changing target each ball. On the course, favour the club that keeps you in play over the one that goes furthest.' },
  'app-long': { label: 'Approaches from 200+ yds', drill: 'From long range, aim for the fat part of the green or the safe side. Practise your hybrid and long-iron strike with tee-height balls, then off the turf.' },
  'app-mid': { label: 'Approaches from 150–200 yds', drill: 'Hit 9 balls at one flag and walk them off: note where they finish (left/right, short/long). Aim for the middle of the green from here, not the flag.' },
  'app-short': { label: 'Approaches from 100–150 yds', drill: 'Ladder: 110, 120, 130, 140 yds, three balls each, scoring how many finish within 15 ft. Know your exact carry with each short iron.' },
  'app-wedge': { label: 'Wedges from 50–100 yds', drill: 'Clock system: learn a half, three-quarter and full swing with each wedge and write the carries down. Then play 20 balls to random distances from 50 to 100.' },
  'app-sand': { label: 'Fairway bunker shots', drill: 'Ball slightly back, grip down, pick it clean: one more club than normal and a smooth swing. Ten balls, focusing on clipping the ball before the sand.' },
  'app-trouble': { label: 'Recovery shots', drill: 'Get it back in play first: practise low punch shots under a branch line with a 6- or 7-iron, ball back, hands forward, short finish.' },
  'atg-chip': { label: 'Chips and pitches (inside 50 yds)', drill: 'Up-and-down game: drop 9 balls around a green in different lies and play each to the hole, counting how many you get down in two.' },
  'atg-sand': { label: 'Greenside bunkers', drill: 'Draw a line in the sand and practise landing the club on it, 20 swings without a ball, then with. Open the face and splash the sand onto the green.' },
  'putt-short': { label: 'Putts inside 6 ft', drill: 'Clock drill: 4 balls round the hole at 3 ft, then 4 ft, then 5 ft. Start again after any miss. Use a gate of two tees just wider than the putter head.' },
  'putt-mid': { label: 'Putts from 6–15 ft', drill: 'Pick one 10 ft putt, read it fully, and hole out 10 balls from there, then move. Train a consistent routine, not a perfect stroke.' },
  'putt-long': { label: 'Putts from 15–30 ft', drill: 'Speed first: putt to a tee-peg 25 ft away and try to finish within 18 inches past it. Score how many of 10 you leave inside a 3 ft circle.' },
  'putt-lag': { label: 'Lag putts beyond 30 ft', drill: 'Ladder drill: 30, 40, 50 ft, aiming to leave each in a 3 ft circle around the hole. Three-putts are almost always a speed problem from here.' },
};

/** Totals for a round {holes:[...]}: by category and bucket, plus classic stats. */
export function roundSG(round) {
  const byCat = { ott: 0, app: 0, atg: 0, putt: 0 };
  const byBucket = {};
  const countBucket = {};
  let total = 0;
  let strokes = 0;
  let par = 0;
  let holesPlayed = 0;
  let putts = 0;
  let gir = 0;
  let fairways = 0;
  let fairwayHoles = 0;
  let threePutts = 0;
  const holes = [];
  for (const hole of round.holes || []) {
    if (!hole.shots || !hole.shots.length) continue;
    const shots = holeSG(hole);
    holesPlayed++;
    par += hole.par;
    const hs = shots.length + shots.reduce((a, s) => a + (s.penalty || 0), 0);
    strokes += hs;
    let hp = 0;
    for (const s of shots) {
      total += s.sg;
      byCat[s.cat] += s.sg;
      byBucket[s.bucket] = (byBucket[s.bucket] || 0) + s.sg;
      countBucket[s.bucket] = (countBucket[s.bucket] || 0) + 1;
      if (s.lie === 'green') hp++;
    }
    putts += hp;
    if (hp >= 3) threePutts++;
    // green in regulation: on the green with par − 2 strokes or fewer used
    const firstGreen = shots.findIndex((s) => s.lie === 'green');
    const holedEarly = firstGreen < 0 && hs <= hole.par - 2;
    const strokesBefore = firstGreen < 0 ? hs : shots.slice(0, firstGreen).reduce((a, s) => a + 1 + (s.penalty || 0), 0);
    if ((firstGreen >= 0 && strokesBefore <= hole.par - 2) || holedEarly) gir++;
    if (hole.par >= 4) {
      fairwayHoles++;
      if (shots[1] && shots[1].lie === 'fairway' && !shots[0].penalty) fairways++;
      else if (shots[1] && shots[1].lie === 'green' && !shots[0].penalty) fairways++;
    }
    holes.push({ number: hole.number, par: hole.par, strokes: hs, sg: shots.reduce((a, s) => a + s.sg, 0), shots });
  }
  return { total, byCat, byBucket, countBucket, strokes, par, holesPlayed, putts, gir, fairways, fairwayHoles, threePutts, holes };
}

/**
 * Across rounds: average per 18 holes by category and bucket, and the buckets costing the
 * most strokes per round (practice priorities).
 */
export function summary(rounds) {
  const acc = { ott: 0, app: 0, atg: 0, putt: 0 };
  const buckets = {};
  const counts = {};
  let holes = 0;
  let total = 0;
  const perRound = [];
  for (const r of rounds) {
    const s = roundSG(r);
    if (!s.holesPlayed) continue;
    holes += s.holesPlayed;
    total += s.total;
    for (const k in acc) acc[k] += s.byCat[k];
    for (const k in s.byBucket) {
      buckets[k] = (buckets[k] || 0) + s.byBucket[k];
      counts[k] = (counts[k] || 0) + s.countBucket[k];
    }
    perRound.push({ id: r.id, date: r.date, name: r.courseName, ...s });
  }
  const per18 = holes ? 18 / holes : 0;
  const priorities = Object.keys(buckets)
    .map((k) => ({ key: k, ...BUCKETS[k], perRound: buckets[k] * per18, perShot: buckets[k] / counts[k], shots: counts[k] }))
    .filter((b) => b.shots >= 2)
    .sort((a, b) => a.perRound - b.perRound);
  return {
    rounds: perRound.length,
    holes,
    total18: total * per18,
    cat18: Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v * per18])),
    priorities,
    perRound,
  };
}
