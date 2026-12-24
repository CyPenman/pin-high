import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expected, holeSG, roundSG, summary, category } from '../js/lib/sg.js';
import { sampleRound } from '../js/lib/rounds.js';
import { YD, FT } from '../js/lib/flight.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('baseline values from Every Shot Counts', () => {
  near(expected('fairway', 100 * YD), 2.8, 1e-9, '100 yd fairway');
  near(expected('rough', 100 * YD), 3.02, 1e-9, '100 yd rough');
  near(expected('sand', 100 * YD), 3.23, 1e-9, '100 yd sand');
  near(expected('recovery', 100 * YD), 3.8, 1e-9, '100 yd recovery');
  near(expected('tee', 400 * YD), 3.99, 1e-9, '400 yd tee');
  near(expected('green', 10 * FT), 1.626, 1e-9, '10 ft putt');
  near(expected('green', 3 * FT), 1.053, 1e-9, '3 ft putt');
  near(expected('fairway', 150 * YD), 2.945, 1e-9, '150 yd fairway (between rows)');
  assert.equal(expected('holed', 0), 0);
});

test('expected strokes rise with distance and with worse lies', () => {
  for (const lie of ['fairway', 'rough', 'sand', 'recovery']) {
    let last = 0;
    for (let yd = 20; yd <= 600; yd += 20) {
      const e = expected(lie, yd * YD);
      if (lie !== 'sand' && lie !== 'recovery') assert.ok(e >= last - 1e-9, `${lie} ${yd}`);
      last = e;
    }
  }
  for (const yd of [40, 100, 160, 240]) {
    assert.ok(expected('fairway', yd * YD) < expected('rough', yd * YD));
    assert.ok(expected('rough', yd * YD) < expected('recovery', yd * YD));
  }
});

test('a hole: strokes gained adds up to expected minus strokes', () => {
  const hole = {
    par: 4,
    shots: [
      { lie: 'tee', distM: 400 * YD },
      { lie: 'fairway', distM: 150 * YD },
      { lie: 'green', distM: 20 * FT },
      { lie: 'green', distM: 2 * FT },
    ],
  };
  const sg = holeSG(hole);
  const total = sg.reduce((a, s) => a + s.sg, 0);
  near(total, 3.99 - 4, 1e-9, 'telescoping total');
  near(sg[0].sg, 3.99 - 2.945 - 1, 1e-9, 'drive');
  assert.deepEqual(
    sg.map((s) => s.cat),
    ['ott', 'app', 'putt', 'putt'],
  );
});

test('penalties cost the shot that caused them', () => {
  const hole = {
    par: 4,
    shots: [
      { lie: 'tee', distM: 400 * YD, penalty: 1 },
      { lie: 'rough', distM: 180 * YD },
      { lie: 'green', distM: 30 * FT },
      { lie: 'green', distM: 3 * FT },
    ],
  };
  const sg = holeSG(hole);
  near(sg[0].sg, 3.99 - 3.31 - 2, 1e-9, 'drive into water');
  near(
    sg.reduce((a, s) => a + s.sg, 0),
    3.99 - 5,
    1e-9,
    'hole total',
  );
});

test('categories follow the PGA Tour definitions', () => {
  assert.equal(category({ lie: 'tee', distM: 160 * YD }, 0, 3), 'app', 'par-3 tee shot is an approach');
  assert.equal(category({ lie: 'rough', distM: 30 * YD }, 2, 4), 'atg');
  assert.equal(category({ lie: 'fairway', distM: 120 * YD }, 1, 4), 'app');
});

test('round stats: score, putts, greens and fairways', () => {
  const r = {
    holes: [
      { number: 1, par: 4, shots: [{ lie: 'tee', distM: 400 * YD }, { lie: 'fairway', distM: 150 * YD }, { lie: 'green', distM: 20 * FT }, { lie: 'green', distM: 2 * FT }] },
      { number: 2, par: 3, shots: [{ lie: 'tee', distM: 170 * YD }, { lie: 'sand', distM: 15 * YD }, { lie: 'green', distM: 6 * FT }] },
    ],
  };
  const s = roundSG(r);
  assert.equal(s.strokes, 7);
  assert.equal(s.par, 7);
  assert.equal(s.putts, 3);
  assert.equal(s.gir, 1);
  assert.equal(s.fairways, 1);
  assert.equal(s.fairwayHoles, 1);
});

test('sample rounds look like a mid-handicapper and give priorities', () => {
  const rs = [sampleRound(3), sampleRound(7), sampleRound(11)];
  for (const r of rs) {
    const s = roundSG(r);
    assert.equal(s.holesPlayed, 18);
    assert.ok(s.strokes > 75 && s.strokes < 110, `score ${s.strokes}`);
  }
  const sm = summary(rs);
  assert.equal(sm.rounds, 3);
  assert.ok(sm.total18 < -5, `SG per 18 ${sm.total18}`);
  assert.ok(sm.priorities.length >= 4);
  for (let i = 1; i < sm.priorities.length; i++) assert.ok(sm.priorities[i].perRound >= sm.priorities[i - 1].perRound);
  near(
    Object.values(sm.cat18).reduce((a, b) => a + b, 0),
    sm.total18,
    1e-9,
    'categories add up',
  );
});
