// World Handicap System arithmetic (Rules of Handicapping, 2024): course and playing
// handicaps, strokes received by stroke index, net double bogey, score differentials and a
// Handicap Index from them. Pin High's index is an estimate: the official one comes from your
// national body (England Golf's My EG app in England), which also applies caps and the
// playing-conditions calculation.

/** Course Handicap, unrounded: Index × Slope/113 + (Course Rating − Par). */
export function courseHandicapRaw(index, slope, rating, par) {
  return index * (slope / 113) + (rating - par);
}
export function courseHandicap(index, slope, rating, par) {
  return Math.round(courseHandicapRaw(index, slope, rating, par));
}

/**
 * Playing Handicap: the unrounded Course Handicap × the format's allowance, rounded.
 * Allowances: 95% individual stroke play (medal, Stableford), 100% singles match play.
 */
export function playingHandicap(index, slope, rating, par, allowance = 0.95) {
  return Math.round(courseHandicapRaw(index, slope, rating, par) * allowance);
}

/**
 * Strokes a player receives on a hole. A 20 handicap gets 1 on every hole plus a second on
 * stroke index 1 and 2. A plus handicap gives strokes back from stroke index 18 upwards.
 */
export function strokesReceived(ph, si, holes = 18) {
  if (!si || !Number.isFinite(ph)) return 0;
  if (ph >= 0) return Math.floor(ph / holes) + (ph % holes >= si ? 1 : 0);
  const giveBack = -ph;
  const back = Math.floor(giveBack / holes) + (si > holes - (giveBack % holes) ? 1 : 0);
  return back ? -back : 0;
}

/** Maximum hole score for handicap purposes: par + 2 + strokes received. */
export function netDoubleBogey(par, received) {
  return par + 2 + received;
}

/** Stableford points: 2 for a net par, one more per stroke better, none for net double bogey or worse. */
export function stableford(strokes, par, received) {
  if (!strokes) return 0; // no return (picked up)
  return Math.max(0, 2 + par + received - strokes);
}

/**
 * Adjusted gross score for an 18-hole round (Rule 3.1 and 3.2): each hole capped at net
 * double bogey. strokes = 0 means picked up (counts as net double bogey); a hole with no
 * score at all counts as net par.
 * holes: [{par, si, strokes}]; courseHcp: the player's Course Handicap (100%).
 */
export function adjustedGross(holes, courseHcp) {
  let ags = 0;
  for (const x of holes) {
    const rec = strokesReceived(courseHcp, x.si);
    if (x.strokes == null) ags += x.par + rec;
    else ags += x.strokes ? Math.min(x.strokes, netDoubleBogey(x.par, rec)) : netDoubleBogey(x.par, rec);
  }
  return ags;
}

/** Score differential: (113 / Slope) × (Adjusted Gross − Course Rating − PCC), to one decimal. */
export function differential(ags, rating, slope, pcc = 0) {
  return Math.round((113 / slope) * (ags - rating - pcc) * 10) / 10;
}

// Rule 5.2a: how many of the lowest differentials count, and the adjustment, by record size
const TABLE = [
  [3, 1, -2],
  [4, 1, -1],
  [5, 1, 0],
  [6, 2, -1],
  [7, 2, 0],
  [8, 2, 0],
  [9, 3, 0],
  [10, 3, 0],
  [11, 3, 0],
  [12, 4, 0],
  [13, 4, 0],
  [14, 4, 0],
  [15, 5, 0],
  [16, 5, 0],
  [17, 6, 0],
  [18, 6, 0],
  [19, 7, 0],
  [20, 8, 0],
];

/**
 * Handicap Index from score differentials, most recent first. Uses the latest 20.
 * Returns {index, used, counted} or null with fewer than 3.
 */
export function handicapIndex(diffs) {
  const recent = diffs.slice(0, 20);
  if (recent.length < 3) return null;
  const [, use, adj] = TABLE.find((r) => r[0] === recent.length);
  const lowest = recent
    .map((d, i) => ({ d, i }))
    .sort((a, b) => a.d - b.d)
    .slice(0, use);
  const avg = lowest.reduce((a, x) => a + x.d, 0) / use;
  const index = Math.min(54, Math.round((avg + adj) * 10) / 10);
  return { index, used: lowest.map((x) => x.i), counted: recent.length };
}

/** "+2.1" for plus handicaps, as golfers write them. */
export function fmtIndex(v) {
  if (v == null) return '–';
  return v < 0 ? `+${Math.abs(v).toFixed(1)}` : v.toFixed(1);
}
