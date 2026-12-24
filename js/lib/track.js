// Shot tracking: what Pin High can work out from where you stand when you mark a shot.
import { projector, pointInPolygon } from './geo.js';
import { simulate, YD, FT } from './flight.js';
import { ME } from './score.js';

/**
 * The lie of a ball at p on a mapped course. The first stroke on a hole is from the tee;
 * a ball on the green's edge counts as the fringe (a fairway lie), because putts are
 * counted separately.
 */
export function lieAt(course, p, strokeIndex) {
  if (strokeIndex === 0) return 'tee';
  if (!course || !p) return 'fairway';
  const inAny = (polys) => (polys || []).some((poly) => pointInPolygon(p, poly));
  if (inAny(course.bunkers)) return 'sand';
  if (inAny(course.water)) return 'recovery';
  if (inAny(course.fairways) || inAny((course.greens || []).map((g) => g.poly))) return 'fairway';
  if (inAny(course.tees)) return 'tee';
  return 'rough';
}

/** Which side of the line from tee to green a point is: 'left' or 'right'. */
export function sideOf(tee, green, p) {
  const pr = projector(tee);
  const [gx, gy] = pr.xy(green);
  const [px, py] = pr.xy(p);
  return gx * py - gy * px > 0 ? 'left' : 'right';
}

/** Fairway result of a tee shot from where the next stroke is played. */
export function fairwayResult(lie, tee, green, p) {
  if (lie === 'fairway') return 'hit';
  if (!tee || !green || !p) return null;
  return sideOf(tee, green, p);
}

/**
 * First guess at the club: driver off a par-4/5 tee, else the club whose carry today is
 * nearest the distance without going long. clubs: fitted clubs; air: today's air state.
 */
export function guessClub(clubs, lie, distM, par, strokeIndex, air) {
  if (!clubs.length || !distM) return null;
  if (lie === 'tee' && par >= 4 && strokeIndex === 0) return (clubs.find((c) => c.typeId === 'dr') || clubs[0]).typeId;
  const pool = clubs.filter((c) => lie === 'tee' || c.typeId !== 'dr');
  let best = null;
  for (const c of pool) {
    const carry = simulate(c.launch, air).carry;
    if (carry <= distM * 1.08 && (!best || Math.abs(carry - distM) < Math.abs(best.carry - distM))) best = { c, carry };
  }
  return (best ? best.c : pool[pool.length - 1] || clubs[0]).typeId;
}

/**
 * Bring a round started in an earlier version (every stroke in hole.shots, putts included)
 * to the current shape: the scorecard holds strokes and putts, marks hold the strokes
 * played off the green.
 */
export function upgradeRound(r) {
  if (!r || (r.v || 1) >= 3) return r;
  const holes = (r.holes || []).map((x) => {
    const shots = x.shots || [];
    const scores = { ...(x.scores || {}) };
    if (r.mode === 'shots' && shots.length) {
      const putts = shots.filter((s) => s.lie === 'green');
      const pen = shots.reduce((a, s) => a + (s.penalty || 0), 0);
      const me = { ...(scores[ME] || {}) };
      if (x.done) me.strokes = shots.length + pen;
      me.putts = x.done ? putts.length : me.putts ?? null;
      if (putts.length) me.firstPutt = Math.round(putts[0].distM / FT);
      me.penalties = pen;
      if (shots.some((s) => s.lie === 'sand' && s.distM <= 50 * YD)) me.sand = true;
      scores[ME] = me;
    }
    const { shots: _drop, done: _done, ...rest } = x;
    void _drop;
    void _done;
    return { ...rest, scores, marks: shots.filter((s) => s.lie !== 'green') };
  });
  const firstOpen = holes.find((x) => x.scores?.[ME]?.strokes == null);
  return { ...r, v: 3, holes, current: r.current ?? firstOpen?.number ?? holes[0]?.number ?? 1 };
}
