import { CABLE_CONSTANTS, insideFrame, routeRuns, spatialIndex, tableFrames } from './cable-quantities.js?v=__BUILD__';
import { laneShape } from './cable-graphics.js?v=__BUILD__';
import { continuousRows, routeStringCables } from './cable-router.js?v=__BUILD__';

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
function joinAt(way, line) {
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1], b = way[i], size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let first = null;
    for (let k = 1; k < line.length; k++) {
      const c = line[k - 1], d = line[k], len = Math.hypot(d[0] - c[0], d[1] - c[1]);
      if (size < 1e-9 || len < 1e-9) continue;
      const ca = cross(c, d, a) / len, cb = cross(c, d, b) / len;
      const at = Math.abs(ca) < 1e-4 && Math.abs(cb) < 1e-4 ? [0, 1] : ca * cb <= 0 || Math.min(Math.abs(ca), Math.abs(cb)) < 1e-4 ? [Math.min(1, Math.max(0, ca / (ca - cb)))] : [];
      for (const t of at) {
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const s = ((p[0] - c[0]) * (d[0] - c[0]) + (p[1] - c[1]) * (d[1] - c[1])) / (len * len);
        if (s < -1e-4 || s > 1 + 1e-4) continue;
        if (!first || t < first.t - 1e-9 || (t < first.t + 1e-9 && k > first.k)) first = { t, k, p };
      }
    }
    if (first) return [...way.slice(0, i), first.p, ...line.slice(first.k)];
  }
  return null;
}
const planLength = (line) => line.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - line[i][0], y - line[i][1]), 0);
const tidy = (line) => line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6);

const AC = { along: true };
const legCache = new WeakMap();
export function aroundTables(routes, { tables, index, sites, trenches }) {
  const legs = [];
  routes.forEach(({ points }, i) => {
    if (points.length < 3) return;
    if (foreignMetres(points.slice(0, 2), index, undefined, AC) > 0.01) for (const from of [points[1], points.at(-1)]) legs.push({ i, end: 0, from, to: points[0] });
    if (foreignMetres(points.slice(-2), index, undefined, AC) > 0.01) for (const from of [points.at(-2), points[0]]) legs.push({ i, end: 1, from, to: points.at(-1) });
  });
  if (!legs.length) return routes;
  const key = JSON.stringify([legs, sites, trenches]);
  let ways = legCache.get(tables)?.get(key);
  if (!ways) {
    const xs = legs.flatMap(({ from, to }) => [from[0], to[0]]), ys = legs.flatMap(({ from, to }) => [from[1], to[1]]);
    const close = tables.filter(({ corners }) => corners.some(([x, y]) => x > Math.min(...xs) - 40 && x < Math.max(...xs) + 40 && y > Math.min(...ys) - 40 && y < Math.max(...ys) + 40));
    ways = routeStringCables({
      tables: close, sites, trenches,
      strings: legs.map(({ from }, k) => ({ key: String(k), inverter: k, sides: ['positive'], positive: { ground: true, point: from }, negative: { point: from } })),
      inverters: new Map(legs.map(({ to }, k) => [k, to])),
    });
    if (!legCache.has(tables) || legCache.get(tables).size > 20) legCache.set(tables, new Map());
    legCache.get(tables).set(key, ways);
  }
  const out = [...routes], base = new Map();
  legs.forEach(({ i, end, from, to }, k) => {
    const found = ways.get(String(k))?.positive, leg = `${i}|${end}`;
    if (!found) return;
    if (!base.has(leg)) base.set(leg, out[i]);
    const { points: old } = base.get(leg);
    const flip = (line) => (end ? [...line].reverse() : line);
    const way = tidy([to, ...[...found].reverse(), from]), rest = flip(old).slice(1), joined = joinAt(way, rest);
    if (!joined && from !== rest[0]) return;
    const points = tidy(flip(joined || [...way, ...rest.slice(1)])), metres = planLength(points);
    const less = foreignMetres(points, index, undefined, AC) - foreignMetres(out[i].points, index, undefined, AC);
    if (less < -0.01 || (less < 0.01 && out[i] !== base.get(leg) && metres < out[i].metres - 0.01)) out[i] = { ...out[i], points, metres };
  });
  return out;
}
