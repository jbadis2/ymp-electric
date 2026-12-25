/**
 * PV Layout — the closed shapes of a drawing (pure): what can become a plot or a zone.
 *
 * Three kinds: closed polylines, open polylines whose ends (almost) meet, and lines, arcs and open polylines of one
 * layer whose ends meet within JOIN. For the last kind the lines are cut where the end of another one lies on them,
 * double pieces count once, loose ends are dropped, and the shapes are the faces of what is left: a branch, a
 * line drawn twice or an overlap cannot make a shape that is not on the drawing.
 */
export const JOIN = 0.01;               // metres between ends that meet
const NEAR = 1;                         // a single polyline with a wider gap, up to 1 m, is offered with the gap stated
const NEAR_SHARE = 0.02;                // and up to 2% of its length
const TINY = 0.01;                      // m²: slivers between lines that overlap

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const signedArea = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; };
const lengthOf = (p) => { let l = 0; for (let i = 2; i < p.length; i += 2) l += dist(p[i - 2], p[i - 1], p[i], p[i + 1]); return l; };
/** Distance of a point from a segment, and where along it. */
function toSegment(x, y, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)) : 0;
  return [dist(x, y, ax + t * vx, ay + t * vy), t];
}
const toPath = (x, y, p) => { let d = Infinity; for (let i = 2; i < p.length; i += 2) d = Math.min(d, toSegment(x, y, p[i - 2], p[i - 1], p[i], p[i + 1])[0]); return d; };

/** Buckets of points, to find those within r. */
function pointGrid(r) {
  const cells = new Map(), key = (i, j) => i * 73856093 + j * 19349663;
  return {
    add(x, y, v) { const k = key(Math.floor(x / r), Math.floor(y / r)), c = cells.get(k); if (c) c.push([x, y, v]); else cells.set(k, [[x, y, v]]); },
    find(x, y, fn) {
      const i = Math.floor(x / r), j = Math.floor(y / r);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const c of cells.get(key(i + a, j + b)) || []) if (dist(x, y, c[0], c[1]) <= r) fn(c[2], c);
    },
  };
}

/**
 * Shapes of the open lines of one layer.
 * @param lines [{ id, p: [x, y, …] in metres }]
 * @returns [{ parts: [[id, from, to]] vertices of the lines, in order (from > to: backwards), n: lines used, gap }]
 */
export function joinLines(lines) {
  // ends → nodes
  const nodes = [], ends = pointGrid(JOIN);
  const nodeAt = (x, y) => {
    let best = -1, bd = Infinity;
    ends.find(x, y, (v, c) => { const d = dist(x, y, c[0], c[1]); if (d < bd) { bd = d; best = v; } });
    if (best >= 0) return best;
    ends.add(x, y, nodes.length);
    nodes.push([x, y]);
    return nodes.length - 1;
  };
  for (const { p } of lines) { nodeAt(p[0], p[1]); nodeAt(p[p.length - 2], p[p.length - 1]); }

  // pieces between nodes: a line is also cut where an end lies on it. Segments are found through a grid of their size
  const segments = lines.reduce((s, { p }) => s + p.length / 2 - 1, 0);
  const total = lines.reduce((s, { p }) => s + lengthOf(p), 0);
  const cell = Math.max(0.5, total / Math.max(1, segments)), cells = new Map();
  const key = (i, j) => i * 73856093 + j * 19349663;
  nodes.forEach(([x, y], v) => { const k = key(Math.floor(x / cell), Math.floor(y / cell)), c = cells.get(k); if (c) c.push(v); else cells.set(k, [v]); });
  const around = (ax, ay, bx, by, fn) => {
    const i0 = Math.floor((Math.min(ax, bx) - JOIN) / cell), i1 = Math.floor((Math.max(ax, bx) + JOIN) / cell);
    const j0 = Math.floor((Math.min(ay, by) - JOIN) / cell), j1 = Math.floor((Math.max(ay, by) + JOIN) / cell);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > nodes.length) { nodes.forEach((_, v) => fn(v)); return; }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const v of cells.get(key(i, j)) || []) fn(v);
  };
  const pieces = [];                    // { a, b nodes, id, from, to vertices, cutA, cutB: it begins or ends inside a segment, p }
  for (const { id, p } of lines) {
    const last = p.length / 2 - 1, cuts = [];     // [vertex + share of the segment, node, distance]
    for (let s = 0; s < last; s++) {
      const q = s * 2;
      around(p[q], p[q + 1], p[q + 2], p[q + 3], (v) => {
        const [d, t] = toSegment(nodes[v][0], nodes[v][1], p[q], p[q + 1], p[q + 2], p[q + 3]);
        if (d > JOIN) return;
        const l = dist(p[q], p[q + 1], p[q + 2], p[q + 3]);
        const at = t * l <= JOIN ? s : (1 - t) * l <= JOIN ? s + 1 : s + t;       // at a vertex, when that near
        cuts.push([at, v, d]);
      });
    }
    cuts.push([0, nodeAt(p[0], p[1]), -1], [last, nodeAt(p[p.length - 2], p[p.length - 1]), -1]);
    cuts.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    const clean = cuts.filter((c, i) => !i || c[0] !== cuts[i - 1][0]);
    for (let i = 1; i < clean.length; i++) {
      const [from, a] = clean[i - 1], [to, b] = clean[i], path = [...nodes[a]];
      for (let v = Math.floor(from) + 1; v < to; v++) path.push(p[v * 2], p[v * 2 + 1]);
      path.push(...nodes[b]);
      if (a !== b || lengthOf(path) > 4 * JOIN) pieces.push({ a, b, id, from, to, p: path });
    }
  }
  // the same piece drawn twice counts once
  const seen = new Map(), edges = [];
  for (const e of pieces) {
    const k = e.a < e.b ? `${e.a},${e.b}` : `${e.b},${e.a}`, others = seen.get(k) || [];
    const twin = (f) => { for (const [g, h] of [[e.p, f.p], [f.p, e.p]]) for (let i = 0; i < g.length; i += 2) if (toPath(g[i], g[i + 1], h) > 2 * JOIN) return false; return true; };
    if (others.some(twin)) continue;
    others.push(e);
    seen.set(k, others);
    edges.push(e);
  }
  // loose ends go, one after another
  const at = nodes.map(() => []);
  edges.forEach((e, i) => { at[e.a].push(i * 2); at[e.b].push(i * 2 + 1); });
  const gone = new Uint8Array(edges.length), degree = at.map((l) => l.length);
  const loose = [...degree.keys()].filter((v) => degree[v] === 1);
  while (loose.length) {
    const half = at[loose.pop()].find((h) => !gone[h >> 1]);
    if (half === undefined) continue;
    gone[half >> 1] = 1;
    for (const v of [edges[half >> 1].a, edges[half >> 1].b]) if (--degree[v] === 1) loose.push(v);
  }
  // faces: at every node turn to the next piece clockwise
  const angle = (h) => { const { p } = edges[h >> 1]; return h & 1 ? Math.atan2(p[p.length - 3] - p[p.length - 1], p[p.length - 4] - p[p.length - 2]) : Math.atan2(p[3] - p[1], p[2] - p[0]); };
  const next = new Int32Array(edges.length * 2).fill(-1);
  at.forEach((list) => {
    const live = list.filter((h) => !gone[h >> 1]).map((h) => [angle(h), h]).sort((a, b) => a[0] - b[0]).map(([, h]) => h);
    live.forEach((h, i) => { next[h ^ 1] = live[(i + live.length - 1) % live.length]; });    // arriving over h, leave by the next one
  });
  const done = new Uint8Array(edges.length * 2), shapes = [];
  for (let h0 = 0; h0 < done.length; h0++) {
    if (done[h0] || gone[h0 >> 1]) continue;
    const face = [], ring = [];
    for (let h = h0; !done[h]; h = next[h]) {
      done[h] = 1;
      face.push(h);
      const { p } = edges[h >> 1];
      if (h & 1) for (let i = p.length - 2; i > 0; i -= 2) ring.push(p[i], p[i + 1]);
      else for (let i = 0; i < p.length - 2; i += 2) ring.push(p[i], p[i + 1]);
    }
    // the outside of a group of shapes (clockwise) is a shape too, when it is a simple ring round more than one
    const area = signedArea(ring), starts = face.map((h) => (h & 1 ? edges[h >> 1].b : edges[h >> 1].a));
    if (Math.abs(area) < TINY || new Set(starts).size !== starts.length || new Set(face.map((h) => h >> 1)).size !== face.length) continue;
    shapes.push({ area: Math.abs(area), outside: area < 0, face });
  }
  return shapes.map(({ area, outside, face }) => {
    // the pieces of one line that follow each other are one part again
    const parts = [];
    for (const h of face) {
      const { id, from, to } = edges[h >> 1], [s, e] = h & 1 ? [to, from] : [from, to], prev = parts[parts.length - 1];
      if (prev && prev[0] === id && prev[2] === s) prev[2] = e; else parts.push([id, s, e]);
    }
    if (parts.length > 1 && parts[0][0] === parts[parts.length - 1][0] && parts[0][1] === parts[parts.length - 1][2]) parts[0][1] = parts.pop()[1];
    return { area, outside, parts, n: new Set(parts.map(([id]) => id)).size };
  }).filter((s, i, all) => !s.outside || !all.some((o) => !o.outside && Math.abs(o.area - s.area) < TINY && o.parts.length === s.parts.length));
}

/**
 * The vertices of a joined shape: those of its lines, and where two of them meet the end of the first.
 * @param parts from joinLines, `at(id)` → [x, y, …] metres and `vertex(id, i)` → the point for the output, i can be between two vertices
 * @returns {{ ring: [vertex], gap: metres, the largest distance between ends that were joined }}
 */
export function joinedRing(parts, at, vertex) {
  const ring = [];
  let gap = 0;
  const spot = (id, v) => {
    const p = at(id), i = Math.min(Math.floor(v), p.length / 2 - 1), t = v - i;
    return t ? [p[i * 2] + t * (p[i * 2 + 2] - p[i * 2]), p[i * 2 + 1] + t * (p[i * 2 + 3] - p[i * 2 + 1])] : [p[i * 2], p[i * 2 + 1]];
  };
  parts.forEach(([id, from, to], k) => {
    const step = to > from ? 1 : -1;
    // whole vertices of this part; the one shared with the part before is kept once
    const own = [];
    for (let v = step > 0 ? Math.ceil(from) : Math.floor(from); step > 0 ? v <= to : v >= to; v += step) own.push(v);
    const before = parts[(k + parts.length - 1) % parts.length];
    const end = spot(before[0], before[2]), start = spot(id, from);
    gap = Math.max(gap, dist(...end, ...start));
    if (Number.isInteger(before[2])) { if (own[0] === from) own.shift(); }
    else if (!Number.isInteger(from)) ring.push(vertex(id, from));             // two lines that cross where a third one ends
    for (const v of own) ring.push(vertex(id, v));
  });
  return { ring, gap };
}

/** How far apart the ends of an open polyline are, when that is little enough to take it as closed; else null. */
export function gapOf(p) {
  if (p.length < 6) return null;
  const gap = dist(p[0], p[1], p[p.length - 2], p[p.length - 1]);
  if (p.length < 8 && gap <= JOIN) return null;                 // there and back
  return gap <= JOIN || (gap <= NEAR && gap <= NEAR_SHARE * lengthOf(p)) ? gap : null;
}

/** True when two sides of a ring [x, y, …] that are not next to each other cross or touch. */
export function crossesItself(p) {
  const n = p.length / 2;
  const side = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  // the sides from left to right: only those whose spans meet are compared
  const sides = Array.from({ length: n }, (_, i) => { const j = (i + 1) % n; return { i, a: [p[i * 2], p[i * 2 + 1]], b: [p[j * 2], p[j * 2 + 1]] }; })
    .map((s) => ({ ...s, x0: Math.min(s.a[0], s.b[0]), x1: Math.max(s.a[0], s.b[0]), y0: Math.min(s.a[1], s.b[1]), y1: Math.max(s.a[1], s.b[1]) }))
    .sort((s, t) => s.x0 - t.x0);
  for (let i = 0; i < n; i++) {
    const s = sides[i];
    for (let j = i + 1; j < n && sides[j].x0 <= s.x1; j++) {
      const t = sides[j], apart = Math.abs(s.i - t.i);
      if (apart === 1 || apart === n - 1 || t.y0 > s.y1 + 1e-5 || t.y1 < s.y0 - 1e-5) continue;
      const d1 = side(...s.a, ...s.b, ...t.a), d2 = side(...s.a, ...s.b, ...t.b), d3 = side(...t.a, ...t.b, ...s.a), d4 = side(...t.a, ...t.b, ...s.b);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
      if ([[t.a, s], [t.b, s], [s.a, t], [s.b, t]].some(([q, e]) => toSegment(...q, ...e.a, ...e.b)[0] < 1e-5)) return true;
    }
  }
  return false;
}
