import { CABLE_CONSTANTS, insideFrame, routeRuns, spatialIndex, tableFrames } from './cable-quantities.js?v=__BUILD__';
import { buildACRoutes } from './ac-routes.js?v=__BUILD__';
import { laneShape } from './cable-graphics.js?v=__BUILD__';
import { continuousRows, insideRing, routeStringCables } from './cable-router.js?v=__BUILD__';
import { cleanCableLine } from './cable-run.js?v=__BUILD__';

const ALONG = 0.15;
const TOUCHING = 0.1;
const REACH = 6;
const MARGIN = 0.03;

const segmentDistance = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

export function tableIndex(tables = [], { continuous = false } = {}) {
  const frames = tableFrames(tables), near = spatialIndex(frames);
  const rows = continuous ? continuousRows(frames.map(({ id, u0, u1, v0, v1 }) => ({ id, u0, u1, v0, v1 }))).of : new Map();
  return { near, at: (p) => near(p, p).find((f) => insideFrame(p, f)) || null, structure: (id) => rows.get(id)?.id ?? id };
}

const alongRow = ({ pieces }, { n }) => pieces.every(({ a, b }) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.abs(dx * n[0] + dy * n[1]) <= ALONG * Math.hypot(dx, dy) + 1e-6;
});

function allowedRuns(runs, isOwn, along) {
  let row = null;
  return runs.map((run, i) => {
    if (!run.table) {
      if (row && !(along && run.plan <= CABLE_CONSTANTS.structureGap + 1e-6 && alongRow(run, row))) row = null;
      return true;
    }
    const allowed = isOwn(run.table) || (along && i === 0)
      || Boolean(row && alongRow({ pieces: run.pieces.slice(0, 1) }, row));
    row = allowed ? run.table : null;
    return allowed;
  });
}

export function foreignMetres(points, index, own = new Set(), { along = false } = {}) {
  const runs = routeRuns(points, index.near), mine = new Set([...own].map(index.structure));
  const isOwn = (table) => mine.has(index.structure(table.id));
  if (!runs.some(({ table }) => table && !isOwn(table))) return 0;
  const walk = (list, end) => {
    const host = index.at(end), row = host && index.structure(host.id);
    let on = Boolean(host);
    const carried = list.map(({ table, plan }) => { on = on && (table ? index.structure(table.id) === row : plan < TOUCHING); return on; });
    return allowedRuns(list, isOwn, along).map((ok, i) => ok || carried[i]);
  };
  const there = walk(runs, points[0]);
  const back = walk([...runs].reverse().map((run) => ({ ...run, pieces: [...run.pieces].reverse() })), points.at(-1)).reverse();
  return runs.reduce((sum, run, i) => sum + (there[i] || back[i] ? 0 : run.plan), 0);
}

export function laneRoom(points, { near }) {
  return points.slice(1).map((b, i) => {
    const a = points[i], size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let left = REACH, right = REACH;
    if (size < 1e-6) return [left, right];
    const u = [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
    const lo = [Math.min(a[0], b[0]) - REACH, Math.min(a[1], b[1]) - REACH], hi = [Math.max(a[0], b[0]) + REACH, Math.max(a[1], b[1]) + REACH];
    for (const f of near(lo, hi)) {
      const ring = [[f.u0, f.v0], [f.u1, f.v0], [f.u1, f.v1], [f.u0, f.v1]].map(([p, q]) => {
        const x = p * f.d[0] + q * f.n[0] - a[0], y = p * f.d[1] + q * f.n[1] - a[1];
        return [x * u[0] + y * u[1], y * u[0] - x * u[1]];
      });
      const t0 = Math.min(0.01, size / 3), t1 = size - t0, across = [];
      ring.forEach((p, k) => {
        const q = ring[(k + 1) % 4];
        if (p[0] >= t0 && p[0] <= t1) across.push(p[1]);
        for (const t of [t0, t1]) if ((p[0] < t) !== (q[0] < t)) across.push(p[1] + (q[1] - p[1]) * (t - p[0]) / (q[0] - p[0]));
      });
      if (!across.length) continue;
      const min = Math.min(...across), max = Math.max(...across);
      if (min < -1e-3 && max > 1e-3) { left = Math.min(left, max); right = Math.min(right, -min); }
      else if (max > 1e-3) left = Math.min(left, Math.max(0, min));
      else right = Math.min(right, Math.max(0, -max));
    }
    return [left, right];
  });
}

function placeLane(lane, spread, [left, right]) {
  const edge = (room) => room - Math.min(MARGIN, room / 5);
  const lo = -edge(right), hi = edge(left);
  if (2 * spread > hi - lo) return (lo + hi) / 2 + (lane / spread) * (hi - lo) / 2;
  return lane + Math.max(lo + spread, Math.min(hi - spread, 0));
}

export function conductorShape(points, { lane, spread = Math.abs(lane), room }, unit = 1, { wide = 1, down = false } = {}) {
  if (!lane || points.length < 2) return points;
  const side = down ? -unit : unit;
  for (let k = wide; ; k = k > 1 ? Math.max(1, k / 2) : k / 4) {
    const offsets = points.slice(1).map((_, i) => placeLane(lane * k, spread * k, room?.[i] || [Infinity, Infinity]) * side);
    const info = {}, shape = laneShape(points, offsets, 0.3 * unit, info);
    if (k > 1 && info.dropped) continue;
    const most = 3 * Math.max(...offsets.map(Math.abs)) + 0.3 * unit;
    if (shape.every((p) => points.some((b, i) => i && segmentDistance(p, points[i - 1], b) <= most))) return shape;
    if (k < 0.01) return points;
  }
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const tidy = (line) => line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6);

export const clearOf = (rings, points) => rings.filter((ring) => !points.some((p) => insideRing(ring, p)));
const edgeGap = (ring, p) => ring.reduce((gap, q, i) => Math.min(gap, segmentDistance(p, q, ring[(i + 1) % ring.length])), Infinity);
const holds = (ring, p) => insideRing(ring, p) || edgeGap(ring, p) <= TOUCHING;
const within = (ring, p) => insideRing(ring, p) && edgeGap(ring, p) > TOUCHING;

function pieces(points, rings) {
  return points.slice(1).flatMap((b, i) => {
    const a = points[i], stops = [0, 1], size = Math.hypot(b[0] - a[0], b[1] - a[1]), at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const ring of rings) ring.forEach((p, k) => {
      const q = ring[(k + 1) % ring.length], from = cross(p, q, a), to = cross(p, q, b);
      if ((from < 0) !== (to < 0)) stops.push(from / (from - to));
    });
    stops.sort((s, t) => s - t);
    return stops.slice(1).map((t, k) => ({ a: at(stops[k]), b: at(t), middle: at((t + stops[k]) / 2), metres: (t - stops[k]) * size })).filter(({ metres }) => metres > 1e-6);
  });
}

function outsideMetres(points, sites) {
  if (!sites.length) return 0;
  const stretches = [];
  let open = null;
  for (const { a, b, middle, metres } of pieces(points, sites)) {
    if (sites.some((ring) => holds(ring, middle))) { open = null; continue; }
    if (!open) stretches.push(open = { a, metres: 0 });
    open.b = b;
    open.metres += metres;
  }
  const crossing = ({ a, b, metres }) => sites.some((from) => holds(from, a) && sites.some((to) => to !== from && holds(to, b)
    && metres <= 2 * Math.max(edgeGap(to, a), edgeGap(from, b))));
  return stretches.reduce((sum, stretch) => sum + (crossing(stretch) ? 0 : stretch.metres), 0);
}

function underMetres(points, index, ends) {
  const runs = routeRuns(points, index.near), own = new Set();
  const leave = (list, from) => {
    const host = index.at(from), run = [];
    if (!host) return;
    for (const entry of list) {
      if (entry.table ? index.structure(entry.table.id) !== index.structure(host.id) : entry.plan >= TOUCHING) break;
      run.push(entry);
    }
    const reach = Math.max(...run.flatMap(({ pieces: parts }) => parts.flatMap(({ a, b }) => [a, b])).map((p) => Math.abs((p[0] - from[0]) * host.d[0] + (p[1] - from[1]) * host.d[1])));
    if (reach <= host.v1 - host.v0 || run.every(({ table }) => !table || table === host)) for (const entry of run) own.add(entry);
  };
  leave(runs, points[0]);
  if (ends > 1) leave([...runs].reverse(), points.at(-1));
  return runs.reduce((sum, run) => sum + (run.table && !own.has(run) ? run.plan : 0), 0);
}

const insideMetres = (points, blocks) => pieces(points, blocks).reduce((sum, { middle, metres }) => sum + (blocks.some((ring) => within(ring, middle)) ? metres : 0), 0);

export function blockedRoute(points, blocks) {
  const reach = (line, k) => [Math.min(...line.map((p) => p[k])), Math.max(...line.map((p) => p[k]))], spans = [0, 1].map((k) => reach(points, k));
  const near = clearOf(blocks, [points[0], points.at(-1)]).filter((ring) => spans.every(([lo, hi], k) => { const [from, to] = reach(ring, k); return from < hi && to > lo; }));
  return near.length > 0 && insideMetres(points, near) > 0.01;
}

export function acIssue(points, { index, sites, blocks }) {
  const line = cleanCableLine(points);
  if (outsideMetres(line, sites) > 0.01) return 'outside-site';
  if (insideMetres(line, clearOf(blocks, [points[0], points.at(-1)])) > 0.01) return 'crosses-block';
  return underMetres(line, index, 2) > 0.01 ? 'crosses-table' : null;
}

const wayCache = new WeakMap();
function wayBetween(from, to, { tables, continuous, sites, trenches, blocks, reach }) {
  const key = JSON.stringify([from, to, continuous, sites, trenches, blocks, reach]);
  if (!wayCache.has(tables) || wayCache.get(tables).size > 2000) wayCache.set(tables, new Map());
  const known = wayCache.get(tables);
  if (!known.has(key)) {
    const near = (k, side) => (side < 0 ? Math.min(from[k], to[k]) - reach : Math.max(from[k], to[k]) + reach);
    const close = tables.filter(({ corners }) => corners.some(([x, y]) => x > near(0, -1) && x < near(0, 1) && y > near(1, -1) && y < near(1, 1)));
    known.set(key, routeStringCables({
      tables: close.length ? close : tables.slice(0, 1), continuous, sites, trenches, blocks, inverters: new Map([[0, from]]),
      strings: [{ key: 'ac', inverter: 0, sides: ['positive'], positive: { ground: true, point: to }, negative: { point: to } }],
    }).get('ac')?.positive || null);
  }
  const found = known.get(key);
  return found && tidy([from, ...[...found].reverse(), to]);
}

export function aroundTables(routes, { tables, index, sites, trenches, blocks = [], continuous = false }) {
  const [a, b] = tables[0].corners, size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const own = (points, ends) => clearOf(blocks, ends > 1 ? [points[0], points.at(-1)] : [points[0]]);
  const reach = {
    axis: [(b[0] - a[0]) / size, (b[1] - a[1]) / size],
    faults: (points, ends) => (points.length < 2 ? 0 : outsideMetres(points, sites) + insideMetres(points, own(points, ends)) + underMetres(points, index, ends)),
    around: (from, to, ends) => {
      const found = [];
      for (const wide of [40, Infinity]) {
        const way = wayBetween(from, to, { tables, continuous, sites, trenches, blocks: own([from, to], ends), reach: wide });
        if (way) found.push(way);
        if (way && reach.faults(way, ends) <= 0.01) break;
      }
      return found;
    },
  };
  const groups = new Map(), out = [...routes];
  routes.forEach(({ points }, i) => {
    if (points.length < 2) return;
    const key = points.at(-1).join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ inverter: i, point: points[0] });
  });
  for (const inverters of groups.values()) {
    for (const { inverter: i, issue, ...route } of buildACRoutes({ trenches, inverters, acPoint: routes[inverters[0].inverter].points.at(-1), approaches: true, reach })) {
      if (!issue) { const { direct, ...kept } = routes[i]; out[i] = { ...kept, ...route }; }
    }
  }
  return out;
}
