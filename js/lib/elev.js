// Ground heights for the slope part of plays-like, cached per spot. After a failure (no
// signal) it waits a minute before asking again.
import { elevations } from './weather.js';

const cache = new Map();
const key = (p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
let failedAt = 0;

/** Heights in metres for the points (null where unknown), fetching any not yet cached. */
export async function elevationOf(points) {
  const need = points.filter((p) => !cache.has(key(p)));
  if (need.length && Date.now() - failedAt > 60000) {
    try {
      const z = await elevations(need.slice(0, 100));
      need.slice(0, 100).forEach((p, i) => cache.set(key(p), z[i]));
    } catch {
      failedAt = Date.now();
    }
  }
  return points.map((p) => cache.get(key(p)) ?? null);
}

/** A cached height, or null. */
export function cachedElevation(p) {
  return cache.get(key(p)) ?? null;
}
