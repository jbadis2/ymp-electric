/**
 * PV Layout — the roads of the DXF, each one an object of its own: one fill and its own part of
 * the outline. Together they look like the joined roads on the map.
 */
import { localFrame } from './geo.js?v=__BUILD__';
import { roadNetwork } from './road-junctions.js?v=__BUILD__';
import { unionOutline } from './dxf-geometry.js?v=__BUILD__';

const SHORT = 0.05;      // metres; a shorter piece of outline stays with the road before it

function distanceTo([x, y], rings) {
  let best = Infinity;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], ex = ring[i][0] - ax, ey = ring[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(ax + ex * t - x, ay + ey * t - y));
  }
  return best;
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
      const d = rings.length ? distanceTo(middle, rings) - (index === last ? 1e-3 : 0) : Infinity;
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

/**
 * The shapes are joined in local metres and only then projected: a projection bends long straight
 * edges by a fraction of a millimetre, and pieces that share an edge would no longer meet.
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
  const frame = localFrame(...(origin || sites[0]?.[0] || roads[0].points[0]));
  const local = (ring) => ring.map((p) => frame.toLocal(...p)), drawing = (ring) => ring.map((p) => project(frame.toLonLat(...p)));
  const network = roadNetwork(roads.map((road) => ({ ...road, points: local(road.points) })), sites.map(local));
  const unions = network.roads.map(({ body }) => unionOutline(body));
  const edges = unions.map((rings) => rings.map(({ points }) => points));
  const out = unions.map((rings, i) => ({
    fills: !rings.length ? [] : rings.every(({ closed }) => closed) ? [edges[i]] : network.roads[i].body.map((ring) => [ring]), outline: [],
  }));
  for (const { body, outlined } of network.surfaces) {
    if (outlined) for (const ring of body) for (const { road, points, closed } of shareOutline(ring, edges)) out[road].outline.push({ points, closed });
    // a road by itself, or roads whose joined outline did not work out: around each
    else network.roads.forEach((road, i) => { if (road.body.length && body.includes(road.body[0])) out[i].outline.push(...unions[i]); });
  }
  return out.map(({ fills, outline }) => ({
    fills: fills.map((paths) => paths.map(drawing)), outline: outline.map(({ points, closed }) => ({ points: drawing(points), closed })),
  }));
}
