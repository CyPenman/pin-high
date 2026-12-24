import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smartDistances, measuredShots, rollShare, normalise } from '../js/lib/distances.js';
import { fitBag, refAirFrom, REF_PRESETS, SAMPLE_BAG } from '../js/lib/clubs.js';
import { projector } from '../js/lib/geo.js';
import { YD, MPH } from '../js/lib/flight.js';

const ref = REF_PRESETS.mild;
const refAir = refAirFrom(ref);
const clubs = fitBag(SAMPLE_BAG.map(([typeId, yd]) => ({ typeId, carryM: yd * YD })), ref);
const O = { lat: 56.3, lon: -2.8 };
const pr = projector(O);
const at = (north) => ({ ...pr.ll([0, north]), acc: 4 });
const calmWx = { tempC: 15, pressureHpa: 1013.25, rhPct: 70, windMs: 0, windFromDeg: 0 };

/** A round of 7-iron shots due north, each travelling `yds`, in the given weather. */
function round(ydsList, wx = calmWx, club = '7i') {
  const holes = ydsList.map((yds, i) => ({
    number: i + 1,
    par: 4,
    shots: [
      { lie: 'fairway', distM: 160 * YD, club, pos: at(0), wx },
      { lie: 'green', distM: 6 * 0.3048, pos: at(yds * YD) },
    ],
  }));
  return { id: 'r', date: '2026-12-20T10:00:00Z', holes };
}

test('only full shots with a club and two GPS fixes are measured', () => {
  const r = round([150]);
  r.holes[0].shots.unshift({ lie: 'sand', distM: 200 * YD, club: '5i', pos: at(-150 * YD) });
  const m = measuredShots([r]);
  assert.equal(m.length, 1);
  assert.ok(Math.abs(m[0].total / YD - 150) < 0.5);
});

test('calm-day shots come back as their own distance less roll', () => {
  const rows = smartDistances([round([150, 152, 154])], clubs, refAir, 'normal');
  const seven = rows.find((x) => x.club.typeId === '7i');
  assert.equal(seven.shots, 3);
  assert.ok(Math.abs(seven.total / YD - 152) < 0.5);
  // 15 °C at sea level is the reference, so still air changes little
  assert.ok(Math.abs(seven.still / YD - 152) < 1.5, `still ${seven.still / YD}`);
  assert.ok(Math.abs(seven.carry / YD - 152 * (1 - rollShare('7i'))) < 1.5);
});

test('shots into a headwind are scaled up to still air', () => {
  const into = { ...calmWx, windMs: 10 * MPH, windFromDeg: 0 }; // from the north, shots go north
  const rows = smartDistances([round([130, 132, 134], into)], clubs, refAir);
  const seven = rows.find((x) => x.club.typeId === '7i');
  assert.ok(seven.still > seven.total * 1.08, `still ${seven.still / YD} vs total ${seven.total / YD}`);
  const shot = { total: 130 * YD, bearing: 0, wx: into };
  assert.ok(normalise(shot, clubs.find((c) => c.typeId === '7i'), refAir) > 140 * YD);
});

test('mishits are left out, and a suggestion needs three shots and a real difference', () => {
  const rows = smartDistances([round([80, 160, 161, 162])], clubs, refAir, 'soft');
  const seven = rows.find((x) => x.club.typeId === '7i');
  assert.equal(seven.dropped, 1, 'the 80-yard duff is dropped');
  assert.equal(seven.shots, 3);
  assert.ok(seven.suggest && seven.suggest / YD > 155, 'suggests a longer 7-iron');
  const few = smartDistances([round([160, 161])], clubs, refAir).find((x) => x.club.typeId === '7i');
  assert.equal(few.suggest, null);
});

test('roll share grows with firm ground and longer clubs', () => {
  assert.ok(rollShare('dr', 'firm') > rollShare('dr', 'soft'));
  assert.ok(rollShare('dr') > rollShare('7i'));
  assert.ok(rollShare('7i') > rollShare('sw'));
});
