/**
 * PV Layout — a road moved sideways from its drawn line, and a road all the way round a boundary.
 * Local metres (x east, y north).
 *
 * The asphalt of a loop is the band between two distances from the drawn ring. So an edge that lies on
 * the ring keeps its corners, the width is the same everywhere, and necks and dense curves need no
 * special care: a stretch of the moved line counts only where it is that far from every side.
 */
import { add, dot, normal, sub, unit } from './roads.js?v=__BUILD__';

const TAU = 2 * Math.PI;
const FLAT = 0.003;                  // metres; points this close to the line between others say nothing
const SPECK = 0.5;                   // m²; a smaller ring is not worth drawing
/** Steps of a sweep about a corner: at most 7.5°, and the chords within 5 mm of the circle. */
const arcSteps = (sweep, r) => Math.max(1, Math.ceil(sweep / Math.min(Math.PI / 24, 2 * Math.acos(Math.max(0, 1 - 0.005 / r)))));
const MITRE = 4;                     // longest corner of an open road, times the shift

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turnTo = (angle) => ((angle % TAU) + TAU) % TAU;
/** Signed area about a point of the ring, so that far coordinates cost no accuracy. */
export const ringArea = (ring) => {
  let sum = 0;
  for (let i = 1; i + 1 < ring.length; i++) sum += cross(sub(ring[i], ring[0]), sub(ring[i + 1], ring[0]));
  return sum / 2;
};
const reversed = (ring) => [...ring].reverse();

/* ── the drawn line, tidied ──────────────────────────────────────────── */
/** Without the points within FLAT of the line between the ones that stay (Douglas-Peucker). */
function thin(line) {
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop(), a = line[i], ab = sub(line[j], a), len2 = dot(ab, ab);
    let worst = FLAT, at = -1;
    for (let k = i + 1; k < j; k++) {
      const t = len2 ? Math.max(0, Math.min(1, dot(sub(line[k], a), ab) / len2)) : 0;
      const d = dist(line[k], add(a, ab, t));
      if (d > worst) { worst = d; at = k; }
    }
    if (at >= 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return line.filter((_, i) => keep[i]);
}

/** Where two sides cross, away from their ends. */
function crossing(a, b, c, d) {
  const r = sub(b, a), s = sub(d, c), den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const ac = sub(c, a), t = cross(ac, s) / den, u = cross(ac, r) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? add(a, r, t) : null;
}

/** A ring that crosses itself falls apart there; the largest part stays, `lost` is the largest area left out. */
function largestPart(ring) {
  let lost = 0;
  for (let guard = 0; guard < 200; guard++) {
    let found = null;
    const n = ring.length;
    for (let i = 0; i < n && !found; i++) {
      const a = ring[i], b = ring[i + 1 === n ? 0 : i + 1];
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      for (let j = i + 2; j < n; j++) {
        const c = ring[j], d = ring[j + 1 === n ? 0 : j + 1];
        if ((c[0] < x0 && d[0] < x0) || (c[0] > x1 && d[0] > x1) || (c[1] < y0 && d[1] < y0) || (c[1] > y1 && d[1] > y1)) continue;
        const at = crossing(a, b, c, d);
        if (at) { found = [[...ring.slice(0, i + 1), at, ...ring.slice(j + 1)], [at, ...ring.slice(i + 1, j + 1)]]; break; }
      }
    }
    if (!found) break;
    const [p, q] = found, a = Math.abs(ringArea(p)), b = Math.abs(ringArea(q));
    ring = a >= b ? p : q;
    lost = Math.max(lost, Math.min(a, b));
  }
  return { ring, lost };
}

/** The drawn ring counter-clockwise as { ring, partial }, or null if it is no ring. */
function tidyRing(points) {
  let ring = points.filter((p, i) => dist(p, points[(i + 1) % points.length]) > 1e-6);
  if (ring.length < 3) return null;
  // start at the point farthest from the first: surely a corner
  const far = ring.reduce((best, p, i) => (dist(p, ring[0]) > dist(ring[best], ring[0]) ? i : best), 0);
  ring = [...ring.slice(far), ...ring.slice(0, far + 1)];
  const part = largestPart(thin(ring).slice(0, -1));
  ring = part.ring;
  const area = ring.length > 2 ? ringArea(ring) : 0;
  if (Math.abs(area) < SPECK) return null;
  return { ring: area > 0 ? ring : reversed(ring), partial: part.lost > SPECK };
}

/* ── the ring at a distance ──────────────────────────────────────────── */
/** The part of a → a + d·[0, 1] nearer than r to the side { a, ab, len2 }, as [from, to], or null. */
function nearSide(a, d, side, r) {
  let lo = Infinity, hi = -Infinity;
  const take = (from, to) => { if (to > from) { if (from < lo) lo = from; if (to > hi) hi = to; } };
  const ax = a[0] - side.a[0], ay = a[1] - side.a[1], [ex, ey] = side.ab;
  const u0 = (ax * ex + ay * ey) / side.len2, du = (d[0] * ex + d[1] * ey) / side.len2;
  /** Inside the circle about an end, on the stretch where that end is nearest. */
  const round = (px, py, from, to) => {
    if (to <= from) return;
    const A = d[0] * d[0] + d[1] * d[1], B = px * d[0] + py * d[1], C = px * px + py * py - r * r, D = B * B - A * C;
    if (D <= 0) return;
    const root = Math.sqrt(D);
    take(Math.max(from, (-B - root) / A), Math.min(to, (-B + root) / A));
  };
  const level = Math.abs(du) < 1e-15;
  const p = level ? 0 : -u0 / du, q = level ? 0 : (1 - u0) / du;
  // where the nearest point is inside the side
  const t0 = level ? 0 : Math.max(0, Math.min(p, q)), t1 = level ? (u0 >= 0 && u0 <= 1 ? 1 : -1) : Math.min(1, Math.max(p, q));
  if (t1 > t0) {
    const len = Math.sqrt(side.len2), h = (ex * ay - ey * ax) / len, dh = (ex * d[1] - ey * d[0]) / len;
    if (Math.abs(dh) < 1e-15) { if (Math.abs(h) < r) take(t0, t1); } else {
      const s = (-r - h) / dh, e = (r - h) / dh;
      take(Math.max(t0, Math.min(s, e)), Math.min(t1, Math.max(s, e)));
    }
  }
  if (level) {
    if (u0 < 0) round(ax, ay, 0, 1); else if (u0 > 1) round(ax - ex, ay - ey, 0, 1);
  } else {
    const [first, second] = du > 0 ? [[ax, ay], [ax - ex, ay - ey]] : [[ax - ex, ay - ey], [ax, ay]];
    round(...first, 0, Math.min(1, Math.min(p, q)));
    round(...second, Math.max(0, Math.max(p, q)), 1);
  }
  return hi > lo ? [lo, hi] : null;
}

const toSide = (p, side) => {
  const x = p[0] - side.a[0], y = p[1] - side.a[1];
  const t = Math.max(0, Math.min(1, (x * side.ab[0] + y * side.ab[1]) / side.len2));
  return Math.hypot(x - side.ab[0] * t, y - side.ab[1] * t);
};

/** The parts of an arc nearer than r to a side, as shares of the sweep. */
function nearArc({ centre, radius, from, sweep }, side, r) {
  const shares = [0, 1];
  const mark = (x, y) => {
    const t = turnTo(Math.atan2(y, x) - from) / sweep;
    if (t < 1) shares.push(t);
  };
  for (const end of [side.a, add(side.a, side.ab, 1)]) {
    const v = sub(end, centre), d = Math.hypot(...v);
    if (d < 1e-12) continue;
    const k = (radius * radius - r * r + d * d) / (2 * d), h2 = radius * radius - k * k;
    if (h2 <= 0) continue;
    const h = Math.sqrt(h2), ux = v[0] / d, uy = v[1] / d;
    mark(ux * k - uy * h, uy * k + ux * h);
    mark(ux * k + uy * h, uy * k - ux * h);
  }
  const len = Math.sqrt(side.len2), n = [-side.ab[1] / len, side.ab[0] / len], off = dot(sub(side.a, centre), n);
  for (const k of [off - r, off + r]) {
    const h2 = radius * radius - k * k;
    if (h2 <= 0) continue;
    const h = Math.sqrt(h2);
    mark(n[0] * k - n[1] * h, n[1] * k + n[0] * h);
    mark(n[0] * k + n[1] * h, n[1] * k - n[0] * h);
  }
  shares.sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < shares.length; i++) {
    if (shares[i] - shares[i - 1] < 1e-12) continue;
    const t = from + sweep * (shares[i] + shares[i - 1]) / 2;
    if (toSide(add(centre, [Math.cos(t), Math.sin(t)], radius), side) < r) out.push([shares[i - 1], shares[i]]);
  }
  return out;
}

/** The stretches of [0, 1] outside the given ones. */
function free(taken, use) {
  taken.sort((a, b) => a[0] - b[0]);
  let at = 0;
  for (const [lo, hi] of taken) {
    if (lo > at) use(at, lo);
    if (hi > at) at = hi;
  }
  if (at < 1) use(at, 1);
}

/** The stretches of the line at distance r on the left of a ring: { points, at }, `at` the side or corner each comes from. */
function stretchesAt(ring, r) {
  const n = ring.length, limit = r - 1e-9, parts = [];
  const sides = ring.map((a, i) => {
    const ab = sub(ring[(i + 1) % n], a), b = add(a, ab, 1);
    return { a, ab, len2: dot(ab, ab), dir: unit(ab),
      x0: Math.min(a[0], b[0]) - r, x1: Math.max(a[0], b[0]) + r, y0: Math.min(a[1], b[1]) - r, y1: Math.max(a[1], b[1]) + r };
  });
  // sides that follow each other lie together: whole blocks of them are far away at once
  const blocks = [];
  for (let from = 0; from < n; from += 12) {
    const list = sides.slice(from, from + 12);
    blocks.push({ from, to: from + list.length, x0: Math.min(...list.map(({ x0 }) => x0)), x1: Math.max(...list.map(({ x1 }) => x1)),
      y0: Math.min(...list.map(({ y0 }) => y0)), y1: Math.max(...list.map(({ y1 }) => y1)) });
  }
  const apart = (box, x0, y0, x1, y1) => box.x0 >= x1 || box.x1 <= x0 || box.y0 >= y1 || box.y1 <= y0;
  const around = (x0, y0, x1, y1, use) => {
    for (const block of blocks) {
      if (apart(block, x0, y0, x1, y1)) continue;
      for (let j = block.from; j < block.to; j++) if (!apart(sides[j], x0, y0, x1, y1)) use(sides[j], j);
    }
  };
  sides.forEach((side, i) => {
    const m = normal(side.dir), a = add(side.a, m, r), d = side.ab, taken = [];
    const x0 = Math.min(a[0], a[0] + d[0]), x1 = Math.max(a[0], a[0] + d[0]), y0 = Math.min(a[1], a[1] + d[1]), y1 = Math.max(a[1], a[1] + d[1]);
    /** All of it behind a line through p: at least r away from what lies r in front of it. */
    const behind = (other, p, v) => {
      const s = (other.a[0] - p[0]) * v[0] + (other.a[1] - p[1]) * v[1];
      return s <= 0 && s + other.ab[0] * v[0] + other.ab[1] * v[1] <= 0;
    };
    around(x0, y0, x1, y1, (other, j) => {
      const near = j === i || behind(other, side.a, m) ? null : nearSide(a, d, other, limit);
      if (near) taken.push(near);
    });
    free(taken, (from, to) => {
      const points = [add(a, d, from), add(a, d, to)];
      if (dist(...points) > 1e-9) parts.push({ points, at: { side: i } });
    });

    // round the outside of the corner after it
    const next = sides[(i + 1) % n], corner = next.a, turn = Math.atan2(cross(side.dir, next.dir), dot(side.dir, next.dir));
    if (turn > -1e-9 && turn < Math.PI - 1e-9) return;
    const sweep = turn < 0 ? -turn : Math.PI, start = Math.atan2(m[1], m[0]), blocked = [];
    const arc = { centre: corner, radius: r, from: start - sweep, sweep }, m2 = normal(next.dir);
    around(corner[0] - r, corner[1] - r, corner[0] + r, corner[1] + r, (other, j) => {
      if (j === i || other === next || (sweep < 3 && behind(other, corner, m) && behind(other, corner, m2))) return;
      for (const [lo, hi] of nearArc(arc, other, limit)) blocked.push([1 - hi, 1 - lo]);
    });
    free(blocked, (from, to) => {
      const angle = sweep * (to - from), steps = arcSteps(angle, r);
      if (angle * r < 1e-9) return;
      const points = Array.from({ length: steps + 1 }, (_, k) => {
        const t = start - sweep * from - angle * k / steps;
        return add(corner, [Math.cos(t), Math.sin(t)], r);
      });
      parts.push({ points, at: { corner: (i + 1) % n } });
    });
  });
  return parts;
}

/** Stretch to stretch: the next one of the ring if it starts here, else the nearest start. Closed chains only. */
function chainsOf(parts, reach) {
  const chains = [], used = new Set();
  parts.forEach((first, index) => {
    if (used.has(first)) return;
    const chain = [];
    for (let part = first, i = index; part;) {
      used.add(part);
      chain.push(part);
      const end = part.points.at(-1), after = (i + 1) % parts.length;
      if (!used.has(parts[after]) && dist(parts[after].points[0], end) < 1e-6) { i = after; part = parts[i]; continue; }
      let gap = Math.min(reach, dist(first.points[0], end)), next = -1;
      if (gap > 1e-6) for (let k = 0; k < parts.length; k++) {
        const [p] = parts[k].points;
        if (Math.abs(p[0] - end[0]) >= gap || Math.abs(p[1] - end[1]) >= gap || used.has(parts[k])) continue;
        const d = dist(p, end);
        if (d < gap) { gap = d; next = k; }
      }
      i = next;
      part = parts[next];
    }
    if (dist(first.points[0], chain.at(-1).points.at(-1)) <= reach) chains.push(chain);
  });
  return chains;
}

const joinChain = (chain) => {
  const out = [];
  for (const { points } of chain) for (const p of points) if (!out.length || dist(p, out.at(-1)) > 1e-4) out.push(p);
  while (out.length > 1 && dist(out[0], out.at(-1)) <= 1e-4) out.pop();
  // without the places where it goes out and straight back
  for (let i = 0, still = 0; out.length > 3 && still < out.length;) {
    const n = out.length, k = i % n, a = out[(k + n - 1) % n], p = out[k], b = out[(k + 1) % n];
    const pa = sub(a, p), pb = sub(b, p), la = Math.hypot(...pa), lb = Math.hypot(...pb);
    if (dot(pa, pb) > 0 && Math.abs(cross(pa, pb)) < 1e-3 * Math.max(la, lb)) {
      out.splice(k, 1);
      if (dist(a, b) <= 1e-4) out.splice(k % out.length, 1);
      still = 0;
      i = Math.max(0, k - 2);
    } else { i = k + 1; still++; }
  }
  return out;
};

/** The rings at distance r on the left of a ring, the largest first. */
const ringsAt = (ring, r) => chainsOf(stretchesAt(ring, r), 0.02 + 0.01 * r)
  .map((chain) => { const line = joinChain(chain); return { chain, line, area: line.length > 2 ? ringArea(line) : 0 }; })
  .filter(({ area }) => Math.abs(area) >= SPECK)
  .sort((a, b) => Math.abs(b.area) - Math.abs(a.area));

/**
 * The line of the road at distance r on the left of a ring, and the ring as far as that road follows
 * it: a part behind a neck too narrow for the road is cut off straight across the neck.
 */
function follow(ring, r, rounds = 0) {
  const [main, ...others] = ringsAt(ring, r), n = ring.length;
  if (!main || main.area * ringArea(ring) <= 0) return null;
  const place = ({ side, corner }, p) => {
    if (side === undefined) return corner;
    const a = ring[side], ab = sub(ring[(side + 1) % n], a);
    return side + Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  };
  const point = (at) => {
    const i = Math.floor(at) % n;
    return add(ring[i], sub(ring[(i + 1) % n], ring[i]), at - Math.floor(at));
  };
  const cuts = [];
  main.chain.forEach((part, i) => {
    const c = part.points.at(-1), from = place(part.at, c), next = main.chain[(i + 1) % main.chain.length];
    const skip = (place(next.at, c) - from + n) % n, skipped = [];
    if (skip < 1e-6 || skip > n - 1e-3) return;
    for (let k = Math.floor(from) + 1; k < from + skip - 1e-9; k++) skipped.push(ring[k % n]);
    if (!skipped.length) return;
    const u = sub(point(from), c), v = sub(point(from + skip), c);
    // a plain corner reaches as far as its two sides do; a neck or a notch further
    const half = Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (Math.hypot(...u) * Math.hypot(...v) || 1)))) / 2;
    const tip = r / Math.max(0.02, Math.cos(half)), far = Math.max(...skipped.map((p) => dist(p, c)));
    const behind = others.some(({ chain }) => chain.some(({ at, points }) => (place(at, points[0]) - from + n) % n < skip));
    if (!behind && far <= Math.max(2 * r, 1.3 * tip)) return;
    cuts.push({ from, to: (from + skip) % n });
  });
  if (!cuts.length || rounds > 20) return { line: main.line, ring, partial: rounds > 0 };
  const left = [];
  cuts.sort((a, b) => a.from - b.from).forEach(({ from, to }, i) => {
    left.push(point(from), point(to));
    const until = cuts[(i + 1) % cuts.length].from, span = (until - to + n) % n;
    for (let k = Math.floor(to) + 1; k < to + span - 1e-9; k++) left.push(ring[k % n]);
  });
  const rest = left.filter((p, i) => dist(p, left[(i + 1) % left.length]) > 1e-6);
  return rest.length > 2 ? follow(rest, r, rounds + 1) : null;
}

/* ── the loop ────────────────────────────────────────────────────────── */
/**
 * A road round a ring; `shift` is positive outside. Null when there is no room for it: the road would
 * have no line, or nothing inside it.
 *   line           the middle of the road, clockwise
 *   edges(h)       the rings h from the middle on both sides, asphalt on their left
 *   onDrawn(p)     a corner of an edge lies on the drawn ring
 *   pieces(h)      the same as convex pieces
 *   partial        a part of the ring behind a narrow neck, or past a crossing of it, is left out
 * The map asks for the same loops again and again while another road changes: the last ones are kept.
 */
export function roadLoop({ points, width, shift = 0 }) {
  const key = `${width};${shift};${points.join()}`;
  if (!recent.has(key)) {
    recent.set(key, makeLoop(points, width, shift));
    if (recent.size > 12) recent.delete(recent.keys().next().value);
  }
  return recent.get(key);
}
const recent = new Map();

function makeLoop(points, width, shift) {
  const tidy = points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) ? tidyRing(points) : null;
  if (!tidy) return null;
  const drawn = tidy.ring;
  const outside = shift > 0;
  // the side of the ring the road is on, on the left
  const kept = Math.abs(shift) < 1e-6 ? { line: drawn, ring: outside ? reversed(drawn) : drawn }
    : follow(outside ? reversed(drawn) : drawn, Math.abs(shift));
  if (!kept) return null;
  const ring = outside ? reversed(kept.ring) : kept.ring, cache = new Map();
  /** The rings at a distance, counter-clockwise; a pocket they leave outside runs the other way. */
  const level = (d) => {
    const key = Math.round(d * 1e6);
    if (!cache.has(key)) {
      cache.set(key, !key ? [ring] : d < 0 ? ringsAt(ring, -d).map(({ line }) => line)
        : ringsAt(reversed(ring), d).map(({ line }) => reversed(line)));
    }
    return cache.get(key);
  };
  if (!level(shift - width / 2).length) return null;
  const pieces = new Map();
  return {
    line: ringArea(kept.line) > 0 ? reversed(kept.line) : kept.line, partial: tidy.partial || !!kept.partial,
    edges(h) {
      const outer = level(shift + h), inner = level(shift - h);
      return outer.length ? [...(shift + h > 0 ? outer : outer.slice(0, 1)),
        ...(shift - h < 0 ? inner : inner.slice(0, 1)).map(reversed)] : [];
    },
    pieces(h) {
      if (!pieces.has(h)) pieces.set(h, convexPieces(this.edges(h)));
      return pieces.get(h);
    },
    onDrawn: (p) => ring.some((a, i) => {
      const ab = sub(ring[(i + 1) % ring.length], a);
      return toSide(p, { a, ab, len2: dot(ab, ab) }) < 0.01;
    }),
  };
}

/* ── convex pieces ───────────────────────────────────────────────────── */
/** An outline and its holes as one ring, joined by cuts there and back. */
function keyhole([outer, ...holes]) {
  let ring = outer;
  const right = (hole) => hole.reduce((best, p, i) => (p[0] > hole[best][0] ? i : best), 0);
  for (const { hole, i } of holes.map((hole) => ({ hole, i: right(hole) })).sort((a, b) => b.hole[b.i][0] - a.hole[a.i][0])) {
    const p = hole[i], n = ring.length;
    // the side to the right of the hole's last point, then the corner it can see
    let x = Infinity, at = -1;
    for (let k = 0; k < n; k++) {
      const a = ring[k], b = ring[(k + 1) % n];
      if (b[1] <= a[1] || a[1] > p[1] || b[1] < p[1]) continue;
      const hit = a[0] + (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]);
      if (hit >= p[0] && hit < x) { x = hit; at = a[0] > b[0] ? k : (k + 1) % n; }
    }
    if (at < 0) continue;
    const q = ring[at], touch = [x, p[1]], tri = cross(sub(touch, p), sub(q, p)) >= 0 ? [p, touch, q] : [p, q, touch];
    const within = (v) => tri.every((a, k) => cross(sub(tri[(k + 1) % 3], a), sub(v, a)) >= 0);
    const slopeOf = (v) => Math.abs(v[1] - p[1]) / Math.max(1e-12, v[0] - p[0]);
    let slope = slopeOf(q);
    for (let k = 0; k < n; k++) {
      const v = ring[k];
      if (v[0] < p[0] || v[0] > Math.max(x, q[0]) || (v[0] === q[0] && v[1] === q[1]) || !within(v)) continue;
      if (cross(sub(v, ring[(k + n - 1) % n]), sub(ring[(k + 1) % n], v)) > 0) continue;
      const s = slopeOf(v);
      if (s < slope || (s === slope && v[0] < ring[at][0])) { slope = s; at = k; }
    }
    ring = [...ring.slice(0, at + 1), ...hole.slice(i), ...hole.slice(0, i + 1), ...ring.slice(at)];
  }
  return ring;
}

const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Triangles across a road from edge to edge, both going the same way, or null where that does not work out. */
function across(outer, hole) {
  const n = outer.length, m = hole.length, at = [...outer, ...hole];
  // the hole runs clockwise: walk it backwards
  const p = (i) => i % n, q = (j) => n + ((m - (j % m)) % m);
  let first = 0;
  for (let i = 1; i < n; i++) if (dist(outer[i], hole[0]) < dist(outer[first], hole[0])) first = i;
  const tris = [], steps = [];
  let area = 0;
  for (let i = 0, j = 0; i < n || j < m;) {
    steps.push([i, j]);
    const a = p(first + i), b = q(j), a2 = p(first + i + 1), b2 = q(j + 1);
    const one = i < n ? side(at[a], at[a2], at[b]) : -1, two = j < m ? side(at[a], at[b2], at[b]) : -1;
    if (one <= 1e-9 && two <= 1e-9) return null;
    const step = one > 1e-9 && (two <= 1e-9 || dist(at[a2], at[b]) <= dist(at[a], at[b2]));
    tris.push(step ? [a, a2, b] : [a, b2, b]);
    area += (step ? one : two) / 2;
    if (step) i++; else j++;
  }
  // every triangle turns the right way and together they are the area between the edges: nothing twice, nothing left out
  const want = ringArea(outer) + ringArea(hole);
  if (Math.abs(area - want) > 1e-6 * (1 + want)) return null;
  /** Lengths of the road of some triangles each, as simple rings. */
  const lengths = (count) => Array.from({ length: Math.ceil(steps.length / count) }, (_, k) => {
    const [i0, j0] = steps[k * count], [i1, j1] = steps[(k + 1) * count] || [n, m], ring = [];
    for (let i = i0; i <= i1; i++) ring.push(at[p(first + i)]);
    for (let j = j1; j >= j0; j--) ring.push(at[q(j)]);
    return ring;
  });
  return { at, tris, lengths };
}

/** An outline with holes as simple rings side by side. */
export function simpleParts(rings) {
  const strip = rings.length === 2 ? across(...rings) : null;
  return strip ? strip.lengths(24) : [keyhole(rings)];
}

/** Triangles of any outline with holes, ear by ear. */
function ears(rings) {
  const points = keyhole(rings), n = points.length, ids = new Map(), at = [];
  const id = points.map((p) => {
    const key = `${p[0]},${p[1]}`;
    if (!ids.has(key)) { ids.set(key, at.length); at.push(p); }
    return ids.get(key);
  });
  const next = points.map((_, i) => (i + 1) % n), prev = points.map((_, i) => (i + n - 1) % n);
  const isEar = (i) => {
    const a = points[prev[i]], b = points[i], c = points[next[i]];
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), y0 = Math.min(a[1], b[1], c[1]), y1 = Math.max(a[1], b[1], c[1]);
    for (let k = next[next[i]]; k !== prev[i]; k = next[k]) {
      const p = points[k];
      if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) continue;
      // another visit to a corner of the ear: in the way only if the ring goes into the ear from there
      const [u, v] = id[k] === id[i] ? [c, a] : id[k] === id[prev[i]] ? [b, c] : id[k] === id[next[i]] ? [a, b] : [];
      if (u) {
        if ([points[prev[k]], points[next[k]]].some((q) => side(p, u, q) > 1e-10 && side(p, q, v) > 1e-10)) return false;
      } else if (side(a, b, p) >= 0 && side(b, c, p) >= 0 && side(c, a, p) >= 0 && side(points[prev[k]], p, points[next[k]]) <= 0) return false;
    }
    return true;
  };
  const tris = [];
  for (let left = n, i = 0, tries = 0; left > 2;) {
    const a = prev[i], c = next[i], size = side(points[a], points[i], points[c]);
    // a flat corner goes without a piece; after a round without an ear, whatever corner turns the right way
    if (Math.abs(size) <= 1e-10 || (size > 0 && (tries > left || isEar(i))) || tries > 2 * left) {
      if (size > 1e-10) tris.push([id[a], id[i], id[c]]);
      next[a] = c; prev[c] = a;
      left--;
      tries = 0;
      i = next[c];
    } else { i = c; tries++; }
  }
  return { at, tris };
}

/** Convex counter-clockwise pieces of an outline with holes; pieces side by side share whole sides. */
export function convexPieces(rings) {
  if (!rings.length) return [];
  const { at, tris } = (rings.length === 2 && across(...rings)) || ears(rings);
  // two pieces with a common side become one where neither end of it turns inwards
  const key = (a, b) => a * at.length + b, owner = new Map(), pieces = tris.map((ring) => ({ ring }));
  const find = (piece) => { while (piece.into) piece = piece.into; return piece; };
  for (const piece of pieces) piece.ring.forEach((a, k) => owner.set(key(a, piece.ring[(k + 1) % 3]), piece));
  const inner = tris.flatMap((ring) => ring.map((a, k) => [a, ring[(k + 1) % 3]])).filter(([a, b]) => a < b && owner.has(key(b, a)))
    .sort((p, q) => dist(at[q[0]], at[q[1]]) - dist(at[p[0]], at[p[1]]));
  for (const [a, b] of inner) {
    const p = find(owner.get(key(a, b))), q = find(owner.get(key(b, a)));
    if (p === q) continue;
    const i = p.ring.findIndex((v, k) => v === a && p.ring[(k + 1) % p.ring.length] === b);
    const j = q.ring.findIndex((v, k) => v === b && q.ring[(k + 1) % q.ring.length] === a);
    if (i < 0 || j < 0) continue;
    // P runs b … a, Q runs a … b
    const P = [...p.ring.slice(i + 1), ...p.ring.slice(0, i + 1)], Q = [...q.ring.slice(j + 1), ...q.ring.slice(0, j + 1)];
    if (side(at[P.at(-2)], at[a], at[Q[1]]) < 0 || side(at[Q.at(-2)], at[b], at[P[1]]) < 0) continue;
    p.ring = [...P, ...Q.slice(1, -1)];
    q.into = p;
  }
  return pieces.filter((piece) => !piece.into).map(({ ring }) => ring.map((k) => at[k]));
}

/* ── an open road ────────────────────────────────────────────────────── */
/** The sides of an open line moved by `shift` (positive to the left) and joined again at their corners. */
export function shiftLine(points, shift) {
  const clean = points.filter((p, i) => !i || dist(p, points[i - 1]) > 1e-6), line = clean.length > 2 ? thin(clean) : clean;
  if (line.length < 2) return line;
  const sides = line.slice(0, -1).map((a, i) => {
    const b = line[i + 1], dir = unit(sub(b, a));
    return { a: add(a, normal(dir), shift), b: add(b, normal(dir), shift), dir, len: dist(a, b) };
  });
  // the point where two sides meet now, or where the one stops if they are parallel
  const corner = (p, q) => {
    const den = cross(p.dir, q.dir);
    return Math.abs(den) < 1e-6 ? p.b : add(p.a, p.dir, cross(sub(q.a, p.a), q.dir) / den);
  };
  const share = (i) => {
    const side = sides[i], from = i ? corner(sides[i - 1], side) : side.a, to = i + 1 < sides.length ? corner(side, sides[i + 1]) : side.b;
    return dot(sub(to, from), side.dir) / side.len;
  };
  // a side too short for the shift disappears, the one that does so first before the others
  const shares = sides.map((_, i) => share(i));
  while (sides.length > 1) {
    const worst = shares.reduce((best, v, i) => (v < shares[best] ? i : best), 0);
    if (shares[worst] >= -1e-9) break;
    sides.splice(worst, 1);
    shares.splice(worst, 1);
    for (const i of [worst - 1, worst]) if (sides[i]) shares[i] = share(i);
  }
  const out = [sides[0].a];
  sides.forEach((side, i) => {
    const next = sides[i + 1];
    if (!next) { out.push(side.b); return; }
    const at = corner(side, next), limit = MITRE * Math.abs(shift);
    if (dist(at, side.b) > limit && dist(at, next.a) > limit) out.push(side.b, next.a);
    else out.push(at);
  });
  return out;
}
