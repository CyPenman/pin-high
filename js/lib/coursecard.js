// A course's scorecard details: par and stroke index per hole, and its rated tees. Values
// mapped in OpenStreetMap are the starting point; anything the player sets is kept on top,
// so reloading the map never loses it.
import * as store from './store.js';

function overrides() {
  return store.get('cards', {});
}

/** {tees:[{name, rating, slope, par}], holes:[{number, par, si, lengthM}]} for a course. */
export function card(course) {
  const o = overrides()[course.id] || {};
  const oh = o.holes || {};
  const holes = course.holes.map((x) => ({
    number: x.number,
    par: oh[x.number]?.par ?? x.par ?? 4,
    si: oh[x.number]?.si ?? x.hcp ?? null,
    lengthM: x.lengthM,
  }));
  return { tees: o.tees || [], holes };
}

export function saveHole(courseId, number, patch) {
  const all = overrides();
  const o = all[courseId] || {};
  o.holes = { ...(o.holes || {}), [number]: { ...(o.holes?.[number] || {}), ...patch } };
  all[courseId] = o;
  store.set('cards', all);
}

export function saveTees(courseId, tees) {
  const all = overrides();
  all[courseId] = { ...(all[courseId] || {}), tees };
  store.set('cards', all);
}

/** Which holes lack a stroke index (Stableford and handicaps need them). */
export function missingSI(holes) {
  return holes.filter((x) => !x.si).map((x) => x.number);
}
