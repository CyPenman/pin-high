// Golf courses from OpenStreetMap (© OpenStreetMap contributors, ODbL) via the Overpass API.
// Mappers draw holes (tee-to-green lines with par), greens, tees, fairways, bunkers and water
// for many courses; this turns that into a course the app can play.
import { distance, distanceToPolygon, pointInPolygon, centroid, bearing, bounds, projector } from './geo.js';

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
      const j = await res.json();
      // Overpass reports timeouts and overload as a remark with no elements
      if (j.remark && !(j.elements || []).length && /error|timed out|out of memory/i.test(j.remark)) throw new Error('Map server is busy');
      return j;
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

export function bboxQuery(b) {
  const box = `${b.s},${b.w},${b.n},${b.e}`;
  return `[out:json][timeout:60];(way["golf"](${box});relation["golf"](${box});node["golf"](${box});way["natural"="water"](${box}););out geom;`;
}

/**
 * Load a course's features: everything inside its boundary. If Overpass has no area for the
 * boundary (unnamed or freshly mapped courses), fall back to the boundary's bounding box and
 * keep what lies inside the outline.
 */
export async function loadCourse(entry, fetchImpl) {
  const j = await overpass(courseQuery(entry.id), fetchImpl);
  const course = parseCourse(j, entry);
  if (course.holes.length || !course.boundary) return course;
  const pad = 0.0006; // about 60 m
  const b = bounds(course.boundary);
  const j2 = await overpass(bboxQuery({ s: b.s - pad, w: b.w - pad, n: b.n + pad, e: b.e + pad }), fetchImpl);
  const inside = (pts) => pts.some((p) => pointInPolygon(p, course.boundary));
  const keep = (j2.elements || []).filter((e) => {
    if (e.type === 'node') return inside([e]);
    if (e.type === 'way') return e.geometry && inside(e.tags?.golf === 'hole' ? [e.geometry[0], e.geometry[e.geometry.length - 1]] : e.geometry);
    if (e.type === 'relation') return (e.members || []).some((m) => m.geometry && inside(m.geometry));
    return false;
  });
  const [ctype, cid] = entry.id.split('/');
  const courseEl = (j.elements || []).find((e) => e.type === ctype && String(e.id) === cid);
  return parseCourse({ elements: [courseEl, ...keep].filter(Boolean) }, entry);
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
      // only when the line really starts on a green: a tee often sits beside the last green
      if (sd < 8 && sd < gd) {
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
  return estimateGreens({
    id: entry.id,
    name: entry.name,
    center,
    boundary,
    fetchedAt: Date.now(),
    holes: uniq,
    greens,
    ...Object.fromEntries(Object.entries(feats).filter(([k]) => k !== 'greens')),
    pins,
  });
}

// A typical green: about 28 m deep and 24 m across.
const GREEN_DEPTH = 14;
const GREEN_WIDTH = 12;

/**
 * A green of typical size centred on `center`, its long axis pointing back along the line
 * from `from` (the tee, or the last bend of the hole) when given.
 */
export function typicalGreen(center, from = null) {
  const pr = projector(center);
  let dx = 0;
  let dy = 1;
  if (from) {
    const [x, y] = pr.xy(from);
    const L = Math.hypot(x, y);
    if (L > 1) {
      dx = -x / L;
      dy = -y / L;
    }
  }
  const poly = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * 2 * Math.PI;
    const along = Math.cos(a) * GREEN_DEPTH;
    const across = Math.sin(a) * GREEN_WIDTH;
    return pr.ll([dx * along + dy * across, dy * along - dx * across]);
  });
  poly.push(poly[0]);
  return poly;
}

/**
 * Holes drawn as a line with no green outline on the map: put a typical green at the end of
 * the line (where mappers put the middle of the green), marked as an estimate, so front and
 * back yardages can be worked out. Holes that already have a green are left alone.
 */
export function estimateGreens(course) {
  for (const h of course.holes) {
    if (h.green >= 0 || !h.path || h.path.length < 2) continue;
    const end = h.path[h.path.length - 1];
    course.greens.push({ poly: typicalGreen(end, h.path[h.path.length - 2]), center: { lat: end.lat, lon: end.lon }, est: true });
    h.green = course.greens.length - 1;
  }
  return course;
}

/** Length of a hole along its line. */
export function pathLength(path) {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += distance(path[i - 1], path[i]);
  return len;
}

/**
 * Reloading a course from the map: keep the tees and greens the player set by standing on
 * them. A green they set gives way to one the map now has within 25 m (a drawn outline beats
 * a typical shape); otherwise it replaces the map's estimate.
 */
export function keepMine(fresh, old) {
  if (!old) return fresh;
  for (const oh of old.holes || []) {
    const ot = oh.teeMine && oh.path?.length ? oh.path[0] : null;
    const og = oh.greenMine && oh.green >= 0 ? old.greens[oh.green] : null;
    if (!ot && !og) continue;
    let nh = fresh.holes.find((x) => x.number === oh.number);
    if (!nh) {
      nh = { ref: String(oh.number), number: oh.number, par: oh.par || 4, hcp: oh.hcp ?? null, path: [], lengthM: 0, green: -1 };
      fresh.holes.push(nh);
      fresh.holes.sort((a, b) => a.number - b.number);
    }
    let end = nh.path.length >= 2 ? nh.path[nh.path.length - 1] : null;
    if (og) {
      let gi = fresh.greens.findIndex((g) => !g.est && !g.mine && (pointInPolygon(og.center, g.poly) || distanceToPolygon(og.center, g.poly) < 25));
      if (gi < 0) {
        const mine = { poly: og.poly, center: og.center, mine: true };
        if (nh.green >= 0 && fresh.greens[nh.green].est) {
          gi = nh.green;
          fresh.greens[gi] = mine;
        } else {
          fresh.greens.push(mine);
          gi = fresh.greens.length - 1;
        }
      }
      nh.green = gi;
      nh.greenMine = true;
      end = fresh.greens[gi].center;
    }
    const start = ot || (nh.path.length >= 2 || nh.teeOnly ? nh.path[0] : null);
    if (ot) nh.teeMine = true;
    const middle = nh.path.length >= 2 ? nh.path.slice(1, -1) : [];
    nh.path = start && end ? [start, ...middle, end] : start ? [start] : end ? [end] : [];
    nh.teeOnly = !!start && !end;
    nh.lengthM = start && end ? pathLength(nh.path) : 0;
  }
  return fresh;
}

/** Compact a course for storage (6-decimal [lat, lon] pairs) and back. */
export function pack(course) {
  const P = (poly) => poly.map((p) => [r6(p.lat), r6(p.lon)]);
  return {
    ...course,
    v: 1,
    boundary: course.boundary ? P(course.boundary) : null,
    holes: course.holes.map((h) => ({ ...h, path: P(h.path) })),
    greens: course.greens.map((g) => ({ poly: P(g.poly), center: [r6(g.center.lat), r6(g.center.lon)], ...(g.est ? { est: true } : {}), ...(g.mine ? { mine: true } : {}) })),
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
  // courses saved before greens were estimated get them now
  return estimateGreens({
    ...c,
    boundary: c.boundary ? U(c.boundary) : null,
    holes: c.holes.map((h) => ({ ...h, path: U(h.path) })),
    greens: c.greens.map((g) => ({ poly: U(g.poly), center: { lat: g.center[0], lon: g.center[1] }, ...(g.est ? { est: true } : {}), ...(g.mine ? { mine: true } : {}) })),
    tees: c.tees.map(U),
    fairways: c.fairways.map(U),
    bunkers: c.bunkers.map(U),
    water: c.water.map(U),
    rough: c.rough.map(U),
    range: c.range.map(U),
  });
}

/** The hole whose green or tee is nearest a point (for jumping to the right hole). */
export function nearestHole(course, p) {
  let best = null;
  for (const h of course.holes) {
    const tee = h.path[0];
    if (!tee) continue;
    const d = distance(p, tee);
    if (!best || d < best.d) best = { h, d };
  }
  return best ? best.h : null;
}

/** Green target for a hole: the mapped green's centre, else the end of the hole line. */
export function holeTarget(course, hole) {
  const g = hole.green >= 0 ? course.greens[hole.green] : null;
  return { green: g, point: g ? g.center : hole.path[hole.path.length - 1] || course.center };
}

/** Blank holes for a course the player maps themselves as they play. */
export function blankHoles(n = 18) {
  return Array.from({ length: n }, (_, i) => ({ ref: String(i + 1), number: i + 1, par: 4, hcp: null, path: [], lengthM: 0, green: -1 }));
}

/** Bearing of the hole from tee to green (for drawing it pointing up the screen). */
export function holeBearing(course, hole) {
  return bearing(hole.path[0], holeTarget(course, hole).point);
}
