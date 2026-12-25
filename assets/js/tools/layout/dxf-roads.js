/**
 * PV Layout — the roads of the DXF, each one an object of its own: one fill and its own part of
 * the outline. Together they look like the joined roads on the map.
 */
import { planFrame } from './geo.js?v=__BUILD__';
import { roadNetwork } from './road-junctions.js?v=__BUILD__';
import { unionOutline } from './dxf-geometry.js?v=__BUILD__';

const SHORT = 0.05;      // metres; a shorter piece of outline stays with the road before it
const UNDER = [1, 0.9, 1.1, 0.5, 0.25];   // metres a road goes under the next one; the others for when a shape does not close

const boxes = new WeakMap();
function boxOf(ring) {
  let box = boxes.get(ring);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of ring) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    boxes.set(ring, box);
  }
  return box;
}
const boxGap = ([x0, y0, x1, y1], [x, y]) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, y - y1, 0));

/** How far the point is from the edges of the rings, where that is less than the limit. */
function distanceTo(point, rings, limit) {
  const [x, y] = point;
  let best = limit * limit;
  for (const ring of rings) {
    if (boxGap(boxOf(ring), point) >= limit) continue;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j], ex = ring[i][0] - ax, ey = ring[i][1] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
      const dx = ax + ex * t - x, dy = ay + ey * t - y, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return best < limit * limit ? Math.sqrt(best) : Infinity;
}

/** A closed outline cut where it passes from the edge of one road to that of another. */
function shareOutline(ring, edges) {
  const n = ring.length, length = (i) => Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
  let last = -1;
  const owner = ring.map((a, i) => {
    const b = ring[(i + 1) % n], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best = Infinity, road = -1;
    edges.forEach((rings, index) => {
      // along an edge of two roads the outline stays with the one it follows
      const kept = index === last ? 1e-3 : 0, d = distanceTo(middle, rings, best === Infinity ? 1e9 : best + kept) - kept;
      if (d < best) { best = d; road = index; }
    });
    last = road;
    return road;
  });
  const first = owner.findIndex((road, i) => road !== owner[(i + n - 1) % n]);
  if (first < 0) return [{ road: owner[0], points: ring, closed: true }];
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n, run = runs.at(-1);
    if (run && run.road === owner[i]) { run.points.push(ring[(i + 1) % n]); run.length += length(i); }
    else runs.push({ road: owner[i], points: [ring[i], ring[(i + 1) % n]], length: length(i), closed: false });
  }
  const out = [];
  for (const run of runs) {
    const before = out.at(-1);
    if (before && (run.length < SHORT || before.road === run.road)) before.points.push(...run.points.slice(1));
    else out.push(run);
  }
  return out;
}

/** What is left of a convex ring on the left of a→b. */
function cutBy(ring, a, b) {
  const side = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length], s = side(p), t = side(q);
    const cut = (s > 0 && t < 0) || (s < 0 && t > 0) ? [[p[0] + (q[0] - p[0]) * s / (s - t), p[1] + (q[1] - p[1]) * s / (s - t)]] : [];
    return s >= 0 ? [p, ...cut] : cut;
  });
}
const signedArea = (ring) => ring.reduce((sum, [x, y], i) => {
  const [x1, y1] = ring[(i + 1) % ring.length], [x0, y0] = ring[0];
  return sum + ((x - x0) * (y1 - y0) - (x1 - x0) * (y - y0)) / 2;
}, 0);
/** Two pieces that nearly share an edge leave a ring of a few millimetres: nothing to draw. */
const hasArea = (ring) => Math.abs(signedArea(ring)) > 1e-3;
function inRing(ring, [x, y]) {
  const [x0, y0, x1, y1] = boxOf(ring);
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
const covers = (rings, point) => rings.some((ring) => inRing(ring, point));

/**
 * Two fills laid edge to edge show a hairline of paper between them. The part of a road that goes
 * under the next one, along the edge they share: only inside that road, so nothing new is covered.
 */
function underlap(rings, own, other, depth, isCovered) {
  const out = [], near = 2e-3, box = other.map(boxOf);
  const all = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...box.map((b) => b[k])));
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < near) continue;
    // the pieces of the other road near this edge
    const x0 = Math.min(a[0], b[0]) - depth, x1 = Math.max(a[0], b[0]) + depth, y0 = Math.min(a[1], b[1]) - depth, y1 = Math.max(a[1], b[1]) + depth;
    if (all[0] > x1 || all[2] < x0 || all[1] > y1 || all[3] < y0) continue;
    const close = other.filter((_, k) => box[k][0] <= x1 && box[k][2] >= x0 && box[k][1] <= y1 && box[k][3] >= y0);
    if (!close.length) continue;
    const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], outside = [u[1], -u[0]];
    const at = (t, d) => [a[0] + u[0] * length * t + outside[0] * d, a[1] + u[1] * length * t + outside[1] * d];
    // shared: the other road on the outside, only this one on the inside
    if (![0.02, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.98].some((t) => {
      const [out1, in1] = [at(t, near), at(t, -near)];
      return covers(close, out1) && !covers(close, in1) && !covers(own, out1) && !isCovered(out1, in1);
    })) continue;
    const off = (p) => (p[0] - a[0]) * outside[0] + (p[1] - a[1]) * outside[1];
    for (const piece of close) {
      if (Math.max(...piece.map(off)) < near) continue;
      const sides = signedArea(piece) > 0 ? piece : [...piece].reverse();
      // wider underneath, so that its ends cross the sides of the road instead of running along them
      let part = [a, at(-depth / 2 / length, depth), at(1 + depth / 2 / length, depth), b];
      sides.forEach((p, k) => {
        const q = sides[(k + 1) % sides.length];
        if (part.length < 3 || (Math.abs(off(p)) < near && Math.abs(off(q)) < near)) return;   // the shared edge itself: keep the points of this road
        part = cutBy(part, p, q);
      });
      if (part.length > 2 && Math.abs(signedArea(part)) > 1e-6) out.push(part);
    }
  }
  return out;
}

/** Closed rings round the pieces, or null where they do not close. */
function closedRings(pieces) {
  const rings = unionOutline(pieces);
  return rings.length && rings.every(({ closed }) => closed) ? rings.map(({ points }) => points).filter(hasArea) : null;
}
const within = (rings, point) => rings.reduce((odd, ring) => (inRing(ring, point) ? !odd : odd), false);

/**
 * The fill of each road: closed rings, those inside another being holes, or null. First the road that
 * ends goes under the one it meets; an edge still open between two fills is then tried from either side.
 */
function fillsOf(roads) {
  const pieces = roads.map(({ body }) => [...body]), fills = pieces.map(closedRings);
  const covered = (i) => (p, q) => fills.some((rings, k) => k !== i && rings && within(rings, p) && within(rings, q));
  const lay = (i, others) => {
    if (!fills[i] || !others.length) return;
    const parts = (depth) => others.flatMap((k) => underlap(fills[i], pieces[i], roads[k].body, Math.min(depth, roads[k].width / 2), covered(i)));
    const take = (more) => {
      const rings = more.length ? closedRings([...pieces[i], ...more]) : null;
      if (rings) { pieces[i].push(...more); fills[i] = rings; }
      return rings;
    };
    const first = parts(UNDER[0]);
    if (!first.length || take(first)) return;
    if (others.length > 1) { others.forEach((k) => lay(i, [k])); return; }
    if (UNDER.slice(1).some((depth) => take(parts(depth)))) return;
    for (const depth of UNDER) for (const part of parts(depth)) take([part]);     // all but the piece that does not close
  };
  const paved = roads.map((_, k) => k).filter((k) => roads[k].body.length);
  roads.forEach(({ against }, i) => lay(i, against.filter((k) => paved.includes(k))));
  roads.forEach((_, i) => lay(i, paved.filter((k) => k !== i)));
  return fills;
}

/**
 * The shapes are joined in the plane of the layout and only then projected: where that is not the grid of
 * the drawing it bends long straight edges by a fraction of a millimetre, and pieces that share an edge would no longer meet.
 * @param {object[]} roads  { points: [[lon, lat]], width, offset, shift?, closed? }
 * @param {number[][][]} sites  [[lon, lat]] rings
 * @param {number[]} origin  [lon, lat] or null
 * @param {(point: number[]) => number[]} project  from [lon, lat] to the drawing
 * @returns {{ fills: number[][][][], outline: { points, closed }[] }[]}  per road: its fills, each a list
 *   of closed paths where one inside another is a hole (one fill, unless the shape did not close), and
 *   the lines around it
 */
export function drawnRoads(roads = [], sites = [], origin, project) {
  if (!roads.length) return [];
  const frame = planFrame(...(origin || sites[0]?.[0] || roads[0].points[0]));
  const local = (ring) => ring.map((p) => frame.toLocal(...p)), drawing = (ring) => ring.map((p) => project(frame.toLonLat(...p)));
  const network = roadNetwork(roads.map((road) => ({ ...road, points: local(road.points) })), sites.map(local));
  const unions = network.roads.map(({ body }) => unionOutline(body));
  const edges = unions.map((rings) => rings.map(({ points }) => points));
  const out = fillsOf(network.roads).map((fill, i) => ({ fills: fill ? [fill] : network.roads[i].body.map((ring) => [ring]), outline: [] }));
  for (const { body, outlined } of network.surfaces) {
    if (outlined) for (const ring of body) for (const { road, points, closed } of shareOutline(ring, edges)) out[road].outline.push({ points, closed });
    // a road by itself, or roads whose joined outline did not work out: around each
    else network.roads.forEach((road, i) => { if (road.body.length && body.includes(road.body[0])) out[i].outline.push(...unions[i]); });
  }
  return out.map(({ fills, outline }) => ({
    fills: fills.map((paths) => paths.map(drawing)), outline: outline.filter(({ points, closed }) => !closed || hasArea(points)).map(({ points, closed }) => ({ points: drawing(points), closed })),
  }));
}
