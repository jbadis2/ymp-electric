import { addCrossing, cableRoadCuts, cableRoadShapes, restrictCableRoads, roadBridgeOptions, roadNearTable } from './cable-road-crossings.js?v=__BUILD__';
import { ringHolds } from './ring.js?v=__BUILD__';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const EPS = 1e-7;
const EDGE_OFFSET = 0.15;
const VERGE_OFFSET = 0.04;
const MARGIN = 0.6;
const CLEAR = [2, 1, 0.6, 0.15];
const MIN_GAP = 0.3;
const ONE_LANE = 6;
const OWN_GAP = 1.0;
const TOUCHING = 0.1;
const END_LANES = 2;
const INSET = 0.1;
const RETURN_ALONG_STRING = true;
const PAIR = 3;
const OTHER_SIDE = 200;
const ROUNDS = 4;
const SAVED = 1;
const MORE_CROSSINGS = 4;
const ONE_TRENCH = 3;
const AISLES = 6;
const AISLE_RUN = 6;
const AISLE_EXTRA = 7.5;
const AISLE_DIG = 8;
const TRENCH_COST = 0.7;
const NEAR = 0.5;
const TABLE_END = 2.5;
const ASIDE = 2.5;
const ASIDE_COST = 1.02;
const EDGE_LANE = 1.7;
const FAR_SIDE = 40;
const ONE_EXIT = 12;
const SAME_LANE = 0.5;
const VERGE_REACH = 10;
const TRENCH_BAND = 0.5;
const OUTSIDE = 2;
const DEVICE = 0.4;
const DEVICE_COST = 25;
const WINDOW = 60;
const OBLIQUE = 0.02;
const BEND = 0.5;
const STEP = 1.2;
const HOOK = 3;
const TABLES = { turn: 4, exit: 8, under: 4, dig: 3, crossing: 100, near: 1.15, touch: 2, line: 1.15, stub: 5, verges: [[1.2, 1.25], [0.6, 1.3], [0.15, 1.35]] };
const ROWS = { turn: 6, exit: 3, under: 1, dig: 0, crossing: 0, near: 1.5, touch: 1.5, line: 1.5, stub: 0, verges: [[1.2, 1], [0.6, 1.04], [0.15, 1.08]], row: true };

function axesOf(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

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

export const insideRing = (ring, [x, y]) => ringHolds(ring, x, y);

const shorter = (length, turn, than, turned) => (Math.abs(length - than) > EPS ? length < than : turn < turned);

function heap() {
  const lengths = [], turns = [], states = [];
  const put = (i, length, turn, state) => { lengths[i] = length; turns[i] = turn; states[i] = state; };
  return {
    get size() { return states.length; },
    get length() { return lengths[0]; },
    get turns() { return turns[0]; },
    push(length, turn, state) {
      let i = states.length;
      while (i) {
        const p = (i - 1) >> 1;
        if (!shorter(length, turn, lengths[p], turns[p])) break;
        put(i, lengths[p], turns[p], states[p]);
        i = p;
      }
      put(i, length, turn, state);
    },
    pop() {
      const top = states[0], length = lengths.pop(), turn = turns.pop(), state = states.pop(), size = states.length;
      if (!size) return top;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < size && shorter(lengths[l], turns[l], length, turn)) m = l;
        if (r < size && (m === i ? shorter(lengths[r], turns[r], length, turn) : shorter(lengths[r], turns[r], lengths[m], turns[m]))) m = r;
        if (m === i) break;
        put(i, lengths[m], turns[m], states[m]);
        i = m;
      }
      put(i, length, turn, state);
      return top;
    },
  };
}

function scanRing(ring, along, station) {
  const across = 1 - along, hits = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if ((a[across] > station) !== (b[across] > station)) hits.push(a[along] + (b[along] - a[along]) * (station - a[across]) / (b[across] - a[across]));
  }
  hits.sort((x, y) => x - y);
  return Array.from({ length: hits.length >> 1 }, (_, k) => [hits[2 * k], hits[2 * k + 1]]).filter(([low, high]) => high - low > EPS);
}

function segmentInside(rings, a, b) {
  const du = b[0] - a[0], dv = b[1] - a[1], cuts = [0, 1];
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[j], q = ring[i], eu = q[0] - p[0], ev = q[1] - p[1], across = du * ev - dv * eu;
    if (Math.abs(across) < 1e-12) continue;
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
  const columns = new Map();
  const over = (u) => {
    if (!columns.has(u)) columns.set(u, boxes.filter((box) => u > box.u0 + EPS && u < box.u1 - EPS));
    return columns.get(u);
  };
  const clear = (a, b) => inside(a, b) && !(a[0] === b[0] ? over(a[0]) : boxes).some((box) => hitsBox(a, b, box)) && !blocks.some((ring) => hitsRing(a, b, ring));
  return { nu, nv, hOK, vOK, valid, free, inside, clear };
}

const oblique = ([a, b]) => {
  const du = Math.abs(b[0] - a[0]), dv = Math.abs(b[1] - a[1]);
  return Math.min(du, dv) > OBLIQUE * Math.hypot(du, dv);
};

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
    const k = size > 0.5 ? 2 * by / size : by;
    const m = size > 0.5 ? sum : next;
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
  if (closed) out.push(out[0]);
  return out;
}

function obliqueLanes({ trenchLines, roadShapes, rings, rule }) {
  const lanes = trenchLines.map((points) => ({ points, cost: TRENCH_COST }));
  for (const { segments, radius, edges } of roadShapes) {
    if (edges?.length) {
      for (const edge of edges) for (const [verge, cost] of rule.verges) lanes.push({ points: parallelLine(edge, -verge, true), cost, loop: true });
      continue;
    }
    const runs = [];
    for (const { a, b } of segments) {
      const run = runs.at(-1), end = run?.at(-1);
      if (end && Math.hypot(end[0] - a[0], end[1] - a[1]) < 1e-6) run.push(b);
      else runs.push([a, b]);
    }
    for (const run of runs) for (const side of [-1, 1]) for (const [verge, cost] of rule.verges) {
      lanes.push({ points: parallelLine(run, side * (radius + verge)), cost });
    }
  }
  for (const ring of rings || []) {
    const area = ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
    lanes.push({ points: parallelLine(ring, area > 0 ? MARGIN : -MARGIN, true), cost: EDGE_LANE });
  }
  return lanes.filter(({ points }) => points.length > 1 && points.slice(1).some((p, i) => oblique([points[i], p])));
}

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

function hitsConvex(a, b, polygon) {
  let enter = 0, leave = 1, area = 0;
  for (let i = 0; i < polygon.length; i++) { const p = polygon[i], q = polygon[(i + 1) % polygon.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const sign = area < 0 ? -1 : 1;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) continue;
    const side = (x) => sign * ((q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]));
    const from = side(a), to = side(b);
    if (from <= EPS && to <= EPS) return false;
    if (from < 0) enter = Math.max(enter, from / (from - to));
    else if (to < 0) leave = Math.min(leave, from / (from - to));
  }
  return (leave - enter) * Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6;
}

export function hitsRing(a, b, ring) {
  const side = (p, q, x) => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
  return insideRing(ring, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) || ring.some((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return side(a, b, p) * side(a, b, q) < -EPS && side(p, q, a) * side(p, q, b) < -EPS;
  });
}

function laneNetwork({ lanes, grid, us, vs, boxes, blocks, rings, site, footprints, weights }) {
  const { nu, nv, valid, free } = grid, base = nu * nv;
  const points = [], links = new Map(), bends = new Map();
  const paved = footprints.map((polygon) => ({ polygon, box: [0, 1].flatMap((k) => { const all = polygon.map((p) => p[k]); return [Math.min(...all), Math.max(...all)]; }) }));
  const beside = (a, b, [u0, u1, v0, v1]) => Math.max(a[0], b[0]) < u0 || Math.min(a[0], b[0]) > u1 || Math.max(a[1], b[1]) < v0 || Math.min(a[1], b[1]) > v1;
  const clear = (a, b, near = boxes) => (!rings || segmentInside(rings, a, b))
    && !near.some((box) => hitsBox(a, b, box)) && !paved.some(({ polygon, box }) => !beside(a, b, box) && hitsConvex(a, b, polygon)) && !blocks.some((ring) => hitsRing(a, b, ring));
  let edges = 0;
  const link = (a, b, length, dir, plan) => {
    const edge = 2 * base + edges++;
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!links.has(from)) links.set(from, []);
      links.get(from).push({ to, length, dir, edge, plan });
    }
  };
  let dir = 0;
  const gentle = ([pu, pv], [du, dv]) => Math.abs(pu * dv - pv * du) < BEND * Math.hypot(du, dv) * Math.hypot(pu, pv) && pu * du + pv * dv > 0;
  for (const { points: line, cost, loop } of lanes) {
    let last = null;
    let opening = null;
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
        if (Math.abs(atU - p[0]) < 1e-6) p[0] = atU;
        if (Math.abs(atV - p[1]) < 1e-6) p[1] = atV;
        if (from && Math.hypot(p[0] - points[from - base][0], p[1] - points[from - base][1]) < 1e-6) continue;
        const id = base + points.length;
        points.push(p);
        if (loop && k === 1 && !opening) opening = { id, dir, step: [du, dv] };
        if (from && clear(points[from - base], p, near)) {
          const run = Math.hypot(p[0] - points[from - base][0], p[1] - points[from - base][1]);
          link(from, id, run * cost * (site && !segmentInside(site, points[from - base], p) ? OUTSIDE : 1), dir, cost < 1 ? 0 : run);
        }
        const i = nearestIndex(us, p[0]), j = nearestIndex(vs, p[1]);
        if (Math.abs(us[i] - p[0]) < 1e-6) {
          const up = lowerBound(vs, p[1] - 1e-9);
          for (const at of [up - 1, up]) {
            const node = at * nu + i;
            if (at < 0 || at >= nv || !valid[node] || !free(1, i, p[1], vs[at]) || !clear(p, [us[i], vs[at]], [])) continue;
            link(id, node, Math.abs(vs[at] - p[1]) * weights.v[Math.max(0, up - 1) * nu + i], nu, Math.abs(vs[at] - p[1]));
          }
        }
        if (Math.abs(vs[j] - p[1]) < 1e-6) {
          const up = lowerBound(us, p[0] - 1e-9);
          for (const at of [up - 1, up]) {
            const node = j * nu + at;
            if (at < 0 || at >= nu || !valid[node] || !free(0, j, p[0], us[at]) || !clear(p, [us[at], vs[j]], [])) continue;
            link(id, node, Math.abs(us[at] - p[0]) * weights.h[j * nu + Math.max(0, up - 1)], 1, Math.abs(us[at] - p[0]));
          }
        }
        from = id;
      }
      last = from;
      if (opening && k === line.length - 1) {
        link(from, opening.id, 0, dir, 0);
        if (gentle([du, dv], opening.step)) bends.set(opening.dir, dir);
      }
    }
  }
  return points.length ? { points, links, bends, edges } : null;
}

const compareCost = (a, b) => (Math.abs(a[0] - b[0]) > EPS ? a[0] - b[0] : a[1] - b[1]);

const ACROSS = 0, ALONG = 1, SLANT = 2;

function shortestFrom({ grid, us, vs, starts, bridges, weights, targets, load, rule }) {
  const { nu, nv, hOK, vOK, lanes } = grid, base = nu * nv, size = (base + (lanes?.points.length || 0)) * 3;
  const lengths = new Float64Array(size).fill(Infinity), turns = new Int32Array(size), prev = new Int32Array(size).fill(-1), dirs = new Int32Array(size);
  const plain = new Float64Array(size), used = new Int32Array(size).fill(-1);
  const queue = heap();
  const offer = (state, length, turn, from, dir, real, edge) => {
    if (!shorter(length, turn, lengths[state], turns[state])) return;
    lengths[state] = length; turns[state] = turn; prev[state] = from; dirs[state] = dir; plain[state] = real; used[state] = edge;
    queue.push(length, turn, state);
  };
  const dig = (edge, plan) => (load && plan ? plan * rule.dig / Math.max(1, load[edge]) : 0);
  for (const { id, way, cost } of starts) offer(id * 3 + way, cost, 0, -1, way === ACROSS ? 1 : nu, cost, -1);
  const left = new Set(targets);
  let limit = 0;
  while (queue.size) {
    const { length: reached, turns: bent } = queue, state = queue.pop();
    if (reached !== lengths[state] || bent !== turns[state]) continue;
    const id = Math.floor(state / 3), incoming = dirs[state];
    if (left.delete(id)) limit = reached + rule.turn;
    if (!left.size && reached > limit + EPS) break;
    const step = (to, open, length, dir, edge, plan) => {
      if (!open) return;
      const straight = incoming === dir || lanes?.bends.get(incoming) === dir || lanes?.bends.get(dir) === incoming;
      offer(to * 3 + (dir < 0 ? SLANT : dir === 1 ? ACROSS : ALONG), reached + length + dig(edge, plan) + (straight ? 0 : rule.turn), bent + (straight ? 0 : 1), state, dir, plain[state] + length + (straight ? 0 : rule.turn), edge);
    };
    const ties = lanes?.links.get(id);
    if (ties) for (const { to, length, dir, edge, plan } of ties) step(to, 1, length, dir, edge, plan);
    if (id >= base) continue;
    const i = id % nu, j = (id - i) / nu, { h, v } = weights;
    const along = (to, open, plan, weight, dir, edge) => step(to, open, plan * weight, dir, edge, weight < 1 ? 0 : plan);
    if (i + 1 < nu) along(id + 1, hOK[id], us[i + 1] - us[i], h[id], 1, id);
    if (i > 0) along(id - 1, hOK[id - 1], us[i] - us[i - 1], h[id - 1], 1, id - 1);
    if (j + 1 < nv) along(id + nu, vOK[id], vs[j + 1] - vs[j], v[id], nu, base + id);
    if (j > 0) along(id - nu, vOK[id - nu], vs[j] - vs[j - 1], v[id - nu], nu, base + id - nu);
    const links = bridges?.get(id);
    if (links) for (const { to, length } of links) step(to, 1, length, Math.floor(id / nu) === Math.floor(to / nu) ? 1 : nu, -1, 0);
  }
  return { lengths, turns, prev, plain, used };
}

const kinds = ['positive', 'negative'];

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

const sameSpot = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const offset = (a, b) => [b[0] - a[0], b[1] - a[1]];
const square = (p, q) => Math.abs(dot(p, q)) < 1e-6 * Math.hypot(...p) * Math.hypot(...q);

function mergeStep(points, k, back, legal) {
  const [a, b, c, e] = points.slice(k - 1, k + 3), [u, v] = offset(b, c), before = offset(a, b), after = offset(c, e);
  if (Math.hypot(u, v) >= STEP || !square([u, v], before) || !square([u, v], after) || dot(before, after) <= 0) return null;
  if (back) {
    const from = [a[0] + u, a[1] + v], last = points[k - 2];
    return k > 1 && square(offset(last, a), before) && legal([a, b], [from, c]) && legal([last, a], [last, from])
      ? [...points.slice(0, k - 1), from, ...points.slice(k + 2)] : null;
  }
  const to = [e[0] - u, e[1] - v], next = points[k + 3];
  return Math.hypot(u, v) < SAME_LANE && next && square(offset(e, next), after) && legal([c, e], [b, to]) && legal([e, next], [to, next])
    ? [...points.slice(0, k + 1), to, ...points.slice(k + 3)] : null;
}

function shares([a, b], points) {
  const size = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
  return points.some((p, i) => {
    if (!i) return false;
    const [from, to] = [points[i - 1], p].map((q) => ({ at: dot(offset(a, q), dir), off: Math.abs(dot(offset(a, q), [-dir[1], dir[0]])) }));
    return from.off < TOUCHING && to.off < TOUCHING && Math.min(size, Math.max(from.at, to.at)) - Math.max(0, Math.min(from.at, to.at)) > TOUCHING;
  });
}

function mergeAll(paths, path, k, back, legal) {
  const moved = back ? path.slice(k - 1, k + 1) : path.slice(k + 1, k + 3), out = [];
  for (const points of paths) {
    const at = points.findIndex((p) => sameSpot(p, path[k + 1]));
    const next = at > 1 && at + 1 < points.length && sameSpot(points[at - 1], path[k]) ? mergeStep(points, at - 1, back, legal)
      : (at < 0 || back) && !shares(moved, points) && points;
    if (!next) return null;
    out.push(straighten(next));
  }
  return out;
}

function withoutSteps(paths, legal) {
  const next = () => {
    for (const path of paths) for (let k = 1; k + 2 < path.length; k++) for (const back of [true, false]) {
      const merged = mergeStep(path, k, back, legal) && mergeAll(paths, path, k, back, legal);
      if (merged) return merged;
    }
    return null;
  };
  for (let merged = next(); merged; merged = next()) paths = merged;
  return paths;
}

function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function edgeWeights({ U, V, boxes, moduleLines, trenchLines, devices, site, edges, rule }) {
  const nu = U.length, nv = V.length;
  const h = new Float64Array(nu * nv).fill(1), v = new Float64Array(nu * nv).fill(1);
  for (const line of moduleLines) {
    const at = nearestIndex(V, line) * nu;
    h.fill(rule.line, at, at + nu);
    for (const { u0, u1, v0, v1 } of boxes) if (line > v0 && line < v1) for (const [lo, hi] of [[u0 - TABLE_END, u0], [u1, u1 + TABLE_END]]) {
      for (let i = lowerBound(U, lo - EPS); i + 1 < nu && U[i + 1] <= hi + EPS; i++) h[at + i] = 1;
    }
  }
  const nearCost = (gap) => (Math.abs(gap) < TOUCHING ? rule.touch : rule.near);
  for (const box of boxes) {
    const cover = (values, lo, hi, set) => { for (let k = Math.max(0, lowerBound(values, lo) - 1); k + 1 < values.length && values[k] < hi - EPS; k++) if (values[k + 1] > lo + EPS) set(k); };
    for (const [edge, side] of [[box.u0, -1], [box.u1, 1]]) {
      for (let i = lowerBound(U, Math.min(edge, edge + side * NEAR)); i < nu && U[i] <= Math.max(edge, edge + side * NEAR); i++) cover(V, box.v0, box.v1, (j) => { v[j * nu + i] = Math.max(v[j * nu + i], nearCost(U[i] - edge)); });
    }
    for (const [edge, side] of [[box.v0, -1], [box.v1, 1]]) {
      for (let j = lowerBound(V, Math.min(edge, edge + side * NEAR)); j < nv && V[j] <= Math.max(edge, edge + side * NEAR); j++) cover(U, box.u0, box.u1, (i) => { h[j * nu + i] = Math.max(h[j * nu + i], nearCost(V[j] - edge)); });
    }
  }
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
  const beside = [new Uint8Array(nu * nv), new Uint8Array(nu * nv)];
  for (const ring of edges) ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length], reach = (values, p, q) => [Math.max(0, lowerBound(values, Math.min(p, q) - ASIDE) - 1), lowerBound(values, Math.max(p, q) + ASIDE)];
    const [i0, i1] = reach(U, a[0], b[0]), [j0, j1] = reach(V, a[1], b[1]), close = (p, q) => Math.min(...[p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]].map((x) => segmentDistance(x, a, b)), segmentDistance(a, p, q), segmentDistance(b, p, q)) < ASIDE;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const id = j * nu + i, p = [U[i], V[j]];
      if (i + 1 < nu && !beside[0][id] && close(p, [U[i + 1], V[j]])) beside[0][id] = 1;
      if (j + 1 < nv && !beside[1][id] && close(p, [U[i], V[j + 1]])) beside[1][id] = 1;
    }
  });
  [h, v].forEach((weight, k) => beside[k].forEach((on, id) => { if (on && weight[id] >= 1) weight[id] *= ASIDE_COST; }));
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

function waysOut({ string, boxById, grid, U, V, inverter, columns, gaps, rule }) {
  const { valid, free, inside, roadBlocksExit, clear } = grid, nu = U.length;
  const ends = string.sides.map((kind) => ({ uv: string[kind].uv, own: boxById.get(string[kind].tableId) }));
  const ways = [];
  if (string[string.sides[0]].ground) {
    const id = nearestIndex(V, ends[0].uv[1]) * nu + nearestIndex(U, ends[0].uv[0]);
    return valid[id] ? [{ id, way: null, lines: [[]], lead: [0] }] : [];
  }
  if (ends.some(({ own }) => !own)) return [];
  const mine = [...new Set([...(string.tables || []), ...string.sides.map((kind) => string[kind].tableId)].map((id) => boxById.get(id)).filter(Boolean))];
  const open = (along, line, a, b) => free(along, line, a, b) && !roadBlocksExit?.(along, line, a, b);
  const span = ends.map(({ uv }) => uv[0]), low = Math.min(...span), high = Math.max(...span);
  const beyond = high - low <= PAIR && mine.some((box) => low - box.u0 <= PAIR || box.u1 - high <= PAIR) ? rule.under : 1;
  const under = (from, u) => { const inside = Math.abs(Math.min(high, Math.max(low, u)) - from); return inside + beyond * (Math.abs(u - from) - inside); };
  const reach = (box, u) => {
    const lead = ends.map(({ uv: [from, v], own }) => (own === box || ownChain(own, v, Math.sign(u - from) || 1, mine).includes(box) ? under(from, u) : null));
    return lead.includes(null) ? null : lead;
  };
  for (const box of mine) {
    if (!ends.some(({ own }) => own.v0 < box.v1 - EPS && own.v1 > box.v0 + EPS)) continue;
    if (inverter[0] > box.u0 && inverter[0] < box.u1 && inverter[1] > box.v0 && inverter[1] < box.v1) {
      const lead = reach(box, inverter[0]);
      if (lead) return [{ inverter: true, lines: ends.map(({ uv }) => [[inverter[0], uv[1]]]), lead: lead.map((m, k) => m + Math.abs(inverter[1] - ends[k].uv[1])) }];
    }
    const joined = (u, k) => ends.map(({ uv: [from, v], own }, i) => (!rule.row && i !== k && own === ends[k].own && Math.abs(v - ends[k].uv[1]) > EPS
      && Math.max(low - u, u - high) > PAIR ? [[from, ends[k].uv[1]]] : null));
    for (const side of [-1, 1]) for (let x = side < 0 ? lowerBound(U, box.u0 + EPS) - 1 : lowerBound(U, box.u1 - EPS), first = x; x >= 0 && x < nu; x += side) {
      const edge = side < 0 ? box.u0 : box.u1;
      if (x !== first && Math.abs(U[x] - edge) > rule.stub) break;
      const lead = reach(box, edge), rowsOf = ends.map(({ uv }) => nearestIndex(V, uv[1]));
      if (!lead || rowsOf.some((j) => !valid[j * nu + x] || !open(0, j, edge, U[x]) || !inside([edge, V[j]], [U[x], V[j]]))) break;
      if (rowsOf.length > 1 && rowsOf[0] !== rowsOf[1] && !open(1, x, V[rowsOf[0]], V[rowsOf[1]])) continue;
      const reachOf = (k) => lead[k] + Math.abs(U[x] - edge);
      for (const k of new Set(rowsOf)) ways.push({
        id: k * nu + x, way: ACROSS, exit: `${box.id} ${side}`, lead: ends.map((_, i) => reachOf(i) + Math.abs(V[rowsOf[i]] - V[k])),
        lines: joined(edge, rowsOf.indexOf(k)).map((line, i) => line || (rowsOf[i] === k ? [] : [[U[x], V[rowsOf[i]]]])),
        rank: high - low > PAIR || (side < 0 ? low - edge : edge - high) <= PAIR ? 2 : 0,
      });
    }
    const shut = [-1, 1].filter((side) => !ways.some(({ exit }) => exit === `${box.id} ${side}`)).map((side) => (side < 0 ? box.u0 : box.u1));
    const beside = gaps.filter(({ u, v0, v1 }) => u > box.u0 && u < box.u1 && v0 < box.v1 + ONE_LANE && v1 > box.v0 - ONE_LANE).map(({ u }) => u);
    const lanesIn = [[box.u0, box.u0 + END_LANES], [box.u1 - END_LANES, box.u1]].flatMap(([lo, hi]) => U.slice(lowerBound(U, lo), lowerBound(U, hi)));
    const places = unique([...lanesIn, box.u0 + INSET, box.u1 - INSET, ...columns, ...beside, inverter[0], ...(rule.row ? [] : span)].filter((u) => u >= box.u0 + EPS && u <= box.u1 - EPS));
    for (const side of [-1, 1]) {
      const edge = side < 0 ? box.v0 : box.v1, first = side < 0 ? lowerBound(V, edge + EPS) - 1 : lowerBound(V, edge - EPS);
      if (first < 0 || first >= V.length) continue;
      for (const u of places) {
        const lead = reach(box, u);
        if (!lead) continue;
        const down = lead.map((m, k) => m + rule.under * Math.abs(edge - ends[k].uv[1]) + rule.turn + rule.exit);
        const close = ends.reduce((best, { uv }, k) => (Math.abs(uv[1] - edge) < Math.abs(ends[best].uv[1] - edge) ? k : best), 0), early = joined(u, close);
        const at = nearestIndex(U, u), next = lowerBound(U, u), onLine = Math.abs(U[at] - u) < 1e-6;
        for (let y = first; y >= 0 && y < V.length && (rule.row ? y === first : Math.abs(V[y] - edge) <= ONE_LANE) && clear([u, edge], [u, V[y]]); y += side) {
          const lines = ends.map(({ uv }, i) => [...(early[i] || []), [u, early[i] ? ends[close].uv[1] : uv[1]], [u, V[y]]]), way = { exit: `${box.id} ${side} ${u}`, lines, rank: !span.some((at) => Math.abs(at - u) <= PAIR) ? 0 : shut.some((end) => Math.abs(end - u) <= PAIR) ? 2 : 1 };
          const lead = down.map((m) => m + Math.abs(V[y] - edge));
          if (onLine && valid[y * nu + at]) { ways.push({ ...way, id: y * nu + at, way: ALONG, lead }); continue; }
          for (const x of [next - 1, next]) {
            const id = y * nu + x;
            if (x < 0 || x >= nu || !valid[id] || !open(0, y, u, U[x]) || !inside([u, V[y]], [U[x], V[y]])) continue;
            ways.push({ ...way, id, way: ACROSS, lead: lead.map((m) => m + (1 + rule.dig) * Math.abs(U[x] - u) + rule.turn) });
          }
        }
      }
    }
  }
  if (rule.row) return ways;
  const top = Math.max(...ways.map(({ rank }) => rank));
  return ways.map((way) => (way.rank === top ? way : { ...way, lead: way.lead.map((m) => m + OTHER_SIDE) }));
}

function trenchOf(ground) {
  return [0, 1].map((way) => {
    let metres = 0, pieces = 0, band = [];
    const close = () => {
      let end = -Infinity, from = end;
      for (const [, , lo, hi] of [...band.sort((a, b) => a[2] - b[2]), [0, 0, Infinity, Infinity]]) {
        if (lo > end + EPS) { if (end > from) { metres += end - from; if (end - from > AISLE_RUN) pieces++; } from = lo; end = hi; } else end = Math.max(end, hi);
      }
      band = [];
    };
    for (const line of ground.filter(([k]) => k === way).sort((a, b) => a[1] - b[1])) { if (band.length && line[1] - band[0][1] > MIN_GAP) close(); band.push(line); }
    close();
    return { metres, pieces };
  });
}

function solveGroup({ requests, grid, U, V, boxes, boxById, starts, inverter, columns, gaps, weights, rule, devices, dug, sharing }) {
  const joint = requests.map((string) => {
    const apart = !RETURN_ALONG_STRING && string.sides.length > 1 && !string.positive.ground && Math.abs(string.positive.uv[0] - string.negative.uv[0]) > PAIR;
    const ways = apart ? [] : waysOut({ string, boxById, grid, U, V, inverter, columns, gaps, rule });
    if (ways.length || string.sides.length < 2) return { string, parts: [{ sides: string.sides, ways }] };
    return { string, parts: string.sides.map((kind) => ({ sides: [kind], ways: waysOut({ string: { ...string, sides: [kind] }, boxById, grid, U, V, inverter, columns, gaps, rule }) })) };
  }).filter(({ parts }) => parts.every(({ ways }) => ways.length));
  if (!joint.length) return { paths: new Map() };
  const targets = new Set(joint.flatMap(({ parts }) => parts.flatMap(({ ways }) => ways.filter(({ inverter: there }) => !there).map(({ id }) => id))));
  const base = U.length * V.length;
  const pointOf = (id) => (id < base ? [U[id % U.length], V[Math.floor(id / U.length)]] : grid.lanes.points[id - base]);
  const plans = [];
  for (const list of grid.lanes?.links.values() || []) for (const { edge, plan } of list) plans[edge - 2 * base] = plan;
  const digOf = (edge) => {
    if (edge >= 2 * base) return plans[edge - 2 * base];
    const down = edge >= base, id = down ? edge - base : edge, i = id % U.length, j = (id - i) / U.length;
    return (down ? weights.v : weights.h)[id] < 1 ? 0 : down ? V[j + 1] - V[j] : U[i + 1] - U[i];
  };
  const tally = (entries, bridges) => {
    const load = new Float64Array(2 * base + plans.length), crossed = new Map(), total = [0, 0];
    for (const { real, turns, edges, pairs } of entries.values()) {
      total[0] += real;
      total[1] += turns;
      for (const [edge, count] of edges) {
        if (!load[edge]) total[0] += rule.dig * digOf(edge);
        load[edge] += count;
      }
      for (const [way, pair, count] of pairs) crossed.set(way, { pair, count: (crossed.get(way)?.count || 0) + count });
    }
    total[0] += rule.crossing * crossed.size;
    return { entries, total, load, crossed, bridges };
  };
  const search = (bridges, load) => {
    const { lengths, turns, prev, plain, used } = targets.size && starts.length ? shortestFrom({ grid, us: U, vs: V, starts, bridges, weights, targets, load, rule }) : { lengths: [], prev: [] };
    const entries = new Map();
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
        if (way.inverter) { offer({ way, cost: [lead, 0], state: -1, real: lead }); continue; }
        for (let dir = 0; dir < 3; dir++) {
          const state = way.id * 3 + dir, ground = lengths[state];
          if (!(ground < Infinity)) continue;
          const turn = way.way == null || way.way === dir ? 0 : 1;
          offer({ way, cost: [lead + sides.length * (ground + turn * rule.turn), turns[state] + turn], state, real: lead + sides.length * (plain[state] + turn * rule.turn) });
        }
      }
      return best && { best, by, sides };
    };
    const chosen = joint.map(({ string, parts }) => ({ string, parts: parts.map(choose) })).filter(({ parts }) => parts.every(Boolean));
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
      const runs = {}, edges = [], pairs = [];
      for (const { sides, best } of parts) {
        const nodes = [];
        for (let state = best.state; state >= 0; state = prev[state]) {
          nodes.push(pointOf(Math.floor(state / 3)));
          if (used[state] >= 0) edges.push([used[state], sides.length]);
          else if (prev[state] >= 0) {
            const pair = [state, prev[state]].map((at) => Math.floor(at / 3)).sort((a, b) => a - b);
            pairs.push([pair.join(), pair, sides.length]);
          }
        }
        sides.forEach((kind, k) => { runs[kind] = straighten([string[kind].uv, ...best.way.lines[k], ...nodes, inverter]); });
      }
      const sum = (value) => parts.reduce((all, { best }) => all + value(best), 0);
      entries.set(string.key, { group: string[parts[0].sides[0]].tableId, column: runs[string.sides[0]][1][0].toFixed(1), runs, edges, pairs, real: sum(({ real }) => real), turns: sum(({ cost }) => cost[1]) });
    }
    return tally(entries, bridges);
  };
  const known = [];
  const solve = (bridges, load) => {
    const same = known.find((one) => one.bridges === bridges && (one.load === load || (one.load && load && one.load.every((count, edge) => count === load[edge]))));
    if (same) return same.found;
    const found = search(bridges, load);
    known.push({ bridges, load, found });
    return found;
  };
  const mover = ({ load: from, crossed: over }) => {
    const load = from.slice(), crossed = new Map([...over].map(([way, { count }]) => [way, count]));
    const move = (list, sign) => {
      let real = 0, dug = 0, roads = 0;
      for (const { real: own, edges, pairs } of list) {
        real += sign * own;
        for (const [edge, count] of edges) {
          const before = load[edge];
          load[edge] += sign * count;
          if (!before !== !load[edge]) dug += sign * digOf(edge);
        }
        for (const [way, , count] of pairs) {
          const before = crossed.get(way) || 0;
          crossed.set(way, before + sign * count);
          if (!before !== !(before + sign * count)) roads += sign;
        }
      }
      return [real, dug, roads];
    };
    return { load, swap: (from, to) => { const out = move(from, -1), back = move(to, 1); return out.map((value, k) => value + back[k]); } };
  };
  const groupsBy = (entries, name) => {
    const groups = new Map();
    for (const [key, entry] of entries) { if (!groups.has(entry[name])) groups.set(entry[name], []); groups.get(entry[name]).push(key); }
    return [...groups.values()];
  };
  const mix = (now, other) => {
    const entries = new Map(now.entries), { swap } = mover(now);
    for (let changed = true, pass = 0; changed && pass < ROUNDS; pass++) {
      changed = false;
      for (const keys of groupsBy(now.entries, 'group')) {
        const goal = keys.every((key) => entries.get(key) === other.entries.get(key)) ? now : other;
        const from = keys.map((key) => entries.get(key)), to = keys.map((key) => goal.entries.get(key));
        if (to.some((entry) => !entry)) continue;
        const [real, dug, roads] = swap(from, to);
        if (real + rule.dig * dug + rule.crossing * roads < -SAVED) { keys.forEach((key, k) => entries.set(key, to[k])); changed = true; } else swap(to, from);
      }
    }
    return tally(entries, now.bridges);
  };
  const besideTables = new Float64Array(2 * base + plans.length);
  U.forEach((u, i) => { if (boxes.some(({ u0, u1 }) => (u > u1 && u <= u1 + TABLE_END) || (u < u0 && u >= u0 - TABLE_END))) for (let j = 0; j < V.length; j++) besideTables[base + j * U.length + i] = 2 * requests.length; });
  const gathered = (load) => {
    const out = load.slice();
    for (const [lines, at] of [[V, (line, k) => line * U.length + k], [U, (line, k) => base + k * U.length + line]]) {
      const spots = Array.from({ length: lines === V ? U.length : V.length }, (_, k) => k);
      const heavy = Array.from(lines, (_, line) => spots.reduce((sum, k) => sum + load[at(line, k)], 0));
      lines.forEach((line, a) => {
        for (let b = a + 1; b < lines.length && lines[b] - line <= ONE_TRENCH; b++) {
          const [to, from] = heavy[a] >= heavy[b] ? [a, b] : [b, a];
          for (const k of spots) if (load[at(to, k)] && load[at(from, k)]) {
            out[at(to, k)] += out[at(from, k)];
            out[at(from, k)] = 0;
          }
        }
      });
    }
    return out;
  };
  const aislesOf = (load) => Array.from(V.keys()).filter((j) => U.reduce((sum, u, i) => (i && load[j * U.length + i - 1] ? sum + u - U[i - 1] : sum), 0) > AISLE_RUN);
  const shapes = new Map(), beds = [new Map(), new Map()];
  const bedOf = (k, at) => {
    if (!beds[k].has(at)) beds[k].set(at, boxes.map(({ u0, u1, v0, v1 }) => (k ? [v0, v1, u0, u1] : [u0, u1, v0, v1])).filter(([, , near, far]) => at > near - TOUCHING && at < far + TOUCHING));
    return beds[k].get(at);
  };
  const shapeOf = (entry) => {
    if (shapes.has(entry)) return shapes.get(entry);
    const shape = Object.values(entry.runs).map((run) => {
      const line = run.filter((p, i) => !i || i === run.length - 1 || Math.abs((p[0] - run[i - 1][0]) * (run[i + 1][1] - p[1]) - (p[1] - run[i - 1][1]) * (run[i + 1][0] - p[0])) > EPS);
      const out = { metres: 0, slant: 0, edge: 0, over: 0, kinks: [], ground: [] };
      line.slice(1).forEach((b, i) => {
        const a = line[i], size = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.abs(b[1] - a[1]) < 1e-6 ? 0 : 1;
        out.metres += size;
        out.over += devices.filter((p) => segmentDistance(p, a, b) <= DEVICE).length;
        if (Math.abs(b[1 - k] - a[1 - k]) > 1e-6) { out.slant += size; return; }
        const lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]), at = a[1 - k];
        const under = [];
        for (const [from, to, near, far] of bedOf(k, at)) {
          if (from >= hi || to <= lo) continue;
          if (Math.min(Math.abs(at - near), Math.abs(at - far)) < TOUCHING) out.edge += Math.min(hi, to) - Math.max(lo, from);
          if (at > near && at < far) under.push([from, to]);
        }
        let from = lo;
        for (const [start, end] of [...under.sort((p, q) => p[0] - q[0]), [hi, hi]]) { if (start > from + EPS) out.ground.push([k, at, from, start]); from = Math.max(from, end); }
        if (i < 2) return;
        const [z, y] = [line[i - 2], line[i - 1]], side = Math.hypot(a[0] - y[0], a[1] - y[1]), way = (y[0] - z[0]) * (b[0] - a[0]) + (y[1] - z[1]) * (b[1] - a[1]);
        if (way > EPS ? side < STEP : way < -EPS && side < HOOK) out.kinks.push([y, a].flat().map((value) => value.toFixed(2)).join());
      });
      return out;
    });
    shapes.set(entry, shape);
    return shape;
  };
  const fits = (entry, before) => entry && shapeOf(entry).every((shape, k) => {
    const old = shapeOf(before)[k];
    return shape.metres <= old.metres + AISLE_EXTRA && shape.slant <= old.slant + EPS && shape.edge <= old.edge + EPS && shape.over <= old.over && shape.kinks.every((kink) => old.kinks.includes(kink));
  });
  const groundOf = (entries) => [...entries.values()].flatMap((entry) => shapeOf(entry).flatMap(({ ground }) => ground));
  const trenchWith = (entries) => trenchOf([...dug, ...groundOf(entries)]);
  const share = (now, other, before, strict) => {
    const entries = new Map(now.entries), { swap } = mover(now);
    let trench = trenchWith(entries), changed = false;
    for (const keys of [[...entries.keys()], ...groupsBy(now.entries, 'column')]) {
      const moved = keys.filter((key) => entries.get(key) !== other.entries.get(key) && fits(other.entries.get(key), before.entries.get(key)));
      if (!moved.length) continue;
      const from = moved.map((key) => entries.get(key)), to = moved.map((key) => other.entries.get(key)), put = (list) => moved.forEach((key, k) => entries.set(key, list[k]));
      const [real, dig, roads] = swap(from, to);
      if (real + AISLE_DIG * dig + rule.crossing * roads < -SAVED) {
        put(to);
        const next = trenchWith(entries);
        if (next[0].metres + next[1].metres <= trench[0].metres + trench[1].metres + EPS && next[0].metres <= trench[0].metres + EPS && (!strict || next[0].pieces <= trench[0].pieces)) { trench = next; changed = true; continue; }
        put(from);
      }
      swap(to, from);
    }
    return changed ? tally(entries, now.bridges) : now;
  };
  const better = (a, b) => !b || a.entries.size > b.entries.size || (a.entries.size === b.entries.size && compareCost(a.total, b.total) < 0);
  const options = starts.length ? roadBridgeOptions(grid, starts[0].id, inverter, grid.through, grid.every) : [null];
  let winner;
  for (const bridges of options) {
    const first = solve(bridges, null);
    for (const found of options.length > 1 ? [first, solve(bridges, first.load)] : [first]) if (better(found, winner)) winner = found;
  }
  const drawn = ({ entries }) => ({ paths: new Map([...entries].map(([key, { runs }]) => [key, runs])) });
  if (rule.row) return drawn(winner);
  if (winner.bridges && !grid.through && !grid.every) {
    const free = solve(roadBridgeOptions(grid, starts[0].id, inverter, false, true)[0], null), gains = new Map();
    for (const [key, { real, pairs }] of free.entries) for (const [way] of pairs) gains.set(way, (gains.get(way) || 0) + (winner.entries.get(key)?.real ?? Infinity) - real);
    const ranked = [...free.crossed].filter(([way]) => !winner.crossed.has(way)).sort(([, a], [, b]) => b.count - a.count);
    for (const [, { pair }] of [...new Set([...ranked.slice(0, MORE_CROSSINGS), ...ranked.filter(([way]) => gains.get(way) > rule.crossing).sort(([a], [b]) => gains.get(b) - gains.get(a)).slice(0, 2)])]) {
      const more = addCrossing(winner.bridges, grid, pair), found = more && solve(more, null);
      if (found && better(found, winner)) winner = found;
    }
  }
  const { bridges } = winner, tried = [winner];
  for (const start of [() => winner.load, () => besideTables, () => gathered(winner.load)]) for (let round = 0, load = start(); round < ROUNDS; round++) {
    const next = solve(bridges, load), same = next.load.every((count, edge) => count === load[edge]);
    if (same) break;
    tried.push(next);
    if (better(next, winner)) winner = next;
    load = next.load;
  }
  for (const other of tried) winner = mix(winner, other);
  for (let round = 0; round < ROUNDS; round++) {
    const next = mix(winner, solve(bridges, winner.load));
    if (!better(next, winner)) break;
    winner = next;
  }
  if (!sharing) return { ...drawn(winner), ground: groundOf(winner.entries) };
  const aisles = aislesOf(winner.load).sort((a, b) => Math.abs(V[a] - inverter[1]) - Math.abs(V[b] - inverter[1])).slice(0, AISLES);
  const beside = [1, -1].map((side) => aisles.find((j) => side * (V[j] - inverter[1]) > 0)).filter((j) => j !== undefined);
  const trials = [...(beside.length > 1 ? [beside] : []), ...aisles.map((j) => [j])], solved = [];
  const gather = (strict) => trials.reduce((now, open, k) => {
    if (aislesOf(now.load).length < 2) return now;
    if (!solved[k]) {
      const load = besideTables.slice();
      for (const j of open) load.fill(2 * requests.length, j * U.length, (j + 1) * U.length);
      solved[k] = solve(bridges, load);
    }
    return share(now, solved[k], winner, strict);
  }, winner);
  const before = groundOf(winner.entries), pieces = ({ entries }) => trenchWith(entries)[0].pieces, shared = gather(false);
  winner = pieces(shared) > pieces(winner) ? gather(true) : shared;
  return { ...drawn(winner), ground: groundOf(winner.entries), before };
}

function commonLines(spans) {
  const out = [];
  let shared = null;
  for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) {
    if (shared && lo <= shared[1]) { shared = [lo, Math.min(hi, shared[1])]; continue; }
    if (shared) out.push((shared[0] + shared[1]) / 2);
    shared = [lo, hi];
  }
  if (shared) out.push((shared[0] + shared[1]) / 2);
  return out;
}

function gridLines({ boxes, blocks, inSite, roadShapes, trenchLines, ends, inverter, rule }) {
  const us = [], vs = [], gaps = [], rooms = [[], []];
  const besides = [];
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
      if (gap <= ONE_LANE) {
        values.push(edge + side * gap / 2);
        if (!rule.row && blocks.some((ring) => at.length && reaches(ring, box, values === us ? 0 : 1, edge, edge + side * (gap / 2 + MARGIN)))) values.push(edge + side * EDGE_OFFSET);
        return;
      }
      const shut = (m) => at.filter((point) => blocked(point(edge + side * m))).length, least = Math.min(...CLEAR.map(shut));
      if (least === at.length || (rule.row && least)) return;
      const by = CLEAR.find((m) => shut(m) === least);
      if (rule.row && by < MARGIN) { values.push(edge + side * by); return; }
      besides.push({ values, edge, side, by, open: (m) => shut(m) <= least, box });
    };
    const acrossRow = [box.v0, (box.v0 + box.v1) / 2, box.v1].map((v) => (u) => [u, v]), alongRow = [box.u0, (box.u0 + box.u1) / 2, box.u1].map((u) => (v) => [u, v]);
    if (right >= MIN_GAP - EPS && right <= ONE_LANE) gaps.push({ u: box.u1 + right / 2, v0: box.v0, v1: box.v1 });
    if (!rule.row) for (const { positive, negative } of ends) for (const { uv: [u, v], ground } of [positive, negative]) {
      if (ground || u < box.u0 || u > box.u1 || v < box.v0 || v > box.v1) continue;
      if ((left < MIN_GAP - EPS || u - box.u0 > PAIR) && (right < MIN_GAP - EPS || box.u1 - u > PAIR)) us.push(u);
    }
    if (!rule.row) [[right, box.u1], [back, box.v1]].forEach(([gap, edge], k) => { if (gap >= MIN_GAP - EPS && gap <= ONE_LANE) rooms[k].push([edge + EDGE_OFFSET, edge + gap - EDGE_OFFSET]); });
    lane(us, box.u1, 1, right, acrossRow); lane(us, box.u0, -1, left, acrossRow);
    lane(vs, box.v1, 1, back, alongRow); lane(vs, box.v0, -1, front, alongRow);
    if (roadShapes.length && roadNearTable(roadShapes, box, 2 * EDGE_OFFSET)) {
      us.push(box.u0 - VERGE_OFFSET, box.u1 + VERGE_OFFSET, box.u0 - EDGE_OFFSET, box.u1 + EDGE_OFFSET);
      vs.push(box.v0 - VERGE_OFFSET, box.v1 + VERGE_OFFSET, box.v0 - EDGE_OFFSET, box.v1 + EDGE_OFFSET);
    }
  }
  const middles = new Map([us, vs].map((values) => [values, [...values]]));
  for (const { values, edge, side, by, open, box } of besides) {
    const shared = middles.get(values).map((at) => side * (at - edge)).filter((m) => m >= Math.min(by, MARGIN / 2) && m <= ONE_LANE / 2 && open(m));
    if (rule.row && middles.get(values).some((at) => Math.abs(at - edge - side * by) < SAME_LANE)) continue;
    const at = edge + side * (shared.length && !rule.row ? Math.min(...shared) : by);
    values.push(at);
    if (values === us && !rule.row) gaps.push({ u: at, v0: box.v0, v1: box.v1 });
  }
  rooms.forEach((spans, k) => (k ? vs : us).push(...commonLines(spans)));
  us.push(inverter[0]); vs.push(inverter[1]);
  for (const ring of blocks) {
    const u = ring.map((p) => p[0]), v = ring.map((p) => p[1]);
    us.push(Math.min(...u) - MARGIN, Math.max(...u) + MARGIN);
    vs.push(Math.min(...v) - MARGIN, Math.max(...v) + MARGIN);
  }
  for (const line of trenchLines) for (const [u, v] of line) { us.push(u); vs.push(v); }
  const moduleLines = unique(ends.flatMap(({ positive, negative }) => [positive, negative]).filter(({ ground }) => !ground).map(({ uv }) => uv[1]))
    .filter((line) => !vs.some((v) => Math.abs(v - line) < 1e-3));
  for (const { positive, negative } of ends) {
    for (const { uv, ground } of [positive, negative]) { vs.push(uv[1]); if (ground) us.push(uv[0]); }
  }
  return { us, vs, moduleLines, gaps };
}

function reaches(ring, { u0, u1, v0, v1 }, k, from, to) {
  const [lo, hi] = k ? [u0, u1] : [v0, v1], off = ring.map((p) => p[k]), on = ring.map((p) => p[1 - k]);
  return Math.min(...off) < Math.max(from, to) && Math.max(...off) > Math.min(from, to) && Math.min(...on) < hi && Math.max(...on) > lo;
}

function vergeLines(roadShapes, boxes, us, vs) {
  return [[us, vs, 'u0', 'u1', 'v0', 'v1'], [vs, us, 'v0', 'v1', 'u0', 'u1']].map(([values, lines, a0, a1, b0, b1], along) => {
    const more = [];
    for (const [at, spans] of (cableRoadCuts(roadShapes, us, vs)?.[along] || []).entries()) for (const { low, high, transverse } of spans) {
      if (!transverse) continue;
      for (const [edge, side] of [[low, -1], [high, 1]]) {
        const next = side < 0 ? values[lowerBound(values, edge + EPS) - 1] : values[lowerBound(values, edge - EPS)], to = edge + side * MARGIN;
        if (next !== undefined && Math.abs(next - edge) <= VERGE_REACH) continue;
        if (to < values[0] || to > values.at(-1) || more.some((value) => Math.abs(value - to) < HOOK)) continue;
        if (boxes.some((box) => lines[at] > box[b0] - EDGE_OFFSET && lines[at] < box[b1] + EDGE_OFFSET && Math.max(edge, to) > box[a0] && Math.min(edge, to) < box[a1])) continue;
        more.push(to);
      }
    }
    return more;
  });
}

const freeOf = (blocks, points) => blocks.filter((ring) => !points.some((p) => insideRing(ring, p)));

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

export function routeStringCables({
  tables, continuous = false, sites = null, blocks = [], roads = [], strings, inverters, devices = [...inverters.values()], trenches = [],
}) {
  const result = new Map();
  if (!tables.length || !strings.length) return result;
  const { d, n } = axesOf(tables[0].corners);
  const toUV = (p) => [dot(p, d), dot(p, n)];
  const fromUV = ([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]];

  const rule = continuous ? ROWS : TABLES;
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
  const lanes = obliqueLanes({ trenchLines, roadShapes, rings, rule });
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
  const gapTo = ([a, b], { u0, u1, v0, v1 }) => Math.hypot(
    Math.max(0, u0 - Math.max(a[0], b[0]), Math.min(a[0], b[0]) - u1), Math.max(0, v0 - Math.max(a[1], b[1]), Math.min(a[1], b[1]) - v1),
  );
  const inTrench = (line) => trenchLines.some((trench) => trench.slice(1).some((p, i) => line.every((q) => segmentDistance(q, trench[i], p) <= TRENCH_BAND + EPS)));
  const legal = (old, line) => {
    const within = (box) => old.every(([u]) => u > box.u0 && u < box.u1) && line.every(([u]) => u >= box.u0 + INSET && u <= box.u1 - INSET);
    return boxes.every((box) => (hitsBox(...line, box) ? hitsBox(...old, box) && (Math.abs(old[0][1] - old[1][1]) < EPS || within(box)) : gapTo(line, box) >= Math.min(EDGE_OFFSET, gapTo(old, box)) - EPS))
      && !rects.some((ring) => hitsRing(...line, ring) && !hitsRing(...old, ring))
      && !footprints.some((ring) => hitsConvex(...line, ring) && !hitsConvex(...old, ring))
      && (!rings || segmentInside(rings, ...line) || !segmentInside(rings, ...old))
      && (inTrench(line) || !inTrench(old))
      && !others.some((p) => segmentDistance(p, ...line) <= DEVICE && segmentDistance(p, ...old) > DEVICE);
  };

  const laid = new Map();
  const route = (inverterId, sharing) => {
    const group = groups.get(inverterId), dug = [...laid.values()].flatMap(({ ground }) => ground), own = { ground: [], before: [] };
    const inverter = toUV(inverters.get(inverterId));
    const points = [inverter, ...group.flatMap((s) => [s.positive.uv, s.negative.uv])];
    const span = (margin) => [0, 1].map((k) => [Math.min(...points.map((p) => p[k])) - margin, Math.max(...points.map((p) => p[k])) + margin]);
    const around = freeOf(rects, [inverter, ...group.filter(({ positive }) => positive.ground).map(({ positive }) => positive.uv)]);
    const inSiteOf = (within) => (p) => !within || within.some((ring) => insideRing(ring, p));
    let clipped = false;
    const attempt = (requests, { margin, within, pavement, through = false, anySide = false, every = false }) => {
      const [[u0, u1], [v0, v1]] = span(margin);
      const near = boxes.filter((b) => b.u1 > u0 && b.u0 < u1 && b.v1 > v0 && b.v0 < v1);
      clipped = near.length < boxes.length || margin < Infinity && (trenchLines.length > 0 || roadShapes.length > 0 || around.length > 0);
      const { us, vs, moduleLines, gaps } = gridLines({ boxes: near, blocks: around, inSite: inSiteOf(within), roadShapes, trenchLines, ends: requests, inverter, rule });
      if (through) for (const { closed, segments } of roadShapes) if (closed) {
        const of = (k) => { const all = segments.flatMap(({ a, b }) => [a[k], b[k]]); return (Math.min(...all) + Math.max(...all)) / 2; };
        us.push(of(0)); vs.push(of(1));
      }
      let U = unique(us).filter((u) => u >= u0 && u <= u1), V = unique(vs).filter((v) => v >= v0 && v <= v1);
      if (pavement && !rule.row) {
        const [more, across] = vergeLines(roadShapes, near, U, V);
        if (more.length) U = unique([...U, ...more]);
        if (across.length) V = unique([...V, ...across]);
      }
      const nodeOf = ([u, v]) => nearestIndex(V, v) * U.length + nearestIndex(U, u);
      const source = nodeOf(inverter);
      const ground = buildGrid({ boxes: near, blocks: around, rings: within, us: U, vs: V, source });
      const cuts = pavement ? cableRoadCuts(roadShapes, U, V) : null;
      const grid = cuts ? restrictCableRoads(ground, cuts, U, V, new Set([source])) : ground;
      grid.through = through;
      grid.every = every;
      const foreign = others.filter((p) => Math.hypot(p[0] - inverter[0], p[1] - inverter[1]) > DEVICE);
      const weights = edgeWeights({ U, V, boxes: near, moduleLines, trenchLines, edges: rule.row ? [] : [...around, ...(rings || [])], rule, site: within ? null : rings, devices: foreign });
      grid.lanes = lanes.length && !through ? laneNetwork({ lanes, grid, us: U, vs: V, boxes: near, blocks: around, rings: within, site: within ? null : rings, footprints: pavement ? footprints : [], weights }) : null;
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
      return solveGroup({ requests, grid, U, V, boxes: near, boxById, starts, inverter, columns, gaps, weights, rule, devices: foreign, dug, sharing });
    };
    const record = (requests, { paths, ground = [], before = ground }) => {
      own.ground.push(...ground);
      own.before.push(...before);
      const drawn = requests.filter(({ key }) => paths.has(key)), clean = withoutSteps(drawn.flatMap(({ key, sides }) => sides.map((kind) => paths.get(key)[kind])), legal);
      for (const { key, sides } of drawn) result.set(key, Object.fromEntries(sides.map((kind) => [kind, clean.shift().slice(1, -1).map(fromUV)])));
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
      const rest = group.filter(({ key }) => !best.paths.has(key)), more = attempt(rest, { ...all, every: true });
      if (more.paths.size === rest.length) best = { paths: new Map([...best.paths, ...more.paths]), ground: [best, more].flatMap(({ ground = [] }) => ground), before: [best, more].flatMap(({ ground = [], before = ground }) => before) };
    }
    if (roadShapes.length && rings && best.paths.size < group.length) {
      const across = attempt(group, { ...all, within: null });
      if (across.paths.size > best.paths.size) best = across;
    }
    let missing = record(group, best);
    if (missing.length && roadShapes.some(({ closed }) => closed)) {
      missing = record(missing, attempt(missing, { ...all, through: true }));
      if (missing.length && rings) missing = record(missing, attempt(missing, { ...all, within: null, through: true }));
    }
    if (missing.length && roadShapes.length) missing = record(missing, attempt(missing, { ...all, pavement: false }));
    if (missing.length && rings) record(missing, attempt(missing, { ...all, within: null, pavement: false }));
    laid.set(inverterId, own);
  };
  for (const inverterId of groups.keys()) route(inverterId, true);
  const metresOf = (pick) => trenchOf([...laid].flatMap(pick)).reduce((sum, { metres }) => sum + metres, 0);
  const most = metresOf(([, { before }]) => before) + EPS, apart = new Set();
  while (groups.size > 1 && metresOf(([id, { ground, before }]) => (apart.has(id) ? before : ground)) > most) {
    const without = [...laid.keys()].filter((id) => !apart.has(id)).map((id) => ({ id, metres: metresOf(([other, { ground, before }]) => (other === id || apart.has(other) ? before : ground)) }));
    apart.add(without.reduce((a, b) => (b.metres < a.metres ? b : a)).id);
  }
  for (const inverterId of apart) route(inverterId, false);
  return result;
}
