/**
 * PV Layout — the curves of a DXF as polylines (pure): arcs, bulges, ellipses, B-splines.
 *
 * Points are flat [x, y, …] arrays in the units of the entity. `tol` is the largest distance a chord
 * may keep from its curve, in the same units: the reader gives 1 mm on the ground, whatever the units
 * of the drawing and the scale of the block, because setbacks are measured from the chords.
 */
const ARC_STEP = Math.PI / 18;          // at most 10° per segment
const MAX_SEGMENTS = 200000;

function arcSegments(r, sweep, tol) {
  const step = r > tol ? Math.min(ARC_STEP, 2 * Math.acos(1 - tol / r)) : ARC_STEP;
  return Math.min(MAX_SEGMENTS, Math.max(2, Math.ceil(Math.abs(sweep) / step)));
}

/** An ellipse (or arc): centre, major and minor half axes as vectors, parameters from t0 over the sweep. */
export function ellipsePath(cx, cy, ax, ay, bx, by, t0, sweep, tol) {
  const n = Math.max(4, arcSegments(Math.max(Math.hypot(ax, ay), Math.hypot(bx, by)), sweep, tol));
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = t0 + (sweep * k) / n, c = Math.cos(t), s = Math.sin(t);
    out.push(cx + ax * c + bx * s, cy + ay * c + by * s);
  }
  return out;
}
export const arcPath = (cx, cy, r, a0, sweep, tol) => ellipsePath(cx, cy, r, 0, 0, r, a0, sweep, tol);

/** Points strictly between A and B on a bulged segment. */
function pushBulge(out, ax, ay, bx, by, b, tol) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (!d || Math.abs(b) < 1e-9) return;
  const theta = 4 * Math.atan(b);
  const h = (d / 2) * ((1 - b * b) / (2 * b));
  const cx = (ax + bx) / 2 - (dy / d) * h, cy = (ay + by) / 2 + (dx / d) * h;
  const r = Math.hypot(ax - cx, ay - cy), a0 = Math.atan2(ay - cy, ax - cx);
  const n = arcSegments(r, theta, tol);
  for (let k = 1; k < n; k++) {
    const a = a0 + (theta * k) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
}
/** Polyline from vertices and their bulges: every vertex as it is in the file, points of the arcs between. */
export function bulgedPath(xs, ys, bs, closed, tol) {
  const out = [], n = xs.length;
  for (let i = 0; i < n; i++) {
    out.push(xs[i], ys[i]);
    if (bs[i] && (i < n - 1 || closed)) {
      const j = (i + 1) % n;
      pushBulge(out, xs[i], ys[i], xs[j], ys[j], bs[i], tol);
    }
  }
  return out;
}

/** A (rational) B-spline, each span halved until its chords are within tol; null when its data do not agree. */
export function splinePath(deg, knots, cx, cy, w, tol) {
  const n = cx.length;
  if (!(deg >= 1) || n <= deg || knots.length !== n + deg + 1 || ![...knots, ...cx, ...cy].every(Number.isFinite)) return null;
  const weights = w?.length === n ? w : null;
  const dx = new Float64Array(deg + 1), dy = new Float64Array(deg + 1), dw = new Float64Array(deg + 1);
  const at = (k, t) => {                       // de Boor in the span knots[k] … knots[k + 1]
    for (let j = 0; j <= deg; j++) {
      const i = k - deg + j, wi = weights ? weights[i] || 1 : 1;
      dx[j] = cx[i] * wi; dy[j] = cy[i] * wi; dw[j] = wi;
    }
    for (let r = 1; r <= deg; r++) {
      for (let j = deg; j >= r; j--) {
        const i = k - deg + j, den = knots[i + deg - r + 1] - knots[i], a = den ? (t - knots[i]) / den : 0;
        dx[j] = (1 - a) * dx[j - 1] + a * dx[j];
        dy[j] = (1 - a) * dy[j - 1] + a * dy[j];
        dw[j] = (1 - a) * dw[j - 1] + a * dw[j];
      }
    }
    return [dx[deg] / dw[deg], dy[deg] / dw[deg]];
  };
  const out = [];
  const off = (p, a, b) => {
    const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
    const q = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
    return Math.hypot(p[0] - a[0] - q * vx, p[1] - a[1] - q * vy);
  };
  const refine = (k, ta, a, tb, b, depth) => {
    const p = [1, 2, 3].map((q) => at(k, ta + ((tb - ta) * q) / 4));
    if (depth > 16 || p.every((point) => off(point, a, b) <= tol * 0.8)) { out.push(...b); return; }
    const tm = (ta + tb) / 2;
    refine(k, ta, a, tm, p[1], depth + 1);
    refine(k, tm, p[1], tb, b, depth + 1);
  };
  for (let k = deg; k < n; k++) {
    const ta = knots[k], tb = knots[k + 1];
    if (!(tb > ta)) continue;
    let a = at(k, ta);
    if (!out.length) out.push(...a);
    for (let q = 1; q <= deg; q++) {           // an S-shaped span must not pass as straight
      const t0 = ta + ((tb - ta) * (q - 1)) / deg, t1 = ta + ((tb - ta) * q) / deg, b = at(k, t1);
      refine(k, t0, a, t1, b, 0);
      a = b;
    }
  }
  return out.length >= 4 && out.every(Number.isFinite) ? out : null;
}

/** Edges of a hatch boundary in one path, each turned so that it goes on from the one before. */
export function chainEdges(edges, tol) {
  const far = (p, i, q, j) => Math.hypot(p[i] - q[j], p[i + 1] - q[j + 1]);
  const turned = (p) => { const r = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); return r; };
  let out = [];
  edges.forEach((edge, e) => {
    if (!e) {
      const next = edges[1], end = edge.length - 2;
      const gap = (i) => Math.min(far(edge, i, next, 0), far(edge, i, next, next.length - 2));
      out = next && gap(0) < gap(end) ? turned(edge) : [...edge];
      return;
    }
    const end = out.length - 2, p = far(out, end, edge, edge.length - 2) < far(out, end, edge, 0) ? turned(edge) : edge;
    for (let i = far(out, end, p, 0) <= tol ? 2 : 0; i < p.length; i += 2) out.push(p[i], p[i + 1]);
  });
  if (out.length > 6 && far(out, 0, out, out.length - 2) <= tol) out.length -= 2;
  return out;
}
