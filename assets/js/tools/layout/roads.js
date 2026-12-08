import { localFrame } from './geo.js?v=__BUILD__';

const EPS = 1e-8;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, d) => [a[0] + b[0] * d, a[1] + b[1] * d];
const normal = ([x, y]) => [-y, x];
const unit = ([x, y]) => {
  const len = Math.hypot(x, y);
  return len > EPS ? [x / len, y / len] : null;
};
// Shared links round the coordinates to seven decimals.
const EDGE_TOLERANCE = 0.025;
const ringSide = (ring) => Math.sign(ring.reduce((area, a, i) => area + dot(normal(a), ring[(i + 1) % ring.length]), 0));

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

/** Nearest point on any edge, within the given tolerance in the same units. */
export function nearestRoadEdge(point, rings, tolerance) {
  let best = null, distance = tolerance;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ab = sub(b, a);
    const lengthSq = dot(ab, ab);
    if (!lengthSq) continue;
    const t = Math.max(0, Math.min(1, dot(sub(point, a), ab) / lengthSq));
    const target = add(a, ab, t);
    const d = Math.hypot(...sub(point, target));
    if (d <= distance) { distance = d; best = { point: target, edge: ab, ring, index: i }; }
  }
  return best;
}

/** Tangent quadratic bends in local metres, preserving the picked endpoints. */
function smoothCentreline(points, width) {
  const line = [];
  for (const point of points) if (!line.length || unit(sub(point, line.at(-1)))) line.push(point);
  if (line.length < 3 || !(width > 0)) return line;
  const result = [line[0]];
  for (let i = 1; i + 1 < line.length; i++) {
    const p = line[i], before = sub(line[i - 1], p), after = sub(line[i + 1], p);
    const a = unit(before), b = unit(after);
    if (Math.abs(dot(a, b)) >= 0.999) { result.push(p); continue; }
    const trim = Math.min(width, Math.hypot(...before) * 0.42, Math.hypot(...after) * 0.42);
    const start = add(p, a, trim), end = add(p, b, trim);
    for (let j = 0; j <= 10; j++) {
      const t = j / 10, s = 1 - t;
      result.push([s * s * start[0] + 2 * s * t * p[0] + t * t * end[0],
        s * s * start[1] + 2 * s * t * p[1] + t * t * end[1]]);
    }
  }
  result.push(line.at(-1));
  return result;
}

function adjoiningCut({ point, ring, index, edge }, n, dir) {
  const first = ring[index], last = ring[(index + 1) % ring.length];
  const atFirst = Math.hypot(...sub(point, first)) <= EDGE_TOLERANCE;
  const atLast = Math.hypot(...sub(point, last)) <= EDGE_TOLERANCE;
  if (!atFirst && !atLast) return null;
  const other = atFirst ? sub(first, ring[(index + ring.length - 1) % ring.length])
    : sub(ring[(index + 2) % ring.length], last);
  const otherDir = unit(other);
  if (!otherDir) return null;
  const side = ringSide(ring);
  const turn = atFirst ? dot(normal(other), edge) : dot(n, other);
  const inward = normal([otherDir[0] * side, otherDir[1] * side]);
  return turn * side > 0 && dot(dir, inward) > 0 ? { end: atFirst ? first : last, inward } : null;
}

/** Geometry shared by fill, drawing and exports. Site edges set oblique flush cuts. */
export function prepareRoad(points, width, boundaries = []) {
  const axis = smoothCentreline(points, width);
  if (axis.length < 2) return { axis, segments: [] };
  const cap = (end, next) => {
    const dir = unit(sub(next, end));
    const snap = nearestRoadEdge(end, boundaries, EDGE_TOLERANCE);
    if (!snap) return { end, inward: dir, extension: 0 };
    const n = normal(unit(snap.edge));
    const toward = dot(dir, n);
    const adjoining = adjoiningCut(snap, n, dir);
    if (Math.abs(toward) < 0.08) {
      return { end, inward: dir, extension: 0,
        edge: { end: snap.point, inward: ringSide(snap.ring) >= 0 ? n : [-n[0], -n[1]], edge: adjoining } };
    }
    return {
      end: snap.point, inward: toward > 0 ? n : [-n[0], -n[1]],
      extension: Math.abs(dot(normal(dir), n) / toward), edge: adjoining,
    };
  };
  const start = cap(axis[0], axis[1]), finish = cap(axis.at(-1), axis.at(-2));
  const segments = [];
  let length = 0;
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1], b = axis[i];
    const dir = unit(sub(b, a));
    if (!dir) continue;
    const from = length;
    length += Math.hypot(...sub(b, a));
    segments.push({ a, b, dir, from, to: length });
  }
  return { axis, segments, start, finish, length };
}

function clipAtCap(ring, { end, inward, edge }) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = dot(sub(a, end), inward), db = dot(sub(b, end), inward);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) out.push(add(a, sub(b, a), da / (da - db)));
  }
  return edge && out.length >= 3 ? clipAtCap(out, edge) : out;
}

/** Closed-fill components (CCW, without a repeated final vertex) in local metres. */
export function roadFootprints(geometry, radius) {
  const { segments, start, finish, length } = geometry;
  if (!segments.length || !Number.isFinite(radius) || !(radius > 0)) return [];
  const rings = [];
  const clip = (ring, from, to) => {
    if (from <= radius) ring = clipAtCap(ring, start);
    if (length - to <= radius) ring = clipAtCap(ring, finish);
    if (ring.length >= 3) rings.push(ring);
  };
  for (let i = 0; i < segments.length; i++) {
    const { a, b, dir, from, to } = segments[i];
    const n = normal(dir);
    const left = i === 0 ? add(a, dir, -radius * start.extension) : a;
    const right = i === segments.length - 1 ? add(b, dir, radius * finish.extension) : b;
    clip([add(left, n, -radius), add(right, n, -radius), add(right, n, radius), add(left, n, radius)], from, to);
    if (i === segments.length - 1) continue;
    const next = segments[i + 1].dir;
    const turn = Math.atan2(dot(n, next), dot(dir, next));
    if (Math.abs(turn) < EPS) continue;
    const angle = Math.atan2(n[1], n[0]) + (turn > 0 ? Math.PI : 0);
    const steps = Math.ceil(Math.abs(turn) / (Math.PI / 36));
    const joint = [b];
    for (let j = 0; j <= steps; j++) {
      const t = angle + turn * j / steps;
      joint.push(add(b, [Math.cos(t), Math.sin(t)], radius));
    }
    clip(turn < 0 ? joint.reverse() : joint, to, to);
  }
  return rings;
}

/** Georeferenced road shapes for the map and document exports. */
export function geographicRoads(roads = [], sites = [], origin) {
  if (!roads.length) return [];
  const frame = localFrame(...(origin || sites[0]?.[0] || roads[0].points[0]));
  const toLocal = ([lon, lat]) => frame.toLocal(lon, lat);
  const toLonLat = ([x, y]) => frame.toLonLat(x, y);
  const boundaries = sites.map((ring) => ring.map(toLocal));
  return roads.map(({ points, width, offset }) => {
    const shape = prepareRoad(points.map(toLocal), width, boundaries);
    const at = (radius) => roadFootprints(shape, radius).map((ring) => ring.map(toLonLat));
    return {
      axis: shape.axis.map(toLonLat), width,
      body: at(width / 2), margin: offset > 0 ? at(width / 2 + offset) : [],
      pavement: at(width * 0.46),
    };
  });
}
