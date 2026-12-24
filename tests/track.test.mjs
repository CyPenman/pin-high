import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sgShots, sgRound, hasSG, trackedStrokes, myHole, myStats, ME } from '../js/lib/score.js';
import { lieAt, sideOf, fairwayResult, upgradeRound } from '../js/lib/track.js';
import { roundSG, expected } from '../js/lib/sg.js';
import { measuredShots } from '../js/lib/distances.js';
import { projector } from '../js/lib/geo.js';
import { YD, FT } from '../js/lib/flight.js';
import * as rounds from '../js/lib/rounds.js';

const O = { lat: 56.5, lon: -2.7 };
const pr = projector(O);
const at = (x, y) => pr.ll([x, y]);

function v3(holeOver = {}, meOver = {}) {
  return {
    v: 3,
    id: 't',
    date: '2026-12-20T10:00:00.000Z',
    courseName: 'T',
    mode: 'shots',
    format: 'stableford',
    players: [{ id: ME, name: 'You', index: 12 }],
    holes: [
      {
        number: 1,
        par: 4,
        si: 1,
        marks: [
          { lie: 'tee', distM: 380 * YD, club: 'dr', pos: { ...at(0, 0), acc: 4 } },
          { lie: 'fairway', distM: 150 * YD, club: '7i', pos: { ...at(0, 210), acc: 4 } },
        ],
        scores: { [ME]: { strokes: 4, putts: 2, firstPutt: 20, ...meOver } },
        ...holeOver,
      },
    ],
  };
}

test('tracked hole becomes a strokes-gained shot list with putts added', () => {
  const r = v3();
  const shots = sgShots(r, r.holes[0]);
  assert.equal(shots.length, 4);
  assert.deepEqual(shots.map((s) => s.lie), ['tee', 'fairway', 'green', 'green']);
  assert.equal(Math.round(shots[2].distM / FT), 20);
  assert.ok(shots[3].est && shots[3].distM / FT < 8);
  // strokes gained adds up to expected-from-tee minus strokes, however the putts split
  const sg = roundSG(sgRound(r));
  assert.ok(Math.abs(sg.total - (expected('tee', 380 * YD) - 4)) < 1e-9);
  assert.equal(sg.putts, 2);
  assert.ok(hasSG(r));
  assert.equal(trackedStrokes(r.holes[0]), 4);
});

test('a hole whose shots do not add up is left out of strokes gained but still scores', () => {
  const r = v3({}, { strokes: 5 });
  assert.equal(sgShots(r, r.holes[0]), null);
  assert.equal(roundSG(sgRound(r)).holesPlayed, 0);
  assert.equal(myHole(r, r.holes[0]).strokes, 5);
  const noFirst = v3({}, { firstPutt: null });
  assert.equal(sgShots(noFirst, noFirst.holes[0]), null, 'first putt length needed');
  const chipIn = v3({}, { strokes: 2, putts: 0, firstPutt: null });
  assert.equal(sgShots(chipIn, chipIn.holes[0]).length, 2);
  const pickup = v3({}, { strokes: 0 });
  assert.equal(sgShots(pickup, pickup.holes[0]), null);
});

test('penalties count in the tracked total and land on the shot that caused them', () => {
  const r = v3({}, { strokes: 5, penalties: 1 });
  r.holes[0].marks[0].penalty = 1;
  const shots = sgShots(r, r.holes[0]);
  assert.equal(shots[0].penalty, 1);
  assert.equal(shots[1].penalty, 0);
  const r2 = v3({}, { strokes: 5, penalties: 1 }); // penalty not tied to a shot: the last one
  assert.equal(sgShots(r2, r2.holes[0])[1].penalty, 1);
});

test('scorecard stats come from the card in version 3, tracked or not', () => {
  const r = v3({}, { fairway: 'left', sand: true });
  const m = myHole(r, r.holes[0]);
  assert.equal(m.putts, 2);
  assert.equal(m.fairway, 'left');
  assert.equal(m.gir, true);
  const st = myStats([r]);
  assert.equal(st.holes, 1);
  assert.equal(st.fwLeft, 1);
});

test('GPS marks feed smart distances (mark to mark)', () => {
  const r = v3();
  const ms = measuredShots([r]);
  assert.equal(ms.length, 1);
  assert.equal(ms[0].club, 'dr');
  assert.ok(Math.abs(ms[0].total - 210) < 1);
});

test('lie from the course map and fairway side from GPS', () => {
  const sq = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
  const course = { fairways: [sq(-15, 100, 15, 300)], bunkers: [sq(20, 180, 35, 200)], greens: [{ poly: sq(-10, 340, 10, 360) }], water: [], tees: [sq(-5, -5, 5, 5)] };
  assert.equal(lieAt(course, at(0, 0), 0), 'tee');
  assert.equal(lieAt(course, at(0, 200), 1), 'fairway');
  assert.equal(lieAt(course, at(25, 190), 1), 'sand');
  assert.equal(lieAt(course, at(-30, 200), 1), 'rough');
  assert.equal(lieAt(course, at(0, 350), 2), 'fairway', 'fringe');
  const tee = at(0, 0);
  const green = at(0, 350);
  assert.equal(sideOf(tee, green, at(-30, 200)), 'left');
  assert.equal(sideOf(tee, green, at(30, 200)), 'right');
  assert.equal(fairwayResult('fairway', tee, green, at(5, 200)), 'hit');
  assert.equal(fairwayResult('rough', tee, green, at(30, 200)), 'right');
});

test('a round from the previous version is upgraded without losing anything', () => {
  const old = {
    v: 2,
    mode: 'shots',
    players: [{ id: ME, name: 'You', index: 10 }],
    holes: [
      { number: 1, par: 4, done: true, scores: {}, shots: [{ lie: 'tee', distM: 350 * YD }, { lie: 'rough', distM: 120 * YD, penalty: 1 }, { lie: 'green', distM: 25 * FT }, { lie: 'green', distM: 2 * FT }] },
      { number: 2, par: 3, done: false, scores: {}, shots: [{ lie: 'tee', distM: 160 * YD }] },
    ],
  };
  const r = upgradeRound(old);
  assert.equal(r.v, 3);
  assert.equal(r.current, 2);
  const h1 = r.holes[0];
  assert.equal(h1.marks.length, 2);
  assert.deepEqual(h1.scores[ME], { strokes: 5, putts: 2, firstPutt: 25, penalties: 1 });
  assert.equal(sgShots(r, h1).length, 4);
  assert.equal(r.holes[1].marks.length, 1);
  assert.equal(r.holes[1].scores[ME].strokes, undefined);
});

test('a new round is version 3 and keeps holes with marks or scores', () => {
  const r = rounds.start({ courseName: 'X', holes: [{ number: 1, par: 4 }, { number: 2, par: 3 }, { number: 3, par: 5 }], mode: 'shots' });
  assert.equal(r.v, 3);
  assert.equal(r.current, 1);
  r.holes[0].marks.push({ lie: 'tee', distM: 300 });
  r.holes[1].scores[ME] = { strokes: 3 };
  rounds.saveActive(r);
  const out = rounds.finish();
  assert.deepEqual(out.holes.map((x) => x.number), [1, 2]);
  assert.equal(out.current, undefined);
  assert.equal(rounds.active(), null);
});
