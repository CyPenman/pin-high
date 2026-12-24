// Golf courses from OpenStreetMap (© OpenStreetMap contributors, ODbL) via the Overpass API.
// Mappers draw holes (tee-to-green lines with par), greens, tees, fairways, bunkers and water
// for many courses; this turns that into a course the app can play.
import { distance, distanceToPolygon, pointInPolygon, centroid, bearing } from './geo.js';

export const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function overpass(query, fetchImpl = globalThis.fetch) {
  let lastErr = null;
  for (const url of OVERPASS) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`Map server said ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Map server unavailable');
}

export function nearbyQuery(lat, lon, radiusM) {
  return `[out:json][timeout:25];(way["leisure"="golf_course"](around:${radiusM},${lat},${lon});relation["leisure"="golf_course"](around:${radiusM},${lat},${lon}););out tags center;`;
}

/** Courses near a point, nearest first. */
export async function findCourses(lat, lon, radiusM = 20000, fetchImpl) {
  const j = await overpass(nearbyQuery(lat, lon, radiusM), fetchImpl);
  return parseCourseList(j, { lat, lon });
}

export function parseCourseList(j, from) {
  const out = [];
  for (const e of j.elements || []) {
    const c = e.center || (e.lat != null ? { lat: e.lat, lon: e.lon } : null);
    if (!c) continue;
    const t = e.tags || {};
    out.push({
      id: `${e.type}/${e.id}`,
      name: t.name || t['name:en'] || 'Unnamed golf course',
      holes: t.holes ? parseInt(t.holes, 10) : null,
      center: { lat: c.lat, lon: c.lon },
      km: from ? distance(from, c) / 1000 : null,
      town: t['addr:city'] || t['addr:town'] || t['addr:village'] || '',
    });
  }
  return out.sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
}

export function courseQuery(id) {
  const [type, num] = id.split('/');
  const sel = type === 'relation' ? `rel(${num})` : `way(${num})`;
  return `[out:json][timeout:60];${sel}->.c;.c out geom;.c map_to_area->.a;(way["golf"](area.a);relation["golf"](area.a);node["golf"](area.a);way["natural"="water"](area.a););out geom;`;
}

/** Load a course's features. */
export async function loadCourse(entry, fetchImpl) {
  const j = await overpass(courseQuery(entry.id), fetchImpl);
  return parseCourse(j, entry);
}

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const pt = (g) => ({ lat: g.lat, lon: g.lon });

/** Join way fragments (relation members) into closed rings. */
export function assembleRings(lines) {
  const rings = [];
  const pool = lines.filter((l) => l.length >= 2).map((l) => l.slice());
  const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
  while (pool.length) {
    let ring = pool.shift();
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i];
        const end = ring[ring.length - 1];
        if (same(end, l[0])) ring = ring.concat(l.slice(1));
        else if (same(end, l[l.length - 1])) ring = ring.concat(l.slice(0, -1).reverse());
        else continue;
        pool.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

function polygonsOf(e) {
  if (e.type === 'way' && e.geometry && e.geometry.length >= 3) return [e.geometry.map(pt)];
  if (e.type === 'relation' && e.members) {
    const outers = e.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry.map(pt));
    return assembleRings(outers);
  }
  return [];
}

const KIND = {
  green: 'greens',
  tee: 'tees',
  fairway: 'fairways',
  bunker: 'bunkers',
  water_hazard: 'water',
  lateral_water_hazard: 'water',
  rough: 'rough',
  driving_range: 'range',
};

/** Turn an Overpass response into the app's course model. */
export function parseCourse(j, entry) {
  const feats = { greens: [], tees: [], fairways: [], bunkers: [], water: [], rough: [], range: [] };
  const holeWays = [];
  const pins = [];
  let boundary = null;
  const [ctype, cid] = entry.id.split('/');
  for (const e of j.elements || []) {
    const t = e.tags || {};
    if (e.type === ctype && String(e.id) === cid) {
      const polys = polygonsOf(e);
      if (polys.length) boundary = polys[0];
      continue;
    }
    if (t.golf === 'hole' && e.type === 'way' && e.geometry) {
      holeWays.push({ tags: t, path: e.geometry.map(pt) });
      continue;
    }
    if (t.golf === 'pin' && e.type === 'node') {
      pins.push({ lat: e.lat, lon: e.lon, ref: t.ref || null });
      continue;
    }
    const kind = KIND[t.golf] || (t.natural === 'water' ? 'water' : null);
    if (!kind) continue;
    for (const poly of polygonsOf(e)) feats[kind].push(poly);
  }

  const greens = feats.greens.map((poly) => ({ poly, center: centroid(poly) }));
  const holes = [];
  for (const hw of holeWays) {
    const ref = hw.tags.ref || hw.tags.name || '';
    const num = parseInt(String(ref).replace(/[^0-9]/g, ''), 10);
    const path = hw.path;
    const end = path[path.length - 1];
    const start = path[0];
    // the green at the end of the line: one containing the end point, else the nearest
    let gi = -1;
    let gd = Infinity;
    greens.forEach((g, i) => {
      const d = pointInPolygon(end, g.poly) ? 0 : distanceToPolygon(end, g.poly);
      if (d < gd) {
        gd = d;
        gi = i;
      }
    });
    // some mappers draw the line green-to-tee; flip it if the start is the one on a green
    let flipped = false;
    if (gi >= 0 && gd > 25) {
      let sd = Infinity;
      let si = -1;
      greens.forEach((g, i) => {
        const d = pointInPolygon(start, g.poly) ? 0 : distanceToPolygon(start, g.poly);
        if (d < sd) {
          sd = d;
          si = i;
        }
      });
      if (sd < gd) {
        flipped = true;
        gi = si;
        gd = sd;
      }
    }
    const p = flipped ? path.slice().reverse() : path;
    let len = 0;
    for (let i = 1; i < p.length; i++) len += distance(p[i - 1], p[i]);
    holes.push({
      ref: String(ref),
      number: Number.isFinite(num) ? num : null,
      par: parseInt(hw.tags.par, 10) || null,
      hcp: parseInt(hw.tags.handicap || hw.tags.hcp || hw.tags.stroke_index, 10) || null,
      path: p,
      lengthM: len,
      green: gi >= 0 && gd < 60 ? gi : -1,
    });
  }
  // number unnamed holes by order, keep the rest sorted; drop duplicates (two courses sharing
  // the boundary, or a hole drawn twice) by keeping the first of each number
  holes.sort((a, b) => (a.number ?? 999) - (b.number ?? 999));
  const seen = new Set();
  const uniq = [];
  for (const h of holes) {
    if (h.number != null && seen.has(h.number)) continue;
    if (h.number != null) seen.add(h.number);
    uniq.push(h);
  }
  uniq.forEach((h, i) => {
    if (h.number == null) h.number = i + 1;
    if (!h.par && h.lengthM) h.par = h.lengthM < 230 ? 3 : h.lengthM < 430 ? 4 : 5; // guess from length (m)
  });

  const center = boundary ? centroid(boundary) : entry.center;
  return {
    id: entry.id,
    name: entry.name,
    center,
    boundary,
    fetchedAt: Date.now(),
    holes: uniq,
    greens,
    ...Object.fromEntries(Object.entries(feats).filter(([k]) => k !== 'greens')),
    pins,
  };
}

/** Compact a course for storage (6-decimal [lat, lon] pairs) and back. */
export function pack(course) {
  const P = (poly) => poly.map((p) => [r6(p.lat), r6(p.lon)]);
  return {
    ...course,
    v: 1,
    boundary: course.boundary ? P(course.boundary) : null,
    holes: course.holes.map((h) => ({ ...h, path: P(h.path) })),
    greens: course.greens.map((g) => ({ poly: P(g.poly), center: [r6(g.center.lat), r6(g.center.lon)] })),
    tees: course.tees.map(P),
    fairways: course.fairways.map(P),
    bunkers: course.bunkers.map(P),
    water: course.water.map(P),
    rough: course.rough.map(P),
    range: course.range.map(P),
  };
}
export function unpack(c) {
  if (!c || c.v !== 1) return c;
  const U = (poly) => poly.map(([lat, lon]) => ({ lat, lon }));
  return {
    ...c,
    boundary: c.boundary ? U(c.boundary) : null,
    holes: c.holes.map((h) => ({ ...h, path: U(h.path) })),
    greens: c.greens.map((g) => ({ poly: U(g.poly), center: { lat: g.center[0], lon: g.center[1] } })),
    tees: c.tees.map(U),
    fairways: c.fairways.map(U),
    bunkers: c.bunkers.map(U),
    water: c.water.map(U),
    rough: c.rough.map(U),
    range: c.range.map(U),
  };
}

/** The hole whose green or tee is nearest a point (for jumping to the right hole). */
export function nearestHole(course, p) {
  let best = null;
  for (const h of course.holes) {
    const tee = h.path[0];
    const d = distance(p, tee);
    if (!best || d < best.d) best = { h, d };
  }
  return best ? best.h : null;
}

/** Green target for a hole: the mapped green's centre, else the end of the hole line. */
export function holeTarget(course, hole) {
  const g = hole.green >= 0 ? course.greens[hole.green] : null;
  return { green: g, point: g ? g.center : hole.path[hole.path.length - 1] };
}

/** Bearing of the hole from tee to green (for drawing it pointing up the screen). */
export function holeBearing(course, hole) {
  return bearing(hole.path[0], holeTarget(course, hole).point);
}
