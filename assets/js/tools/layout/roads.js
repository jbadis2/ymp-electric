/** Validate a saved road centerline in WGS84 and remove consecutive duplicate points. */
export function parseRoad(value) {
  const { points, width, offset = 0 } = value || {};
  if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(offset) || offset < 0
    || !Array.isArray(points)) return null;
  const radius = width / 2 + offset;
  if (!Number.isFinite(radius) || !(radius > 0)) return null;

  const line = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) return null;
    const [lon, lat] = point;
    if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
    const prev = line.at(-1);
    if (!prev || prev[0] !== lon || prev[1] !== lat) line.push([lon, lat]);
  }
  return line.length >= 2 ? { points: line, width, offset } : null;
}

/**
 * Rounded road footprints in local metres for vector exports. Each segment
 * becomes a capsule, and their overlap forms round joins at road bends.
 */
export function roadFootprints(points, radius) {
  if (!Number.isFinite(radius) || !(radius > 0)) return [];
  const halfSteps = 36;
  const rings = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (dx === 0 && dy === 0) continue;

    const heading = Math.atan2(dy, dx);
    const ring = [];
    for (const [center, start] of [[a, heading + Math.PI / 2], [b, heading - Math.PI / 2]]) {
      for (let j = 0; j <= halfSteps; j++) {
        const angle = start + j * Math.PI / halfSteps;
        ring.push([center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]);
      }
    }
    rings.push(ring);
  }
  return rings;
}
