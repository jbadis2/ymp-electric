/**
 * PV Layout — a polyline in planar metres measured by station (distance along it from the first
 * vertex): the inverter line. No dependencies, shared by the placement, the allocation, the DC
 * optimizer and the corridor network.
 */
const EPS = 1e-9;

/**
 * The geometry of a polyline [[x, y], …] (at least two distinct points), or null.
 *  - length, vertices (the distinct points) and stations (of the vertices)
 *  - pointAt(station): the point at a station, clamped to the polyline
 *  - coordinates(point) → [station, lateral]: the nearest point of the polyline; lateral is signed
 *    (positive to the left of the direction of travel). Beyond the two ends the first and last
 *    segments continue straight, so a two-point line keeps the plain projection on its line.
 *  - tangentAt(station): the unit direction of the segment at a station
 */
export function polylineGeometry(points) {
  if (!Array.isArray(points)) return null;
  const vertices = [];
  for (const point of points) {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return null;
    const last = vertices.at(-1);
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > EPS) vertices.push([point[0], point[1]]);
  }
  if (vertices.length < 2) return null;
  const segments = [], stations = [0];
  let length = 0;
  for (let i = 1; i < vertices.length; i++) {
    const a = vertices[i - 1], b = vertices[i];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segments.push({ a, start: length, size, ux: (b[0] - a[0]) / size, uy: (b[1] - a[1]) / size });
    length += size;
    stations.push(length);
  }
  const segmentAt = (station) => {
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segments[mid].start <= station) lo = mid;
      else hi = mid - 1;
    }
    return segments[lo];
  };
  return {
    length, vertices, stations,
    pointAt(station) {
      const s = Math.min(length, Math.max(0, station));
      const { a, start, ux, uy } = segmentAt(s);
      return [a[0] + (s - start) * ux, a[1] + (s - start) * uy];
    },
    tangentAt(station) {
      const { ux, uy } = segmentAt(Math.min(length, Math.max(0, station)));
      return [ux, uy];
    },
    coordinates([x, y]) {
      let best = null;
      segments.forEach(({ a, start, size, ux, uy }, i) => {
        const along = (x - a[0]) * ux + (y - a[1]) * uy;
        const t = Math.min(i === segments.length - 1 ? Infinity : size, Math.max(i === 0 ? -Infinity : 0, along));
        const px = a[0] + t * ux, py = a[1] + t * uy;
        const distance = Math.hypot(x - px, y - py);
        if (!best || distance < best.distance - EPS) {
          const side = (y - a[1]) * ux - (x - a[0]) * uy;
          best = { distance, station: start + t, lateral: t === along ? side : Math.sign(side) * distance };
        }
      });
      return [best.station, best.lateral];
    },
  };
}

/**
 * The first station at or after `from` (and at least `spacing` further along) whose point is at
 * least `spacing` away in a straight line from every point of `near`: along a straight line that is
 * `from`; after a sharp corner it moves on. Null when it would pass `limit`.
 */
export function clearStation(geometry, from, spacing, near, limit = geometry.length) {
  const tolerance = Math.min(1e-5, spacing / 1000);
  const clear = (station) => {
    const [x, y] = geometry.pointAt(station);
    return near.every(([px, py]) => Math.hypot(x - px, y - py) >= spacing - tolerance);
  };
  if (from > limit + tolerance) return null;
  if (clear(from)) return from;
  const step = spacing / 16;
  let station = from;
  while (station <= limit + tolerance) {
    station += step;
    if (clear(Math.min(station, limit))) {
      // back to the first clear station within the last step
      let lo = station - step, hi = Math.min(station, limit);
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (clear(mid)) hi = mid;
        else lo = mid;
      }
      return hi;
    }
  }
  return null;
}
