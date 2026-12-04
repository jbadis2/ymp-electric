// Orthogonal wire router (Simulink-style).
// - Works on a 2.5 mm grid.
// - Every symbol is an obstacle (its bounding box plus a small margin), so a
//   wire never runs through or along a symbol.
// - A wire always leaves a terminal straight outwards (in the terminal's
//   direction) and enters the other terminal straight, ending exactly on it.
// - Cost = length + a penalty per bend, so routes are short with few corners.

export const STEP = 2.5;
const BEND = 6;          // mm-equivalent cost of one 90° bend
const MARGIN = 1.25;     // keep-out around symbols (with STEP 2.5 → wires pass ≥ 2.5 mm away)

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];            // right, down, left, up
const DIR_ID = { right: 0, down: 1, left: 2, up: 3 };

class Heap {
  constructor() { this.a = []; }
  push(n) {
    const a = this.a; a.push(n);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

function blockedFn(obstacles) {
  return (x, y) => {
    for (const o of obstacles) {
      if (x > o.x0 - MARGIN && x < o.x1 + MARGIN && y > o.y0 - MARGIN && y < o.y1 + MARGIN) return true;
    }
    return false;
  };
}

function simplify(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-6) out.splice(i, 1);
  }
  return out;
}

// Simple fallback when no clear path exists (e.g. terminals boxed in).
function fallback(a, b) {
  const vert = a.d === 'up' || a.d === 'down';
  return simplify(vert ? [[a.x, a.y], [a.x, b.y], [b.x, b.y]] : [[a.x, a.y], [b.x, a.y], [b.x, b.y]]);
}

function search(S, E, sDir, eNeed, blocked, pad, extra = null) {
  const gx = (v) => Math.round(v / STEP);
  const sx = gx(S[0]), sy = gx(S[1]), ex = gx(E[0]), ey = gx(E[1]);
  const p = Math.ceil(pad / STEP);
  const minX = Math.min(sx, ex) - p, maxX = Math.max(sx, ex) + p;
  const minY = Math.min(sy, ey) - p, maxY = Math.max(sy, ey) + p;
  const free = (ix, iy) => (ix === ex && iy === ey) || (ix === sx && iy === sy) || !blocked(ix * STEP, iy * STEP);
  const h = (ix, iy) => (Math.abs(ix - ex) + Math.abs(iy - ey)) * STEP;
  const key = (ix, iy, d) => ((ix - minX) * (maxY - minY + 1) + (iy - minY)) * 5 + d;
  const best = new Map();
  const prev = new Map();
  const heap = new Heap();
  const d0 = sDir == null ? 4 : sDir;
  const k0 = key(sx, sy, d0);
  best.set(k0, 0);
  heap.push({ f: h(sx, sy), g: 0, x: sx, y: sy, d: d0, k: k0 });
  let found = null, guard = 0;
  while (heap.size && guard++ < 200000) {
    const n = heap.pop();
    if (n.g > (best.get(n.k) ?? Infinity)) continue;
    if (n.x === ex && n.y === ey) { found = n; break; }
    for (let d = 0; d < 4; d++) {
      if (n.d !== 4 && d === (n.d + 2) % 4) continue;       // no U-turns
      const nx = n.x + DIRS[d][0], ny = n.y + DIRS[d][1];
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      if (!free(nx, ny)) continue;
      let g = n.g + STEP + (n.d !== 4 && d !== n.d ? BEND : 0);
      if (extra) g += extra(n.x, n.y, nx, ny, d, n.d);
      if (nx === ex && ny === ey && eNeed != null && d !== eNeed) g += BEND;   // must turn to enter
      const k = key(nx, ny, d);
      if (g < (best.get(k) ?? Infinity)) {
        best.set(k, g);
        prev.set(k, n.k);
        heap.push({ f: g + h(nx, ny), g, x: nx, y: ny, d, k });
      }
    }
  }
  if (!found) return null;
  const pts = [];
  let k = found.k;
  const W = (maxY - minY + 1);
  while (k != null) {
    const cell = Math.floor(k / 5);
    pts.push([(Math.floor(cell / W) + minX) * STEP, ((cell % W) + minY) * STEP]);
    k = prev.get(k);
  }
  return pts.reverse();
}

// Route one wire with extra costs from the wires already placed (other nets):
//  - running along another net's wire: forbidden in practice (big cost),
//  - stepping on another net's corner or end point: forbidden in practice,
//  - crossing another net's wire at right angles: allowed, small cost.
// occ: { edges: Map('h|v:ix:iy' → net), corners: Map('ix:iy' → net), points: Map('ix:iy' → net) }
export function routeWithTraffic(a, b, obstacles, occ, net) {
  if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) return [[a.x, a.y], [b.x, b.y]];
  const blocked = blockedFn(obstacles);
  const out = (p) => (p.d ? [p.x + DIRS[DIR_ID[p.d]][0] * STEP, p.y + DIRS[DIR_ID[p.d]][1] * STEP] : [p.x, p.y]);
  const S = out(a), E = out(b);
  const sDir = a.d ? DIR_ID[a.d] : null;
  const eNeed = b.d ? (DIR_ID[b.d] + 2) % 4 : null;
  const other = (m, k) => { const v = m.get(k); return v !== undefined && v !== net; };
  const extra = (x, y, nx, ny, d) => {
    let c = 0;
    const ek = d % 2 === 0 ? `h:${Math.min(x, nx)}:${y}` : `v:${x}:${Math.min(y, ny)}`;
    if (other(occ.edges, ek)) c += 60;
    const pk = `${nx}:${ny}`;
    if (other(occ.corners, pk)) c += 60;
    else if (other(occ.points, pk)) c += 2;
    return c;
  };
  const path = search(S, E, sDir, eNeed, blocked, 40, extra) || search(S, E, sDir, eNeed, blocked, 150, extra);
  return path ? simplify([[a.x, a.y], ...path, [b.x, b.y]]) : fallback(a, b);
}

// Record a routed wire in the traffic maps.
export function addTraffic(occ, pts, net) {
  const g = (v) => Math.round(v / STEP);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = [g(pts[i][0]), g(pts[i][1])], [x2, y2] = [g(pts[i + 1][0]), g(pts[i + 1][1])];
    if (y1 === y2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) { occ.edges.set(`h:${x}:${y1}`, net); occ.points.set(`${x}:${y1}`, net); }
    else for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y++) { occ.edges.set(`v:${x1}:${y}`, net); occ.points.set(`${x1}:${y}`, net); }
  }
  for (const p of pts) { const k = `${g(p[0])}:${g(p[1])}`; occ.corners.set(k, net); occ.points.set(k, net); }
}

const cache = new Map();

// a, b: { x, y, d }  (d = 'up'|'down'|'left'|'right' or null for free terminals)
// obstacles: [{ x0, y0, x1, y1 }] in mm; sig: string identifying the obstacle set.
export function routeAvoid(a, b, obstacles, sig = '') {
  const ck = `${a.x},${a.y},${a.d}|${b.x},${b.y},${b.d}|${sig}`;
  if (cache.has(ck)) return cache.get(ck);
  let pts;
  if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) {
    pts = [[a.x, a.y], [b.x, b.y]];
  } else {
    const blocked = blockedFn(obstacles);
    const out = (p) => (p.d ? [p.x + DIRS[DIR_ID[p.d]][0] * STEP, p.y + DIRS[DIR_ID[p.d]][1] * STEP] : [p.x, p.y]);
    const S = out(a), E = out(b);
    const sDir = a.d ? DIR_ID[a.d] : null;
    const eNeed = b.d ? (DIR_ID[b.d] + 2) % 4 : null;       // direction of travel when entering b
    let path = search(S, E, sDir, eNeed, blocked, 40) || search(S, E, sDir, eNeed, blocked, 150);
    pts = path ? simplify([[a.x, a.y], ...path, [b.x, b.y]]) : fallback(a, b);
  }
  if (cache.size > 4000) cache.clear();
  cache.set(ck, pts);
  return pts;
}
