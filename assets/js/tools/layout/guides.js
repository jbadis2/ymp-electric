/**
 * PV Layout — alignment guides, as the object snap tracking of AutoCAD: a table that is moved holds
 * to the line it stood on and to the lines of the tables near it, a road point to the line of the
 * road before it. Plain numbers in local metres, without DOM or drawing; the tolerances come in pixels.
 *
 * A guide helps and never traps: it holds within GUIDE px, less for a line that is far away, nothing
 * holds right at the start, and an exact snap on a corner or an edge wins over it.
 */
const CORNER = 10, EDGE = 7, GUIDE = 7.5;     // px
const AWAY = 1.6;       // times the guide's reach: nearer than this to its start a thing moves freely
const REACH = 5;        // a table is near within this many of the moved one's own sizes
const SIGHT = 1000;     // px: with nothing between them, one this far away counts too
const MM = 1e-3;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const along = (p, dir, d) => [p[0] + dir[0] * d, p[1] + dir[1] * d];
const square = ([x, y]) => [-y, x];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function unit([x, y]) {
  const length = Math.hypot(x, y);
  return length > MM ? [x / length, y / length] : null;
}

/* ── tables: boxes along the rows (0) and across them (1) ─────────────── */
/** The directions of a layout: along its rows, and across them towards the back. */
export function layoutAxes(azimuth = 0) {
  const a = (azimuth * Math.PI) / 180;
  return [[Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]];
}
export const toRows = ([r, b], p) => [dot(p, r), dot(p, b)];
export const fromRows = ([r, b], [u, v]) => [u * r[0] + v * b[0], u * r[1] + v * b[1]];

/** Middle and half sizes of a table. */
export function boxOf(corners, axes) {
  const [a, b] = [toRows(axes, corners[0]), toRows(axes, corners[2])];
  return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h: [Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2] };
}
/** The same for many tables, as flat lists: they are all looked at on every pointer move. */
export function boxesOf(tables, axes) {
  const n = tables.length, list = () => [new Float64Array(n), new Float64Array(n)], out = { n, c: list(), h: list() };
  tables.forEach(({ corners }, i) => {
    const { c, h } = boxOf(corners, axes);
    for (const k of [0, 1]) { out.c[k][i] = c[k]; out.h[k][i] = h[k]; }
  });
  return out;
}

/** The smaller, by size, of two offsets. */
const less = (a, b) => (Math.abs(b) < Math.abs(a) ? b : a);

/**
 * Exact snap of a moved table: one of its corners onto a corner, or else onto an edge of another.
 * Returns the move, where the corner lands, and for an edge the axis it settles.
 */
function snapBox(own, others, points, w, corner, edge) {
  const [cu, cv] = [own.c[0] + w[0], own.c[1] + w[1]], [hu, hv] = own.h;
  let best = null, near = corner * corner;
  const take = (du, dv) => {
    const d = du * du + dv * dv;
    if (d < near) { near = d; best = [du, dv]; }
  };
  for (const [u, v] of points) take(less(u - cu - hu, u - cu + hu), less(v - cv - hv, v - cv + hv));
  const [U, V] = others.c, [HU, HV] = others.h;
  for (let i = 0; i < others.n; i++) {
    const u = U[i] - cu, v = V[i] - cv, HUi = HU[i], HVi = HV[i];
    if (Math.abs(u) > hu + HUi + corner || Math.abs(v) > hv + HVi + corner) continue;
    take(less(less(u - HUi - hu, u - HUi + hu), less(u + HUi - hu, u + HUi + hu)),
      less(less(v - HVi - hv, v - HVi + hv), less(v + HVi - hv, v + HVi + hv)));
  }
  let settled = null;
  if (!best) {
    let held = edge;
    for (let i = 0; i < others.n; i++) {
      const at = [U[i] - cu, V[i] - cv];
      if (Math.abs(at[0]) > hu + HU[i] + edge || Math.abs(at[1]) > hv + HV[i] + edge) continue;
      for (const k of [0, 1]) {
        const o = 1 - k, H = others.h[k][i], h = own.h[k], side = others.h[o][i];
        if (Math.abs(at[o] - own.h[o]) > side && Math.abs(at[o] + own.h[o]) > side) continue;      // no corner beside this edge
        const d = less(less(at[k] - H - h, at[k] - H + h), less(at[k] + H - h, at[k] + H + h));
        if (Math.abs(d) < held) { held = Math.abs(d); best = k ? [0, d] : [d, 0]; settled = { axis: k, i }; }
      }
    }
  }
  if (!best) return null;
  const move = [w[0] + best[0], w[1] + best[1]];
  // the corner that touches: the one that meets something there
  const spots = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([x, y]) => [own.c[0] + move[0] + x, own.c[1] + move[1] + y]);
  const meets = ([u, v], i) => {
    const du = Math.abs(Math.abs(U[i] - u) - HU[i]), dv = Math.abs(Math.abs(V[i] - v) - HV[i]);
    return settled ? (settled.axis ? dv < MM && Math.abs(U[i] - u) <= HU[i] + MM : du < MM && Math.abs(V[i] - v) <= HV[i] + MM) : du < MM && dv < MM;
  };
  const at = spots.find((s) => {
    if (settled) return meets(s, settled.i);
    if (points.some((p) => distance(p, s) < MM)) return true;
    for (let i = 0; i < others.n; i++) if (meets(s, i)) return true;
    return false;
  });
  return { move, at: at || spots[0], axis: settled ? settled.axis : null };
}

/** How far away along `axis` a table still counts as near. */
const reachOn = (own, axis) => REACH * 2 * own.h[axis];

/**
 * The guide that holds a moved table on axis `k` (0: the line runs across the rows, 1: along them):
 * the line it stood on, or the middle or the same edge of a table near it, or of the next one on either side.
 */
function guideOn(own, others, w, k, tol) {
  const o = 1 - k, here = own.c[k] + w[k], there = own.c[o] + w[o];
  const reach = reachOn(own, o), near = Math.min(tol, own.h[k] / 2);      // small on the screen: more free places than held ones
  const away = Math.abs(w[o]) >= AWAY * tol, C = others.c[k], D = others.c[o], H = others.h[k], HO = others.h[o];
  let value = null, cost = Infinity;
  if (away && Math.abs(w[k]) < tol) { value = 0; cost = Math.abs(w[k]); }
  const next = [-1, -1], clear = [Infinity, Infinity];      // the next table on either side, in its way
  const weigh = (i, gap) => {
    const middle = C[i] - here, bigger = H[i] - own.h[k], holds = near * (1 - 0.6 * gap);
    for (let side = -1; side < 2; side++) {
      const d = middle + side * bigger, size = Math.abs(d);
      if (size >= holds || (!away && Math.abs(w[k] + d) < tol / 4)) continue;      // it stood on this one: free until it leaves
      const c = size + (0.12 * (side ? 2 : 1) + 0.12 * gap) * near;
      if (c < cost) { cost = c; value = w[k] + d; }
    }
  };
  for (let i = 0; i < others.n; i++) {
    const gap = Math.max(0, Math.abs(D[i] - there) - own.h[o] - HO[i]);
    if (gap <= reach) weigh(i, gap / reach);
    const side = D[i] < there ? 0 : 1;
    if (gap < clear[side] && Math.abs(C[i] - here) < own.h[k] + H[i]) { clear[side] = gap; next[side] = i; }
  }
  for (const side of [0, 1]) if (clear[side] > reach && clear[side] < (SIGHT / GUIDE) * tol) weigh(next[side], 0.3);
  if (value === null) return null;
  if (Math.abs(value) < MM) value = 0;
  return { k, value, ...partner(own, others, there, k, value, value === 0 ? reach : Math.max(reach, (SIGHT / GUIDE) * tol)) };
}
/** The nearest table on that line, by its middle if it can be. */
function partner(own, others, there, k, value, reach) {
  const o = 1 - k;
  let i = -1, side = 0, near = Infinity;
  for (let j = 0; j < others.n; j++) {
    const gap = Math.max(0, Math.abs(others.c[o][j] - there) - own.h[o] - others.h[o][j]);
    if (gap > reach) continue;
    const middle = others.c[k][j] - own.c[k] - value, bigger = others.h[k][j] - own.h[k];
    for (const s of [0, -1, 1]) {
      if (Math.abs(middle + s * bigger) >= MM) continue;
      if (gap < near || (gap === near && !s)) { near = gap; i = j; side = s; }
      break;
    }
  }
  return { i, side };
}

/**
 * Where a table goes for a move of `raw` = [along, across] metres.
 * `strict` (Shift): only along or across from where it stood. `exact`: the pointer is on a snap already.
 * Returns { move, d, snap, lines }: the move in both systems, the corner that snapped, the guides to draw.
 */
export function trackTable({ own, others, points = [], axes }, raw, metresPerPixel, { strict = false, exact = false, corners = true } = {}) {
  const tol = GUIDE * metresPerPixel, lock = !strict ? -1 : Math.abs(raw[0]) >= Math.abs(raw[1]) ? 1 : 0;
  let move = [...raw], snap = null;
  const held = [exact, exact], guides = [];
  if (strict) {
    move[lock] = 0;
    held[lock] = true;
    guides.push({ k: lock, value: 0, ...partner(own, others, own.c[1 - lock] + raw[1 - lock], lock, 0, reachOn(own, 1 - lock)) });
  }
  const hit = corners && !exact ? snapBox(own, others, points, move, CORNER * metresPerPixel, EDGE * metresPerPixel) : null;
  if (hit && !(strict && hit.axis === lock)) {
    const off = strict ? Math.abs(hit.move[lock]) : 0;
    move = hit.move;
    if (strict) move[lock] = 0;
    if (off < MM) snap = hit.at;                   // else only level with that corner
    if (hit.axis === null) held.fill(true); else held[hit.axis] = true;
  }
  for (const k of [0, 1]) {
    const guide = held[k] ? null : guideOn(own, others, move, k, tol);
    if (guide) guides.push(guide);
  }
  for (const { k, value } of guides) move[k] = value;
  const xy = (k, a, b) => fromRows(axes, k ? [b, a] : [a, b]);
  const lines = guides.map(({ k, value, i, side }) => {
    const o = 1 - k, line = own.c[k] + value + side * own.h[k], now = own.c[o] + move[o];
    const ends = side ? [now - own.h[o], now + own.h[o]] : [now], marks = [];
    if (value === 0) { ends.push(own.c[o]); marks.push(xy(k, line, own.c[o])); }
    if (i >= 0) {
      const at = others.c[o][i], h = side ? others.h[o][i] : 0;
      ends.push(at - h, at + h);
      marks.push(xy(k, line, at));
    }
    return { a: xy(k, line, Math.min(...ends)), b: xy(k, line, Math.max(...ends)), marks };
  });
  return { move, d: fromRows(axes, move), snap: snap && fromRows(axes, snap), lines };
}

/* ── points of a road ─────────────────────────────────────────────────── */
/*
 * A line to hold to: { at, dir }, `ahead` only past `at`, `length` only that far, `corner` the direction
 * it is square to. In a list the ones that matter more come first.
 */
const PARALLEL = Math.sin((4 * Math.PI) / 180);
/** The directions of the list without those that nearly repeat one before them. */
const distinct = (dirs) => dirs.reduce((out, d) => (d && !out.some((e) => Math.abs(dot(square(e), d)) < PARALLEL) ? [...out, d] : out), []);

/** On from a point as the road came to it, and square to that; with nothing before it, along the `axes`. */
function onwards(at, before, axes) {
  const dir = before && unit(sub(at, before));
  if (dir) return [{ at, dir, ahead: true }, { at, dir: square(dir), corner: [-dir[0], -dir[1]] }];
  return distinct(axes).map((d) => ({ at, dir: d }));
}

/** The guides of the next point of a line being drawn. `beside`: the point before the first, on a road it goes on from. */
export function nextPointLines(points, axes, beside = null) {
  return points.length ? onwards(points.at(-1), points.at(-2) ?? beside, axes) : [];
}

/**
 * The guides of a point that is dragged. `was`: where it stood, null for one pulled out of an end.
 * Between two others: on from each of them, straight from one to the other, and along the pieces it was on.
 */
export function draggedPointLines(points, at, { closed = false, was = null, axes = [] } = {}) {
  const n = points.length, get = (i) => (closed ? points[(i + 2 * n) % n] : points[i]);
  const [a, b] = [get(at - 1), get(at + 1)];
  const lines = [];
  if (a && b) {
    const dir = unit(sub(b, a));
    if (dir) lines.push({ at: a, dir, length: distance(a, b) });
    for (const [p, before] of [[a, get(at - 2)], [b, get(at + 2)]]) {
      const on = before && (n > 3 || !closed) && unit(sub(p, before));
      if (on) lines.push({ at: p, dir: on, ahead: true });
    }
  } else if (a || b) lines.push(...onwards(a || b, get(a ? at - 2 : at + 2), axes));
  if (was) {
    const pieces = [a, b].map((p) => p && unit(sub(was, p)));
    for (const dir of distinct([...pieces, ...pieces.map((d) => d && square(d))])) lines.push({ at: was, dir });
  }
  return lines;
}

/** What to show of a line: the right angle, or the point it goes through; nothing where the road just goes on. */
const signs = ({ at, corner, ahead }) => ({ marks: corner || ahead ? [] : [at], ...(corner && { corner }) });
const within = ({ ahead, length }, s) => (!ahead || s > 0) && (!length || (s > 0 && s < length));

/**
 * The point on the guide that holds `q`, or null. A second guide, or a line square to it through another
 * point of the road (`others`), then holds it on that line too. `edge`: [a, b], the edge it lies on by an
 * exact snap; the guide only settles where on it. `strict` (Shift): on the nearest guide, however far.
 * Returns { point, lines: [{ a, b, marks, corner? }], onEdge }: `marks` what it lines up with, `corner` the right angle at `a`.
 */
export function trackPoint(q, lines, metresPerPixel, { strict = false, start = null, others = [], edge = null } = {}) {
  const tol = GUIDE * metresPerPixel;
  // free around where it started and around the points the guides go through
  if (!strict && [start, ...lines.map(({ at }) => at)].some((p) => p && distance(q, p) < AWAY * tol)) return null;
  let best = null, cost = Infinity;
  lines.forEach((line, rank) => {
    const v = sub(q, line.at), s = dot(v, line.dir), off = Math.abs(dot(v, square(line.dir)));
    if (!within(line, s)) return;
    const c = off + Math.min(rank, 4) * 0.08 * tol;
    // close to the point it starts from, a line holds only what clearly heads along it
    if (c < cost && (strict || off < Math.min(tol * (edge ? 1.6 : 1), 0.2 * Math.abs(s)))) { cost = c; best = { line, s, point: along(line.at, line.dir, s) }; }
  });
  if (!best) return null;
  const { line, s } = best, used = (point, more = []) => ({
    point, onEdge: false, lines: [{ a: line.at, b: line.length ? along(line.at, line.dir, line.length) : point, ...signs(line) }, ...more],
  });
  /** How far along the guide it meets the line through `p` along `dir`. */
  const meet = (p, dir) => {
    const turn = dot(square(line.dir), dir);
    return Math.abs(turn) < 0.25 ? null : dot(square(line.dir), sub(line.at, p)) / turn;
  };
  if (edge) {
    const dir = unit(sub(edge[1], edge[0])), t = dir && meet(edge[0], dir);
    if (t != null && t >= 0 && t <= distance(...edge)) {
      const point = along(edge[0], dir, t);
      if (within(line, dot(sub(point, line.at), line.dir)) && distance(point, q) < 1.6 * tol) return { ...used(point), onEdge: true };
    }
    if (!strict) return null;
  }
  let near = tol, second = null;
  const far = (point, p) => distance(point, p) > 2 * tol;
  for (const other of lines) {
    const t = other === line ? null : meet(other.at, other.dir);
    if (t === null || !within(other, t)) continue;
    const point = along(other.at, other.dir, t), d = distance(point, best.point);
    if (d < near && far(point, line.at) && far(point, other.at) && within(line, dot(sub(point, line.at), line.dir))) {
      near = d;
      second = used(point, [{ a: other.at, b: point, ...signs(other) }]);
    }
  }
  if (second) return second;
  near = 0.8 * tol;
  for (const p of others) {
    const level = dot(sub(p, line.at), line.dir), d = Math.abs(level - s), point = along(line.at, line.dir, level);
    if (d < near && within(line, level) && far(point, p) && far(point, line.at)) { near = d; second = used(point, [{ a: p, b: point, marks: [p] }]); }
  }
  return second || used(best.point);
}
