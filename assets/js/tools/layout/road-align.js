/**
 * PV Layout — "Align to road" (p.roadAlign), an extra on top of every alignment: the panels beside
 * a road stand exactly at its clearance. A row that a road cuts starts at the road, on both sides of
 * it, and what is left over stays at its other end. Beside a road along the rows, the rows of each side
 * are counted from the road, so the first one stands at the clearance. Rows always stay straight, also
 * from one side of a road that cuts them to the other.
 *
 * Works in the row frame of fill.js (u along the rows, v towards the back) on the road parts with
 * their clearance. Tables never turn: at a slanted road the nearest corner is at the clearance. Pure.
 */
import { nearestRoadEdge, roadCentreline } from './roads.js?v=__BUILD__';

const TOUCH = 1e-6;
const HAIR = 1e-6;         // a row right at a road still counts as clear of it
const FLAT = 0.1;          // an edge this close to the direction of the rows (rise per metre) runs along them
const LEVELS = 24;         // starts tried beside the roads
const WORTH = 2;           // a panel at the road counts as this many more when a start is chosen

/** The clearance past the ends of the roads that stop in the open: a row that starts there leaves it too. */
export function endClearances(roads) {
  const lines = roads.map((road) => roadCentreline(road));
  return roads.flatMap(({ width, offset, closed }, i) => {
    const { points } = lines[i];
    if (closed || !(offset > 0) || points.length < 2) return [];
    return [[points[0], points[1]], [points.at(-1), points.at(-2)]].flatMap(([end, before]) => {
      const meets = lines.some(({ points: other, closed: loop }, k) => k !== i && other.length > 1
        && nearestRoadEdge(end, [loop ? other : [...other, ...other.slice(1, -1).reverse()]], roads[k].width / 2 + width));
      const dx = end[0] - before[0], dy = end[1] - before[1], length = Math.hypot(dx, dy);
      if (meets || !length) return [];
      const [x, y] = [dx / length, dy / length], half = width / 2 + offset, at = (s, t) => [end[0] + x * s - y * t, end[1] + y * s + x * t];
      return [[at(0, -half), at(offset, -half), at(offset, half), at(0, half)]];
    });
  });
}

/**
 * The free stretches of the row [v, v + depth], with the ends that a road cut. Where a road crosses one end and
 * another only grazes the other end, along the row, the first counts: what is left over stays at the second.
 */
export function cutStretches(open, free, edges, v, depth) {
  const grazed = (u) => edges.some((e) => {
    if (u < e.u0 + 0.01 || u > e.u1 - 0.01) return false;
    const at = e.v0 + ((e.v1 - e.v0) * (u - e.u0)) / (e.u1 - e.u0);
    return Math.abs(at - v) < 0.01 || Math.abs(at - v - depth) < 0.01;
  });
  return free.map(([a, b]) => {
    const left = !open.some(([lo]) => Math.abs(lo - a) < TOUCH), right = !open.some(([, hi]) => Math.abs(hi - b) < TOUCH);
    if (!left || !right) return { a, b, left, right };
    const [grazedLeft, grazedRight] = [grazed(a), grazed(b)];
    return { a, b, left: !grazedLeft || grazedRight, right: !grazedRight || grazedLeft };
  });
}

/**
 * Tables from the road on: `sizes` with the largest first, `width(size)`, `gap` between two.
 * Between two roads every other table goes to the other side and the rest of the length stays in the middle.
 * `shorter(size)`: the sizes to try, largest first, where a table does not fit; `fits(u1, u2)` the exact check.
 * @returns {{ u: number, size: number }[]}  in order along the row
 */
export function fromRoad({ a, b, left, right }, sizes, { width, gap, fits, shorter = () => [] }) {
  const out = [];
  const side = (list, from, dir) => {
    let at = from;
    for (const size of list) {
      const start = (w) => (dir > 0 ? at : at - w);
      const size1 = [size, ...shorter(size)].find((s) => fits(start(width(s)), start(width(s)) + width(s)));
      if (size1 !== undefined) out.push({ u: start(width(size1)), size: size1 });
      at += dir * (width(size) + gap);
    }
  };
  if (left && right) {
    side(sizes.filter((_, i) => i % 2 === 0), a, 1);
    side(sizes.filter((_, i) => i % 2), b, -1);
  } else if (right) side(sizes, b, -1);
  else side(sizes, a, 1);
  return out.sort((p, q) => p.u - q.u);
}

/** The edges of the roads along the rows: { u0, u1, v0, v1, back }, `back` for the side behind the road. */
export function edgesAlongRows(parts) {
  const out = [];
  for (const { ring } of parts) {
    const middle = ring.reduce((sum, [, v]) => sum + v, 0) / ring.length;
    ring.forEach((p, i) => {
      const [[u0, v0], [u1, v1]] = [p, ring[(i + 1) % ring.length]].sort((x, y) => x[0] - y[0]);
      if (u1 - u0 < 0.2 || Math.abs(v1 - v0) > FLAT * (u1 - u0)) return;
      out.push({ u0, u1, v0, v1, back: (v0 + v1) / 2 > middle });
    });
  }
  return out;
}

/** Where a row can start so that it touches a road: the front of a row behind it, or the back of one before it. */
export function touchingStarts(edges, depth, pitch) {
  const starts = new Map();
  for (const { u0, u1, v0, v1, back } of edges) for (const v of new Set([v0, v1])) {
    const at = back ? v + HAIR : v - depth - HAIR, key = Math.round((((at % pitch) + pitch) % pitch) * 200);
    const start = starts.get(key) || { at, length: 0 };
    start.length += u1 - u0;
    starts.set(key, start);
  }
  return [...starts.values()].sort((x, y) => y.length - x.length).slice(0, LEVELS).map(({ at }) => at);
}

/** Metres of a row [u1, u2], with its front at v, that stand right at a road. */
export function touching(edges, u1, u2, v, depth) {
  let length = 0;
  for (const e of edges) {
    const lo = Math.max(u1, e.u0), hi = Math.min(u2, e.u1);
    if (hi - lo < 1e-6) continue;
    const at = (u) => e.v0 + ((e.v1 - e.v0) * (u - e.u0)) / (e.u1 - e.u0);
    const gap = e.back ? v - Math.max(at(lo), at(hi)) : Math.min(at(lo), at(hi)) - (v + depth);
    if (Math.abs(gap) < 0.005) length += hi - lo;
  }
  return length;
}
export const worth = (panels, length, perMetre) => panels + WORTH * length * perMetre;

/**
 * The parts of the site that a road along the rows separates. Rows keep one line within a part, also on the
 * two sides of a road or zone that cuts them. `freeAt(v)`: the free stretches of a row at v; `width`: the narrowest table.
 * @returns {{ count: number, partOf: (v: number, stretch: { a: number, b: number }) => number }}
 */
export function siteParts(freeAt, vMin, vMax, width) {
  const n = Math.max(1, Math.min(800, Math.ceil((vMax - vMin) / 0.5))), step = (vMax - vMin) / n;
  const parent = [], find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const lines = [];
  for (let k = 0; k <= n; k++) {
    const line = freeAt(vMin + k * step).filter(([a, b]) => b - a >= width - 1e-9).map(([a, b]) => ({ a, b, id: parent.push(parent.length) - 1 }));
    for (const s of line.slice(1)) parent[find(s.id)] = find(line[0].id);
    for (const s of line) for (const t of lines.at(-1) || []) {
      if (Math.min(s.b, t.b) - Math.max(s.a, t.a) >= width - 1e-9) parent[find(s.id)] = find(t.id);
    }
    lines.push(line);
  }
  const names = new Map();
  for (const { id } of lines.flat()) if (!names.has(find(id))) names.set(find(id), names.size);
  return {
    count: names.size,
    partOf(v, { a, b }) {
      const k = (v - vMin) / step;
      let best = 0, most = 0;
      for (const i of new Set([Math.round(k), Math.floor(k), Math.ceil(k)])) {
        for (const s of lines[i] || []) {
          const shared = Math.min(b, s.b) - Math.max(a, s.a);
          if (shared > most) { most = shared; best = names.get(find(s.id)); }
        }
        if (most) break;
      }
      return best;
    },
  };
}
