import { roadLoop, shiftLine } from './road-loop.js?v=__BUILD__';

const EPS = 1e-8;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b, d) => [a[0] + b[0] * d, a[1] + b[1] * d];
export const normal = ([x, y]) => [-y, x];
export const unit = ([x, y]) => {
  const len = Math.hypot(x, y);
  return len > EPS ? [x / len, y / len] : null;
};
// Shared links round the coordinates to seven decimals.
export const EDGE_TOLERANCE = 0.025;
const ringSide = (ring) => Math.sign(ring.reduce((area, a, i) => area + dot(normal(a), ring[(i + 1) % ring.length]), 0));

export const MAX_SHIFT = 1000;      // metres

/**
 * Validate a saved road in WGS84 and remove consecutive duplicate points. `shift` moves the asphalt
 * sideways from the drawn line, `closed` makes the points a loop; both keys are absent otherwise.
 */
export function parseRoad(value) {
  const { points, width, offset = 0, shift = 0, closed } = value || {};
  if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(offset) || offset < 0
    || !Number.isFinite(shift) || Math.abs(shift) > MAX_SHIFT || !Array.isArray(points)) return null;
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
  const loop = closed === true;
  if (loop) {
    while (line.length > 1 && line[0][0] === line.at(-1)[0] && line[0][1] === line.at(-1)[1]) line.pop();
    if (!isLoop(line)) return null;
  } else if (line.length < 2) return null;
  return { points: line, width, offset, ...(shift && { shift }), ...(loop && { closed: true }) };
}

/** At least three points that are not on one line. */
function isLoop(points) {
  if (points.length < 3) return false;
  const far = (a) => points.reduce((best, p) => (Math.hypot(...sub(p, a)) > Math.hypot(...sub(best, a)) ? p : best), a);
  const a = far(points[0]), n = normal(sub(far(a), a));
  return points.some((p) => Math.abs(dot(n, sub(p, a))) > 1e-14);
}

/**
 * The points without an end that falls back on the asphalt of its own last leg, within a road width: a
 * click too many, that would only leave a round stump past the last corner. One on a site edge is meant.
 */
function withoutStrayEnds(points, width, boundaries = []) {
  const line = points.filter((p, i) => !i || unit(sub(p, points[i - 1])));
  const stray = (p, q, o) => {
    if (nearestRoadEdge(p, boundaries, EDGE_TOLERANCE)) return false;
    const dir = unit(sub(o, q)), back = sub(p, q), along = dot(back, dir);
    return along > 0 && along < Math.hypot(...sub(o, q)) && Math.hypot(...back) <= width && Math.abs(dot(back, normal(dir))) <= width / 2;
  };
  let from = 0, to = line.length - 1;
  while (to - from > 1 && stray(line[to], line[to - 1], line[to - 2])) to--;
  while (to - from > 1 && stray(line[from], line[from + 1], line[from + 2])) from++;
  return to - from < line.length - 1 ? line.slice(from, to + 1) : points;
}

/**
 * The line in the middle of the asphalt, before its bends are smoothed, in local metres (x east, y north).
 * @returns {{ points: number[][], closed: boolean, partial?: true }}  a loop runs clockwise, has no points
 *   when there is no room for it, and is partial when a part behind a neck too narrow for it (or past a crossing) is left out
 */
export function roadCentreline({ points, width = 0, shift = 0, closed = false }) {
  if (closed) {
    const loop = roadLoop({ points, width, shift });
    return { points: loop?.line || [], closed: true, ...(loop?.partial && { partial: true }) };
  }
  points = withoutStrayEnds(points, width);
  return { points: shift ? shiftLine(points, shift) : points, closed: false };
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

/** Point of the quadratic bend from start to end around the corner p. */
export function bendPoint(start, p, end, t) {
  const s = 1 - t;
  return [0, 1].map((k) => s * s * start[k] + 2 * s * t * p[k] + t * t * end[k]);
}

/** Tangent quadratic bends in local metres, preserving the picked endpoints. */
export function smoothCentreline(points, width) {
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
    for (let j = 0; j <= 10; j++) result.push(bendPoint(start, p, end, j / 10));
  }
  result.push(line.at(-1));
  return result;
}

/** The cut of the next side of the site, when the road ends within `reach` of the corner between them. */
function adjoiningCut({ point, ring, index, edge }, n, dir, reach = EDGE_TOLERANCE, second = false) {
  const first = ring[index], last = ring[(index + 1) % ring.length];
  const atFirst = !second && Math.hypot(...sub(point, first)) <= reach;
  const atLast = Math.hypot(...sub(point, last)) <= reach;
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

/** The ends of a moved line, carried along the road to the site edge the drawn ends lie on. */
function shiftToEdges(points, shift, boundaries) {
  const line = shiftLine(points, shift);
  if (line.length < 2) return line;
  const carry = (drawn, i, j) => {
    const snap = nearestRoadEdge(drawn, boundaries, EDGE_TOLERANCE);
    if (!snap) return;
    const end = line[i], back = sub(line.at(j), end), dir = unit(back), limit = 13 * Math.abs(shift);
    let best = null;
    snap.ring.forEach((a, k) => {
      const ab = sub(snap.ring[(k + 1) % snap.ring.length], a), den = dot(normal(dir), ab);
      if (Math.abs(den) < 0.08 * Math.hypot(...ab)) return;
      const ea = sub(a, end), t = dot(normal(ea), ab) / den, u = dot(normal(ea), dir) / den;
      if (u < -1e-9 || u > 1 + 1e-9 || t > Math.hypot(...back) - 0.01 || Math.abs(t) > limit) return;
      const step = k === snap.index ? 0 : Math.abs(t) + 1;       // the same edge before the others
      if (!best || step < best.step) best = { step, t };
    });
    if (best) line[i] = add(end, dir, best.t);
  };
  carry(points[0], 0, 1);
  const last = line.length - 1;
  carry(points.at(-1), last, last - 1);
  return line;
}

/** Geometry shared by fill, drawing and exports. Site edges set oblique flush cuts. */
export function prepareRoad(points, width, boundaries = [], { shift = 0, closed = false } = {}) {
  if (closed) return prepareLoop(points, width, shift);
  points = withoutStrayEnds(points, width, boundaries);
  if (shift) points = shiftToEdges(points, shift, boundaries);
  const axis = smoothCentreline(points, width);
  if (axis.length < 2) return { axis, segments: [], line: points };
  const cap = (end, next) => {
    const dir = unit(sub(next, end));
    const snap = nearestRoadEdge(end, boundaries, EDGE_TOLERANCE);
    if (!snap) return { end, inward: dir, extension: 0 };
    const n = normal(unit(snap.edge));
    const toward = dot(dir, n);
    let adjoining = adjoiningCut(snap, n, dir);
    if ((shift || toward * ringSide(snap.ring) > 0) && Math.abs(toward) > 0.08) {
      // the strip may reach past either corner of the side, and with it out of the site
      const reach = width / 2 / Math.abs(toward) + EDGE_TOLERANCE, one = adjoiningCut(snap, n, dir, reach);
      const two = adjoiningCut(snap, n, dir, reach, true);
      adjoining = one && two && one.end !== two.end ? { ...one, edge: two } : one || two;
    }
    if (Math.abs(toward) < 0.08) {
      // along the edge the road keeps inside the site, unless it runs outside it
      const inside = ringSide(snap.ring) >= 0 ? n : [-n[0], -n[1]], outside = dot(sub(next, end), inside) < -EDGE_TOLERANCE;
      return { end, inward: dir, extension: 0,
        edge: { end: snap.point, inward: outside ? [-inside[0], -inside[1]] : inside, edge: outside ? null : adjoining } };
    }
    return {
      end: snap.point, inward: toward > 0 ? n : [-n[0], -n[1]],
      extension: Math.abs(dot(normal(dir), n) / toward), edge: adjoining,
    };
  };
  const start = cap(axis[0], axis[1]), finish = cap(axis.at(-1), axis.at(-2));
  return { axis, ...axisSegments(axis), start, finish, line: points, width };
}

/** A loop has no ends: its axis comes back to the first point. */
function prepareLoop(points, width, shift) {
  const loop = roadLoop({ points, width, shift }), axis = loop ? [...loop.line, loop.line[0]] : [];
  return { axis, ...axisSegments(axis), closed: true, loop, start: {}, finish: {}, line: axis };
}

/** The straight pieces of an axis, with their stations. */
export function axisSegments(axis) {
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
  return { segments, length };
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

/** What the cut of an end takes off a convex ring: its corners past any of the lines, and where they cross it. */
function cutCorners(ring, cap) {
  const out = [];
  for (let edge = cap; edge; edge = edge.edge) {
    const past = clipAtCap(ring, { end: edge.end, inward: [-edge.inward[0], -edge.inward[1]] });
    if (past.some((p) => dot(sub(p, edge.end), edge.inward) < -1e-6)) out.push(...past);
  }
  return out;
}

/**
 * Whether the cut of an end also trims the pieces after the last one. It takes the corners that a short
 * last leg leaves past the end, never a stretch of the road: where the road turns back behind the line
 * of the cut, or runs along it, only the last piece is cut. One answer for all of them, and the
 * clearance is trimmed only where the asphalt is, so that it always goes round it.
 * @param {{ ring, distance }[]} pieces  uncut, at `radius`; `paved` the same ones of the asphalt
 */
function trimsMore(cap, pieces, paved, radius, half) {
  const near = (r) => r * (1 + cap.extension) + half / 2;
  const local = (ring, r) => cutCorners(ring, cap).every((p) => Math.hypot(...sub(p, cap.end)) <= near(r));
  return pieces.every(({ ring, distance }, i) => distance === 0 || distance > Math.max(radius, half)
    || (local(ring, radius) && (distance > half ? !cutCorners(paved[i].ring, cap).length : local(paved[i].ring, half))));
}

/** Closed-fill components (CCW, without a repeated final vertex) in local metres. */
export const roadFootprints = (geometry, radius) => footprintParts(geometry, radius).map(({ ring }) => ring);

/** The same components with the stations of the axis each one covers. */
export function footprintParts(geometry, radius) {
  const { segments, start, finish, length, loop, width } = geometry;
  if (!segments.length || !Number.isFinite(radius) || !(radius > 0)) return [];
  if (loop) return loop.pieces(radius).map((ring) => ({ ring, from: 0, to: length }));
  const pieces = strokePieces(geometry, radius), half = width / 2;
  const paved = Math.abs(radius - half) < 1e-9 ? pieces : strokePieces(geometry, half);
  /** The pieces an end cuts; `piece` limits it to the last piece of the axis. */
  const cutOf = (cap, distanceOf) => {
    const list = pieces.map((piece) => ({ ring: piece.ring, distance: distanceOf(piece) }));
    if (cap.piece) return list.map(({ distance }) => distance < cap.piece - 1e-6);
    const more = trimsMore(cap, list, paved, radius, half);
    return list.map(({ distance }) => distance === 0 || (more && distance <= radius));
  };
  const first = cutOf(start, ({ from }) => from), last = cutOf(finish, ({ to }) => length - to);
  return pieces.map(({ ring, from, to }, i) => {
    if (first[i]) ring = clipAtCap(ring, start);
    if (last[i]) ring = clipAtCap(ring, finish);
    return { ring, from, to };
  }).filter(({ ring }) => ring.length >= 3);
}

/** The strip of each piece of the axis and the round joints between them, before the ends are cut. */
function strokePieces({ segments, start, finish }, radius) {
  const out = [];
  for (let i = 0; i < segments.length; i++) {
    const { a, b, dir, from, to } = segments[i];
    const n = normal(dir);
    const left = i === 0 ? add(a, dir, -radius * start.extension) : a;
    const right = i === segments.length - 1 ? add(b, dir, radius * finish.extension) : b;
    out.push({ ring: [add(left, n, -radius), add(right, n, -radius), add(right, n, radius), add(left, n, radius)], from, to });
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
    out.push({ ring: turn < 0 ? joint.reverse() : joint, from: to, to });
  }
  return out;
}
