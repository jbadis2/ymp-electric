/**
 * DC home runs of the manual design, laid as a pair: the + and the − of a string
 * leave their table together and share the whole way to the inverter, so that the
 * loop between them stays small. Under the modules a cable runs only on the tables
 * of its own string, never under the table of another one. From the end of the table
 * (or one of its long edges) it goes in the ground: along the aisles, through the
 * gaps and around the row ends, in the drawn trenches, over shared road crossings,
 * and around zones and buildings. Runs are straight with right angles; beside what
 * lies at an angle to the rows (a drawn trench, a road, the site edge) they follow
 * it on an oblique lane instead of in steps. A cable with no such way is not drawn.
 * Pure geometry in the local metric frame.
 */

import { cableRoadCuts, cableRoadShapes, restrictCableRoads, roadBridgeOptions, roadNearTable } from './cable-road-crossings.js?v=__BUILD__';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const EPS = 1e-7;
const EDGE_OFFSET = 0.15;  // metres: how near a table a cable may be laid
const VERGE_OFFSET = 0.04; // an extra lane for a tight gap between tables and the road
const MARGIN = 0.6;        // metres inside the site edge, around zones and buildings
const CLEAR = [2, 1, 0.6, 0.15]; // metres from the tables where there is room, else the next one
const MIN_GAP = 0.3;       // narrowest gap between tables a cable passes through
const ONE_LANE = 6;        // metres: an aisle or gap up to this wide has one lane, in its middle
const OWN_GAP = 1.0;       // metres: a gap the cable crosses on the structure, between two tables of its own string
const TOUCHING = 0.1;      // metres: modules of a continuous row this close stand on one structure
const END_LANES = 2;       // metres inside the ends of a table where every lane is a place to come down
const INSET = 0.1;         // metres inside the end of the table, where a cable comes down by a long edge
const TURN_COST = 6;       // metres a corner costs: a longer straight run comes before a way in steps
const EDGE_EXIT = 3;       // metres an exit by a long edge costs more than one by the table end
const TRENCH_COST = 0.7;   // a run in a drawn trench costs less
const NEAR = 0.5;          // metres: closer than this to a table a lane is one for want of room (or a gap between two tables)
const NEAR_COST = 1.5;     // and a metre on it costs more: the middle of the aisles and the row ends come first
const LINE_COST = 1.5;     // and on along the line of its own modules in the open: the strings of a table share an aisle instead
const TABLE_END = 2.5;     // metres: up to here it only leaves the end of the table
const EDGE_LANE = 1.7;     // and on an oblique lane beside the site edge: where the square way is much longer
const FAR_SIDE = 40;       // metres the way round must be longer before a cable comes in under the table of the inverter by its far long side
const ONE_EXIT = 12;       // metres (as cost, per conductor) the strings of a table go further to leave it by the same end
const SAME_LANE = 0.5;     // metres: a lane this near the middle of an aisle is not a second one
const TRENCH_BAND = 0.5;   // metres from a trench centreline that still lie in it
const OUTSIDE = 2;         // a metre off the site costs this many times more, where there is no way on it
const DEVICE = 0.4;        // metres around another inverter that a cable keeps off
const DEVICE_COST = 25;    // metres it costs where there is no other way
const WINDOW = 60;         // metres around an inverter and its strings that are searched first
// lanes beside a road: metres from the pavement and cost; a bundle keeps off the edge line and goes closer only where a table is in the way
const ROAD_VERGES = [[1.2, 1], [0.6, 1.04], [0.15, 1.08]];
const OBLIQUE = 0.02;      // sine of the smallest angle to the rows that needs a lane of its own
const BEND = 0.5;          // sine of the angle from which a bend of a lane counts as a corner

function axesOf(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

/** Sorted values with near-duplicates merged. */
function unique(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) if (!out.length || v - out.at(-1) > EPS) out.push(v);
  return out;
}

function lowerBound(values, value) {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (values[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function nearestIndex(values, value) {
  const i = lowerBound(values, value);
  if (i === values.length || (i > 0 && value - values[i - 1] < values[i] - value)) return i - 1;
  return i;
}

export function insideRing(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A small binary heap of [cost, state]. */
function heap(compare) {
  const items = [];
  return {
    get size() { return items.length; },
    push(cost, state) {
      items.push([cost, state]);
      let i = items.length - 1;
      while (i) {
        const p = (i - 1) >> 1;
        if (compare(items[p][0], items[i][0]) <= 0) break;
        [items[p], items[i]] = [items[i], items[p]];
        i = p;
      }
    },
    pop() {
      const top = items[0], last = items.pop();
      if (items.length) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < items.length && compare(items[l][0], items[m][0]) < 0) m = l;
          if (r < items.length && compare(items[r][0], items[m][0]) < 0) m = r;
          if (m === i) break;
          [items[m], items[i]] = [items[i], items[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

/** Where a line of the grid (`along` 0: across the page at v = station) passes inside a polygon: [low, high] pairs. */
function scanRing(ring, along, station) {
  const across = 1 - along, hits = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if ((a[across] > station) !== (b[across] > station)) hits.push(a[along] + (b[along] - a[along]) * (station - a[across]) / (b[across] - a[across]));
  }
  hits.sort((x, y) => x - y);
  return Array.from({ length: hits.length >> 1 }, (_, k) => [hits[2 * k], hits[2 * k + 1]]).filter(([low, high]) => high - low > EPS);
}

/** Whether all of the segment a → b lies on the site (any of its plots). Its two ends alone say little on a plot with a notch. */
function segmentInside(rings, a, b) {
  const du = b[0] - a[0], dv = b[1] - a[1], cuts = [0, 1];
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[j], q = ring[i], eu = q[0] - p[0], ev = q[1] - p[1], across = du * ev - dv * eu;
    if (Math.abs(across) < 1e-12) continue;                 // parallel: the edges beside it cut
    const t = ((p[0] - a[0]) * ev - (p[1] - a[1]) * eu) / across, at = ((p[0] - a[0]) * dv - (p[1] - a[1]) * du) / across;
    if (t > 0 && t < 1 && at > -1e-9 && at < 1 + 1e-9) cuts.push(t);
  }
  cuts.sort((x, y) => x - y);
  const length = Math.hypot(du, dv);
  return cuts.every((t, i) => {
    if (!i || (t - cuts[i - 1]) * length < 1e-6) return true;
    const m = (t + cuts[i - 1]) / 2, middle = [a[0] + du * m, a[1] + dv * m];
    return rings.some((ring) => insideRing(ring, middle));
  });
}

/**
 * The routing grid: lines along the aisles and across the gaps, nodes where they
 * cross, edges where a cable may run: not under a table, not through a `block` (a
 * zone, a building), inside the site. `spans` keeps what lies on every line.
 */
function buildGrid({ boxes, blocks, rings, us, vs, source }) {
  const nu = us.length, nv = vs.length;
  const inSite = (p) => !rings || rings.some((ring) => insideRing(ring, p));
  const inside = (a, b) => !rings || segmentInside(rings, a, b);
  const spansOn = (along, station) => {
    const [lo, hi, a, b] = along ? ['u0', 'u1', 'v0', 'v1'] : ['v0', 'v1', 'u0', 'u1'];
    return [
      ...boxes.filter((box) => station > box[lo] + EPS && station < box[hi] - EPS).map((box) => ({ low: box[a], high: box[b], box })),
      ...blocks.flatMap((ring) => scanRing(ring, along, station).map(([low, high]) => ({ low, high, box: null }))),
    ];
  };
  const spans = [vs.map((v) => spansOn(0, v)), us.map((u) => spansOn(1, u))];
  // where a line across the rows would squeeze through a gap no cable passes: [v0, v1]
  const tight = us.map((u) => {
    const left = boxes.filter((b) => u - b.u1 > -EPS && u - b.u1 < MIN_GAP), right = boxes.filter((b) => b.u0 - u > -EPS && b.u0 - u < MIN_GAP);
    return left.flatMap((a) => right.filter((b) => b.u0 - a.u1 < MIN_GAP - EPS && Math.min(a.v1, b.v1) > Math.max(a.v0, b.v0) + EPS)
      .map((b) => [Math.max(a.v0, b.v0), Math.min(a.v1, b.v1)]));
  });
  const free = (along, line, a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return !spans[along][line].some(({ low, high }) => lo < high - EPS && hi > low + EPS)
      && !(along && tight[line].some(([v0, v1]) => lo < v1 - EPS && hi > v0 + EPS));
  };
  const valid = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const id = j * nu + i, covered = spans[0][j].some(({ low, high }) => us[i] > low + EPS && us[i] < high - EPS);
      valid[id] = !covered && (id === source || inSite([us[i], vs[j]])) ? 1 : 0;
    }
  }
  const hOK = new Uint8Array(nu * nv), vOK = new Uint8Array(nu * nv);
  // an inverter on the edge of the site, or just off it: its way is on the site when the middle of it is
  const edge = !inSite([us[source % nu], vs[Math.floor(source / nu)]]);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const id = j * nu + i;
      if (!valid[id]) continue;
      const on = (to, p, q) => (edge && (id === source || to === source) ? inSite([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]) : inside(p, q));
      if (i + 1 < nu && valid[id + 1] && free(0, j, us[i], us[i + 1]) && on(id + 1, [us[i], vs[j]], [us[i + 1], vs[j]])) hOK[id] = 1;
      if (j + 1 < nv && valid[id + nu] && free(1, i, vs[j], vs[j + 1]) && on(id + nu, [us[i], vs[j]], [us[i], vs[j + 1]])) vOK[id] = 1;
    }
  }
  // a short way off the lines of the grid
  const clear = (a, b) => inside(a, b) && !boxes.some((box) => hitsBox(a, b, box)) && !blocks.some((ring) => hitsRing(a, b, ring));
  return { nu, nv, hOK, vOK, valid, free, inside, clear };
}

const oblique = ([a, b]) => {
  const du = Math.abs(b[0] - a[0]), dv = Math.abs(b[1] - a[1]);
  return Math.min(du, dv) > OBLIQUE * Math.hypot(du, dv);
};

/** A line moved sideways by `by` metres (left of its direction), its corners mitred. */
function parallelLine(points, by, closed = false) {
  const line = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-6);
  if (closed && line.length > 1 && Math.hypot(line[0][0] - line.at(-1)[0], line[0][1] - line.at(-1)[1]) < 1e-6) line.pop();
  if (line.length < 2) return [];
  const count = closed ? line.length : line.length - 1;
  const normals = Array.from({ length: count }, (_, i) => {
    const a = line[i], b = line[(i + 1) % line.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  });
  const out = line.map((p, i) => {
    const next = normals[closed ? i : Math.min(i, count - 1)], before = normals[closed ? (i + count - 1) % count : Math.max(i - 1, 0)];
    const sum = [next[0] + before[0], next[1] + before[1]], size = sum[0] * sum[0] + sum[1] * sum[1];
    const k = size > 0.5 ? 2 * by / size : by;             // a mitre, not longer than twice the offset
    const m = size > 0.5 ? sum : next;
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
  if (closed) out.push(out[0]);
  return out;
}

/** The lanes at an angle to the rows: in the drawn trenches, beside the roads and inside the site edge. */
function obliqueLanes({ trenchLines, roadShapes, rings }) {
  const lanes = trenchLines.map((points) => ({ points, cost: TRENCH_COST }));
  for (const { segments, radius, edges } of roadShapes) {
    if (edges?.length) {
      for (const edge of edges) for (const [verge, cost] of ROAD_VERGES) lanes.push({ points: parallelLine(edge, -verge, true), cost, loop: true });
      continue;
    }
    const runs = [];
    for (const { a, b } of segments) {
      const run = runs.at(-1), end = run?.at(-1);
      if (end && Math.hypot(end[0] - a[0], end[1] - a[1]) < 1e-6) run.push(b);
      else runs.push([a, b]);
    }
    for (const run of runs) for (const side of [-1, 1]) for (const [verge, cost] of ROAD_VERGES) {
      lanes.push({ points: parallelLine(run, side * (radius + verge)), cost });
    }
  }
  for (const ring of rings || []) {
    const area = ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
    lanes.push({ points: parallelLine(ring, area > 0 ? MARGIN : -MARGIN, true), cost: EDGE_LANE });
  }
  return lanes.filter(({ points }) => points.length > 1 && points.slice(1).some((p, i) => oblique([points[i], p])));
}

/** Whether the segment a → b passes through the inside of a rectangle. */
function hitsBox([au, av], [bu, bv], { u0, u1, v0, v1 }) {
  let enter = 0, leave = 1;
  for (const [from, step, lo, hi] of [[au, bu - au, u0, u1], [av, bv - av, v0, v1]]) {
    if (Math.abs(step) < EPS) {
      if (from <= lo + EPS || from >= hi - EPS) return false;
    } else {
      const s = (lo - from) / step, t = (hi - from) / step;
      enter = Math.max(enter, Math.min(s, t));
      leave = Math.min(leave, Math.max(s, t));
    }
  }
  return leave - enter > EPS;
}

/** Whether the segment a → b passes through the inside of a convex polygon. */
function hitsConvex(a, b, polygon) {
  let enter = 0, leave = 1, area = 0;
  for (let i = 0; i < polygon.length; i++) { const p = polygon[i], q = polygon[(i + 1) % polygon.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area < 0 ? -1 : 1;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) continue;   // a corner given twice is no edge
    const side = (x) => sign * ((q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]));
    const from = side(a), to = side(b);
    if (from <= EPS && to <= EPS) return false;
    if (from < 0) enter = Math.max(enter, from / (from - to));
    else if (to < 0) leave = Math.min(leave, from / (from - to));
  }
  return (leave - enter) * Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6;
}

/** Whether the segment a → b touches the inside of any polygon. */
export function hitsRing(a, b, ring) {
  const side = (p, q, x) => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
  return insideRing(ring, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) || ring.some((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return side(a, b, p) * side(a, b, q) < -EPS && side(p, q, a) * side(p, q, b) < -EPS;
  });
}

/**
 * The nodes and links of the oblique lanes on a grid: a node wherever a lane crosses
 * a line of the grid, tied along that line to the grid nodes on both sides. `links`
 * by node: { to, length, dir }, where `dir` names the direction of travel.
 */
function laneNetwork({ lanes, grid, us, vs, boxes, blocks, rings, site, footprints, weights }) {
  const { nu, nv, valid, free } = grid, base = nu * nv;
  const points = [], links = new Map(), bends = new Map();
  const paved = footprints.map((polygon) => ({ polygon, box: [0, 1].flatMap((k) => { const all = polygon.map((p) => p[k]); return [Math.min(...all), Math.max(...all)]; }) }));
  const beside = (a, b, [u0, u1, v0, v1]) => Math.max(a[0], b[0]) < u0 || Math.min(a[0], b[0]) > u1 || Math.max(a[1], b[1]) < v0 || Math.min(a[1], b[1]) > v1;
  const clear = (a, b, near = boxes) => (!rings || segmentInside(rings, a, b))
    && !near.some((box) => hitsBox(a, b, box)) && !paved.some(({ polygon, box }) => !beside(a, b, box) && hitsConvex(a, b, polygon)) && !blocks.some((ring) => hitsRing(a, b, ring));
  const link = (a, b, length, dir) => {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!links.has(from)) links.set(from, []);
      links.get(from).push({ to, length, dir });
    }
  };
  let dir = 0;                                              // below zero: 1 and nu are the directions of the grid
  const gentle = ([pu, pv], [du, dv]) => Math.abs(pu * dv - pv * du) < BEND * Math.hypot(du, dv) * Math.hypot(pu, pv) && pu * du + pv * dv > 0;
  for (const { points: line, cost, loop } of lanes) {
    let last = null;                                        // the node at the end of the run so far
    let opening = null;                                     // of a loop: its first node and direction
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], du = b[0] - a[0], dv = b[1] - a[1], length = Math.hypot(du, dv);
      if (length < 1e-6 || !oblique([a, b])) { last = null; continue; }
      dir--;
      if (last) {
        const before = line[k - 2];
        if (gentle([a[0] - before[0], a[1] - before[1]], [du, dv])) bends.set(dir, dir + 1);
      }
      const stops = [0, 1];
      for (let i = lowerBound(us, Math.min(a[0], b[0])); i < nu && us[i] <= Math.max(a[0], b[0]); i++) stops.push((us[i] - a[0]) / du);
      for (let j = lowerBound(vs, Math.min(a[1], b[1])); j < nv && vs[j] <= Math.max(a[1], b[1]); j++) stops.push((vs[j] - a[1]) / dv);
      const box = { u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) };
      const near = boxes.filter((t) => t.u0 < box.u1 && t.u1 > box.u0 && t.v0 < box.v1 && t.v1 > box.v0);
      let from = last;
      for (const t of unique(stops)) {
        const p = [a[0] + du * t, a[1] + dv * t];
        const atU = us[nearestIndex(us, p[0])], atV = vs[nearestIndex(vs, p[1])];
        if (Math.abs(atU - p[0]) < 1e-6) p[0] = atU;          // exactly on the line of the grid
        if (Math.abs(atV - p[1]) < 1e-6) p[1] = atV;
        if (from && Math.hypot(p[0] - points[from - base][0], p[1] - points[from - base][1]) < 1e-6) continue;
        const id = base + points.length;
        points.push(p);
        if (loop && k === 1 && !opening) opening = { id, dir, step: [du, dv] };
        if (from && clear(points[from - base], p, near)) {
          const run = Math.hypot(p[0] - points[from - base][0], p[1] - points[from - base][1]);
          link(from, id, run * cost * (site && !segmentInside(site, points[from - base], p) ? OUTSIDE : 1), dir);
        }
        const i = nearestIndex(us, p[0]), j = nearestIndex(vs, p[1]);
        if (Math.abs(us[i] - p[0]) < 1e-6) {
          const up = lowerBound(vs, p[1] - 1e-9);
          for (const at of [up - 1, up]) {
            const node = at * nu + i;
            if (at < 0 || at >= nv || !valid[node] || !free(1, i, p[1], vs[at]) || !clear(p, [us[i], vs[at]], [])) continue;
            link(id, node, Math.abs(vs[at] - p[1]) * weights.v[Math.max(0, up - 1) * nu + i], nu);
          }
        }
        if (Math.abs(vs[j] - p[1]) < 1e-6) {
          const up = lowerBound(us, p[0] - 1e-9);
          for (const at of [up - 1, up]) {
            const node = j * nu + at;
            if (at < 0 || at >= nu || !valid[node] || !free(0, j, p[0], us[at]) || !clear(p, [us[at], vs[j]], [])) continue;
            link(id, node, Math.abs(us[at] - p[0]) * weights.h[j * nu + Math.max(0, up - 1)], 1);
          }
        }
        from = id;
      }
      last = from;
      if (opening && k === line.length - 1) {               // the loop comes back to its first point
        link(from, opening.id, 0, dir);
        if (gentle([du, dv], opening.step)) bends.set(opening.dir, dir);
      }
    }
  }
  return points.length ? { points, links, bends } : null;
}

/** Compare the cost first, then the corners. */
const compareCost = (a, b) => (Math.abs(a[0] - b[0]) > EPS ? a[0] - b[0] : a[1] - b[1]);

const ACROSS = 0, ALONG = 1, SLANT = 2;   // how a cable passes a node: along the row, across the rows, on an oblique lane

/**
 * The cheapest way from the inverter to every node, for each direction it may pass
 * there: state = node · 3 + direction. A corner costs TURN_COST wherever it is.
 */
function shortestFrom({ grid, us, vs, starts, bridges, weights, targets }) {
  const { nu, nv, hOK, vOK, lanes } = grid, base = nu * nv, size = (base + (lanes?.points.length || 0)) * 3;
  const costs = new Array(size), prev = new Int32Array(size).fill(-1), dirs = new Int32Array(size);
  const queue = heap(compareCost);
  const offer = (state, cost, from, dir) => {
    if (costs[state] && compareCost(cost, costs[state]) >= 0) return;
    costs[state] = cost; prev[state] = from; dirs[state] = dir;
    queue.push(cost, state);
  };
  for (const { id, way, cost } of starts) offer(id * 3 + way, [cost, 0], -1, way === ACROSS ? 1 : nu);
  const left = new Set(targets);
  let limit = 0;
  while (queue.size) {
    const [cost, state] = queue.pop();
    if (cost !== costs[state]) continue;
    const id = Math.floor(state / 3), incoming = dirs[state];
    // the other directions at a node matter only while they cost no more than a corner extra
    if (left.delete(id)) limit = cost[0] + TURN_COST;
    if (!left.size && cost[0] > limit + EPS) break;
    const step = (to, open, length, dir) => {
      if (!open) return;
      const straight = incoming === dir || lanes?.bends.get(incoming) === dir || lanes?.bends.get(dir) === incoming;
      offer(to * 3 + (dir < 0 ? SLANT : dir === 1 ? ACROSS : ALONG), [cost[0] + length + (straight ? 0 : TURN_COST), cost[1] + (straight ? 0 : 1)], state, dir);
    };
    const ties = lanes?.links.get(id);
    if (ties) for (const { to, length, dir } of ties) step(to, 1, length, dir);
    if (id >= base) continue;
    const i = id % nu, j = (id - i) / nu, { h, v } = weights;
    if (i + 1 < nu) step(id + 1, hOK[id], (us[i + 1] - us[i]) * h[id], 1);
    if (i > 0) step(id - 1, hOK[id - 1], (us[i] - us[i - 1]) * h[id - 1], 1);
    if (j + 1 < nv) step(id + nu, vOK[id], (vs[j + 1] - vs[j]) * v[id], nu);
    if (j > 0) step(id - nu, vOK[id - nu], (vs[j] - vs[j - 1]) * v[id - nu], nu);
    const links = bridges?.get(id);
    if (links) for (const { to, length } of links) step(to, 1, length, Math.floor(id / nu) === Math.floor(to / nu) ? 1 : nu);
  }
  return { costs, prev };
}

const kinds = ['positive', 'negative'];

/** Drop the points in the middle of straight runs. */
function straighten(points) {
  const out = [];
  for (const p of points) {
    if (out.length && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 1e-6) continue;
    if (out.length >= 2) {
      const a = out.at(-2), b = out.at(-1);
      const cross = (b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]);
      if (Math.abs(cross) < 1e-9) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Squared distance from p to the segment a → b. */
function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** What a metre costs on every edge of the grid: more close to a table, less in a drawn trench, a lot over another inverter. */
function edgeWeights({ U, V, boxes, moduleLines, trenchLines, devices, site }) {
  const nu = U.length, nv = V.length;
  const h = new Float64Array(nu * nv).fill(1), v = new Float64Array(nu * nv).fill(1);
  for (const line of moduleLines) {
    const at = nearestIndex(V, line) * nu;
    h.fill(LINE_COST, at, at + nu);
    for (const { u0, u1, v0, v1 } of boxes) if (line > v0 && line < v1) for (const [lo, hi] of [[u0 - TABLE_END, u0], [u1, u1 + TABLE_END]]) {
      for (let i = lowerBound(U, lo - EPS); i + 1 < nu && U[i + 1] <= hi + EPS; i++) h[at + i] = 1;
    }
  }
  for (const box of boxes) {
    const cover = (values, lo, hi, set) => { for (let k = Math.max(0, lowerBound(values, lo) - 1); k + 1 < values.length && values[k] < hi - EPS; k++) if (values[k + 1] > lo + EPS) set(k); };
    for (const [edge, side] of [[box.u0, -1], [box.u1, 1]]) {
      for (let i = lowerBound(U, Math.min(edge, edge + side * NEAR)); i < nu && U[i] <= Math.max(edge, edge + side * NEAR); i++) cover(V, box.v0, box.v1, (j) => { v[j * nu + i] = NEAR_COST; });
    }
    for (const [edge, side] of [[box.v0, -1], [box.v1, 1]]) {
      for (let j = lowerBound(V, Math.min(edge, edge + side * NEAR)); j < nv && V[j] <= Math.max(edge, edge + side * NEAR); j++) cover(U, box.u0, box.u1, (i) => { h[j * nu + i] = NEAR_COST; });
    }
  }
  // an oblique trench is a lane of its own: steps along it are no cheaper
  const straight = trenchLines.flatMap((line) => line.slice(1).map((p, k) => [line[k], p])).filter((run) => !oblique(run));
  const range = (values, a, b) => [Math.max(0, lowerBound(values, Math.min(a, b) - TRENCH_BAND - EPS)), lowerBound(values, Math.max(a, b) + TRENCH_BAND + EPS)];
  for (const [a, b] of straight) {
    const [i0, i1] = range(U, a[0], b[0]), [j0, j1] = range(V, a[1], b[1]), inside = (p) => segmentDistance(p, a, b) <= TRENCH_BAND + EPS;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      if (!inside([U[i], V[j]])) continue;
      if (i + 1 < i1 && inside([U[i + 1], V[j]])) h[j * nu + i] = TRENCH_COST;
      if (j + 1 < j1 && inside([U[i], V[j + 1]])) v[j * nu + i] = TRENCH_COST;
    }
  }
  if (site) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (i + 1 < nu && !segmentInside(site, [U[i], V[j]], [U[i + 1], V[j]])) h[j * nu + i] *= OUTSIDE;
    if (j + 1 < nv && !segmentInside(site, [U[i], V[j]], [U[i], V[j + 1]])) v[j * nu + i] *= OUTSIDE;
  }
  for (const [u, w] of devices) {
    for (let j = lowerBound(V, w - DEVICE); j < nv && V[j] <= w + DEVICE; j++) {
      for (let i = Math.max(0, lowerBound(U, u - DEVICE) - 1); i + 1 < nu && U[i] < u + DEVICE; i++) if (U[i + 1] > u - DEVICE) h[j * nu + i] += DEVICE_COST / Math.max(EPS, U[i + 1] - U[i]);
    }
    for (let i = lowerBound(U, u - DEVICE); i < nu && U[i] <= u + DEVICE; i++) {
      for (let j = Math.max(0, lowerBound(V, w - DEVICE) - 1); j + 1 < nv && V[j] < w + DEVICE; j++) if (V[j + 1] > w - DEVICE) v[j * nu + i] += DEVICE_COST / Math.max(EPS, V[j + 1] - V[j]);
    }
  }
  return { h, v };
}

/** The tables of the string a cable passes on along the line `v`, from `own` toward one side (−1 or +1). */
function ownChain(own, v, side, mine) {
  const chain = [own];
  for (let current = own; ;) {
    const next = mine.find((box) => !chain.includes(box) && v > box.v0 + EPS && v < box.v1 - EPS
      && (side > 0 ? box.u0 - current.u1 : current.u0 - box.u1) > -EPS && (side > 0 ? box.u0 - current.u1 : current.u0 - box.u1) <= OWN_GAP + EPS);
    if (!next) return chain;
    chain.push(next);
    current = next;
  }
}

/**
 * The ways the conductors of a string may leave its tables, all of them together:
 * at an end of a table, or down by a long edge in one place. Each way: `lines` (the
 * points on the structure, by conductor), `lead` (metres, by conductor), and the node
 * and direction where the ground begins (`id`, `way`); `inverter`: it ends there, the
 * inverter being under the same tables.
 */
function waysOut({ string, boxById, grid, U, V, inverter, columns, gaps }) {
  const { valid, free, inside, roadBlocksExit, clear } = grid, nu = U.length;
  const ends = string.sides.map((kind) => ({ uv: string[kind].uv, own: boxById.get(string[kind].tableId) }));
  const ways = [];
  if (string[string.sides[0]].ground) {                      // a cable that starts in the ground (AC at its trench)
    const id = nearestIndex(V, ends[0].uv[1]) * nu + nearestIndex(U, ends[0].uv[0]);
    return valid[id] ? [{ id, way: null, lines: [[]], lead: [0] }] : [];
  }
  if (ends.some(({ own }) => !own)) return [];
  const mine = [...new Set([...(string.tables || []), ...string.sides.map((kind) => string[kind].tableId)].map((id) => boxById.get(id)).filter(Boolean))];
  const open = (along, line, a, b) => free(along, line, a, b) && !roadBlocksExit?.(along, line, a, b);
  /** Every conductor can run on the structure to the column `u` of `box`: the metres, or null. */
  const reach = (box, u) => {
    const lead = ends.map(({ uv: [from, v], own }) => (own === box || ownChain(own, v, Math.sign(u - from) || 1, mine).includes(box) ? Math.abs(u - from) : null));
    return lead.includes(null) ? null : lead;
  };
  for (const box of mine) {
    if (!ends.some(({ own }) => own.v0 < box.v1 - EPS && own.v1 > box.v0 + EPS)) continue;
    if (inverter[0] > box.u0 && inverter[0] < box.u1 && inverter[1] > box.v0 && inverter[1] < box.v1) {
      const lead = reach(box, inverter[0]);
      if (lead) return [{ inverter: true, lines: ends.map(({ uv }) => [[inverter[0], uv[1]]]), lead: lead.map((m, k) => m + Math.abs(inverter[1] - ends[k].uv[1])) }];
    }
    // out by an end of the table, straight on along the row
    for (const side of [-1, 1]) {
      const edge = side < 0 ? box.u0 : box.u1, x = side < 0 ? lowerBound(U, edge + EPS) - 1 : lowerBound(U, edge - EPS);
      if (x < 0 || x >= nu) continue;
      const lead = reach(box, edge), rowsOf = ends.map(({ uv }) => nearestIndex(V, uv[1]));
      if (!lead || rowsOf.some((j) => !valid[j * nu + x] || !open(0, j, edge, U[x]) || !inside([edge, V[j]], [U[x], V[j]]))) continue;
      // the conductors of two lines of modules meet on the lane beside the end
      if (rowsOf.length > 1 && rowsOf[0] !== rowsOf[1] && !open(1, x, V[rowsOf[0]], V[rowsOf[1]])) continue;
      const reachOf = (k) => lead[k] + Math.abs(U[x] - edge);
      for (const k of new Set(rowsOf)) ways.push({
        id: k * nu + x, way: ACROSS, exit: `${box.id} ${side}`, lead: ends.map((_, i) => reachOf(i) + Math.abs(V[rowsOf[i]] - V[k])),
        lines: ends.map((_, i) => (rowsOf[i] === k ? [] : [[U[x], V[rowsOf[i]]]])),
      });
    }
    // down by a long edge, all in one place
    const beside = gaps.filter(({ u, v0, v1 }) => u > box.u0 && u < box.u1 && v0 < box.v1 + ONE_LANE && v1 > box.v0 - ONE_LANE).map(({ u }) => u);
    // and so are the lanes just inside its ends, instead of the end and a step back
    const lanesIn = [[box.u0, box.u0 + END_LANES], [box.u1 - END_LANES, box.u1]].flatMap(([lo, hi]) => U.slice(lowerBound(U, lo), lowerBound(U, hi)));
    const places = unique([...lanesIn, box.u0 + INSET, box.u1 - INSET, ...columns, ...beside, inverter[0]].filter((u) => u >= box.u0 + EPS && u <= box.u1 - EPS));
    for (const side of [-1, 1]) {
      const edge = side < 0 ? box.v0 : box.v1, y = side < 0 ? lowerBound(V, edge + EPS) - 1 : lowerBound(V, edge - EPS);
      if (y < 0 || y >= V.length) continue;
      for (const u of places) {
        const lead = reach(box, u);
        if (!lead) continue;
        const down = lead.map((m, k) => m + Math.abs(edge - ends[k].uv[1])  + Math.abs(V[y] - edge) + TURN_COST + EDGE_EXIT);
        const lines = ends.map(({ uv }) => [[u, uv[1]], [u, V[y]]]);
        const at = nearestIndex(U, u);
        if (Math.abs(U[at] - u) < 1e-6 && valid[y * nu + at] && clear([u, edge], [u, V[y]])) ways.push({ id: y * nu + at, way: ALONG, exit: `${box.id} ${side} ${u}`, lead: down, lines });
        else {
          // onto the lane beside the table, and along it to the next node either way
          const next = lowerBound(U, u);
          for (const x of [next - 1, next]) {
            const id = y * nu + x;
            if (x < 0 || x >= nu || !valid[id] || !open(0, y, u, U[x]) || !inside([u, V[y]], [U[x], V[y]]) || !clear([u, edge], [u, V[y]])) continue;
            ways.push({ id, way: ACROSS, exit: `${box.id} ${side} ${u}`, lead: down.map((m) => m + Math.abs(U[x] - u) + TURN_COST), lines });
          }
        }
      }
    }
  }
  return ways;
}

/** The best way of every string on this grid, with one set of road crossings for the whole inverter. */
function solveGroup({ requests, grid, U, V, boxById, starts, inverter, columns, gaps, weights }) {
  const joint = requests.map((string) => {
    const ways = waysOut({ string, boxById, grid, U, V, inverter, columns, gaps });
    if (ways.length || string.sides.length < 2) return { string, parts: [{ sides: string.sides, ways }] };
    // + and − on rows of their own: each leaves its own table
    return { string, parts: string.sides.map((kind) => ({ sides: [kind], ways: waysOut({ string: { ...string, sides: [kind] }, boxById, grid, U, V, inverter, columns, gaps }) })) };
  }).filter(({ parts }) => parts.every(({ ways }) => ways.length));
  if (!joint.length) return { paths: new Map(), total: [0, 0] };
  const targets = new Set(joint.flatMap(({ parts }) => parts.flatMap(({ ways }) => ways.filter(({ inverter: there }) => !there).map(({ id }) => id))));
  const base = U.length * V.length;
  const pointOf = (id) => (id < base ? [U[id % U.length], V[Math.floor(id / U.length)]] : grid.lanes.points[id - base]);
  let winner;
  for (const bridges of starts.length ? roadBridgeOptions(grid, starts[0].id, inverter, grid.through, grid.every) : [null]) {
    const { costs, prev } = targets.size && starts.length ? shortestFrom({ grid, us: U, vs: V, starts, bridges, weights, targets }) : { costs: [], prev: [] };
    const paths = new Map(), total = [0, 0];
    /** The best of these ways, and the best by every exit. */
    const choose = ({ sides, ways }) => {
      let best = null;
      const by = new Map();
      const offer = (found) => {
        if (!best || compareCost(found.cost, best.cost) < 0) best = found;
        const same = by.get(found.way.exit);
        if (!same || compareCost(found.cost, same.cost) < 0) by.set(found.way.exit, found);
      };
      for (const way of ways) {
        const lead = way.lead.reduce((sum, m) => sum + m, 0);
        if (way.inverter) { offer({ way, cost: [lead, 0], state: -1 }); continue; }
        for (let dir = 0; dir < 3; dir++) {
          const state = way.id * 3 + dir, ground = costs[state];
          if (!ground) continue;
          const turn = way.way == null || way.way === dir ? 0 : 1;
          offer({ way, cost: [lead + sides.length * (ground[0] + turn * TURN_COST), ground[1] + turn], state });
        }
      }
      return best && { best, by, sides };
    };
    const chosen = joint.map(({ string, parts }) => ({ string, parts: parts.map(choose) })).filter(({ parts }) => parts.every(Boolean));
    // the strings of a table leave it by the same end, where that is not much longer
    const byTable = new Map();
    for (const { string, parts: [part, other] } of chosen) {
      const id = string[part.sides[0]].tableId;
      if (other || !part.best.way.exit || string[part.sides.at(-1)].tableId !== id) continue;
      if (!byTable.has(id)) byTable.set(id, []);
      byTable.get(id).push(part);
    }
    for (const parts of byTable.values()) {
      if (parts.every(({ best }) => best.way.exit === parts[0].best.way.exit)) continue;
      const sum = (cost) => parts.reduce((all, part) => { const [m, n] = cost(part); return [all[0] + m, all[1] + n]; }, [0, 0]);
      let shared = null;
      for (const exit of parts[0].by.keys()) {
        if (!parts.every(({ by }) => by.has(exit))) continue;
        const cost = sum(({ by }) => by.get(exit).cost);
        if (!shared || compareCost(cost, shared.cost) < 0) shared = { exit, cost };
      }
      const extra = shared && shared.cost[0] - sum(({ best }) => best.cost)[0];
      if (shared && extra <= ONE_EXIT * parts.reduce((n, { sides }) => n + sides.length, 0)) for (const part of parts) part.best = part.by.get(shared.exit);
    }
    for (const { string, parts } of chosen) {
      const runs = {};
      for (const { sides, best } of parts) {
        const nodes = [];
        for (let state = best.state; state >= 0; state = prev[state]) nodes.push(pointOf(Math.floor(state / 3)));
        sides.forEach((kind, k) => { runs[kind] = straighten([string[kind].uv, ...best.way.lines[k], ...nodes, inverter]); });
        best.cost.forEach((value, i) => { total[i] += value; });
      }
      paths.set(string.key, runs);
    }
    if (!winner || paths.size > winner.paths.size || (paths.size === winner.paths.size && compareCost(total, winner.total) < 0)) winner = { paths, total };
  }
  return winner;
}

/** The lines cables may be laid on: beside the tables, in the middle of narrow gaps, around what blocks the way. */
function gridLines({ boxes, blocks, inSite, roadShapes, trenchLines, ends, inverter }) {
  const us = [], vs = [], gaps = [];
  const besides = new Map([[us, []], [vs, []]]);   // the lanes at a distance from one table
  const paved = roadShapes.flatMap((shape) => shape.footprints);
  const blocked = (p) => !inSite(p) || blocks.some((ring) => insideRing(ring, p)) || paved.some((ring) => insideRing(ring, p));
  for (const box of boxes) {
    let right = Infinity, left = Infinity, back = Infinity, front = Infinity;
    for (const b of boxes) {
      if (b === box) continue;
      if (b.v0 < box.v1 - EPS && b.v1 > box.v0 + EPS) {
        if (b.u0 >= box.u1 - EPS) right = Math.min(right, b.u0 - box.u1); else if (b.u1 <= box.u0 + EPS) left = Math.min(left, box.u0 - b.u1);
      }
      if (b.u0 < box.u1 - EPS && b.u1 > box.u0 + EPS) {
        if (b.v0 >= box.v1 - EPS) back = Math.min(back, b.v0 - box.v1); else if (b.v1 <= box.v0 + EPS) front = Math.min(front, box.v0 - b.v1);
      }
    }
    const lane = (values, edge, side, gap, at) => {
      if (gap < MIN_GAP - EPS) return;
      if (gap <= ONE_LANE) { values.push(edge + side * gap / 2); return; }
      const by = CLEAR.find((m) => !at.some((point) => blocked(point(edge + side * m))));
      if (by) (by < MARGIN ? values : besides.get(values)).push(edge + side * by);
    };
    const acrossRow = [box.v0, (box.v0 + box.v1) / 2, box.v1].map((v) => (u) => [u, v]), alongRow = [box.u0, (box.u0 + box.u1) / 2, box.u1].map((u) => (v) => [u, v]);
    if (right >= MIN_GAP - EPS && right <= ONE_LANE) gaps.push({ u: box.u1 + right / 2, v0: box.v0, v1: box.v1 });
    lane(us, box.u1, 1, right, acrossRow); lane(us, box.u0, -1, left, acrossRow);
    lane(vs, box.v1, 1, back, alongRow); lane(vs, box.v0, -1, front, alongRow);
    if (roadShapes.length && roadNearTable(roadShapes, box, 2 * EDGE_OFFSET)) {
      us.push(box.u0 - VERGE_OFFSET, box.u1 + VERGE_OFFSET, box.u0 - EDGE_OFFSET, box.u1 + EDGE_OFFSET);
      vs.push(box.v0 - VERGE_OFFSET, box.v1 + VERGE_OFFSET, box.v0 - EDGE_OFFSET, box.v1 + EDGE_OFFSET);
    }
  }
  for (const [values, extra] of besides) {
    const middle = [...values];
    values.push(...extra.filter((value) => !middle.some((m) => Math.abs(m - value) < SAME_LANE)));
  }
  us.push(inverter[0]); vs.push(inverter[1]);
  for (const ring of blocks) {
    const u = ring.map((p) => p[0]), v = ring.map((p) => p[1]);
    us.push(Math.min(...u) - MARGIN, Math.max(...u) + MARGIN);
    vs.push(Math.min(...v) - MARGIN, Math.max(...v) + MARGIN);
  }
  // drawn trenches: their straight runs square to the rows become routing lines
  for (const line of trenchLines) for (const [u, v] of line) { us.push(u); vs.push(v); }
  const moduleLines = unique(ends.flatMap(({ positive, negative }) => [positive, negative]).filter(({ ground }) => !ground).map(({ uv }) => uv[1]))
    .filter((line) => !vs.some((v) => Math.abs(v - line) < 1e-3));
  for (const { positive, negative } of ends) {
    for (const { uv, ground } of [positive, negative]) { vs.push(uv[1]); if (ground) us.push(uv[0]); }
  }
  return { us, vs, moduleLines, gaps };
}

/** The rings the inverter (or a cable that starts in the ground) stands in do not block its way. */
const freeOf = (blocks, points) => blocks.filter((ring) => !points.some((p) => insideRing(ring, p)));

/**
 * Modules side by side without gaps stand on one structure: the row of every box ({ id, u0, u1, v0, v1 }), and the rows.
 * Taken along the row, so that rounding across it (turned rows) never breaks one.
 */
export function continuousRows(boxes) {
  const rows = [], lines = new Map(), of = new Map();
  for (const box of [...boxes].sort((a, b) => a.u0 - b.u0)) {
    const at = Math.round(box.v0 / TOUCHING);
    let row = null;
    for (const key of [at, at - 1, at + 1]) row ??= lines.get(key)?.find((r) => Math.abs(r.v0 - box.v0) < TOUCHING && Math.abs(r.v1 - box.v1) < TOUCHING && box.u0 - r.u1 < TOUCHING && box.u0 > r.u0) || null;
    if (row) row.u1 = Math.max(row.u1, box.u1);
    else {
      row = { ...box };
      rows.push(row);
      if (!lines.has(at)) lines.set(at, []);
      lines.get(at).unshift(row);
    }
    of.set(box.id, row);
  }
  return { rows, of };
}

/**
 * @param {object} o
 * @param {Array<{id:string, corners:number[][]}>} o.tables local frame
 * @param {boolean} [o.continuous] rows of modules without gaps: every row is one structure
 * @param {number[][][]} [o.sites] site rings, local frame; cables stay inside them
 * @param {number[][][]} [o.blocks] zones, substations, batteries (rings, local frame) that no cable passes
 * @param {Array<{points:number[][], width:number, shift?:number, closed?:boolean}>} [o.roads] road lines and widths, local frame
 * @param {Array<{key:string, inverter:number, tables?:string[], positive:{tableId:string, point:number[]}, negative:{tableId:string, point:number[]}, sides?:string[]}>} o.strings
 *   `tables`: every table of the string (its cables may pass under them)
 * @param {Map<number, number[]>} o.inverters inverter points, local frame
 * @param {number[][]} [o.devices] the points of all inverters of the plan: cables keep off the other ones
 * @param {number[][][]} [o.trenches] drawn trench centrelines, local frame: preferred to the aisles
 * @returns {Map<string, {positive?:number[][], negative?:number[][]}>} waypoints in the local frame
 *   for the requested sides (both by default), with the terminal and inverter left out; a string without a way is missing
 */
export function routeStringCables({
  tables, continuous = false, sites = null, blocks = [], roads = [], strings, inverters, devices = [...inverters.values()], trenches = [],
}) {
  const result = new Map();
  if (!tables.length || !strings.length) return result;
  const { d, n } = axesOf(tables[0].corners);
  const toUV = (p) => [dot(p, d), dot(p, n)];
  const fromUV = ([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]];

  let boxes = tables.map((tb) => {
    const uv = tb.corners.map(toUV);
    return { id: tb.id, u0: Math.min(...uv.map(([u]) => u)), u1: Math.max(...uv.map(([u]) => u)), v0: Math.min(...uv.map(([, v]) => v)), v1: Math.max(...uv.map(([, v]) => v)) };
  });
  const boxById = new Map(boxes.map((b) => [b.id, b]));
  if (continuous) {
    const { rows, of } = continuousRows(boxes);
    for (const [id, row] of of) boxById.set(id, row);
    boxes = rows;
  }
  const rings = sites?.length ? sites.map((ring) => ring.map(toUV)) : null;
  const rects = blocks.filter((ring) => ring?.length >= 3).map((ring) => ring.map(toUV));
  const roadShapes = cableRoadShapes(roads.map((road) => ({ ...road, points: road.points.map(toUV) })), rings);
  const footprints = roadShapes.flatMap((shape) => shape.footprints);
  const trenchLines = (trenches || []).filter((line) => line?.length >= 2).map((line) => line.map(toUV));
  const lanes = obliqueLanes({ trenchLines, roadShapes, rings });
  const others = devices.map(toUV);

  const groups = new Map();
  for (const string of strings) {
    if (!inverters.has(string.inverter)) continue;
    if (!groups.has(string.inverter)) groups.set(string.inverter, []);
    groups.get(string.inverter).push({
      ...string, sides: string.sides ?? kinds,
      positive: { ...string.positive, uv: toUV(string.positive.point) }, negative: { ...string.negative, uv: toUV(string.negative.point) },
    });
  }
  for (const [inverterId, group] of groups) {
    const inverter = toUV(inverters.get(inverterId));
    const points = [inverter, ...group.flatMap((s) => [s.positive.uv, s.negative.uv])];
    const span = (margin) => [0, 1].map((k) => [Math.min(...points.map((p) => p[k])) - margin, Math.max(...points.map((p) => p[k])) + margin]);
    const around = freeOf(rects, [inverter, ...group.filter(({ positive }) => positive.ground).map(({ positive }) => positive.uv)]);
    const inSiteOf = (within) => (p) => !within || within.some((ring) => insideRing(ring, p));
    let clipped = false;
    /** One attempt: the lines, the grid and the search inside a window around the inverter and its strings. */
    const attempt = (requests, { margin, within, pavement, through = false, anySide = false, every = false }) => {
      const [[u0, u1], [v0, v1]] = span(margin);
      const near = boxes.filter((b) => b.u1 > u0 && b.u0 < u1 && b.v1 > v0 && b.v0 < v1);
      clipped = near.length < boxes.length || margin < Infinity && (trenchLines.length > 0 || roadShapes.length > 0 || around.length > 0);
      const { us, vs, moduleLines, gaps } = gridLines({ boxes: near, blocks: around, inSite: inSiteOf(within), roadShapes, trenchLines, ends: requests, inverter });
      if (through) for (const { closed, segments } of roadShapes) if (closed) {   // a place to stand inside the loop, between its two crossings
        const of = (k) => { const all = segments.flatMap(({ a, b }) => [a[k], b[k]]); return (Math.min(...all) + Math.max(...all)) / 2; };
        us.push(of(0)); vs.push(of(1));
      }
      const U = unique(us).filter((u) => u >= u0 && u <= u1), V = unique(vs).filter((v) => v >= v0 && v <= v1);
      const nodeOf = ([u, v]) => nearestIndex(V, v) * U.length + nearestIndex(U, u);
      const source = nodeOf(inverter);
      const ground = buildGrid({ boxes: near, blocks: around, rings: within, us: U, vs: V, source });
      const cuts = pavement ? cableRoadCuts(roadShapes, U, V) : null;
      const grid = cuts ? restrictCableRoads(ground, cuts, U, V, new Set([source])) : ground;
      grid.through = through;
      grid.every = every;
      const weights = edgeWeights({ U, V, boxes: near, moduleLines, trenchLines, site: within ? null : rings, devices: others.filter((p) => Math.hypot(p[0] - inverter[0], p[1] - inverter[1]) > DEVICE) });
      // (straight through a loop: no lane along its inside)
      grid.lanes = lanes.length && !through ? laneNetwork({ lanes, grid, us: U, vs: V, boxes: near, blocks: around, rings: within, site: within ? null : rings, footprints: pavement ? footprints : [], weights }) : null;
      // under a table: straight in from its nearest side, or from the other long one where the way round is long
      const host = near.find((b) => inverter[0] > b.u0 + EPS && inverter[0] < b.u1 - EPS && inverter[1] > b.v0 + EPS && inverter[1] < b.v1 - EPS);
      let starts = [ACROSS, ALONG].map((way) => ({ id: source, way, cost: 0 }));
      if (host) {
        const i = source % U.length, j = Math.floor(source / U.length);
        const sides = [[ALONG, i, lowerBound(V, host.v0 + EPS) - 1], [ALONG, i, lowerBound(V, host.v1 - EPS)], [ACROSS, lowerBound(U, host.u0 + EPS) - 1, j], [ACROSS, lowerBound(U, host.u1 - EPS), j]]
          .filter(([, x, y]) => x >= 0 && x < U.length && y >= 0 && y < V.length && ground.valid[y * U.length + x])
          .map(([way, x, y]) => ({ id: y * U.length + x, way, cost: way === ALONG ? Math.abs(V[y] - inverter[1]) : Math.abs(U[x] - inverter[0]) }));
        const nearest = Math.min(...sides.map(({ cost }) => cost));
        starts = sides.sort((a, b) => a.cost - b.cost);
        if (!anySide) starts = starts.filter(({ cost, way }) => cost <= nearest + EPS || way === ALONG).map((side) => (side.cost <= nearest + EPS ? side : { ...side, cost: side.cost + FAR_SIDE }));
      }
      const columns = trenchLines.flatMap((line) => line.map(([u]) => u));
      return solveGroup({ requests, grid, U, V, boxById, starts, inverter, columns, gaps, weights });
    };
    const record = (requests, { paths }) => {
      for (const string of requests) {
        const runs = paths.get(string.key);
        if (!runs) continue;
        result.set(string.key, Object.fromEntries(string.sides.map((kind) => [kind, runs[kind].slice(1, -1).map(fromUV)])));
      }
      return requests.filter(({ key }) => !paths.has(key));
    };

    let best = attempt(group, { margin: WINDOW, within: rings, pavement: true });
    const all = { margin: Infinity, within: rings, pavement: true };
    if (best.paths.size < group.length && clipped) {
      const wide = attempt(group, all);
      if (wide.paths.size > best.paths.size) best = wide;
    }
    if (best.paths.size < group.length) {
      const any = attempt(group, { ...all, anySide: true });
      if (any.paths.size > best.paths.size) best = any;
    }
    if (roadShapes.length && rings && best.paths.size < group.length && !roadShapes.some(({ closed }) => closed)) {
      // between roads that bend back: over more than one crossing, before any way off the site
      const rest = group.filter(({ key }) => !best.paths.has(key)), more = attempt(rest, { ...all, every: true });
      if (more.paths.size === rest.length) best = { paths: new Map([...best.paths, ...more.paths]) };
    }
    if (roadShapes.length && rings && best.paths.size < group.length) {
      // Separate plots sometimes meet only at the road. Retry as one inverter group
      // so a route on either plot cannot pick a different crossing on the second pass.
      const across = attempt(group, { ...all, within: null });
      if (across.paths.size > best.paths.size) best = across;
    }
    let missing = record(group, best);
    if (missing.length && roadShapes.some(({ closed }) => closed)) {
      // a loop between them with no way around: straight through it, one crossing on each side
      missing = record(missing, attempt(missing, { ...all, through: true }));
      if (missing.length && rings) missing = record(missing, attempt(missing, { ...all, within: null, through: true }));
    }
    // Geometries with no feasible shared passage still use the ordinary aisles.
    if (missing.length && roadShapes.length) missing = record(missing, attempt(missing, { ...all, pavement: false }));
    if (missing.length && rings) record(missing, attempt(missing, { ...all, within: null, pavement: false }));
  }
  return result;
}
