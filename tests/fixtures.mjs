// Synthetic responses in the exact shapes Overpass and Open-Meteo return, for tests and for
// driving the app in a browser without network access.
import { projector } from '../js/lib/geo.js';

export const ORIGIN = { lat: 56.3475, lon: -2.8125 }; // open ground by the sea in Fife (fictional course)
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

export function courseResponse() {
  const elements = [];
  // course boundary (the course element itself)
  const boundary = [ll(-150, -100), ll(700, -100), ll(700, 1100), ll(-150, 1100), ll(-150, -100)];
  elements.push({ type: 'way', id: 4242, tags: { leisure: 'golf_course', name: 'Seaward Links' }, geometry: boundary });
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

export function courseListResponse() {
  return {
    version: 0.6,
    elements: [
      { type: 'way', id: 4242, center: ll(250, 500), tags: { leisure: 'golf_course', name: 'Seaward Links', 'addr:city': 'Kingsbarns' } },
      { type: 'relation', id: 77, center: ll(4000, 2500), tags: { leisure: 'golf_course', name: 'Hilltop Golf Club', holes: '18' } },
    ],
  };
}

/** Open-Meteo forecast response (current + 3 days hourly). */
export function forecastResponse(now = Date.now()) {
  const off = 0; // UTC in winter in the UK
  const base = new Date(now);
  base.setUTCMinutes(0, 0, 0);
  const start = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
  const fmt = (ms) => new Date(ms + off * 1000).toISOString().slice(0, 16);
  const time = Array.from({ length: 72 }, (_, i) => fmt(start + i * 3600e3));
  const wave = (a, b, i) => +(a + b * Math.sin((i / 24) * 2 * Math.PI - 1.8)).toFixed(1);
  return {
    latitude: ORIGIN.lat,
    longitude: ORIGIN.lon,
    generationtime_ms: 0.1,
    utc_offset_seconds: off,
    timezone: 'Europe/London',
    timezone_abbreviation: 'GMT',
    elevation: 18,
    current_units: { time: 'iso8601', interval: 'seconds', temperature_2m: '°C', wind_speed_10m: 'm/s' },
    current: {
      time: fmt(Math.floor(now / 900e3) * 900e3),
      interval: 900,
      temperature_2m: 6.4,
      relative_humidity_2m: 82,
      surface_pressure: 1004.8,
      wind_speed_10m: 7.2,
      wind_direction_10m: 236,
      wind_gusts_10m: 12.9,
      weather_code: 3,
      precipitation: 0,
    },
    hourly_units: { time: 'iso8601' },
    hourly: {
      time,
      temperature_2m: time.map((_, i) => wave(5, 3, i)),
      relative_humidity_2m: time.map((_, i) => Math.round(wave(82, 8, i + 12))),
      surface_pressure: time.map((_, i) => +(1004 + i * 0.1).toFixed(1)),
      wind_speed_10m: time.map((_, i) => wave(7, 2.5, i)),
      wind_direction_10m: time.map((_, i) => 230 + (i % 12)),
      wind_gusts_10m: time.map((_, i) => wave(12, 4, i)),
      weather_code: time.map((_, i) => (i % 9 === 0 ? 61 : 3)),
      precipitation: time.map((_, i) => (i % 9 === 0 ? 0.4 : 0)),
      precipitation_probability: time.map((_, i) => (i % 9 === 0 ? 60 : 15)),
    },
  };
}

/** Elevation: a gentle rise inland (north-west) from the sea. */
export function elevationResponse(lats, lons) {
  return { elevation: lats.map((la, i) => +(12 + (la - ORIGIN.lat) * 4000 - (lons[i] - ORIGIN.lon) * 1500).toFixed(1)) };
}

export function geocodeResponse() {
  return { results: [{ name: 'Kingsbarns', latitude: ORIGIN.lat + 0.002, longitude: ORIGIN.lon + 0.003, country: 'United Kingdom', admin1: 'Scotland', admin2: 'Fife' }] };
}
