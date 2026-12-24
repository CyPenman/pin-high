import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCourse, pack, unpack, keepMine, typicalGreen, estimateGreens } from '../js/lib/osm.js';
import { projector, greenDepths, distance, pointInPolygon } from '../js/lib/geo.js';

const O = { lat: 51.765, lon: -0.355 };
const pr = projector(O);
const ll = (x, y) => {
  const p = pr.ll([x, y]);
  return { lat: +p.lat.toFixed(7), lon: +p.lon.toFixed(7) };
};
const ENTRY = { id: 'way/1', name: 'Lines Only GC', center: O };

/** A course mapped like Batchwood Hall: a boundary and numbered hole lines, nothing else. */
function linesOnly() {
  const boundary = [ll(-300, -300), ll(600, -300), ll(600, 900), ll(-300, 900), ll(-300, -300)];
  return {
    elements: [
      { type: 'way', id: 1, tags: { leisure: 'golf_course', name: 'Lines Only GC' }, geometry: boundary },
      { type: 'way', id: 11, tags: { golf: 'hole', ref: '1', par: '4' }, geometry: [ll(0, 0), ll(0, 340)] },
      { type: 'way', id: 12, tags: { golf: 'hole', ref: '2', par: '5' }, geometry: [ll(40, 360), ll(120, 600), ll(300, 760)] },
    ],
  };
}

test('a hole drawn only as a line gets a typical green at its end, marked as an estimate', () => {
  const c = parseCourse(linesOnly(), ENTRY);
  assert.equal(c.holes.length, 2);
  assert.equal(c.greens.length, 2);
  for (const h of c.holes) {
    const g = c.greens[h.green];
    assert.ok(g.est, `hole ${h.number}: estimated`);
    assert.ok(distance(g.center, h.path[h.path.length - 1]) < 0.5, 'centred on the end of the line');
  }
  // front and back from the tee: the green is about 28 m deep along the line of play
  const h1 = c.holes[0];
  const d = greenDepths(h1.path[0], c.greens[h1.green].poly);
  assert.ok(Math.abs(d.front - 326) < 1.5, `front ${d.front}`);
  assert.ok(Math.abs(d.back - 354) < 1.5, `back ${d.back}`);
  // on the dogleg, the green lines up with the last leg, not the tee
  const h2 = c.holes[1];
  const g2 = c.greens[h2.green];
  const fromBend = greenDepths(h2.path[1], g2.poly);
  assert.ok(Math.abs(fromBend.back - fromBend.front - 28) < 1.5, `depth along the last leg ${fromBend.back - fromBend.front}`);
});

test('greens drawn on the map are left alone', () => {
  const j = linesOnly();
  j.elements.push({ type: 'way', id: 21, tags: { golf: 'green' }, geometry: typicalGreen(ll(0, 345)).map((p) => ({ lat: p.lat, lon: p.lon })) });
  const c = parseCourse(j, ENTRY);
  assert.equal(c.greens.length, 2, 'one real, one estimated');
  assert.ok(!c.greens[c.holes[0].green].est, 'hole 1 uses the real green');
  assert.ok(c.greens[c.holes[1].green].est, 'hole 2 estimated');
  assert.equal(estimateGreens(c).greens.length, 2, 'estimating again adds nothing');
});

test('storage keeps the estimate and player marks, and courses saved earlier get estimates', () => {
  const c = parseCourse(linesOnly(), ENTRY);
  c.greens[1].mine = true;
  delete c.greens[1].est;
  const back = unpack(JSON.parse(JSON.stringify(pack(c))));
  assert.ok(back.greens[0].est);
  assert.ok(back.greens[1].mine && !back.greens[1].est);
  assert.equal(back.greens.length, 2);
  // a course saved before this version: holes with no green at all
  const old = pack(c);
  old.greens = [];
  old.holes.forEach((h) => (h.green = -1));
  const up = unpack(JSON.parse(JSON.stringify(old)));
  assert.equal(up.greens.length, 2);
  assert.ok(up.holes.every((h) => h.green >= 0 && up.greens[h.green].est));
});

test('reloading a course keeps the tees and greens the player set', () => {
  const old = parseCourse(linesOnly(), ENTRY);
  // the player stood on hole 1's real green, 12 m right of the line's end, and on a new tee
  const myGreen = ll(12, 338);
  old.greens[old.holes[0].green] = { poly: typicalGreen(myGreen, old.holes[0].path[0]), center: myGreen, mine: true };
  old.holes[0].greenMine = true;
  old.holes[0].path = [ll(-5, -20), myGreen];
  old.holes[0].teeMine = true;
  const fresh = keepMine(parseCourse(linesOnly(), ENTRY), unpack(pack(old)));
  const h1 = fresh.holes[0];
  assert.ok(h1.greenMine && h1.teeMine);
  assert.ok(distance(fresh.greens[h1.green].center, myGreen) < 0.5, 'my green kept');
  assert.ok(fresh.greens[h1.green].mine);
  assert.ok(distance(h1.path[0], ll(-5, -20)) < 0.5, 'my tee kept');
  assert.equal(fresh.greens.length, 2, 'the estimate was replaced, not left behind');
  assert.ok(Math.abs(h1.lengthM - distance(ll(-5, -20), myGreen)) < 0.5);
  // hole 2's bends survive untouched
  assert.equal(fresh.holes[1].path.length, 3);

  // once someone draws the real green on the map, it wins over the player's typical shape
  const j = linesOnly();
  j.elements.push({ type: 'way', id: 21, tags: { golf: 'green' }, geometry: typicalGreen(ll(10, 340)).map((p) => ({ lat: p.lat, lon: p.lon })) });
  const fresh2 = keepMine(parseCourse(j, ENTRY), unpack(pack(old)));
  const g = fresh2.greens[fresh2.holes[0].green];
  assert.ok(!g.mine && !g.est, 'drawn green used');
  assert.ok(pointInPolygon(myGreen, g.poly));
});

test('holes the player mapped on a course with nothing on the map survive a reload', () => {
  const old = { id: 'way/1', name: 'X', greens: [{ poly: typicalGreen(ll(0, 300)), center: ll(0, 300), mine: true }], holes: [{ number: 3, par: 4, path: [ll(0, 0), ll(0, 300)], green: 0, teeMine: true, greenMine: true, lengthM: 300 }] };
  const blank = { id: 'way/1', name: 'X', greens: [], holes: Array.from({ length: 18 }, (_, i) => ({ ref: String(i + 1), number: i + 1, par: 4, path: [], lengthM: 0, green: -1 })) };
  const fresh = keepMine(blank, old);
  const h3 = fresh.holes.find((h) => h.number === 3);
  assert.equal(h3.path.length, 2);
  assert.ok(Math.abs(h3.lengthM - 300) < 1);
  assert.ok(fresh.greens[h3.green].mine);
});

test('a point a given distance back along a dog-leg', async () => {
  const { alongFromEnd } = await import('../js/lib/geo.js');
  const path = [ll(0, 0), ll(0, 300), ll(150, 300)]; // 300 m up, then 150 m right
  assert.ok(distance(alongFromEnd(path, 100), ll(50, 300)) < 0.5);
  assert.ok(distance(alongFromEnd(path, 200), ll(0, 250)) < 0.5);
  assert.ok(distance(alongFromEnd(path, 900), ll(0, 0)) < 0.5, 'past the tee: the tee');
  assert.ok(distance(alongFromEnd(path, 0), ll(150, 300)) < 0.5);
});
