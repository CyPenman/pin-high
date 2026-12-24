// Scorecards: the round model (players, tee, format), each player's hole scores, Stableford
// and net results, and Grint-style statistics across rounds.
import { strokesReceived, playingHandicap, courseHandicap, courseHandicapRaw, stableford, adjustedGross, differential, handicapIndex } from './whs.js';
import { YD, FT } from './flight.js';

export const ME = 'me';

/**
 * Bring any stored round up to the current shape (rounds from the first version had only
 * shot lists and no players).
 */
export function normRound(r) {
  if (!r) return r;
  if (r.v >= 2) return r;
  const anyShots = (r.holes || []).some((x) => x.shots && x.shots.length);
  return {
    ...r,
    v: 2,
    tee: r.tee || null,
    format: r.format || 'stableford',
    allowance: r.allowance ?? 0.95,
    mode: r.mode || (anyShots ? 'shots' : 'score'),
    players: r.players || [{ id: ME, name: 'You', index: null }],
    holes: (r.holes || []).map((x) => ({ si: null, scores: {}, ...x, done: x.done ?? !!(x.shots && x.shots.length) })),
  };
}

/** Par of the round's holes (the tee's par if known, else the sum of the holes). */
export function roundPar(r) {
  return r.tee?.par || r.holes.reduce((a, x) => a + (x.par || 0), 0);
}

/** A player's playing handicap for this round (null without an index). Nine holes: half. */
export function playerPH(r, p) {
  if (p.index == null || !Number.isFinite(p.index)) return null;
  const n = r.holes.length || 18;
  const par18 = r.tee?.par || (r.holes.reduce((a, x) => a + (x.par || 0), 0) * 18) / n;
  const ph = playingHandicap(p.index, r.tee?.slope || 113, r.tee?.rating || par18, par18, r.allowance ?? 0.95);
  return n < 18 ? Math.round(ph / 2) : ph;
}

/**
 * The stroke index used to give strokes on a hole, and out of how many: on 18 holes the
 * card's index; on fewer, the hole's rank among the round's indexes. Holes with no index
 * fall back to the hole number.
 */
export function siFor(r, hole) {
  const n = r.holes.length;
  const si = hole.si || hole.number;
  if (n >= 18) return [si, 18];
  const order = r.holes.map((x) => x.si || x.number).sort((a, b) => a - b);
  return [order.indexOf(si) + 1, n];
}

/** Strokes a player gets on a hole in this round. */
export function received(r, hole, ph) {
  if (ph == null) return 0;
  const [si, n] = siFor(r, hole);
  return strokesReceived(ph, si, n);
}
export function playerCH(r, p) {
  if (p.index == null) return null;
  const par = roundPar(r);
  return courseHandicap(p.index, r.tee?.slope || 113, r.tee?.rating || par, par);
}

/**
 * My hole as a scorecard row. In shot-tracking mode it is worked out from the shots.
 * @returns {{strokes:number|null, putts:number|null, fairway:string|null, gir:boolean|null, penalties:number, sand:boolean|null}}
 */
export function myHole(r, hole) {
  if ((r.v || 1) < 3 && r.mode === 'shots' && hole.shots && hole.shots.length) {
    const shots = hole.shots;
    const pen = shots.reduce((a, s) => a + (s.penalty || 0), 0);
    const strokes = hole.done ? shots.length + pen : null;
    const putts = shots.filter((s) => s.lie === 'green').length;
    let fairway = null;
    if (hole.par >= 4 && shots[1]) fairway = shots[0].penalty ? 'miss' : shots[1].lie === 'fairway' || shots[1].lie === 'green' ? 'hit' : 'miss';
    const fg = shots.findIndex((s) => s.lie === 'green');
    const before = fg < 0 ? null : shots.slice(0, fg).reduce((a, s) => a + 1 + (s.penalty || 0), 0);
    const gir = !hole.done ? null : fg >= 0 ? before <= hole.par - 2 : strokes <= hole.par - 2;
    const sand = shots.some((s) => s.lie === 'sand' && s.distM <= 50 * YD);
    return { strokes, putts, fairway, gir, penalties: pen, sand };
  }
  const s = hole.scores?.[ME] || {};
  const strokes = s.strokes ?? null;
  const putts = s.putts ?? null;
  const gir = strokes && putts != null ? strokes - putts <= hole.par - 2 : null;
  return { strokes, putts, fairway: hole.par >= 4 ? s.fairway ?? null : null, gir, penalties: s.penalties || 0, sand: s.sand ?? null };
}

/**
 * Version 3 rounds keep the scorecard (strokes, putts, fairway, penalties, bunker) as the
 * record, and in shot-tracking mode add hole.marks: one per stroke played off the green,
 * each with where it was played from (lie, distance to the hole, GPS position, club).
 * Strokes the marks and putts account for: marks + putts + penalties.
 */
export function trackedStrokes(hole) {
  const m = hole.scores?.[ME] || {};
  const marks = hole.marks || [];
  if (!marks.length || m.putts == null) return null;
  return marks.length + m.putts + (m.penalties || 0);
}

/** Lengths of the putts after the first, which nobody paces out: a typical leave. */
function nextPutt(ft) {
  return Math.max(1, Math.min(8, ft * 0.12 + 1));
}

/**
 * The hole as a strokes-gained shot list ({lie, distM, penalty}, one per stroke, holed after
 * the last), or null if the record is incomplete: shots not all marked, putts or the first
 * putt's length missing, or a pick-up. Old rounds already store this list as hole.shots.
 */
export function sgShots(r, hole) {
  if ((r.v || 1) < 3) return hole.shots && hole.shots.length ? hole.shots : null;
  const marks = hole.marks || [];
  const m = hole.scores?.[ME] || {};
  if (!marks.length || !m.strokes || m.putts == null) return null;
  if (trackedStrokes(hole) !== m.strokes) return null;
  if (m.putts > 0 && !(m.firstPutt > 0)) return null;
  const shots = marks.map((s) => ({ ...s, penalty: s.penalty || 0 }));
  const extra = (m.penalties || 0) - shots.reduce((a, s) => a + s.penalty, 0);
  if (extra > 0) shots[shots.length - 1].penalty += extra;
  let ft = m.firstPutt;
  for (let i = 0; i < m.putts; i++) {
    shots.push({ lie: 'green', distM: ft * FT, est: i > 0 });
    ft = nextPutt(ft);
  }
  return shots;
}

/** The round with every hole's strokes-gained shot list in hole.shots (empty if incomplete). */
export function sgRound(r) {
  const n = normRound(r);
  if ((n.v || 1) < 3) return n;
  return { ...n, holes: n.holes.map((x) => ({ ...x, shots: sgShots(n, x) || [] })) };
}

/** Whether any hole of the round can be scored for strokes gained. */
export function hasSG(r) {
  const n = normRound(r);
  return n.mode === 'shots' && n.holes.some((x) => sgShots(n, x));
}

/** A player's strokes on a hole: a number, 0 for a pick-up, or null if not entered. */
export function playerStrokes(r, hole, pid) {
  if (pid === ME) return myHole(r, hole).strokes;
  const s = hole.scores?.[pid]?.strokes;
  return s ?? null;
}

/** Totals for every player: gross, to par, net, Stableford points, holes entered. */
export function cardTotals(r) {
  return r.players.map((p) => {
    const ph = playerPH(r, p);
    let gross = 0;
    let par = 0;
    let pts = 0;
    let holes = 0;
    let pickedUp = false;
    for (const hole of r.holes) {
      const st = playerStrokes(r, hole, p.id);
      if (st == null) continue;
      holes++;
      par += hole.par;
      pts += stableford(st, hole.par, received(r, hole, ph));
      if (st === 0) pickedUp = true;
      gross += st;
    }
    return { player: p, ph, gross: pickedUp ? null : gross, toPar: pickedUp ? null : gross - par, net: pickedUp || ph == null ? null : gross - ph * (holes / r.holes.length), points: pts, holes };
  });
}

/**
 * My score differential for an 18-hole round with a rated tee, else null.
 * (Needs at least 14 holes played; unplayed holes count as net par.)
 */
export function myDifferential(r) {
  const me = r.players.find((p) => p.id === ME);
  if (!r.tee?.rating || !r.tee?.slope || r.holes.length < 18 || !me || me.index == null) return null;
  const played = r.holes.filter((x) => myHole(r, x).strokes != null);
  if (played.length < 14) return null;
  if (r.holes.some((x) => !x.si)) return null;
  const ch = courseHandicap(me.index, r.tee.slope, r.tee.rating, roundPar(r));
  const ags = adjustedGross(
    r.holes.map((x) => ({ par: x.par, si: x.si, strokes: myHole(r, x).strokes })),
    ch,
  );
  return { ags, diff: differential(ags, r.tee.rating, r.tee.slope) };
}

/** Index history: the estimated Handicap Index after each qualifying round, oldest first. */
export function indexHistory(rounds) {
  const rs = rounds
    .map(normRound)
    .filter((r) => !r.sample)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  const diffs = [];
  const out = [];
  for (const r of rs) {
    const d = myDifferential(r);
    if (!d) continue;
    diffs.unshift(d.diff);
    const hi = handicapIndex(diffs);
    out.push({ date: r.date, id: r.id, diff: d.diff, index: hi ? hi.index : null });
  }
  return out;
}

/** Grint-style statistics across my rounds, with per-18 figures. */
export function myStats(rounds) {
  const s = {
    rounds: 0,
    holes: 0,
    gross18: [],
    toPar: 0,
    fwHit: 0,
    fwHoles: 0,
    fwLeft: 0,
    fwRight: 0,
    gir: 0,
    girHoles: 0,
    putts: 0,
    puttHoles: 0,
    puttsOnGir: 0,
    threePutts: 0,
    scrambleTry: 0,
    scrambleMade: 0,
    sandTry: 0,
    sandMade: 0,
    penalties: 0,
    byPar: { 3: [0, 0], 4: [0, 0], 5: [0, 0] },
    dist: { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, worse: 0 },
    points18: [],
  };
  for (const raw of rounds) {
    const r = normRound(raw);
    let any = false;
    let gross = 0;
    let complete = true;
    for (const hole of r.holes) {
      const m = myHole(r, hole);
      if (m.strokes == null || m.strokes === 0) {
        complete = false;
        continue;
      }
      any = true;
      s.holes++;
      gross += m.strokes;
      const d = m.strokes - hole.par;
      s.toPar += d;
      s.penalties += m.penalties || 0;
      if (s.byPar[hole.par]) {
        s.byPar[hole.par][0] += m.strokes;
        s.byPar[hole.par][1]++;
      }
      s.dist[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double' : 'worse']++;
      if (m.fairway) {
        s.fwHoles++;
        if (m.fairway === 'hit') s.fwHit++;
        if (m.fairway === 'left') s.fwLeft++;
        if (m.fairway === 'right') s.fwRight++;
      }
      if (m.gir != null) {
        s.girHoles++;
        if (m.gir) s.gir++;
        else {
          s.scrambleTry++;
          if (d <= 0) s.scrambleMade++;
        }
      }
      if (m.putts != null) {
        s.puttHoles++;
        s.putts += m.putts;
        if (m.putts >= 3) s.threePutts++;
        if (m.gir) s.puttsOnGir += m.putts;
      }
      if (m.sand) {
        s.sandTry++;
        if (d <= 0) s.sandMade++;
      }
    }
    if (!any) continue;
    s.rounds++;
    if (complete && r.holes.length === 18) {
      s.gross18.push(gross);
      const me = cardTotals(r).find((t) => t.player.id === ME);
      if (me && me.ph != null) s.points18.push(me.points);
    }
  }
  const pct = (a, b) => (b ? (100 * a) / b : null);
  const per18 = s.holes ? 18 / s.holes : 0;
  return {
    ...s,
    avgGross: s.gross18.length ? s.gross18.reduce((a, b) => a + b, 0) / s.gross18.length : null,
    best: s.gross18.length ? Math.min(...s.gross18) : null,
    toPar18: s.toPar * per18,
    fwPct: pct(s.fwHit, s.fwHoles),
    girPct: pct(s.gir, s.girHoles),
    putts18: s.puttHoles ? (s.putts * 18) / s.puttHoles : null,
    puttsPerGir: s.gir ? s.puttsOnGir / s.gir : null,
    threePutts18: s.puttHoles ? (s.threePutts * 18) / s.puttHoles : null,
    scramblePct: pct(s.scrambleMade, s.scrambleTry),
    sandPct: pct(s.sandMade, s.sandTry),
    penalties18: s.penalties * per18,
    parAvg: Object.fromEntries(Object.entries(s.byPar).map(([k, [t, n]]) => [k, n ? t / n : null])),
    avgPoints: s.points18.length ? s.points18.reduce((a, b) => a + b, 0) / s.points18.length : null,
  };
}

/** The scorecard as plain text, for sharing. */
export function cardText(r) {
  const tot = cardTotals(r);
  const lines = [`${r.courseName} · ${new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}${r.tee?.name ? ` · ${r.tee.name} tees` : ''}`];
  lines.push(`Hole ${r.holes.map((x) => String(x.number).padStart(2)).join(' ')}`);
  lines.push(`Par  ${r.holes.map((x) => String(x.par).padStart(2)).join(' ')}`);
  for (const p of r.players) {
    lines.push(`${p.name.slice(0, 4).padEnd(4)} ${r.holes.map((x) => {
      const st = playerStrokes(r, x, p.id);
      return (st == null ? '' : st === 0 ? '–' : String(st)).padStart(2);
    }).join(' ')}`);
  }
  lines.push('');
  for (const t of tot) {
    const bits = [t.gross != null ? `${t.gross} (${t.toPar === 0 ? 'level' : t.toPar > 0 ? `+${t.toPar}` : t.toPar})` : 'no total'];
    if (t.ph != null) bits.push(`${t.points} pts`);
    lines.push(`${t.player.name}: ${bits.join(', ')}`);
  }
  lines.push('', 'Scored with Pin High');
  return lines.join('\n');
}

export { strokesReceived, courseHandicapRaw };
