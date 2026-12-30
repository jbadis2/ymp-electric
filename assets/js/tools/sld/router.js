export const STEP = 2.5;
const BEND = 6;
const MARGIN = 1.25;

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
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

const cellId = (ix, iy) => (ix + 32768) * 65536 + iy + 32768;
const blockedCells = new WeakMap();

function blockedSet(obstacles) {
  let cells = blockedCells.get(obstacles);
  if (cells) return cells;
  cells = new Set();
  for (const o of obstacles) {
    const x0 = o.x0 - MARGIN, x1 = o.x1 + MARGIN, y0 = o.y0 - MARGIN, y1 = o.y1 + MARGIN;
    for (let ix = Math.floor(x0 / STEP); ix * STEP < x1; ix++) {
      if (ix * STEP <= x0) continue;
      for (let iy = Math.floor(y0 / STEP); iy * STEP < y1; iy++) if (iy * STEP > y0) cells.add(cellId(ix, iy));
    }
  }
  blockedCells.set(obstacles, cells);
  return cells;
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
  const free = (ix, iy) => (ix === ex && iy === ey) || (ix === sx && iy === sy) || !blocked.has(cellId(ix, iy));
  const h = (ix, iy) => (Math.abs(ix - ex) + Math.abs(iy - ey)) * STEP;
  const key = (ix, iy, d) => ((ix - minX) * (maxY - minY + 1) + (iy - minY)) * 5 + d;
  const states = (maxX - minX + 1) * (maxY - minY + 1) * 5;
  const best = new Float64Array(states).fill(Infinity);
  const prev = new Int32Array(states).fill(-1);
  const heap = new Heap();
  const d0 = sDir == null ? 4 : sDir;
  const k0 = key(sx, sy, d0);
  best[k0] = 0;
  heap.push({ f: h(sx, sy), g: 0, x: sx, y: sy, d: d0, k: k0 });
  let found = null, guard = 0;
  while (heap.size && guard++ < 200000) {
    const n = heap.pop();
    if (n.g > best[n.k]) continue;
    if (n.x === ex && n.y === ey) { found = n; break; }
    for (let d = 0; d < 4; d++) {
      if (n.d !== 4 && d === (n.d + 2) % 4) continue;
      const nx = n.x + DIRS[d][0], ny = n.y + DIRS[d][1];
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      if (!free(nx, ny)) continue;
      let g = n.g + STEP + (n.d !== 4 && d !== n.d ? BEND : 0);
      if (extra) g += extra(n.x, n.y, nx, ny, d, n.d);
      if (nx === ex && ny === ey && eNeed != null && d !== eNeed) g += BEND;
      const k = key(nx, ny, d);
      if (g < best[k]) {
        best[k] = g;
        prev[k] = n.k;
        heap.push({ f: g + h(nx, ny), g, x: nx, y: ny, d, k });
      }
    }
  }
  if (!found) return null;
  const pts = [];
  let k = found.k;
  const W = (maxY - minY + 1);
  while (k >= 0) {
    const cell = Math.floor(k / 5);
    pts.push([(Math.floor(cell / W) + minX) * STEP, ((cell % W) + minY) * STEP]);
    k = prev[k];
  }
  return pts.reverse();
}

export function routeWithTraffic(a, b, obstacles, occ, net) {
  if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) return [[a.x, a.y], [b.x, b.y]];
  const blocked = blockedSet(obstacles);
  const out = (p) => (p.d ? [p.x + DIRS[DIR_ID[p.d]][0] * STEP, p.y + DIRS[DIR_ID[p.d]][1] * STEP] : [p.x, p.y]);
  const S = out(a), E = out(b);
  const sDir = a.d ? DIR_ID[a.d] : null;
  const eNeed = b.d ? (DIR_ID[b.d] + 2) % 4 : null;
  const other = (m, k) => { const v = m.get(k); return v !== undefined && v !== net; };
  const extra = (x, y, nx, ny, d) => {
    let c = 0;
    const horiz = d % 2 === 0;
    if (other(horiz ? occ.across : occ.down, horiz ? cellId(Math.min(x, nx), y) : cellId(x, Math.min(y, ny)))) c += 60;
    const pk = cellId(nx, ny);
    if (other(occ.corners, pk)) c += 60;
    else if (other(occ.points, pk)) c += 2;
    return c;
  };
  const path = search(S, E, sDir, eNeed, blocked, 40, extra) || search(S, E, sDir, eNeed, blocked, 150, extra);
  return path ? simplify([[a.x, a.y], ...path, [b.x, b.y]]) : fallback(a, b);
}

export function addTraffic(occ, pts, net) {
  const g = (v) => Math.round(v / STEP);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = [g(pts[i][0]), g(pts[i][1])], [x2, y2] = [g(pts[i + 1][0]), g(pts[i + 1][1])];
    if (y1 === y2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) { occ.across.set(cellId(x, y1), net); occ.points.set(cellId(x, y1), net); }
    else for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y++) { occ.down.set(cellId(x1, y), net); occ.points.set(cellId(x1, y), net); }
  }
  for (const p of pts) { const k = cellId(g(p[0]), g(p[1])); occ.corners.set(k, net); occ.points.set(k, net); }
}

const cache = new Map();

export function routeAvoid(a, b, obstacles, sig = '') {
  const ck = `${a.x},${a.y},${a.d}|${b.x},${b.y},${b.d}|${sig}`;
  if (cache.has(ck)) return cache.get(ck);
  let pts;
  if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) {
    pts = [[a.x, a.y], [b.x, b.y]];
  } else {
    const blocked = blockedSet(obstacles);
    const out = (p) => (p.d ? [p.x + DIRS[DIR_ID[p.d]][0] * STEP, p.y + DIRS[DIR_ID[p.d]][1] * STEP] : [p.x, p.y]);
    const S = out(a), E = out(b);
    const sDir = a.d ? DIR_ID[a.d] : null;
    const eNeed = b.d ? (DIR_ID[b.d] + 2) % 4 : null;
    let path = search(S, E, sDir, eNeed, blocked, 40) || search(S, E, sDir, eNeed, blocked, 150);
    pts = path ? simplify([[a.x, a.y], ...path, [b.x, b.y]]) : fallback(a, b);
  }
  if (cache.size > 4000) cache.clear();
  cache.set(ck, pts);
  return pts;
}
