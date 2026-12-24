// Geometry on the course: distances, bearings, a local flat projection and polygon helpers.
// Points are {lat, lon}. Local x/y are metres east/north of an origin.

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Great-circle distance, metres. */
export function distance(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Initial bearing a→b, degrees clockwise from north. */
export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Flat projection around an origin: fine over a golf course (errors ≪ 1 m). */
export function projector(origin) {
  const kx = (Math.PI / 180) * R * Math.cos(rad(origin.lat));
  const ky = (Math.PI / 180) * R;
  return {
    xy: (p) => [(p.lon - origin.lon) * kx, (p.lat - origin.lat) * ky],
    ll: ([x, y]) => ({ lat: origin.lat + y / ky, lon: origin.lon + x / kx }),
  };
}

/** Area-weighted centroid of a polygon given as [[x,y],...] (open or closed ring). */
export function centroidXY(ring) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % n];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const sx = ring.reduce((s, p) => s + p[0], 0) / n;
    const sy = ring.reduce((s, p) => s + p[1], 0) / n;
    return [sx, sy];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function centroid(poly) {
  const origin = poly[0];
  const pr = projector(origin);
  return pr.ll(centroidXY(poly.map(pr.xy)));
}

export function pointInRingXY([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p, poly) {
  const pr = projector(p);
  return pointInRingXY([0, 0], poly.map(pr.xy));
}

/** Distance from a point to a segment, all in xy. */
function segDist([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Distance (m) from a point to the nearest edge of a polygon; 0 inside. */
export function distanceToPolygon(p, poly) {
  const pr = projector(p);
  const ring = poly.map(pr.xy);
  if (pointInRingXY([0, 0], ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, segDist([0, 0], ring[i], ring[(i + 1) % ring.length]));
  return best;
}

/**
 * Front, middle and back of a green along the line from the player through its centre.
 * Returns distances in metres. If the line misses the outline (odd shapes), front/back
 * fall back to the nearest and farthest outline points.
 */
export function greenDepths(player, green) {
  const pr = projector(player);
  const ring = green.map(pr.xy);
  const c = centroidXY(ring);
  const len = Math.hypot(c[0], c[1]) || 1;
  const ux = c[0] / len;
  const uy = c[1] / len;
  const hits = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    // solve t·u = a + s·(b − a)
    const ex = bx - ax;
    const ey = by - ay;
    const den = ux * ey - uy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (ax * ey - ay * ex) / den;
    const s = (ax * uy - ay * ux) / den;
    if (s >= 0 && s <= 1 && t > 0) hits.push(t);
  }
  let front;
  let back;
  if (hits.length >= 2) {
    front = Math.min(...hits);
    back = Math.max(...hits);
  } else {
    const ds = ring.map(([x, y]) => x * ux + y * uy);
    front = Math.min(...ds);
    back = Math.max(...ds);
  }
  return { front, middle: len, back, center: pr.ll(c) };
}

/**
 * Where a hazard sits along the line from a player to a target: distance to reach it and to
 * carry it, measured along the line, for the part of it within `corridor` metres of the line.
 */
export function hazardAlong(player, target, poly, corridor = 35) {
  const pr = projector(player);
  const [tx, ty] = pr.xy(target);
  const L = Math.hypot(tx, ty) || 1;
  const ux = tx / L;
  const uy = ty / L;
  const ring = poly.map(pr.xy);
  // sample the outline densely so long edges count
  const pts = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  let reach = Infinity;
  let carry = -Infinity;
  let side = 0;
  for (const [x, y] of pts) {
    const along = x * ux + y * uy;
    const off = -x * uy + y * ux; // + = left of the line
    if (Math.abs(off) > corridor || along < 0 || along > L + 30) continue;
    reach = Math.min(reach, along);
    carry = Math.max(carry, along);
    side += off;
  }
  if (!Number.isFinite(reach)) return null;
  return { reach, carry, side: side > 0 ? 'left' : 'right' };
}

/** Bounding box of many points. */
export function bounds(points) {
  let s = 90;
  let w = 180;
  let n = -90;
  let e = -180;
  for (const p of points) {
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
    w = Math.min(w, p.lon);
    e = Math.max(e, p.lon);
  }
  return { s, w, n, e };
}

/**
 * The point a given distance back along a line from its end (the green), measured along
 * the line; past the start, the start itself.
 */
export function alongFromEnd(path, d) {
  let left = Math.max(0, d);
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i];
    const b = path[i - 1];
    const seg = distance(a, b);
    if (left <= seg) {
      const f = seg ? left / seg : 0;
      return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
    }
    left -= seg;
  }
  return path[0];
}
