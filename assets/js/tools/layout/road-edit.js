/**
 * PV Layout — editing a placed road, without DOM or drawing: which road is under a point, which of
 * its handles fit on the screen, and its points while one of them is dragged.
 */
import { localFrame } from './geo.js?v=__BUILD__';
import { prepareRoad } from './roads.js?v=__BUILD__';
import { parseNum } from '../../i18n.js?v=__BUILD__';

const HANDLE_GAP = 18;      // px between two handles
const MID_MIN = 40;         // px: a shorter piece has no handle in its middle, as on the plots
const SAME = 1e-7;          // degrees: the rounding of shared links

/** Nearest place on a line: the point, its distance, and how far along the line it is from the nearer end. */
function nearestOnLine([px, py], line) {
  let best = Infinity, at = 0, length = 0, point = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, len = Math.hypot(dx, dy);
    if (!len) continue;
    const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (len * len)));
    const d = Math.hypot(px - ax - k * dx, py - ay - k * dy);
    if (d < best) { best = d; at = length + k * len; point = [ax + k * dx, ay + k * dy]; }
    length += len;
  }
  return { distance: best, toEnd: Math.min(at, length - at), point };
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/**
 * The road under a point, or -1. `roads`: { axis, half, body, closed }, all in the units of the point,
 * body as rings; a thin road is taken within `slack` of its axis. Where roads meet, the one that goes
 * on through the spot wins over one that ends there, then the nearest axis. A closed one never ends.
 */
export function roadUnder(point, roads, slack = 0) {
  const hits = [];
  roads.forEach(({ axis, half, body, closed }, index) => {
    const near = nearestOnLine(point, axis);
    if (closed) near.toEnd = Infinity;
    if (near.distance <= slack || body.some((ring) => inRing(point, ring))) hits.push({ index, half, ...near });
  });
  const through = hits.filter((hit) => hits.every((other) => other === hit || hit.toEnd > other.half));
  const best = (through.length ? through : hits).reduce((a, b) => (a && a.distance < b.distance ? a : b), null);
  return best ? best.index : -1;
}

/**
 * The handles that fit without covering each other. `points` on the screen; the `active` one first,
 * then the two ends, then the rest. Returns the indices of the points and of the pieces with a
 * handle in their middle; the last piece of a `closed` line goes back to the first point.
 */
export function visibleHandles(points, active = -1, closed = false) {
  const shown = new Set(), taken = [];
  const free = ([x, y]) => taken.every(([a, b]) => Math.hypot(a - x, b - y) >= HANDLE_GAP);
  for (const i of [active, 0, points.length - 1, ...points.keys()]) {
    if (!points[i] || shown.has(i) || !free(points[i])) continue;
    shown.add(i);
    taken.push(points[i]);
  }
  const mids = [];
  for (let i = 0; i + (closed ? 0 : 1) < points.length; i++) {
    const next = (i + 1) % points.length, [a, b] = [points[i], points[next]], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!shown.has(i) || !shown.has(next) || Math.hypot(b[0] - a[0], b[1] - a[1]) < MID_MIN || !free(mid)) continue;
    mids.push(i);
    taken.push(mid);
  }
  return { points: [...shown].sort((a, b) => a - b), mids };
}

/**
 * The points as a drag of a handle starts: { points, at }, `at` the one that follows the pointer.
 * 'mid' puts a new point in the piece; 'dup' pulls one out of a point, on the side the drag heads to
 * (`toNext`), which at an end makes the road longer.
 */
export function grabPoint(line, { kind, index }, toNext = true) {
  const points = [...line];
  if (kind === 'vertex') return { points, at: index };
  const at = kind === 'mid' || toNext ? index + 1 : index;
  const [a, b] = [line[index], kind === 'mid' ? line[index + 1] ?? line[0] : line[index]];
  points.splice(at, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  return { points, at };
}

/** Is the ring of a selected or dragged point a road ('r<i>'), not a plot ('s<i>') or a zone (index)? */
export const isRoad = (ring) => typeof ring === 'string' && ring[0] === 'r';

/** The points before and after one; a closed road goes on from the last to the first. */
export const neighbours = (points, at, closed = false) => [points[at - 1] ?? (closed ? points.at(-1) : undefined),
  points[at + 1] ?? (closed ? points[0] : undefined)];

/** Would the point lie on one next to it on the road? */
export const onNeighbour = (points, at, [lon, lat], closed = false) => neighbours(points, at, closed)
  .some((p) => p && Math.abs(p[0] - lon) < SAME && Math.abs(p[1] - lat) < SAME);

/** Where the line through `end` along `dir` crosses another line: metres from `end`, the nearest crossing after `low`. */
function crossingAlong([x, y], [dx, dy], line, low) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], ex = line[i][0] - ax, ey = line[i][1] - ay, den = dx * ey - dy * ex;
    if (Math.abs(den) < 0.1 * Math.hypot(ex, ey)) continue;      // nearly parallel
    const along = ((ax - x) * ey - (ay - y) * ex) / den, k = ((ax - x) * dy - (ay - y) * dx) / den;
    if (k >= -1e-9 && k <= 1 + 1e-9 && along > low && (best === null || Math.abs(along) < Math.abs(best))) best = along;
  }
  return best;
}

/**
 * All the roads once the road `index` has become `next`: the ends of the others that met it on its way
 * still do, each carried along its own last piece. An end on an end of it stays: that is how two roads
 * are taken apart.
 */
export function withJoinedEnds(roads, index, next, sites = [], origin = null) {
  const out = roads.map((road, i) => (i === index ? next : road)), before = roads[index];
  if (!before || !(before.width > 0) || !(next.width > 0)) return out;
  const frame = localFrame(...(origin || before.points[0])), local = (points) => points.map((p) => frame.toLocal(...p));
  const boundaries = sites.map(local);
  const axisOf = (road) => prepareRoad(local(road.points), road.width, boundaries, road).axis;
  const old = axisOf(before), now = axisOf(next);
  if (old.length < 2 || now.length < 2) return out;
  roads.forEach((road, i) => {
    if (i === index || road.closed) return;
    const axis = axisOf(road), points = [...road.points];
    if (axis.length < 2) return;
    for (const [at, beside] of [[0, 1], [-1, -2]]) {
      const end = axis.at(at), met = nearestOnLine(end, old);
      if (met.distance > before.width / 2 + Math.min(1.5, road.width / 3)) continue;
      if (!before.closed && met.toEnd < 0.35 * Math.min(road.width, before.width)) continue;
      if (nearestOnLine(met.point, now).distance < 0.01) continue;         // it did not move there
      const [drawn, inner] = local([road.points.at(at), road.points.at(beside)]), length = Math.hypot(drawn[0] - inner[0], drawn[1] - inner[1]);
      const dir = [(drawn[0] - inner[0]) / length, (drawn[1] - inner[1]) / length], near = nearestOnLine(end, now);
      const along = crossingAlong(end, dir, now, 0.5 - length);
      let move = null;
      if (along !== null && Math.abs(along) <= 3 * near.distance + 1) move = [dir[0] * along, dir[1] * along];
      else if (next.closed || near.toEnd > road.width) move = [near.point[0] - end[0], near.point[1] - end[1]];
      if (move) points[at < 0 ? points.length - 1 : 0] = frame.toLonLat(drawn[0] + move[0], drawn[1] + move[1]);
    }
    if (points.some((p, k) => p !== road.points[k])) out[i] = { ...road, points };
  });
  return out;
}

/** An offset as typed: "-2,5", "−2.5", "+1". */
export const parseShift = (raw) => parseNum(String(raw ?? '').replace(/^\s*[–—]/, '-').replace(/^\s*\+/, ''));

/**
 * What of the road lies on the drawn line: -1 its left edge (the road is inside the boundary it goes
 * around), 0 its middle, 1 its right edge (outside), null none of them.
 */
export function sideOf({ width, shift = 0 }) {
  if (Math.abs(shift) < 1e-9) return 0;
  return Math.abs(Math.abs(shift) - width / 2) < 1e-6 ? Math.sign(shift) : null;
}

/** The offset after a change of width: the edge that was on the line stays on it. */
export function shiftFor(road, width) {
  const side = sideOf(road);
  return side ? side * width / 2 : road.shift ?? 0;
}

/**
 * The boundary at a point: the one with the nearest edge within `reach`, else the smallest one around
 * the point. `rings` in the units of the point. Returns its index, or -1.
 */
export function boundaryAt(point, rings, reach, edgeOnly = false) {
  let best = -1, near = reach, least = Infinity;
  rings.forEach((ring, index) => {
    const { distance } = nearestOnLine(point, [...ring, ring[0]]);
    if (distance < near) { near = distance; best = index; }
  });
  if (best >= 0 || edgeOnly) return best;
  rings.forEach((ring, index) => {
    if (!inRing(point, ring)) return;
    const size = Math.abs(ring.reduce((sum, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return sum + x * b - a * y; }, 0));
    if (size < least) { least = size; best = index; }
  });
  return best;
}
