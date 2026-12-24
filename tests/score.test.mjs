import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseHandicap, playingHandicap, strokesReceived, netDoubleBogey, stableford, differential, handicapIndex, adjustedGross, fmtIndex } from '../js/lib/whs.js';
import { normRound, myHole, cardTotals, playerPH, siFor, myDifferential, indexHistory, myStats, cardText, ME } from '../js/lib/score.js';
import { sampleRound } from '../js/lib/rounds.js';
import { roundSG } from '../js/lib/sg.js';

test('course and playing handicap (England Golf worked example)', () => {
  // index 18.4, slope 125, course rating 71.3, par 72
  assert.equal(courseHandicap(18.4, 125, 71.3, 72), 20);
  assert.equal(playingHandicap(18.4, 125, 71.3, 72, 0.95), 19);
  assert.equal(playingHandicap(18.4, 125, 71.3, 72, 1), 20);
  assert.equal(courseHandicap(0, 113, 72, 72), 0);
});

test('strokes received by stroke index, including plus handicaps', () => {
  assert.equal(strokesReceived(20, 1), 2);
  assert.equal(strokesReceived(20, 2), 2);
  assert.equal(strokesReceived(20, 3), 1);
  assert.equal(strokesReceived(20, 18), 1);
  assert.equal(strokesReceived(5, 5), 1);
  assert.equal(strokesReceived(5, 6), 0);
  assert.equal(strokesReceived(0, 1), 0);
  assert.equal(strokesReceived(-2, 17), -1);
  assert.equal(strokesReceived(-2, 16), 0);
  assert.equal(strokesReceived(36, 18), 2);
  assert.equal(strokesReceived(4, 4, 9), 1, 'nine-hole allocation');
  assert.equal(strokesReceived(4, 5, 9), 0);
  // total strokes handed out equals the handicap
  for (const ph of [-3, 0, 7, 18, 27, 40]) {
    let t = 0;
    for (let si = 1; si <= 18; si++) t += strokesReceived(ph, si);
    assert.equal(t, ph, `ph ${ph}`);
  }
});

test('net double bogey and Stableford', () => {
  assert.equal(netDoubleBogey(4, 1), 7, 'England Golf example: par 4, one stroke');
  assert.equal(stableford(5, 4, 1), 2);
  assert.equal(stableford(4, 4, 1), 3);
  assert.equal(stableford(3, 4, 0), 3);
  assert.equal(stableford(7, 4, 1), 0);
  assert.equal(stableford(0, 4, 1), 0, 'picked up');
});

test('adjusted gross caps holes at net double bogey', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ par: 4, si: i + 1, strokes: 5 }));
  assert.equal(adjustedGross(holes, 18), 90);
  holes[0].strokes = 10; // capped at 4 + 2 + 1 = 7
  holes[1].strokes = 0; // picked up: 7
  holes[2].strokes = null; // not played: net par 5
  assert.equal(adjustedGross(holes, 18), 90 - 15 + 7 + 7 + 5);
});

test('score differential and Handicap Index table', () => {
  assert.equal(differential(92, 71.3, 125), 18.7);
  assert.equal(handicapIndex([20, 15]), null);
  assert.equal(handicapIndex([20, 15, 18]).index, 13);
  assert.equal(handicapIndex([20, 15, 18, 30]).index, 14);
  assert.equal(handicapIndex([10, 12, 8, 20, 30, 9]).index, 7.5);
  const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(handicapIndex(twenty).index, 4.5);
  const thirty = [...twenty.map((x) => x + 30), ...twenty]; // only the latest 20 count
  assert.equal(handicapIndex(thirty).index, 34.5);
  assert.equal(fmtIndex(-1.4), '+1.4');
  assert.equal(fmtIndex(12), '12.0');
});

function card(scores, extra = {}) {
  const pars = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
  const sis = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 16, 2, 12, 4, 6, 18, 10, 14];
  return normRound({
    v: 2,
    id: 'r1',
    date: '2026-12-20T10:00:00.000Z',
    courseName: 'Test GC',
    tee: { name: 'Yellow', rating: 70.1, slope: 128, par: 72 },
    format: 'stableford',
    allowance: 0.95,
    mode: 'score',
    players: [
      { id: ME, name: 'You', index: 14.2 },
      { id: 'p2', name: 'Sam', index: 6.0 },
    ],
    holes: pars.map((par, i) => ({ number: i + 1, par, si: sis[i], done: true, shots: [], scores: scores(i, par) })),
    ...extra,
  });
}

test('scorecard totals: gross, Stableford and playing handicaps', () => {
  const r = card((i, par) => ({ [ME]: { strokes: par + 1, putts: 2, fairway: par > 3 ? (i % 2 ? 'hit' : 'left') : null }, p2: { strokes: par } }));
  const [me, sam] = cardTotals(r);
  assert.equal(me.ph, playingHandicap(14.2, 128, 70.1, 72));
  assert.equal(me.gross, 90);
  assert.equal(me.toPar, 18);
  // bogey everywhere: 2 points where a stroke is received, 1 where not
  const ph = me.ph;
  assert.equal(me.points, 18 + Math.min(ph, 18) + Math.max(0, ph - 18));
  assert.equal(sam.gross, 72);
  assert.equal(sam.points, 36 + sam.ph);
});

test('my differential and index history need a rated tee and 18 holes', () => {
  const r = card((i, par) => ({ [ME]: { strokes: par + 1 } }));
  const d = myDifferential(r);
  assert.ok(d);
  assert.equal(d.ags, 90);
  assert.equal(d.diff, differential(90, 70.1, 128));
  const unrated = card((i, par) => ({ [ME]: { strokes: par + 1 } }), { tee: null });
  assert.equal(myDifferential(unrated), null);
  const hist = indexHistory([
    { ...r, id: 'a', date: '2026-12-01T00:00:00Z' },
    { ...r, id: 'b', date: '2026-12-08T00:00:00Z' },
    { ...r, id: 'c', date: '2026-12-15T00:00:00Z' },
  ]);
  assert.equal(hist.length, 3);
  assert.equal(hist[0].index, null);
  assert.equal(hist[2].index, Math.round((d.diff - 2) * 10) / 10);
});

test('nine-hole rounds rank stroke indexes and halve the handicap', () => {
  const r = card((i, par) => ({ [ME]: { strokes: par } }));
  const nine = { ...r, holes: r.holes.slice(0, 9) };
  assert.deepEqual(
    nine.holes.map((x) => siFor(nine, x)[0]),
    [4, 1, 8, 6, 2, 7, 9, 3, 5],
  );
  assert.equal(playerPH(nine, nine.players[0]), Math.round(playingHandicap(14.2, 128, 70.1, 72) / 2));
});

test('statistics: fairways, greens, putts, scrambling, sand, par averages', () => {
  const r = card((i, par) => ({
    [ME]: {
      strokes: i < 9 ? par : par + 1,
      putts: i < 9 ? 2 : i === 9 ? 3 : 1,
      fairway: par > 3 ? (i < 9 ? 'hit' : 'right') : null,
      sand: i === 12,
    },
  }));
  const st = myStats([r]);
  assert.equal(st.rounds, 1);
  assert.equal(st.avgGross, 81);
  assert.equal(st.fwHoles, 14);
  assert.equal(st.fwHit, 7);
  assert.equal(st.fwRight, 7);
  assert.equal(st.gir, 10, 'pars with two putts, and the three-putt bogey, were on in regulation');
  assert.equal(st.threePutts, 1);
  assert.equal(st.scrambleTry, 8);
  assert.equal(st.scrambleMade, 0);
  assert.equal(st.sandTry, 1);
  assert.equal(st.dist.par, 9);
  assert.equal(st.dist.bogey, 9);
  assert.ok(Math.abs(st.parAvg[3] - 3.5) < 1e-9);
});

test('first-version rounds still load, and shot-tracked holes give the same putts', () => {
  const old = sampleRound(7);
  delete old.v;
  const r = normRound(old);
  assert.equal(r.mode, 'shots');
  assert.equal(r.players[0].id, ME);
  const sg = roundSG(r);
  const putts = r.holes.reduce((a, x) => a + myHole(r, x).putts, 0);
  assert.equal(putts, sg.putts);
  const strokes = r.holes.reduce((a, x) => a + myHole(r, x).strokes, 0);
  assert.equal(strokes, sg.strokes);
  assert.match(cardText(r), /Sample round/);
});
