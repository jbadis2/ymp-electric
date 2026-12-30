import { planFrame } from './geo.js?v=__BUILD__';
import { roadNetwork } from './road-junctions.js?v=__BUILD__';
import { unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { ringHolds } from './ring.js?v=__BUILD__';

const SHORT = 0.05;
const CRUMB = 0.25;
const UNDER = [1, 0.9, 1.1, 0.5, 0.25];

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

function shareOutline(ring, edges) {
  const n = ring.length, length = (i) => Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
  let last = -1;
  const owner = ring.map((a, i) => {
    const b = ring[(i + 1) % n], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best = Infinity, road = -1;
    edges.forEach((rings, index) => {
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
const hasArea = (ring) => Math.abs(signedArea(ring)) > 1e-3;
function inRing(ring, [x, y]) {
  const [x0, y0, x1, y1] = boxOf(ring);
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  return ringHolds(ring, x, y);
}
const covers = (rings, point) => rings.some((ring) => inRing(ring, point));

function underlap(rings, own, other, depth, isCovered) {
  const out = [], near = 2e-3, box = other.map(boxOf);
  const all = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...box.map((b) => b[k])));
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < near) continue;
    const x0 = Math.min(a[0], b[0]) - depth, x1 = Math.max(a[0], b[0]) + depth, y0 = Math.min(a[1], b[1]) - depth, y1 = Math.max(a[1], b[1]) + depth;
    if (all[0] > x1 || all[2] < x0 || all[1] > y1 || all[3] < y0) continue;
    const close = other.filter((_, k) => box[k][0] <= x1 && box[k][2] >= x0 && box[k][1] <= y1 && box[k][3] >= y0);
    if (!close.length) continue;
    const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], outside = [u[1], -u[0]];
    const at = (t, d) => [a[0] + u[0] * length * t + outside[0] * d, a[1] + u[1] * length * t + outside[1] * d];
    if (![0.02, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.98].some((t) => {
      const [out1, in1] = [at(t, near), at(t, -near)];
      return covers(close, out1) && !covers(close, in1) && !covers(own, out1) && !isCovered(out1, in1);
    })) continue;
    const off = (p) => (p[0] - a[0]) * outside[0] + (p[1] - a[1]) * outside[1];
    for (const piece of close) {
      if (Math.max(...piece.map(off)) < near) continue;
      const sides = signedArea(piece) > 0 ? piece : [...piece].reverse();
      let part = [a, at(-depth / 2 / length, depth), at(1 + depth / 2 / length, depth), b];
      sides.forEach((p, k) => {
        const q = sides[(k + 1) % sides.length];
        if (part.length < 3 || (Math.abs(off(p)) < near && Math.abs(off(q)) < near)) return;
        part = cutBy(part, p, q);
      });
      if (part.length > 2 && Math.abs(signedArea(part)) > 1e-6) out.push(part);
    }
  }
  return out;
}

function closedRings(pieces) {
  const rings = unionOutline(pieces);
  return rings.length && rings.every(({ closed }) => closed) ? rings.map(({ points }) => points).filter((ring) => Math.abs(signedArea(ring)) > CRUMB) : null;
}
export const wholeShape = (rings) => closedRings(rings) || rings;
const within = (rings, point) => rings.reduce((odd, ring) => (inRing(ring, point) ? !odd : odd), false);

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
    for (const depth of UNDER) for (const part of parts(depth)) take([part]);
  };
  const paved = roads.map((_, k) => k).filter((k) => roads[k].body.length);
  roads.forEach(({ against }, i) => lay(i, against.filter((k) => paved.includes(k))));
  roads.forEach((_, i) => lay(i, paved.filter((k) => k !== i)));
  return fills;
}

export function roadPolygons(roads, sites, origin) {
  return drawnRoads(roads, sites, origin, (point) => point).map(({ fills }) => fills.flatMap((paths) => {
    const outer = paths.filter((ring) => signedArea(ring) > 0).map((ring) => ({ ring, size: signedArea(ring), holes: [] })).sort((a, b) => a.size - b.size);
    for (const hole of paths) if (signedArea(hole) < 0) outer.find(({ ring }) => inRing(ring, hole[0]))?.holes.push(hole);
    return outer.length ? outer.map(({ ring, holes }) => [ring, ...holes]) : paths.map((ring) => [ring]);
  }));
}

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
    else network.roads.forEach((road, i) => { if (road.body.length && body.includes(road.body[0])) out[i].outline.push(...unions[i]); });
  }
  return out.map(({ fills, outline }) => ({
    fills: fills.map((paths) => paths.map(drawing)), outline: outline.filter(({ points, closed }) => !closed || hasArea(points)).map(({ points, closed }) => ({ points: drawing(points), closed })),
  }));
}
