/**
 * PV Layout 3D: the shapes the site equipment is built of (scene-objects.js): boxes with cut edges,
 * bent tubes and turned bodies whose light runs smoothly around them. They are drawn in a frame
 * { o, x, y, z }: a place and three axes, in metres, so a part keeps its shape however it is turned.
 */
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';

/** Surfaces that carry their own normal, in shader-shapes.js. A normal that looks down has the number + 10. */
export const ROUND = { paint: 35, metal: 36, concrete: 37, tank: 38 };
const DOWN = 10;

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((value) => value / l); };
export const tint = (rgb, k) => rgb.map((value) => value * k);
export const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

/** A place of a frame, and frames made from others: moved, turned to the left, nose down, or lying along another axis. */
export const at = ({ o, x, y, z }, [u, v, w]) => [0, 1, 2].map((k) => o[k] + x[k] * u + y[k] * v + z[k] * w);
export const moved = (F, p) => ({ ...F, o: at(F, p) });
const blend = (a, b, c, s) => [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
export const turned = (F, angle) => { const c = Math.cos(angle), s = Math.sin(angle); return { ...F, x: blend(F.x, F.y, c, s), y: blend(F.y, F.x, c, -s) }; };
export const tipped = (F, angle) => { const c = Math.cos(angle), s = Math.sin(angle); return { ...F, x: blend(F.x, F.z, c, -s), z: blend(F.z, F.x, c, s) }; };
/** The frame whose z runs along the x of this one: a turned body in it lies on its side, looking forward. */
export const forward = (F) => ({ o: F.o, x: F.y, y: F.z, z: F.x });

/** Points on a soft bend through the given ones, `n` to each stretch. */
export const curve = (points, n = 4) => points.slice(1).flatMap((q, i) => {
  const p = points[i], before = points[i - 1] || p, after = points[i + 2] || q;
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / n, a = t * t, b = a * t;
    return p.map((v, m) => 0.5 * (2 * v + (q[m] - before[m]) * t + (2 * before[m] - 5 * v + 4 * q[m] - after[m]) * a + (3 * v - before[m] - 3 * q[m] + after[m]) * b));
  });
}).reduce((all, p) => [...all, p], [points[0]]);

/** UV that count the slats, ribs or joints across a face: the shaders read two steps of UV per piece. */
const cells = (count) => {
  const [u, v] = count.map((n) => Math.min(127, Math.max(1, Math.round(n))) * 2);
  return [[0, 0], [u, 0], [u, v], [0, v]];
};
/** A direction in two bytes: the upper half of the sphere folded onto a square. */
const folded = (n, down) => {
  const h = Math.max(0, down ? -n[2] : n[2]), sum = Math.abs(n[0]) + Math.abs(n[1]) + h || 1;
  return [n[0] / sum, n[1] / sum].map((value) => Math.round(127.5 + 127.5 * value));
};

export function shapesOf({ vertex, triangles }) {
  const quad = (points, rgb, kind, uv = UV) => {
    const c = Array.isArray(rgb[0]) ? rgb.map(rgbBytes) : Array(4).fill(rgbBytes(rgb));
    for (const i of [0, 1, 2, 0, 2, 3]) vertex(triangles, points[i], c[i], false, uv[i], kind);
  };
  /** Four points with a normal each: the light runs smoothly from one to the next. */
  const soft = (points, normals, rgb, kind) => {
    const down = normals.reduce((sum, n) => sum + n[2], 0) < 0;
    quad(points, rgb, kind + (down ? DOWN : 0), normals.map((n) => folded(n, down)));
  };
  /** A rectangle that faces along `side`: 0 front (-y), 1 right (+x), 2 back (+y), 3 left (-x), 4 up. s runs from the left as one faces it. */
  const plate = (F, side, [s0, s1], [t0, t1], out, rgb, kind, count) => {
    if (s1 - s0 < 0.002 || t1 - t0 < 0.002) return;
    const p = [(s, t) => [s, -out, t], (s, t) => [out, s, t], (s, t) => [-s, out, t], (s, t) => [-out, -s, t], (s, t) => [s, t, out]][side];
    quad([p(s0, t0), p(s1, t0), p(s1, t1), p(s0, t1)].map((q) => at(F, q)), rgb, kind, count && cells(count));
  };
  /**
   * A box. `cut`: its edges are cut by so many metres and catch the light. `foot` darkens the lower edge,
   * `skip` leaves out faces (as the sides of plate, 5 the underside).
   */
  const box = (F, [x0, x1], [y0, y1], [z0, z1], rgb, { kind = 10, topKind = kind, count, topCount, foot = 1, cut = 0, skip = [5] } = {}) => {
    const c = Math.min(cut, (x1 - x0) / 3, (y1 - y0) / 3, (z1 - z0) / 3), low = tint(rgb, foot), X = [x0, x1], Y = [y0, y1], Z = [z0, z1];
    const walls = [low, low, rgb, rgb];
    // the corner (i, j, k) of the face that looks along `axis`
    const p = (axis, i, j, k) => at(F, [X[i], Y[j], Z[k]].map((value, n) => (n === axis ? value : value + ([i, j, k][n] ? -c : c))));
    const faces = [
      [1, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]], [0, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
      [1, [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]]], [0, [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]]],
      [2, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [2, [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]]],
    ];
    faces.forEach(([axis, ring], side) => {
      if (skip.includes(side)) return;
      const uv = side > 3 ? topCount : count && (side % 2 ? [Math.max(1, count[0] * (y1 - y0) / (x1 - x0)), count[1]] : count);
      quad(ring.map((q) => p(axis, ...q)), side > 3 ? (side > 4 ? low : rgb) : walls, side > 3 ? topKind : kind, uv && cells(uv));
    });
    if (!c) return;
    const rim = mix(rgb, [1, 1, 1], 0.10), plain = kind === 13 || kind === 14 ? kind : 10, bit = [0, 1];
    for (const i of bit) for (const j of bit) {
      quad([p(1, i, j, 0), p(0, i, j, 0), p(0, i, j, 1), p(1, i, j, 1)], [low, low, rim, rim], plain);
      quad([p(1, 0, i, j), p(1, 1, i, j), p(2, 1, i, j), p(2, 0, i, j)], j ? rim : low, plain);
      quad([p(0, i, 0, j), p(0, i, 1, j), p(2, i, 1, j), p(2, i, 0, j)], j ? rim : low, plain);
      for (const k of bit) quad([p(0, i, j, k), p(1, i, j, k), p(2, i, j, k), p(2, i, j, k)], k ? rim : low, plain);
    }
  };
  /**
   * A body turned around the z axis: `profile` holds [radius, height] from below upwards. Where it bends
   * gently the light runs on, at an edge it breaks. `arc`: only from one angle to another.
   */
  const turnedBody = (F, profile, rgb, kind, { sides = 16, arc = [0, 2 * Math.PI] } = {}) => {
    const slopes = profile.slice(1).map(([r, z], i) => { const dr = r - profile[i][0], dz = z - profile[i][1], l = Math.hypot(dr, dz) || 1; return [dz / l, -dr / l]; });
    const bend = (one, two) => (one && two && one[0] * two[0] + one[1] * two[1] > 0.72 ? [one[0] + two[0], one[1] + two[1]] : null);
    const ring = Array.from({ length: sides + 1 }, (_, i) => { const a = arc[0] + (arc[1] - arc[0]) * i / sides; return [Math.cos(a), Math.sin(a)]; });
    const place = ([c, s], [r, z]) => at(F, [c * r, s * r, z]);
    const normal = ([c, s], [out, up]) => unit([0, 1, 2].map((k) => (F.x[k] * c + F.y[k] * s) * out + F.z[k] * up));
    slopes.forEach((own, i) => {
      const below = bend(slopes[i - 1], own) || own, above = bend(own, slopes[i + 1]) || own, p = profile[i], q = profile[i + 1];
      for (let k = 0; k < sides; k++) {
        const [a, b] = [ring[k], ring[k + 1]];
        soft([place(a, p), place(b, p), place(b, q), place(a, q)], [normal(a, below), normal(b, below), normal(b, above), normal(a, above)], rgb, kind);
      }
    });
  };
  /** A round bar or tube along points of the frame; `radius` is one or one per point. */
  const tube = (F, points, radius, rgb, kind, { sides = 10, caps = true } = {}) => {
    const line = points.map((p) => at(F, p)), r = (i) => (Array.isArray(radius) ? radius[i] : radius), last = line.length - 1;
    const way = line.map((p, i) => unit(add(line[Math.min(last, i + 1)], line[Math.max(0, i - 1)], -1)));
    let side = unit(cross(way[0], Math.abs(way[0][2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const rings = line.map((p, i) => {
      side = unit(add(side, way[i], -dot(side, way[i])));
      const other = cross(way[i], side), near = Math.max(0, i - 1), far = Math.min(last, i + 1);
      const fall = (r(near) - r(far)) / (Math.hypot(...add(line[far], line[near], -1)) || 1);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const a = 2 * Math.PI * k / sides, out = blend(side, other, Math.cos(a), Math.sin(a));
        return { p: add(p, out, r(i)), n: unit(add(out, way[i], fall)) };
      });
    });
    for (let i = 0; i < last; i++) for (let k = 0; k < sides; k++) {
      const four = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
      soft(four.map(({ p }) => p), four.map(({ n }) => n), rgb, kind);
    }
    if (caps) for (const [i, k] of [[0, -1], [last, 1]]) {
      const n = way[i].map((value) => value * k);
      if (r(i) > 0.004) for (let s = 0; s < sides; s += 2) soft([line[i], rings[i][s].p, rings[i][s + 1].p, rings[i][(s + 2) % (sides + 1)].p], [n, n, n, n], rgb, kind);
    }
  };
  return { quad, soft, plate, box, turnedBody, tube };
}
