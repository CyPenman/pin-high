// A small fictional course ("Seaward Links") in the exact shape the Overpass API returns, so the
// course screen can be tried anywhere, and the tests have a known layout.
import { projector } from './geo.js';

export const DEMO_ORIGIN = { lat: 56.3475, lon: -2.8125 }; // open ground by the sea (fictional course)
const ORIGIN = DEMO_ORIGIN;
const pr = projector(ORIGIN);
const ll = (x, y) => {
  const p = pr.ll([x, y]);
  return { lat: +p.lat.toFixed(7), lon: +p.lon.toFixed(7) };
};

function ellipse(cx, cy, rx, ry, rot = 0, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    pts.push(ll(cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)));
  }
  pts.push(pts[0]);
  return pts;
}

function corridor(ax, ay, bx, by, w) {
  const L = Math.hypot(bx - ax, by - ay);
  const nx = (-(by - ay) / L) * (w / 2);
  const ny = ((bx - ax) / L) * (w / 2);
  const pts = [ll(ax + nx, ay + ny), ll(bx + nx, by + ny), ll(bx - nx, by - ny), ll(ax - nx, ay - ny)];
  pts.push(pts[0]);
  return pts;
}

let nid = 1000;
const way = (tags, geometry) => ({ type: 'way', id: nid++, tags, geometry, nodes: geometry.map(() => nid++) });

// four holes laid out in local metres: [tee x, tee y, green x, green y, par, dogleg?]
const HOLES = [
  { ref: '1', par: 4, tee: [0, 0], green: [60, 360], hcp: 5 },
  { ref: '2', par: 3, tee: [100, 380], green: [150, 540], hcp: 17 },
  { ref: '3', par: 5, tee: [190, 560], green: [480, 950], dog: [230, 790], hcp: 1, flip: true },
  { ref: '4', par: 4, tee: [520, 930], green: [420, 560], hcp: 9, relationGreen: true },
];

export function demoCourseResponse() {
  const elements = [];
  // course boundary (the course element itself)
  const boundary = [ll(-150, -100), ll(700, -100), ll(700, 1100), ll(-150, 1100), ll(-150, -100)];
  elements.push({ type: 'way', id: 4242, tags: { leisure: 'golf_course', name: 'Seaward Links (demo)' }, geometry: boundary });
  for (const hd of HOLES) {
    const [tx, ty] = hd.tee;
    const [gx, gy] = hd.green;
    const pathPts = [hd.tee, ...(hd.dog ? [hd.dog] : []), hd.green].map(([x, y]) => ll(x, y));
    elements.push(way({ golf: 'hole', ref: hd.ref, par: String(hd.par), handicap: String(hd.hcp) }, hd.flip ? pathPts.slice().reverse() : pathPts));
    elements.push(way({ golf: 'tee' }, ellipse(tx, ty, 8, 5)));
    const rot = Math.atan2(gy - ty, gx - tx);
    if (hd.relationGreen) {
      // a multipolygon green split into two member ways
      const ring = ellipse(gx, gy, 17, 13, rot);
      const half = Math.floor(ring.length / 2);
      elements.push({
        type: 'relation',
        id: nid++,
        tags: { type: 'multipolygon', golf: 'green' },
        members: [
          { type: 'way', ref: nid++, role: 'outer', geometry: ring.slice(0, half + 1) },
          { type: 'way', ref: nid++, role: 'outer', geometry: ring.slice(half) },
        ],
      });
    } else {
      elements.push(way({ golf: 'green' }, ellipse(gx, gy, 16, 12, rot)));
    }
    if (hd.par > 3) {
      const [sx, sy] = hd.dog || hd.tee;
      const f0 = hd.dog ? [sx, sy] : [tx + (gx - tx) * 0.45, ty + (gy - ty) * 0.45];
      elements.push(way({ golf: 'fairway' }, corridor(f0[0], f0[1], gx - (gx - f0[0]) * 0.08, gy - (gy - f0[1]) * 0.08, 34)));
      if (hd.dog) elements.push(way({ golf: 'fairway' }, corridor(tx + (sx - tx) * 0.5, ty + (sy - ty) * 0.5, sx, sy, 34)));
    }
    // greenside bunkers left and right
    const nx = -Math.sin(rot);
    const ny = Math.cos(rot);
    elements.push(way({ golf: 'bunker' }, ellipse(gx + nx * 22, gy + ny * 22, 7, 5, rot)));
    elements.push(way({ golf: 'bunker', natural: 'sand' }, ellipse(gx - nx * 22 - Math.cos(rot) * 12, gy - ny * 22 - Math.sin(rot) * 12, 8, 5, rot)));
  }
  // a fairway bunker on hole 1 and a burn across hole 3
  elements.push(way({ golf: 'bunker' }, ellipse(45, 215, 9, 6)));
  elements.push(way({ golf: 'lateral_water_hazard' }, corridor(250, 700, 330, 690, 9)));
  elements.push({ type: 'node', id: nid++, lat: ll(60, 362).lat, lon: ll(60, 362).lon, tags: { golf: 'pin', ref: '1' } });
  return { version: 0.6, generator: 'fixture', elements };
}

export const DEMO_ENTRY = { id: 'way/4242', name: 'Seaward Links (demo)', center: DEMO_ORIGIN };
