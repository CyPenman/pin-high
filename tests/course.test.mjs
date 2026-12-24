import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, bearing, greenDepths, hazardAlong, pointInPolygon, distanceToPolygon, projector } from '../js/lib/geo.js';
import { parseCourse, parseCourseList, assembleRings, pack, unpack, holeTarget, nearestHole, courseQuery, nearbyQuery } from '../js/lib/osm.js';
import { courseResponse, courseListResponse, forecastResponse, ORIGIN } from './fixtures.mjs';
import { parseWeather, conditionsNow, weatherUrl, describeCode } from '../js/lib/weather.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('distance and bearing', () => {
  near(distance({ lat: 56, lon: -3 }, { lat: 57, lon: -3 }), 111195, 200, 'one degree of latitude');
  near(bearing({ lat: 56, lon: -3 }, { lat: 56, lon: -2.9 }), 90, 0.1, 'due east');
  near(bearing({ lat: 56, lon: -3 }, { lat: 55.9, lon: -3 }), 180, 0.1, 'due south');
});

test('front, middle and back of a round green', () => {
  const pr = projector(ORIGIN);
  const ring = Array.from({ length: 36 }, (_, i) => pr.ll([Math.cos((i / 36) * 2 * Math.PI) * 15, 150 + Math.sin((i / 36) * 2 * Math.PI) * 15]));
  const d = greenDepths(ORIGIN, ring);
  near(d.front, 135, 0.6, 'front');
  near(d.middle, 150, 0.6, 'middle');
  near(d.back, 165, 0.6, 'back');
  assert.ok(pointInPolygon(pr.ll([0, 150]), ring));
  near(distanceToPolygon(ORIGIN, ring), 135, 0.6, 'to the edge');
});

test('hazard reach and carry along the line', () => {
  const pr = projector(ORIGIN);
  const target = pr.ll([0, 200]);
  const bunker = [pr.ll([5, 100]), pr.ll([15, 100]), pr.ll([15, 120]), pr.ll([5, 120])];
  const hz = hazardAlong(ORIGIN, target, bunker, 30);
  near(hz.reach, 100, 1, 'reach');
  near(hz.carry, 120, 1, 'carry');
  assert.equal(hz.side, 'right');
  assert.equal(hazardAlong(ORIGIN, target, [pr.ll([80, 100]), pr.ll([90, 100]), pr.ll([90, 120])], 30), null, 'well wide');
});

test('relation fragments join into rings', () => {
  const a = { lat: 0, lon: 0 };
  const b = { lat: 0, lon: 1 };
  const c = { lat: 1, lon: 1 };
  const d = { lat: 1, lon: 0 };
  const rings = assembleRings([
    [a, b, c],
    [a, d, c], // reversed fragment
  ]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 5);
});

test('course parsing: holes, greens, flipped lines, relations, pars', () => {
  const c = parseCourse(courseResponse(), { id: 'way/4242', name: 'Seaward Links', center: ORIGIN });
  assert.equal(c.holes.length, 4);
  assert.deepEqual(
    c.holes.map((x) => x.number),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    c.holes.map((x) => x.par),
    [4, 3, 5, 4],
  );
  assert.equal(c.greens.length, 4, 'four greens, one from a multipolygon');
  for (const hole of c.holes) {
    assert.ok(hole.green >= 0, `hole ${hole.number} has a green`);
    const t = holeTarget(c, hole);
    assert.ok(distance(t.point, hole.path[hole.path.length - 1]) < 20, `hole ${hole.number} line ends at its green`);
  }
  // hole 3 was drawn green-to-tee: it must now start at the tee
  const h3 = c.holes[2];
  assert.ok(distance(h3.path[0], c.holes[1].path[c.holes[1].path.length - 1]) < 60, 'hole 3 starts near the 2nd green');
  assert.ok(h3.lengthM > 450, `hole 3 length ${h3.lengthM}`);
  assert.equal(c.bunkers.length, 9);
  assert.equal(c.water.length, 1);
  assert.equal(c.pins.length, 1);
  assert.ok(c.boundary && c.boundary.length === 5);
  // round trip through storage
  const back = unpack(JSON.parse(JSON.stringify(pack(c))));
  assert.equal(back.holes.length, 4);
  near(back.holes[0].path[0].lat, c.holes[0].path[0].lat, 1e-6, 'packed coordinates');
  assert.equal(nearestHole(back, c.holes[1].path[0]).number, 2);
});

test('course list is sorted by distance', () => {
  const list = parseCourseList(courseListResponse(), ORIGIN);
  assert.equal(list[0].name, 'Seaward Links');
  assert.equal(list[0].id, 'way/4242');
  assert.equal(list[1].id, 'relation/77');
  assert.ok(list[0].km < list[1].km);
});

test('overpass queries name the course and the radius', () => {
  assert.match(courseQuery('relation/77'), /rel\(77\)/);
  assert.match(courseQuery('way/4242'), /way\(4242\)/);
  assert.match(nearbyQuery(56, -2, 20000), /around:20000,56,-2/);
});

test('weather parsing and "now"', () => {
  const now = Date.now();
  const w = parseWeather(forecastResponse(now), now);
  assert.equal(w.current.tempC, 6.4);
  assert.equal(w.current.windFromDeg, 236);
  assert.equal(w.hourly.length, 72);
  assert.equal(conditionsNow(w, now).source, 'live');
  const later = conditionsNow(w, now + 5 * 3600e3);
  assert.equal(later.source, 'forecast');
  assert.ok(Math.abs(later.t - (now + 5 * 3600e3)) <= 1800e3);
  assert.equal(conditionsNow(w, now + 5 * 864e5), null, 'beyond the forecast');
  assert.match(weatherUrl(56.1, -2.2), /wind_speed_unit=ms/);
  assert.equal(describeCode(61), 'Light rain');
});

test('best time to play prefers calm, dry daylight hours', async () => {
  const { playWindows } = await import('../js/lib/weather.js');
  const now = Date.UTC(2026, 11, 26, 6, 0);
  const hourly = Array.from({ length: 48 }, (_, i) => {
    const t = now + i * 3600e3;
    const hr = new Date(t).getHours();
    const calm = hr >= 11 && hr <= 14 && i < 24;
    return { t, tempC: 8, windMs: calm ? 2 : 9, gustMs: calm ? 4 : 15, pop: calm ? 5 : 40, precip: 0, code: 3, windFromDeg: 240 };
  });
  const pw = playWindows({ hourly }, now);
  assert.ok(pw.best, 'a window is found');
  const start = new Date(pw.best.start).getHours();
  assert.ok(start >= 11 && start <= 12, `starts ${start}h`);
  assert.ok(pw.hours.every((x) => new Date(x.t).getHours() >= 7 && new Date(x.t).getHours() <= 19));
});

test('loading falls back to the bounding box when the area index has nothing', async () => {
  const { loadCourse } = await import('../js/lib/osm.js');
  const full = courseResponse();
  const courseEl = full.elements.find((e) => e.id === 4242);
  // a neighbouring course's green just outside the boundary must be left out
  const stray = { type: 'way', id: 9, tags: { golf: 'green' }, geometry: [{ lat: 56.3, lon: -2.9 }, { lat: 56.3001, lon: -2.9 }, { lat: 56.3001, lon: -2.9001 }, { lat: 56.3, lon: -2.9 }] };
  const bodies = [];
  const fetchImpl = async (url, init) => {
    const q = decodeURIComponent(init.body);
    bodies.push(q);
    const json = q.includes('map_to_area') ? { elements: [courseEl], remark: '' } : { elements: [...full.elements.filter((e) => e.id !== 4242), stray] };
    return { ok: true, json: async () => json };
  };
  const c = await loadCourse({ id: 'way/4242', name: 'Seaward Links', center: ORIGIN }, fetchImpl);
  assert.equal(bodies.length, 2, 'two queries');
  assert.match(bodies[1], /way\["golf"\]\(\d/);
  assert.equal(c.holes.length, 4);
  assert.equal(c.greens.length, 4, 'stray green outside the boundary dropped');
});

test('an Overpass timeout remark is an error, and the second server is tried', async () => {
  const { findCourses } = await import('../js/lib/osm.js');
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (urls.length === 1) return { ok: true, json: async () => ({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' }) };
    return { ok: true, json: async () => courseListResponse() };
  };
  const list = await findCourses(ORIGIN.lat, ORIGIN.lon, 20000, fetchImpl);
  assert.equal(urls.length, 2);
  assert.equal(list[0].name, 'Seaward Links');
});
