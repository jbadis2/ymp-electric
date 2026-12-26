import { clipGround } from './terrain.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';
import { at, curve, forward, mix, moved, ROUND, shapesOf, tint, tipped, turned } from './scene-shapes.js?v=__BUILD__';
import { GATE, GATE_POST, headAngles, poleRadius } from './site-objects.js?v=__BUILD__';

/** Flat surfaces of shader-equipment.js and, from 39 on, of shader-shapes.js. */
const FLAT = { paint: 10, ribs: 11, louvre: 12, concrete: 13, metal: 14, fan: 15, label: 17, gravel: 18, mark: 30, light: 31, gloss: 32, plaster: 33, flame: 39, lamps: 40, lens: 41 };
const PANEL = 2;                         // the glass of the solar panels
const WHITE = [0.83, 0.84, 0.835], PALE = [0.69, 0.71, 0.71], GRAPHITE = [0.265, 0.285, 0.305], DARK = [0.12, 0.13, 0.14], BLACK = [0.085, 0.09, 0.095];
const ZINC = [0.70, 0.725, 0.735], STEEL = [0.58, 0.60, 0.61], SLAB = [0.69, 0.685, 0.66], GRAVEL = [0.62, 0.60, 0.565], SEAM = [0.13, 0.14, 0.15];
const RED = [0.62, 0.15, 0.13], BRASS = [0.78, 0.62, 0.28], COPPER = [0.54, 0.44, 0.38], WOOD = [0.70, 0.52, 0.32], GLASS = [0.10, 0.145, 0.175], DAYLIGHT = [1, 0.97, 0.90];
const FULL_DETAIL = 120;                 // with more objects, fewer small parts on each
const FRONT = -Math.PI / 2;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const metal = { kind: FLAT.metal }, concrete = { kind: FLAT.concrete };
const circle = (r, n) => Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n; return [r * Math.cos(a), r * Math.sin(a)]; });
const rect = (l, w) => [[-l / 2, -w / 2], [l / 2, -w / 2], [l / 2, w / 2], [-l / 2, w / 2]];

/** Whether a point lies in one of the rings. */
const inside = ([x, y], rings) => rings.some((ring) => ring.reduce((odd, [a, b], i) => {
  const [c, d] = ring[(i + 1) % ring.length];
  return (b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b) ? !odd : odd;
}, false));

/** What one cannot walk through of an object: its outline (metres on the plane) and its height; of a mast only the pole. */
export function objectBlock({ type, corners: [a, b, c, d], length: L, width: W, height }) {
  const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], round = (r, n) => circle(r, n).map(([x, y]) => [mid[0] + x, mid[1] + y]);
  if (type === 'tank') return { corners: round(L / 2, 24), height };
  if (type === 'gate') {
    const k = (L + 2 * GATE_POST) / L, wide = ([x, y]) => [mid[0] + (x - mid[0]) * k, mid[1] + (y - mid[1]) * k];
    const n = [(d[0] - a[0]) / W, (d[1] - a[1]) / W], slim = ([x, y], s) => [x + n[0] * s, y + n[1] * s];
    const [p, q] = [wide([(a[0] + d[0]) / 2, (a[1] + d[1]) / 2]), wide([(b[0] + c[0]) / 2, (b[1] + c[1]) / 2])];
    return { corners: [slim(p, -0.15), slim(q, -0.15), slim(q, 0.15), slim(p, 0.15)], height };
  }
  if (type === 'control' || type === 'fire') return { corners: [a, b, c, d], height };
  return { corners: round(Math.max(0.12, poleRadius({ type, height })), 8), height };
}

/** PV Layout 3D: the site equipment that is not electrical, each piece upright on the ground under it. */
export function addObjects(kit, terrain, design, overlay) {
  const { vertex, triangles } = kit, { quad, soft, plate, box, turnedBody, tube } = shapesOf(kit);
  const objects = design.objects || [], detail = objects.length <= FULL_DETAIL;

  /* ── the ground ─────────────────────────────────────────────── */

  /** The frame of an object: its middle, its length to the right, its back away; z is upright. `level` is its floor. */
  function placeOf({ corners: [a, b, c] }) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0];
    return { o: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, 0], x, y: [-x[1], x[0], 0], z: [0, 0, 1] };
  }
  const flat = (F, ring) => ring.map(([u, v]) => at(F, [u, v, 0]).slice(0, 2));
  /** The lowest and the highest ground under a convex ring. */
  function groundUnder(ring) {
    let low = Infinity, high = -Infinity;
    for (const p of ring) { const h = terrain.height(p); low = Math.min(low, h); high = Math.max(high, h); }
    for (const triangle of terrain.trianglesUnder(ring)) for (const [, , h] of clipGround(triangle, ring)) { low = Math.min(low, h); high = Math.max(high, h); }
    return { low, high };
  }
  /** The frame on its floor, level with the highest ground under the outline; `gap`: how far the lowest is under it. */
  function stand(item, outline) {
    const F = placeOf(item), { low, high } = groundUnder(flat(F, outline));
    return { F: { ...F, o: [F.o[0], F.o[1], high] }, gap: high - low };
  }
  /** Outward directions at the corners of a convex ring, so that its sides move out in parallel. */
  const corners = (ring) => ring.map((p, i) => {
    const [a, b] = [ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]];
    const n = (from, to) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [(to[1] - from[1]) / l, (from[0] - to[0]) / l]; };
    const [one, two] = [n(a, p), n(p, b)], k = 1 + one[0] * two[0] + one[1] * two[1];
    return [(one[0] + two[0]) / k, (one[1] + two[1]) / k];
  });
  const out = (ring, d) => { const way = corners(ring); return ring.map(([u, v], i) => [u + way[i][0] * d, v + way[i][1] * d]); };
  /** A band on the ground around an outline, from `d0` to `d1` metres off it, darker next to the walls. */
  function apron(F, outline, [d0, d1], lift, rgb, kind, near = 1) {
    const from = flat(F, out(outline, d0)), to = flat(F, out(outline, d1));
    from.forEach((p, i) => {
      const j = (i + 1) % from.length, piece = [p, from[j], to[j], to[i]], l = Math.hypot(from[j][0] - p[0], from[j][1] - p[1]) || 1;
      const n = [(from[j][1] - p[1]) / l, (p[0] - from[j][0]) / l];
      for (const triangle of terrain.trianglesUnder(piece)) {
        const cut = clipGround(triangle, piece).map(([x, y, h]) => {
          const t = clamp(((x - p[0]) * n[0] + (y - p[1]) * n[1]) / (d1 - d0), 0, 1);
          return { p: [x, y, h + lift], c: rgbBytes(tint(rgb, near + (1 - near) * Math.sqrt(t))) };
        });
        for (let k = 1; k < cut.length - 1; k++) for (const q of [cut[0], cut[k], cut[k + 1]]) vertex(triangles, q.p, q.c, false, UV[0], kind);
      }
    });
  }
  /** Where the ground falls away under a level floor: gravel banked up against the base, `top` metres under the floor. */
  function bank(F, outline, top) {
    const way = corners(outline), start = out(outline, -0.02), FALL = 1 / 1.3, STEP = 0.1, FARTHEST = 4;
    const ends = start.map(([u, v], i) => {
      for (let d = 0; d <= FARTHEST; d += STEP) {
        const [x, y] = at(F, [u + way[i][0] * d, v + way[i][1] * d, 0]), h = terrain.height([x, y]);
        if (h >= F.o[2] - top - d * FALL) return { d, p: [x, y, h - 0.03] };
      }
      const [x, y] = at(F, [u + way[i][0] * FARTHEST, v + way[i][1] * FARTHEST, 0]);
      return { d: FARTHEST, p: [x, y, terrain.height([x, y]) - 0.03] };
    });
    start.forEach(([u, v], i) => {
      const j = (i + 1) % start.length;
      if (ends[i].d + ends[j].d < 0.15) return;
      const dark = tint(GRAVEL, 0.8);
      quad([at(F, [u, v, -top]), at(F, [...start[j], -top]), ends[j].p, ends[i].p], [dark, dark, GRAVEL, GRAVEL], FLAT.gravel);
    });
  }

  /* ── parts that several of them have ───────────────────────── */

  /** The concrete foot of a mast, with its anchor plate, stiffeners and bolts. Returns the height the pole starts at. */
  function foot(F, size, high, gap, r) {
    const half = size / 2;
    box(F, [-half, half], [-half, half], [-gap - 0.12, high], SLAB, { ...concrete, cut: 0.02, foot: 0.8 });
    const p = Math.min(half - 0.05, r + 0.085), top = high + 0.022;
    box(F, [-p, p], [-p, p], [high, top], ZINC, metal);
    if (!detail) return high;
    for (const a of [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4]) {
      const B = moved(F, [Math.sign(Math.cos(a)) * (p - 0.028), Math.sign(Math.sin(a)) * (p - 0.028), top]);
      turnedBody(B, [[0.019, 0], [0.019, 0.016], [0, 0.016]], STEEL, ROUND.metal, { sides: 6 });
      tube(B, [[0, 0, 0.016], [0, 0, 0.045]], 0.009, STEEL, ROUND.metal, { sides: 6 });
    }
    for (let k = 0; k < 4; k++) {
      const G = moved(turned(F, k * Math.PI / 2), [0, 0, top]);
      for (const y of [-0.004, 0.004]) quad([[r - 0.01, y, 0], [p - 0.012, y, 0], [p - 0.012, y, 0.015], [r - 0.01, y, 0.11]].map((q) => at(G, q)), ZINC, FLAT.metal);
    }
    return high;
  }
  /** A tapered pole of galvanised steel with a weld at the foot and a round cap. */
  function pole(F, from, to, r, r1, sides = detail ? 24 : 10) {
    turnedBody(F, [[r, from], [r1, to], [r1 * 0.72, to + r1 * 0.32], [0, to + r1 * 0.42]], ZINC, ROUND.metal, { sides });
    if (detail) turnedBody(F, [[r + 0.012, from + 0.02], [r + 0.008, from + 0.035], [r - 0.004, from + 0.045]], STEEL, ROUND.metal, { sides });
  }
  const radiusAt = (r, r1, from, to) => (z) => r + (r1 - r) * clamp((z - from) / (to - from), 0, 1);
  const collar = (F, z, h, r, rgb = STEEL, kind = ROUND.metal) => turnedBody(F, [[r - 0.004, z], [r, z + 0.004], [r, z + h - 0.004], [r - 0.004, z + h]], rgb, kind, { sides: detail ? 20 : 8 });
  /** The small door at the foot of a pole that carries cables, on its front. */
  function hatch(F, r, z0, z1) {
    const arc = [FRONT - 0.62, FRONT + 0.62], face = (grow, rgb, trim) => turnedBody(F, [[r + grow - 0.004, z0 + trim], [r + grow, z0 + trim + 0.006], [r + grow, z1 - trim - 0.006], [r + grow - 0.004, z1 - trim]], rgb, ROUND.metal, { sides: 6, arc: [arc[0] + trim * 4, arc[1] - trim * 4] });
    face(0.005, tint(STEEL, 0.45), 0);
    face(0.009, ZINC, 0.012);
    const B = forward(turned(moved(F, [0, 0, (z0 + z1) / 2]), FRONT));
    turnedBody(moved(B, [0, 0, r + 0.006]), [[0.011, 0], [0.011, 0.008], [0, 0.008]], DARK, ROUND.metal, { sides: 8 });
  }
  /** A cabinet with a door, a rain roof, hinges, a lock and cables from below, on the back of a pole: in the frame whose -y looks to the pole. */
  function cabinet(F, w, d, h) {
    const back = d / 2, plain = { cut: detail ? 0.008 : 0 };
    box(F, [-w / 2, w / 2], [-back, back], [0, h - 0.02], WHITE, { ...plain, skip: [] });
    box(F, [-w / 2 - 0.018, w / 2 + 0.018], [-back - 0.005, back + 0.035], [h - 0.03, h], PALE, { ...plain, skip: [] });
    if (!detail) return;
    // the door on the side away from the pole
    plate(F, 2, [-w / 2 + 0.014, w / 2 - 0.014], [0.022, h - 0.052], back + 0.001, SEAM, FLAT.paint);
    box(F, [-w / 2 + 0.019, w / 2 - 0.019], [back, back + 0.013], [0.027, h - 0.057], WHITE, { cut: 0.004 });
    const face = back + 0.013;
    box(F, [w / 2 - 0.062, w / 2 - 0.036], [face, face + 0.014], [h * 0.42, h * 0.42 + 0.095], BLACK, { cut: 0.004 });
    for (const z of [0.12, 0.8]) tube(F, [[-w / 2 + 0.014, face - 0.002, h * z], [-w / 2 + 0.014, face - 0.002, h * z + 0.05]], 0.007, STEEL, ROUND.metal, { sides: 8 });
    const sign = Math.min(0.11, w * 0.34);
    plate(F, 2, [-sign / 2, sign / 2], [h * 0.62, h * 0.62 + sign * 0.9], face + 0.002, WHITE, FLAT.label);
    for (const side of [1, 3]) plate(F, side, [-d * 0.28, d * 0.28], [h * 0.74, h * 0.86], w / 2 + 0.002, PALE, FLAT.louvre, [1, 4]);
  }
  /** Two steel straps that hold something `reach` metres off the pole, and the cables from it down along the pole into the foot. */
  function strapped(F, radius, reach, zs, drop, lines, down) {
    for (const z of zs) {
      collar(F, z, 0.035, radius(z) + 0.005);
      box(F, [-0.03, 0.03], [radius(z) - 0.005, reach + 0.005], [z + 0.004, z + 0.031], STEEL, { ...metal, skip: [] });
    }
    lines.forEach((u) => {
      const near = radius(0.4) + 0.016;
      tube(F, [...curve([[u, reach + 0.08, drop + 0.01], [u, reach + 0.08, drop - 0.07], [u * 0.8, reach + 0.03, drop - 0.18], [u * 0.7, near, drop - 0.30]]), [u * 0.7, near, down]], 0.012, BLACK, ROUND.paint, { sides: 8 });
    });
  }

  /* ── the eight of them ──────────────────────────────────────── */

  /** A mast with one to four cameras under their sunshades, each with a lamp for the night, and a cabinet at the back. */
  function camera(item) {
    const { length: L, height: H } = item, { F, gap } = stand(item, rect(L, L)), r = poleRadius(item), r1 = r * 0.6, top = H - 0.1;
    const from = foot(F, L, 0.12, gap, r), radius = radiusAt(r, r1, from, top);
    pole(F, from, top, r, r1);
    tube(F, [[0, 0, top], [0, 0, H]], [0.011, 0.004], ZINC, ROUND.metal, { sides: 8 });
    if (detail) hatch(F, radius(0.55), 0.4, 0.7);
    const C = moved(F, [0, r + 0.15, 1.1]);
    cabinet(C, 0.4, 0.22, 0.6);
    if (detail) strapped(F, radius, r + 0.04, [1.2, 1.56], 1.1, [-0.07, 0, 0.07], from);
    const z = H - 0.28, near = radius(z);
    if (detail) collar(F, z - 0.12, 0.09, near + 0.007);
    for (const angle of headAngles(item)) bullet(moved(turned(F, angle), [0, 0, z]), near);
  }
  /** A camera that looks along x, on its bracket. */
  function bullet(F, near) {
    const T = tipped(moved(F, [0.4, 0, 0]), 0.16), axis = forward(T), R = 0.058, sides = detail ? 20 : 8;
    tube(F, [[near - 0.01, 0, -0.075], [0.25, 0, -0.075], [0.30, 0, -0.045]], 0.017, WHITE, ROUND.paint, { sides: detail ? 12 : 5 });
    turnedBody(axis, detail
      ? [[0, -0.175], [0.036, -0.172], [0.052, -0.158], [R, -0.135], [R, 0.120], [R + 0.004, 0.124], [R + 0.004, 0.160], [R - 0.004, 0.166]]
      : [[0, -0.17], [R, -0.15], [R, 0.165]], WHITE, ROUND.paint, { sides });
    const eye = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(axis, [u * (R - 0.002), v * (R - 0.002), 0.163]));
    quad(eye, BLACK, FLAT.lens);
    // the sunshade: a thin curved sheet that stands out over the lens
    const shade = [0.42, Math.PI - 0.42], rim = [[R + 0.017, -0.13], [R + 0.021, -0.128], [R + 0.021, 0.216], [R + 0.017, 0.218], [R + 0.017, -0.13]];
    turnedBody(moved(axis, [0, 0, 0]), detail ? rim : rim.slice(1, 3), WHITE, ROUND.paint, { sides: detail ? 12 : 4, arc: shade });
    if (!detail) return;
    turnedBody(forward(moved(F, [near - 0.002, 0, -0.075])), [[0.042, 0], [0.042, 0.012], [0.017, 0.016]], WHITE, ROUND.paint, { sides: 16 });
    turnedBody(moved(F, [0.305, 0, -0.058]), [[0, -0.022], [0.016, -0.016], [0.022, 0], [0.016, 0.016], [0, 0.022]], PALE, ROUND.paint, { sides: 10 });
    tube(T, curve([[-0.17, 0, -0.01], [-0.215, 0, -0.015], [-0.235, 0.004, -0.06], [-0.235, 0.01, -0.115], [-0.27, 0.012, -0.135], [near - 0.40, 0.012, -0.10]], 3), 0.0065, BLACK, ROUND.paint, { sides: 7 });
    // the lamp for the night, under the bracket
    const N = tipped(moved(F, [near + 0.10, 0, -0.17]), 0.16);
    tube(F, [[near - 0.01, 0, -0.17], [near + 0.08, 0, -0.17]], 0.010, STEEL, ROUND.metal, { sides: 8 });
    box(N, [-0.025, 0.035], [-0.055, 0.055], [-0.035, 0.035], GRAPHITE, { cut: 0.006, skip: [] });
    plate(N, 1, [-0.046, 0.046], [-0.027, 0.027], 0.037, [0.30, 0.09, 0.10], FLAT.lamps, [5, 3]);
  }

  /** A mast with one to four LED floodlights on curved arms. */
  function light(item) {
    const { length: L, height: H } = item, { F, gap } = stand(item, rect(L, L)), r = poleRadius(item), r1 = r * 0.6, top = H - r1 * 0.42;
    const from = foot(F, L, 0.12, gap, r), radius = radiusAt(r, r1, from, top);
    pole(F, from, top, r, r1);
    if (detail) hatch(F, radius(0.75), 0.55, 0.95);
    if (detail) collar(F, H - 0.62, 0.13, radius(H - 0.55) + 0.010);
    for (const angle of headAngles(item)) flood(turned(F, angle), H - 0.1, radius(H - 0.55));
  }
  /** A floodlight that throws its light along x and down. */
  function flood(F, z, near) {
    const bend = [[near - 0.01, 0, z - 0.45], [0.15, 0, z - 0.41], [0.32, 0, z - 0.25], [0.47, 0, z - 0.115], [0.645, 0, z - 0.048]];
    tube(F, detail ? curve(bend, 5) : bend.filter((_, i) => i % 2 === 0), 0.024, ZINC, ROUND.metal, { sides: detail ? 14 : 5 });
    const T = tipped(moved(F, [0.8, 0, z]), -0.30);
    box(T, [-0.17, 0.17], [-0.245, 0.245], [-0.022, 0.018], GRAPHITE, { cut: 0.008, skip: [] });
    plate(moved(T, [0, 0, -0.0225]), 4, [-0.15, 0.15], [-0.222, 0.222], 0, DAYLIGHT, FLAT.lamps, [6, 9]);
    if (!detail) return;
    for (let i = 0; i < 17; i++) {
      const y = -0.224 + i * 0.028;
      if (Math.abs(y) > 0.05) box(T, [-0.155, 0.155], [y - 0.003, y + 0.003], [0.018, 0.046], tint(GRAPHITE, 1.15));
    }
    box(T, [-0.12, 0.12], [-0.045, 0.045], [0.018, 0.058], GRAPHITE, { cut: 0.008 });          // the driver
    // the joint that holds it on the arm
    turnedBody(forward(moved(T, [-0.17, 0, -0.002])), [[0, -0.075], [0.030, -0.075], [0.034, -0.070], [0.034, 0]], GRAPHITE, ROUND.paint, { sides: 14 });
    for (const x of [-0.225, -0.195]) turnedBody(moved(T, [x, 0, 0.030]), [[0.009, 0], [0.009, 0.008], [0, 0.008]], STEEL, ROUND.metal, { sides: 6 });
  }

  /** A slender mast in three steps with a fine tip, its conductor down to the box where the earth is measured. */
  function rod(item) {
    const { length: L, height: H } = item, { F, gap } = stand(item, rect(L, L)), r = poleRadius(item), sides = detail ? 20 : 8;
    const from = foot(F, L, 0.2, gap, r), z1 = H * 0.42, z2 = H * 0.75, z3 = H * 0.92, mid = r * 0.78, high = r * 0.6;
    turnedBody(F, [[r, from], [mid + 0.006, z1]], ZINC, ROUND.metal, { sides });
    turnedBody(F, [[mid + 0.006, z1], [mid - 0.004, z1 + 0.05], [high, z2]], ZINC, ROUND.metal, { sides });
    turnedBody(F, [[high, z2], [r * 0.4, z2 + 0.07], [r * 0.26, z3], [0.011, z3 + 0.05]], ZINC, ROUND.metal, { sides });
    tube(F, [[0, 0, z3 + 0.03], [0, 0, H - 0.09], [0, 0, H]], [0.010, 0.008, 0.0015], COPPER, ROUND.metal, { sides: detail ? 10 : 5, caps: false });
    if (!detail) return;
    turnedBody(F, [[r + 0.012, from + 0.02], [r + 0.008, from + 0.04], [r - 0.004, from + 0.05]], STEEL, ROUND.metal, { sides });
    collar(F, z1 - 0.09, 0.1, mid + 0.014);
    collar(F, z2 - 0.09, 0.1, high + 0.012);
    collar(F, z3 - 0.03, 0.05, r * 0.26 + 0.010, COPPER);
    // the conductor in its clips, down the right side
    const side = (z) => (z < z1 ? r + (mid + 0.006 - r) * (z - from) / (z1 - from) : z < z2 ? mid + (high - mid) * (z - z1) / (z2 - z1) : high) + 0.017;
    const steps = [0.95, z1 - 0.1, z1 + 0.06, z2 - 0.1].filter((z, i, all) => !i || z > all[i - 1]);
    tube(F, [...steps.map((z) => [side(z), 0, z]), [r * 0.4 + 0.012, 0, z2 + 0.08], [r * 0.26 + 0.010, 0, z3 - 0.01]], 0.0055, COPPER, ROUND.metal, { sides: 7 });
    for (let z = 1.3; z < z2 - 0.2; z += 0.9) box(F, [side(z) - 0.02, side(z) + 0.010], [-0.012, 0.012], [z, z + 0.022], STEEL, { ...metal, skip: [] });
    // the box with the joint that opens for a measurement, and the strip from it over the foot into the ground
    const box0 = side(0.75) + 0.045;
    collar(F, 0.70, 0.03, r + 0.006);
    box(F, [box0 - 0.055, box0 + 0.035], [-0.075, 0.075], [0.62, 0.84], PALE, { cut: 0.008, skip: [] });
    plate(F, 1, [-0.035, 0.035], [0.70, 0.765], box0 + 0.037, WHITE, FLAT.label);
    tube(F, [[side(0.95), 0, 0.96], [box0 - 0.02, 0, 0.9], [box0 - 0.02, 0, 0.83]], 0.0055, COPPER, ROUND.metal, { sides: 7 });
    const strip = [[box0, 0.625], [box0, 0.30], [L / 2 - 0.08, 0.207], [L / 2 + 0.006, 0.195], [L / 2 + 0.006, -gap - 0.1]];
    for (let i = 1; i < strip.length; i++) {
      const [[u0, h0], [u1, h1]] = [strip[i - 1], strip[i]], l = Math.hypot(u1 - u0, h1 - h0), n = [(h0 - h1) / l * 0.004, (u1 - u0) / l * 0.004];
      quad([[u0 + n[0], -0.015, h0 + n[1]], [u1 + n[0], -0.015, h1 + n[1]], [u1 + n[0], 0.015, h1 + n[1]], [u0 + n[0], 0.015, h0 + n[1]]].map((p) => at(F, p)), COPPER, FLAT.metal);
    }
  }

  /** Wind speed and direction on a cross-arm, the thermometer in its white louvred shield, a logger and its solar panel. */
  function weather(item) {
    const { length: L, height: H } = item, FOOT = 0.5, { F, gap } = stand(item, rect(FOOT, FOOT)), r = poleRadius(item), r1 = r * 0.6, top = H - 0.35;
    const from = foot(F, FOOT, 0.12, gap, r), radius = radiusAt(r, r1, from, top);
    pole(F, from, top, r, r1);
    const arm = H - 0.375, sides = detail ? 12 : 6;
    tube(F, [[-L / 2 + 0.05, 0, arm], [L / 2 - 0.05, 0, arm]], 0.019, ZINC, ROUND.metal, { sides });
    if (detail) {
      box(F, [-0.035, 0.035], [-r1 - 0.018, r1 + 0.018], [arm - 0.035, arm + 0.035], STEEL, { ...metal, cut: 0.005, skip: [] });
      for (const u of [-L / 2 + 0.05, L / 2 - 0.05]) turnedBody(forward(moved(F, [u, 0, arm])), [[0, -0.006], [0.021, -0.006], [0.021, 0.006], [0, 0.006]], BLACK, ROUND.paint, { sides: 12 });
      for (const k of [-1, 1]) tube(F, [[k * r1, 0, arm - 0.22], [k * L * 0.24, 0, arm - 0.01]], 0.007, ZINC, ROUND.metal, { sides: 8 });
    }
    cups(moved(F, [-L / 2 + 0.1, 0, arm]), H - arm);
    vane(moved(F, [L / 2 - 0.1, 0, arm]), H - arm);
    // the thermometer: a stack of white plates on a short arm to the front
    const zs = Math.max(1.75, Math.min(H - 0.85, H * 0.62)), S = moved(F, [0, -0.27, zs]), plates = detail ? 9 : 4, step = 0.17 / plates;
    if (H >= 2.4 || !detail) {
      tube(F, [[0, 0, zs - 0.035], [0, -0.27, zs - 0.035]], 0.011, ZINC, ROUND.metal, { sides });
      if (detail) collar(F, zs - 0.055, 0.04, radius(zs) + 0.006);
      turnedBody(S, [[0.045, -0.02], [0.045, 0.17]], tint(WHITE, 0.6), ROUND.paint, { sides });
      for (let i = 0; i < plates; i++) turnedBody(S, [[0.078, i * step - 0.012], [0.080, i * step - 0.008], [0.050, i * step + 0.012]], WHITE, ROUND.paint, { sides: detail ? 24 : 8 });
      turnedBody(S, [[0.078, 0.158], [0.080, 0.163], [0.052, 0.186], [0, 0.196]], WHITE, ROUND.paint, { sides: detail ? 24 : 8 });
      if (detail) for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; tube(S, [[Math.cos(a) * 0.064, Math.sin(a) * 0.064, -0.02], [Math.cos(a) * 0.064, Math.sin(a) * 0.064, 0.17]], 0.004, STEEL, ROUND.metal, { sides: 5 }); }
    }
    cabinet(moved(F, [0, r + 0.13, 1.1]), 0.35, 0.2, 0.45);
    if (!detail) return;
    strapped(F, radius, r + 0.03, [1.17, 1.44], 1.1, [-0.06, 0.06], from);
    tube(F, [[0.012, r1 + 0.006, arm - 0.04], [0.012, radius(H * 0.6) + 0.007, H * 0.6], [0.012, radius(1.6) + 0.008, 1.6], [0.02, r + 0.05, 1.53]], 0.006, BLACK, ROUND.paint, { sides: 6 });
    for (let z = 1.75; z < arm - 0.1; z += 0.45) collar(F, z, 0.012, radius(z) + 0.013, BLACK, ROUND.paint);
    // its own small panel, over the logger, tilted to the front
    if (H < 2.6) return;
    const zp = Math.min(zs - 0.32, 1.62), P = tipped(turned(moved(F, [0, -radius(zp) - 0.10, zp]), FRONT), 0.72), w = 0.21, h = 0.155;
    if (zp < 1.3) return;
    tube(F, [[0, 0, zp - 0.06], [0, -radius(zp) - 0.09, zp - 0.02]], 0.010, ZINC, ROUND.metal, { sides: 8 });
    box(P, [-h - 0.008, h + 0.008], [-w - 0.008, w + 0.008], [-0.024, 0], ZINC, { ...metal, skip: [4] });
    plate(P, 4, [-h - 0.008, h + 0.008], [-w - 0.008, w + 0.008], 0, ZINC, FLAT.metal);
    quad([[-h, -w, 0.002], [h, -w, 0.002], [h, w, 0.002], [-h, w, 0.002]].map((p) => at(P, p)), [0.035, 0.058, 0.105], PANEL, [[34, 24], [90, 24], [90, 60], [34, 60]]);
  }
  /** Three cups that turn in the wind, `h` metres over the arm. */
  function cups(F, h) {
    const sides = detail ? 20 : 6, hub = h - 0.055;
    turnedBody(F, [[0.024, 0], [0.024, 0.10], [0.017, 0.12], [0.017, hub - 0.05], [0.026, hub - 0.04], [0.026, hub + 0.01], [0.015, hub + 0.032], [0, hub + 0.036]], BLACK, ROUND.paint, { sides });
    for (let k = 0; k < 3; k++) {
      const A = moved(turned(F, k * 2 * Math.PI / 3 + 0.5), [0, 0, hub]);
      tube(A, [[0.02, 0, 0], [0.095, 0, 0]], 0.004, STEEL, ROUND.metal, { sides: 6 });
      // a hollow half ball, open to the way it turns
      const C = moved(A, [0.125, 0, 0]), ball = { o: C.o, x: C.x, y: C.z, z: C.y }, R = 0.036, bow = detail ? 5 : 2;
      const half = (q, dz = 0) => Array.from({ length: bow + 1 }, (_, i) => { const a = (Math.PI / 2) * i / bow; return [q * Math.cos(a), q * Math.sin(a) + dz]; });
      turnedBody(ball, half(R), BLACK, ROUND.paint, { sides });
      if (detail) turnedBody(ball, [[R, 0], ...half(R - 0.003)], tint(BLACK, 1.6), ROUND.paint, { sides });
    }
  }
  /** The arrow that turns with the wind. */
  function vane(F, h) {
    const hub = h - 0.075, A = moved(turned(F, 0.7), [0, 0, hub]), axis = forward(A);
    turnedBody(F, [[0.024, 0], [0.024, 0.10], [0.016, 0.12], [0.016, hub - 0.03], [0.022, hub - 0.02], [0.022, hub + 0.02], [0, hub + 0.03]], BLACK, ROUND.paint, { sides: detail ? 14 : 6 });
    tube(A, [[-0.20, 0, 0], [0.15, 0, 0]], 0.006, BLACK, ROUND.paint, { sides: 8 });
    turnedBody(axis, [[0, 0.115], [0.014, 0.122], [0.016, 0.15], [0.010, 0.172], [0, 0.182]], BLACK, ROUND.paint, { sides: detail ? 12 : 5 });
    for (const y of [-0.0025, 0.0025]) quad([[-0.10, y, 0], [-0.235, y, -0.055], [-0.235, y, 0.072], [-0.16, y, 0.072]].map((p) => at(A, p)), BLACK, FLAT.paint);
  }

  /** The control house: white panels on a steel base between graphite corners, under a flat roof that stands out a little. */
  function control(item) {
    const { length: L, width: W, height: H } = item, outline = rect(L, W), { F, gap } = stand(item, outline);
    const x = L / 2, y = W / 2, t = 0.05, base = Math.min(0.24, H * 0.1), skid = base - 0.1, band = clamp(H * 0.065, 0.14, 0.24), eave = H - band;
    apron(F, outline, [0, 0.9], overlay, GRAVEL, FLAT.gravel, 0.62);
    if (detail) apron(F, outline, [0.9, 1.0], overlay + 0.04, SLAB, FLAT.concrete);
    if (gap > 0.3) bank(F, outline, 0.22);
    box(F, [-x, x], [-y, y], [-gap - 0.15, skid], SLAB, { ...concrete, foot: 0.85, cut: 0.02 });
    box(F, [-x + t - 0.02, x - t + 0.02], [-y + t - 0.02, y - t + 0.02], [skid, base], GRAPHITE);
    // the walls, their joints about a metre apart, and the corner posts over them
    const inner = [[-x + t, x - t], [-y + t, y - t]];
    box(F, ...inner, [base, eave], WHITE, { kind: FLAT.plaster, foot: 0.94, count: [Math.max(1, Math.round(L / 1.1)), 1], skip: [4, 5] });
    const post = Math.min(0.11, L * 0.05);
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const [u, v] = [i * (x - t), j * (y - t)], range = (value, k) => (k < 0 ? [value - 0.018, value + post] : [value - post, value + 0.018]);
      box(F, range(u, i), range(v, j), [base, eave], GRAPHITE, { cut: 0.012 });
    }
    // the roof: a graphite edge, a shadow gap under it, pale sheet on top
    box(F, [-x + t + 0.01, x - t - 0.01], [-y + t + 0.01, y - t - 0.01], [eave - 0.01, eave + 0.03], SEAM);
    box(F, [-x, x], [-y, y], [eave, H - 0.012], GRAPHITE, { cut: 0.018, skip: [] });
    box(F, [-x + 0.09, x - 0.09], [-y + 0.09, y - 0.09], [H - 0.02, H], PALE, { topKind: FLAT.ribs, topCount: [L / 0.33, 1] });
    const front = y - t, tall = eave - base;
    // the door where the plan has it, on the right
    const d0 = x - 1.5, d1 = x - 0.55, z1 = Math.min(eave - 0.12, base + 2.08), face = front + 0.001;
    box(F, [d0 - 0.05, d1 + 0.05], [-face - 0.03, -front], [base - 0.02, z1 + 0.05], GRAPHITE, { cut: 0.008, skip: [2] });
    plate(F, 0, [d0 - 0.006, d1 + 0.006], [base + 0.006, z1 + 0.006], face + 0.031, SEAM, FLAT.paint);
    box(F, [d0, d1], [-face - 0.045, -face - 0.02], [base + 0.012, z1], PALE, { cut: 0.006, skip: [2] });
    const leaf = face + 0.045;
    if (detail) {
      // a pane, a grille below, the handle on its plate, three hinges
      const mid = (d0 + d1) / 2, head = z1 - 0.18;
      box(F, [mid - 0.16, mid + 0.16], [-leaf - 0.012, -leaf + 0.005], [head - 0.52, head], GRAPHITE, { cut: 0.005, skip: [2] });
      plate(F, 0, [mid - 0.125, mid + 0.125], [head - 0.485, head - 0.035], leaf + 0.014, GLASS, FLAT.gloss);
      plate(F, 0, [d0 + 0.16, d1 - 0.16], [base + 0.14, base + 0.42], leaf + 0.002, tint(PALE, 0.86), FLAT.louvre, [1, 6]);
      const grip = d1 - 0.075, zh = base + 1.0;
      box(F, [grip - 0.02, grip + 0.02], [-leaf - 0.008, -leaf], [zh - 0.12, zh + 0.10], STEEL, { ...metal, cut: 0.003, skip: [2] });
      tube(F, [[grip, -leaf, zh], [grip, -leaf - 0.05, zh], [grip - 0.02, -leaf - 0.055, zh], [grip - 0.125, -leaf - 0.052, zh]], 0.009, STEEL, ROUND.metal, { sides: 9 });
      for (const k of [0.12, 0.5, 0.86]) tube(F, [[d0 - 0.004, -leaf - 0.004, base + (z1 - base) * k], [d0 - 0.004, -leaf - 0.004, base + (z1 - base) * k + 0.1]], 0.010, STEEL, ROUND.metal, { sides: 8 });
      const sign = 0.17;
      plate(F, 0, [mid - sign / 2, mid + sign / 2], [base + 0.78, base + 0.78 + sign * 0.9], leaf + 0.003, WHITE, FLAT.label);
      box(F, [d0 - 0.02, d1 + 0.02], [-leaf - 0.03, -leaf + 0.01], [z1 + 0.05, z1 + 0.062], STEEL, metal);
    }
    // a step, a canopy on two ties and a lamp under it
    if (base > 0.12) {
      const ledge = moved(F, [0, -y, 0]);
      box(ledge, [d0 - 0.08, d1 + 0.08], [-0.62, -0.01], [-gap - 0.15, base - 0.06], SLAB, { ...concrete, cut: 0.015, foot: 0.85 });
      if (detail) box(ledge, [d0 - 0.08, d1 + 0.08], [-0.62, -0.585], [base - 0.066, base - 0.052], STEEL, metal);
    }
    const zc = Math.min(z1 + 0.16, eave - 0.03), reach = y + 0.72;
    box(F, [d0 - 0.18, d1 + 0.18], [-reach, -front], [zc, zc + 0.045], GRAPHITE, { cut: 0.008, skip: [2] });
    if (detail) {
      for (const u of [d0 - 0.10, d1 + 0.10]) if (eave - zc > 0.16) tube(F, [[u, -reach + 0.12, zc + 0.04], [u, -front - 0.004, Math.min(eave - 0.03, zc + 0.5)]], 0.007, STEEL, ROUND.metal, { sides: 7 });
      const mid = (d0 + d1) / 2;
      box(F, [mid - 0.17, mid + 0.17], [-front - 0.30, -front - 0.18], [zc - 0.028, zc], WHITE, { skip: [4] });
      plate(moved(F, [0, 0, zc - 0.029]), 4, [mid - 0.15, mid + 0.15], [-front - 0.285, -front - 0.195], 0, DAYLIGHT, FLAT.light);
    }
    // windows over the rest of the front, one for every three metres or so
    const from = -x + 0.45, to = d0 - 0.45, count = Math.floor((to - from + 1.4) / 2.7) || (to - from > 0.7 ? 1 : 0);
    const sill = base + Math.min(0.95, tall * 0.38), lintel = Math.min(sill + 1.15, eave - 0.3);
    for (let i = 0; i < count; i++) window(F, 0, from + (to - from) * (i + 0.5) / count, Math.min(1.35, (to - from) / count - 0.3), [sill, lintel], front);
    if (W > 4.5) window(F, 3, 0, 1.3, [sill, lintel], x - t);
    // the mark on the front, where there is room for it
    if (L >= 5.6) plate(F, 0, [d0 - 1.10, d0 - 0.70], [eave - 0.66, eave - 0.26], front + 0.004, WHITE, FLAT.mark);
    airUnits(F, item, base, eave, gap);
    if (detail) cableEntry(F, item, base, gap);
    if (detail) for (const u of [-x + 0.26, x - 0.26]) {
      // rain pipes down the back
      tube(F, [[u, y - 0.005, eave + 0.05], [u, y + 0.03, eave - 0.05], [u, y + 0.03, 0.28], [u, y + 0.10, 0.16]], 0.032, GRAPHITE, ROUND.paint, { sides: 12 });
      for (const k of [0.25, 0.75]) box(F, [u - 0.042, u + 0.042], [y - t, y + 0.066], [base + tall * k, base + tall * k + 0.025], STEEL, { ...metal, skip: [] });
    }
    // a slim aerial at a back corner
    const A = moved(F, [-x + 0.13, y - 0.05, 0]);
    tube(A, [[0, 0, eave - 0.3], [0, 0, H + 0.38]], 0.016, ZINC, ROUND.metal, { sides: detail ? 10 : 5 });
    tube(A, [[0, 0, H + 0.38], [0, 0, H + 0.46], [0, 0, H + 0.78]], [0.012, 0.008, 0.003], BLACK, ROUND.paint, { sides: 7 });
    if (detail) {
      box(moved(turned(A, 0.5), [0, 0, H + 0.14]), [0.015, 0.045], [-0.075, 0.075], [0, 0.17], WHITE, { cut: 0.008, skip: [] });
      for (const z of [eave - 0.24, eave - 0.06]) box(A, [-0.022, 0.022], [-0.03, 0.022], [z, z + 0.03], STEEL, { ...metal, skip: [] });
    }
  }
  /** A window on a side of a house: a graphite frame, two panes, a sill of steel. */
  function window(F, side, mid, w, [z0, z1], wall) {
    if (w < 0.4 || z1 - z0 < 0.3) return;
    const S = turned(F, [0, Math.PI / 2, Math.PI, -Math.PI / 2][side]), [u0, u1] = [mid - w / 2, mid + w / 2];
    box(S, [u0 - 0.055, u1 + 0.055], [-wall - 0.028, -wall], [z0 - 0.055, z1 + 0.055], GRAPHITE, { cut: detail ? 0.008 : 0, skip: [2, 5] });
    const panes = w > 0.8 ? 2 : 1;
    for (let i = 0; i < panes; i++) plate(S, 0, [u0 + (w * i) / panes + (i ? 0.018 : 0), u0 + (w * (i + 1)) / panes - (i + 1 < panes ? 0.018 : 0)], [z0, z1], wall + 0.029, GLASS, FLAT.gloss);
    if (detail) box(S, [u0 - 0.09, u1 + 0.09], [-wall - 0.075, -wall], [z0 - 0.08, z0 - 0.055], ZINC, { ...metal, skip: [2] });
  }
  /** The outdoor units of the air conditioning on the right end, on their brackets. */
  function airUnits(F, { length: L, width: W, height: H }, base, eave, gap) {
    const wall = L / 2 - 0.05, S = turned(F, Math.PI / 2), w = 0.80, h = 0.56, d = 0.27, n = L > 9 && W > 3 ? 2 : 1, z = Math.min(base + 0.62, eave - h - 0.45);
    for (let i = 0; i < n; i++) {
      const M = moved(S, [n > 1 ? (i ? 0.6 : -0.6) : -W * 0.08, -wall - 0.09, z]);
      box(M, [-w / 2, w / 2], [-d, 0], [0, h], WHITE, { cut: 0.02, skip: [] });
      plate(M, 0, [-w / 2 + 0.05, -w / 2 + 0.05 + h * 0.86], [h * 0.07, h * 0.93], d + 0.004, WHITE, FLAT.fan);
      if (!detail) continue;
      plate(M, 0, [w / 2 - 0.21, w / 2 - 0.05], [h * 0.16, h * 0.84], d + 0.003, PALE, FLAT.louvre, [1, 9]);
      for (const u of [-w / 2 + 0.12, w / 2 - 0.12]) {
        box(M, [u - 0.018, u + 0.018], [-d - 0.02, 0.09], [-0.035, 0], ZINC, { ...metal, skip: [] });
        box(M, [u - 0.018, u + 0.018], [0.06, 0.09], [-0.34, 0], ZINC, { ...metal, skip: [2] });
        tube(M, [[u, 0.07, -0.31], [u, -d + 0.04, -0.03]], 0.009, ZINC, ROUND.metal, { sides: 6 });
      }
      // the two insulated pipes, up and into the wall under a small hood
      for (const k of [0, 1]) tube(M, [[w / 2 - 0.01, -0.10 - k * 0.05, 0.12], [w / 2 + 0.05, -0.09 - k * 0.04, 0.13], [w / 2 + 0.075 + k * 0.03, -0.02, 0.24], [w / 2 + 0.075 + k * 0.03, 0.02, h + 0.10], [w / 2 + 0.075 + k * 0.03, 0.09, h + 0.14]], 0.013, k ? BLACK : WHITE, ROUND.paint, { sides: 8 });
      box(M, [w / 2 + 0.035, w / 2 + 0.15], [-0.005, 0.09], [h + 0.09, h + 0.20], WHITE, { cut: 0.015, skip: [2] });
    }
  }
  /** Where the cables come in: conduits out of the ground into a plate on the left end. */
  function cableEntry(F, { length: L, width: W }, base, gap) {
    const wall = L / 2 - 0.05, S = moved(turned(F, -Math.PI / 2), [W > 2.2 ? W * 0.26 : 0, -wall, 0]), n = W > 2.2 ? 5 : 3, z = base + 0.24;
    box(S, [-0.075 * n / 2 - 0.05, 0.075 * n / 2 + 0.05], [-0.115, 0], [z, z + 0.30], PALE, { cut: 0.012, skip: [2] });
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * 0.075;
      tube(S, [[u, -0.065, z + 0.01], ...curve([[u, -0.065, base], [u, -0.08, base - 0.08], [u, -0.14, base - 0.16], [u, -0.15, base - 0.26]]), [u, -0.15, -gap - 0.15]], 0.025, BLACK, ROUND.paint, { sides: 10 });
      collar(moved(S, [u, -0.065, 0]), z - 0.045, 0.045, 0.033, DARK, ROUND.paint);
    }
    plate(S, 0, [-0.06, 0.06], [z + 0.10, z + 0.21], 0.117, WHITE, FLAT.label);
  }

  /**
   * The main gate, closed: two posts, and between them one leaf that slides away behind the fence, or two
   * that open inwards. It follows the slope along the boundary; its bars stay upright.
   */
  function gate(item) {
    const { length: L, height: H, option } = item, G = placeOf(item), end = L / 2 + GATE_POST, road = overlay + 0.03;
    const ground = (u, v = 0) => terrain.height(at(G, [u, v, 0]).slice(0, 2));
    const [low, high] = [ground(-end), ground(end)], slope = (high - low) / (2 * end);
    let lift = 0;                        // over every bump of the ground under the leaf
    for (let i = 0; i <= 24; i++) for (const v of [-0.05, 0.2]) { const u = -end + 2 * end * i / 24; lift = Math.max(lift, ground(u, v) - (low + high) / 2 - slope * u); }
    const F = { ...G, o: [G.o[0], G.o[1], (low + high) / 2 + lift + road], x: [G.x[0], G.x[1], slope] };
    const P = GATE_POST * 0.35, double = option === GATE.double;
    // the posts, with their caps and feet
    for (const side of [-1, 1]) {
      const u = side * (L + GATE_POST) / 2, S = { ...G, o: at(F, [u, 0, 0]) }, deep = Math.max(0, S.o[2] - ground(u)) + 0.25;
      box(S, [-P, P], [-P, P], [-deep, H + 0.11], GRAPHITE, { cut: 0.008 });
      box(S, [-P - 0.012, P + 0.012], [-P - 0.012, P + 0.012], [H + 0.105, H + 0.125], GRAPHITE, { skip: [] });
      const tip = at(S, [0, 0, H + 0.15]), rim = rect(2 * P + 0.024, 2 * P + 0.024).map(([p, q]) => at(S, [p, q, H + 0.125]));
      rim.forEach((p, i) => quad([p, rim[(i + 1) % 4], tip, tip], tint(GRAPHITE, 1.1), FLAT.paint));
      box(S, [-P - 0.10, P + 0.10], [-P - 0.10, P + 0.10], [-deep, 0.03 - road], SLAB, { ...concrete, cut: 0.015 });
    }
    // a strip of concrete under the leaf, over the road
    const sill = [[-L / 2, double ? -0.09 : 0.02], [L / 2, double ? -0.09 : 0.02], [L / 2, double ? 0.09 : 0.30], [-L / 2, double ? 0.09 : 0.30]];
    const top = sill.map(([u, v]) => at(F, [u, v, 0.012])), under = sill.map(([u, v]) => at(F, [u, v, -0.35 - lift]));
    quad(top, SLAB, FLAT.concrete);
    for (const [i, j] of [[0, 1], [2, 3]]) quad([under[i], under[j], top[j], top[i]], SLAB, FLAT.concrete);
    if (double) wings(F, G, L, H);
    else sliding(F, G, item, H, ground, road);
    // on the post outside: a small board with a bell and a card reader
    const S = { ...G, o: at(F, [(L + GATE_POST) / 2, 0, 0]) };
    if (detail && H > 1.45) {
      box(S, [-0.045, 0.045], [-P - 0.028, -P], [1.12, 1.33], DARK, { cut: 0.008, skip: [2] });
      plate(S, 0, [-0.028, 0.028], [1.24, 1.30], P + 0.030, GLASS, FLAT.gloss);
      plate(S, 0, [-0.012, 0.012], [1.165, 1.189], P + 0.030, [0.75, 0.95, 0.30], FLAT.light);
    }
  }
  /** A leaf from u0 to u1 at the depth v: a frame of square tube, a rail at half height and upright bars. */
  function leaf(F, [u0, u1], v, [z0, z1], { frame = 0.03, stiles = [], braces = [] }) {
    const plain = { cut: detail ? 0.004 : 0, skip: [] }, thick = [v - 0.025, v + 0.025], mid = (z0 + z1) / 2;
    const bar = (z, h, t = thick) => box(F, [u0, u1], t, [z, z + h], GRAPHITE, plain);
    bar(z0, 0.09);
    bar(z1 - 0.06, 0.06);
    bar(mid - 0.02, 0.04, [v - 0.018, v + 0.018]);
    for (const u of [u0 + frame, u1 - frame, ...stiles]) box(F, [u - frame, u + frame], thick, [z0 + 0.09, z1 - 0.06], GRAPHITE, { ...plain, skip: [4, 5] });
    const count = Math.max(2, Math.round((u1 - u0 - 2 * frame) / 0.115)), pitch = (u1 - u0 - 2 * frame) / count;
    for (let i = 1; i < count; i++) {
      const u = u0 + frame + i * pitch;
      if (stiles.some((s) => Math.abs(s - u) < frame + 0.012)) continue;
      box(F, [u - 0.0125, u + 0.0125], [v - 0.0125, v + 0.0125], [z0 + 0.09, z1 - 0.06], GRAPHITE, { skip: [4, 5] });
    }
    for (const [a, b] of braces) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l * 0.018, (b[0] - a[0]) / l * 0.018];
      const ring = (y) => [[a[0] - n[0], y, a[1] - n[1]], [b[0] - n[0], y, b[1] - n[1]], [b[0] + n[0], y, b[1] + n[1]], [a[0] + n[0], y, a[1] + n[1]]].map((p) => at(F, p));
      const [near, far] = [ring(v + 0.014), ring(v + 0.026)];
      quad(near, GRAPHITE, FLAT.paint); quad(far, GRAPHITE, FLAT.paint);
      for (let i = 0; i < 4; i += 2) quad([near[i], near[i + 1], far[i + 1], far[i]], GRAPHITE, FLAT.paint);
    }
  }
  function sliding(F, G, { length: L }, H, ground, road) {
    const V = 0.16, u0 = -L / 2 - 0.02, u1 = L / 2 + 0.14, z0 = 0.085, low = z0 + 0.12, high = H - 0.10;
    const fields = Math.max(1, Math.round((u1 - u0) / 2.2)), w = (u1 - u0) / fields, stiles = Array.from({ length: fields - 1 }, (_, i) => u0 + (i + 1) * w);
    // the brace rises to the post it closes on, over the first and the last field
    const braces = fields > 1 ? [[[u0 + 0.06, low], [u0 + w - 0.03, high]], [[u1 - 0.06, low], [u1 - w + 0.03, high]]] : [[[u0 + 0.06, low], [u1 - 0.06, high]]];
    leaf(F, [u0, u1], V, [z0, H], { stiles, braces });
    // how far the rail can run beside the fence before it leaves the plot
    const sites = design.sites || [], fits = (t) => !sites.length || inside(at(G, [L / 2 + t, V + 0.12, 0]), sites);
    let run = 0;
    while (run < L && fits(run + 0.25)) run = Math.min(L, run + 0.25);
    const rail = (a, b, height) => {
      const p = [a, b].flatMap((u) => [V - 0.014, V, V + 0.014].map((v, i) => { const q = at(F, [u, v, 0]); return [q[0], q[1], height(u) + (i === 1 ? 0.034 : 0.012)]; }));
      quad([p[0], p[3], p[4], p[1]], ZINC, FLAT.metal);
      quad([p[1], p[4], p[5], p[2]], ZINC, FLAT.metal);
    };
    const line = (u) => at(F, [u, 0, 0])[2];
    rail(-L / 2, L / 2, line);
    // past the opening the rail lies on its strip of concrete along the ground
    const n = Math.ceil(run / 0.8), over = (u) => (u <= L / 2 ? line(u) : Math.max(ground(u, 0.02), ground(u, 0.30)) + road);
    for (let i = 0; i < n; i++) {
      const [a, b] = [L / 2 + run * i / n, L / 2 + run * (i + 1) / n], p = (u, v, z) => { const q = at(F, [u, v, 0]); return [q[0], q[1], over(u) + z]; };
      quad([p(a, 0.02, 0.012), p(b, 0.02, 0.012), p(b, 0.30, 0.012), p(a, 0.30, 0.012)], SLAB, FLAT.concrete);
      for (const v of [0.02, 0.30]) quad([p(a, v, -0.4), p(b, v, -0.4), p(b, v, 0.012), p(a, v, 0.012)], SLAB, FLAT.concrete);
      rail(a, b, over);
    }
    // wheels under the leaf, on the rail
    for (const u of [u0 + 0.45, u1 - 0.45]) {
      const S = moved(F, [u, V, 0.075]);
      turnedBody({ o: S.o, x: G.x, y: S.z, z: G.y }, [[0, -0.02], [0.045, -0.02], [0.045, 0.02], [0, 0.02]], STEEL, ROUND.metal, { sides: detail ? 18 : 8 });
      if (detail) box(S, [-0.07, 0.07], [0.022, 0.028], [-0.01, 0.055], GRAPHITE, { skip: [] });
    }
    // the guide: two posts with rollers over the top rail, on the inside; the catch on the post it closes on
    const post = GATE_POST * 0.35, K = moved(F, [L / 2 + 0.32, 0, 0]), M = { ...K, x: G.x };
    box(M, [-0.035, 0.035], [V + 0.075, V + 0.145], [-0.4, H + 0.09], GRAPHITE, { cut: 0.006 });
    box(M, [-0.09, 0.09], [V - 0.06, V + 0.145], [H + 0.045, H + 0.055], ZINC, { ...metal, skip: [] });
    if (detail) for (const v of [V - 0.045, V + 0.045]) turnedBody(moved(M, [0, v, H - 0.045]), [[0, 0], [0.018, 0], [0.018, 0.075], [0, 0.075]], BLACK, ROUND.paint, { sides: 12 });
    const C = { ...G, o: at(F, [-(L + GATE_POST) / 2, 0, 0]) };
    for (const z of [0.42, 0.78]) box(C, [post - 0.02, post + 0.055], [V - 0.045, V + 0.045], [H * z, H * z + 0.09], ZINC, { ...metal, skip: [] });
    box(C, [-0.03, 0.03], [post - 0.01, V + 0.04], [H * 0.42 + 0.02, H * 0.42 + 0.07], ZINC, { ...metal, skip: [] });
    // the motor on its base beside the rail
    if (run < 1) return;
    const u = L / 2 + 0.72, z = over(u), D = { ...G, o: [...at(F, [u, 0, 0]).slice(0, 2), z] };
    box(D, [-0.21, 0.21], [V + 0.09, V + 0.37], [-0.4, 0.05], SLAB, { ...concrete, cut: 0.012 });
    box(D, [-0.15, 0.15], [V + 0.11, V + 0.32], [0.05, 0.36], WHITE, { cut: 0.035 });
    if (detail) {
      box(D, [-0.155, 0.155], [V + 0.105, V + 0.325], [0.05, 0.12], DARK, { cut: 0.01 });
      turnedBody({ ...moved(D, [0, V + 0.105, 0.17]), x: G.x, y: G.z, z: G.y }, [[0, -0.04], [0.036, -0.04], [0.036, 0], [0, 0]], STEEL, ROUND.metal, { sides: 14 });
      box(F, [u0 + 0.1, u1 - 0.02], [V + 0.026, V + 0.042], [z0 + 0.03, z0 + 0.055], ZINC, { ...metal, skip: [] });      // the rack it drives
      const B = { ...G, o: at(F, [(L + GATE_POST) / 2, 0, H + 0.14]) };
      turnedBody(B, [[0.036, 0], [0.036, 0.02], [0.030, 0.022], [0.030, 0.06], [0.020, 0.082], [0, 0.088]], [0.93, 0.82, 0.30], ROUND.paint, { sides: 14 });
    }
  }
  function wings(F, G, L, H) {
    const z0 = 0.075, low = z0 + 0.12, high = H - 0.10, half = L / 2;
    for (const side of [-1, 1]) {
      const range = side < 0 ? [-half + 0.045, -0.008] : [0.008, half - 0.045], hinge = side * (half - 0.045), lock = side * 0.008;
      leaf(F, range, 0, [z0, H], { braces: [[[hinge - side * 0.06, low], [lock + side * 0.06, high]]], stiles: half > 4.5 ? [side * half / 2] : [] });
      for (const k of [0.13, 0.80]) {
        const S = moved({ ...G, o: at(F, [side * (half - 0.018), 0, 0]) }, [0, 0, H * k]);
        tube(S, [[0, 0, -0.05], [0, 0, 0.09]], 0.019, STEEL, ROUND.metal, { sides: detail ? 12 : 6 });
        box(S, side < 0 ? [-0.04, 0.03] : [-0.03, 0.04], [-0.006, 0.006], [0, 0.04], STEEL, { ...metal, skip: [] });
      }
      // the bolt that goes down into the ground
      if (detail) {
        const u = side * 0.075;
        tube(F, [[u, 0.045, 0.02], [u, 0.045, Math.min(0.75, H * 0.45)], [u, 0.095, Math.min(0.75, H * 0.45)]], 0.009, STEEL, ROUND.metal, { sides: 8 });
        for (const z of [0.12, 0.42]) box(F, [u - 0.018, u + 0.018], [0.02, 0.058], [z, z + 0.04], STEEL, { ...metal, skip: [] });
      }
    }
    if (!detail) return;
    // the lock in the middle, with a handle on both sides
    const z = clamp(H * 0.5, 0.75, 1.05), K = { ...G, o: at(F, [0, 0, z]) };
    box(K, [0.012, 0.085], [-0.032, 0.032], [-0.13, 0.13], DARK, { cut: 0.006, skip: [] });
    for (const k of [-1, 1]) tube(K, [[0.045, k * 0.03, 0.04], [0.045, k * 0.075, 0.04], [0.06, k * 0.08, 0.04], [0.165, k * 0.078, 0.04]], 0.009, STEEL, ROUND.metal, { sides: 9 });
    box(F, [-0.05, 0.05], [-0.075, -0.027], [0.012, 0.05], STEEL, { ...metal, skip: [] });
  }

  /** Two extinguishers on a board under a small roof, a box of sand with its shovel, and the sign over them. */
  function fire(item) {
    const { length: L, width: W, height: H } = item, outline = rect(L, W), { F, gap } = stand(item, outline), x = L / 2 - 0.05, v = 0.1, sides = detail ? 24 : 8;
    box(F, [-L / 2, L / 2], [-W / 2, W / 2], [-gap - 0.1, 0.05], SLAB, { ...concrete, cut: 0.015, foot: 0.85 });
    if (gap > 0.3) bank(F, outline, 0.1);
    for (const u of [-x, x]) box(F, [u - 0.035, u + 0.035], [v - 0.035, v + 0.035], [0.05, H - 0.09], RED, { cut: 0.006 });
    // the board, and the roof: two sheets that fall to the front and the back
    box(F, [-x + 0.035, x - 0.035], [v - 0.012, v + 0.012], [0.55, 1.6], WHITE, { cut: 0.004, skip: [] });
    for (const z of [0.53, 1.60]) box(F, [-x + 0.035, x - 0.035], [v - 0.02, v + 0.02], [z, z + 0.035], RED, { cut: 0.004, skip: [] });
    const eave = H - 0.17, ridge = H, t = 0.025;
    for (const k of [-1, 1]) {
      const p = (u, side, dz) => at(F, [u * L / 2, side ? k * W / 2 : 0, (side ? eave : ridge - t) + dz]);
      quad([p(-1, 1, t), p(1, 1, t), p(1, 0, t), p(-1, 0, t)], RED, FLAT.paint);
      quad([p(-1, 1, 0), p(1, 1, 0), p(1, 0, 0), p(-1, 0, 0)], tint(RED, 0.8), FLAT.paint);
      quad([p(-1, 1, 0), p(1, 1, 0), p(1, 1, t), p(-1, 1, t)], RED, FLAT.paint);
      for (const u of [-1, 1]) quad([p(u, 1, 0), p(u, 0, 0), p(u, 0, t), p(u, 1, t)], RED, FLAT.paint);
    }
    // the cross pieces under the roof
    for (const u of [-x, x]) for (const k of [-1, 1]) tube(F, [[u, v, H - 0.36], [u, k * (W / 2 - 0.07), eave + 0.035]], 0.013, RED, ROUND.paint, { sides: 8 });
    tube(F, [[-x, v, H - 0.11], [x, v, H - 0.11]], 0.018, RED, ROUND.paint, { sides: 8 });
    // the extinguishers
    for (const u of [-0.45, -0.15]) extinguisher(moved(F, [u, 0.005, 0.68]), sides);
    plate(F, 0, [-0.41, -0.19], [1.345, 1.565], -v + 0.015, RED, FLAT.flame);
    // the sand, in a box with a lid that lets the rain off
    const S = moved(F, [0.45, 0, 0.05]), w = 0.275, d = 0.225;
    box(S, [-w + 0.012, w - 0.012], [-d + 0.012, d - 0.012], [0, 0.40], RED, { cut: 0.012, foot: 0.85 });
    const lid = [[-w, -d, 0.40], [w, -d, 0.40], [w, d, 0.47], [-w, d, 0.47]].map((p) => at(S, p)), lower = [[-w, -d, 0.37], [w, -d, 0.37], [w, d, 0.385], [-w, d, 0.385]].map((p) => at(S, p));
    quad(lid, RED, FLAT.paint);
    for (let i = 0; i < 4; i++) quad([lower[i], lower[(i + 1) % 4], lid[(i + 1) % 4], lid[i]], mix(RED, [1, 1, 1], 0.05), FLAT.paint);
    if (!detail) return;
    tube(S, [[-0.07, -d + 0.008, 0.31], [-0.07, -d - 0.025, 0.31], [0.07, -d - 0.025, 0.31], [0.07, -d + 0.008, 0.31]], 0.008, STEEL, ROUND.metal, { sides: 8 });
    for (const u of [-0.16, 0.16]) box(S, [u - 0.02, u + 0.02], [d - 0.01, d + 0.006], [0.35, 0.46], STEEL, metal);
    shovel(moved(F, [0.45, v - 0.07, 0]));
  }
  /** An extinguisher of 6 kg, 0.6 m tall, seen from its label side. */
  function extinguisher(F, sides) {
    const R = 0.08;
    turnedBody(F, [[0.066, 0], [R, 0.012], [R, 0.41], [0.077, 0.435], [0.066, 0.462], [0.044, 0.484], [0.024, 0.494], [0.022, 0.51]], RED, ROUND.paint, { sides });
    turnedBody(F, [[R - 0.004, -0.004], [R + 0.004, 0], [R + 0.004, 0.035], [R - 0.004, 0.038]], BLACK, ROUND.paint, { sides });
    // the label: a white band on the front
    const label = [FRONT - 0.95, FRONT + 0.95];
    turnedBody(F, [[R + 0.0012, 0.15], [R + 0.0012, 0.315]], WHITE, ROUND.paint, { sides: detail ? 10 : 3, arc: label });
    if (!detail) { tube(F, [[0, 0, 0.5], [0, 0, 0.57]], 0.02, BLACK, ROUND.paint, { sides: 6 }); return; }
    for (const [z, h, k] of [[0.285, 0.012, 0.8], [0.262, 0.007, 0.65], [0.246, 0.007, 0.7], [0.230, 0.007, 0.5]]) turnedBody(F, [[R + 0.002, z], [R + 0.002, z + h]], GRAPHITE, ROUND.paint, { sides: 6, arc: [FRONT - k * 0.9, FRONT + k * 0.9] });
    // the valve, its gauge, the two levers and the pin
    turnedBody(F, [[0.020, 0.505], [0.020, 0.55], [0.014, 0.556], [0, 0.558]], BRASS, ROUND.metal, { sides: 12 });
    const gauge = { ...moved(F, [0, -0.02, 0.528]), x: F.x, y: F.z, z: F.y.map((value) => -value) };
    turnedBody(gauge, [[0.015, 0], [0.015, 0.010], [0.012, 0.012], [0, 0.012]], WHITE, ROUND.paint, { sides: 12 });
    for (const [z, rise] of [[0.553, 0.022], [0.529, -0.004]]) {
      const p = (u, y, dz) => at(F, [u, y, z + dz]), ring = [p(-0.025, -0.013, 0), p(0.085, -0.013, rise), p(0.085, 0.013, rise), p(-0.025, 0.013, 0)];
      quad(ring, BLACK, FLAT.paint);
      quad(ring.map((q) => [q[0], q[1], q[2] + 0.012]), BLACK, FLAT.paint);
      for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4]; quad([a, b, [b[0], b[1], b[2] + 0.012], [a[0], a[1], a[2] + 0.012]], BLACK, FLAT.paint); }
    }
    // the hose, down the left side to its horn
    tube(F, curve([[-0.018, 0, 0.53], [-0.06, -0.005, 0.535], [-0.092, -0.012, 0.49], [-0.100, -0.020, 0.42], [-0.098, -0.028, 0.30], [-0.097, -0.03, 0.17]], 3), 0.0095, BLACK, ROUND.paint, { sides: 9 });
    tube(F, [[-0.097, -0.03, 0.18], [-0.097, -0.03, 0.14], [-0.097, -0.03, 0.07]], [0.011, 0.013, 0.021], BLACK, ROUND.paint, { sides: 10 });
    collar(F, 0.20, 0.02, R + 0.003, BLACK, ROUND.paint);
    // the hook that carries it
    box(F, [-0.022, 0.022], [0.012, 0.085], [0.505, 0.522], STEEL, { ...metal, skip: [] });
  }
  /** A shovel that hangs on the board, its blade down. */
  function shovel(F) {
    tube(F, [[0, 0, 0.90], [0, 0, 1.44]], 0.0145, WOOD, ROUND.paint, { sides: 10 });
    tube(F, [[0, 0, 1.43], [-0.045, 0, 1.475], [-0.05, 0, 1.53], [0.05, 0, 1.53], [0.045, 0, 1.475], [0, 0, 1.43]], 0.010, BLACK, ROUND.paint, { sides: 8 });
    tube(F, [[0, 0, 0.80], [0, 0, 0.92]], [0.019, 0.017], STEEL, ROUND.metal, { sides: 10 });
    // the blade: slightly hollow, pointed
    const rows = [[0.86, 0.075, 0.004], [0.84, 0.100, 0.012], [0.70, 0.100, 0.014], [0.64, 0.078, 0.010], [0.595, 0.034, 0.004], [0.58, 0.004, 0]];
    for (let i = 1; i < rows.length; i++) {
      const [[z0, w0, b0], [z1, w1, b1]] = [rows[i - 1], rows[i]], cols = [-1, -0.5, 0, 0.5, 1];
      for (let k = 1; k < cols.length; k++) {
        const [a, b] = [cols[k - 1], cols[k]], p = (c, w, bow, z) => at(F, [c * w, -bow * (1 - c * c) * -1 - 0.004, z]);
        quad([p(a, w1, b1, z1), p(b, w1, b1, z1), p(b, w0, b0, z0), p(a, w0, b0, z0)], tint(STEEL, 0.8), FLAT.metal);
      }
    }
    for (const u of [-0.03, 0.03]) tube(F, [[u, 0.06, 1.40], [u, -0.02, 1.40]], 0.005, STEEL, ROUND.metal, { sides: 6 });
  }

  /**
   * A round tank of corrugated, bolted sheets on a ring of concrete: a low cone roof with its seams and a
   * hatch, a ladder (with a cage where it is high), the outlet with its valve, and a scale for the level.
   */
  function tank(item) {
    const { length: D, height: H } = item, R = D / 2, small = Math.min(1, R / 1.4);
    const sides0 = clamp(Math.round(28 * Math.sqrt(R) + 16), 28, 104), panels = Math.max(3, Math.round(2 * Math.PI * R / 2.5)), per = Math.max(2, Math.ceil((detail ? sides0 : 24) / panels)), sides = panels * per;
    const outline = circle(R, Math.min(sides, 64)), { F, gap } = stand(item, outline), ring = 0.10 + 0.14 * small, plinth = 0.06 + 0.06 * small;
    // the ring, and gravel around it
    apron(F, outline, [ring, ring + 0.3 + 0.35 * small], overlay, GRAVEL, FLAT.gravel, 0.7);
    if (gap > 0.3) bank(F, out(outline, ring), 0.2);
    turnedBody(F, [[R + ring, -gap - 0.2], [R + ring, plinth - 0.02], [R + ring - 0.02, plinth], [R - 0.05, plinth]], SLAB, ROUND.concrete, { sides });
    const rise = clamp(R * 0.17, 0.07, Math.min(1.4, H * 0.22)), wall = R - 0.02, eave = H - rise - 0.05 * small, high = eave - plinth;
    const angle = (i) => 2 * Math.PI * i / sides, around = (a, r, z) => at(F, [Math.cos(a) * r, Math.sin(a) * r, z]);
    const normal = (a, up = 0) => { const l = Math.hypot(1, up); return [0, 1, 2].map((k) => (F.x[k] * Math.cos(a) + F.y[k] * Math.sin(a) + F.z[k] * up) / l); };
    // the sheets of the wall, course by course, each with its own place in the pattern
    const courses = Math.max(1, Math.round(high / (0.5 + 0.6 * small))), shade = (i, j) => 0.35 + 0.3 * ((i * 7 + j * 13) % 10) / 10;
    for (let j = 0; j < courses; j++) for (let i = 0; i < sides; i++) {
      const [a, b] = [angle(i), angle(i + 1)], z = [j, j + 1].map((k) => plinth + high * k / courses), n = [normal(a), normal(b)], s = shade(Math.floor(i / per) + (j % 2 ? 3 : 0), j);
      const u = [(i % per) / per, (i % per + 1) / per];
      soft([around(a, wall, z[0]), around(b, wall, z[0]), around(b, wall, z[1]), around(a, wall, z[1])], [n[0], n[1], n[1], n[0]],
        [[u[0], 0, s], [u[1], 0, s], [u[1], 1, s], [u[0], 1, s]], ROUND.tank);
    }
    // the angle ring at the foot and the eave, which stands out a little
    turnedBody(F, [[wall + 0.022, plinth], [wall + 0.022, plinth + 0.05], [wall - 0.005, plinth + 0.055]], ZINC, ROUND.metal, { sides });
    turnedBody(F, [[wall - 0.005, eave - 0.075], [R, eave - 0.07], [R, eave + 0.004], [R - 0.012, eave + 0.012]], ZINC, ROUND.metal, { sides });
    // stiffeners on the joints of the sheets
    if (R > 1.6) for (let i = 0; i < panels; i++) {
      const S = turned(F, angle(i * per));
      box(S, [wall - 0.01, wall + 0.045], [-0.03, 0.03], [plinth + 0.05, eave - 0.07], ZINC, { ...metal, cut: detail ? 0.012 : 0 });
    }
    // the roof: a low cone, sheet by sheet, with a standing seam between them
    const up = R / rise, cap = Math.max(0.09, Math.min(0.3, R * 0.12)), roofAt = (r) => eave + rise * (1 - r / R), roofs = panels * Math.max(1, Math.round(Math.max(10, panels * 1.6) / panels)), each = sides / roofs;
    for (let i = 0; i < sides; i++) {
      const [a, b] = [angle(i), angle(i + 1)], tone = tint(ZINC, 0.93 + 0.10 * ((Math.floor(i / each) * 5) % 7) / 7);
      soft([around(a, R, roofAt(R)), around(b, R, roofAt(R)), around(b, cap * 0.5, roofAt(cap * 0.5)), around(a, cap * 0.5, roofAt(cap * 0.5))], [normal(a, up), normal(b, up), normal(b, up), normal(a, up)], tone, ROUND.metal);
    }
    for (let i = 0; i < roofs; i++) {
      const a = 2 * Math.PI * i / roofs, S = { ...turned(F, a), o: around(a, cap, roofAt(cap)) }, l = R - cap, slant = { ...S, x: [0, 1, 2].map((k) => S.x[k] - S.z[k] * rise / R) };
      box(slant, [0, l], [-0.011, 0.011], [0, 0.028 * (0.5 + small / 2)], ZINC, metal);
    }
    // the vent at the top
    const crown = roofAt(cap * 0.5), room = H - crown;
    turnedBody(F, [[cap, roofAt(cap) - 0.005], [cap, crown + room * 0.35], [cap * 0.72, crown + room * 0.42]], ZINC, ROUND.metal, { sides: 24 });
    turnedBody(F, [[cap * 1.12, crown + room * 0.55], [cap * 1.12, crown + room * 0.68], [cap * 0.5, crown + room * 0.93], [0, H]], ZINC, ROUND.metal, { sides: 24 });
    turnedBody(F, [[cap * 0.72, crown + room * 0.3], [cap * 0.72, crown + room * 0.7]], tint(STEEL, 0.5), ROUND.metal, { sides: 24 });
    // the hatch, where the plan has it, on the slope of the roof
    const h = Math.min(0.25, R * 0.24), M = tipped(moved(F, [D * 0.28, 0, roofAt(D * 0.28)]), Math.atan2(rise, R));
    turnedBody(M, [[h, -0.03], [h, 0.05 * small + 0.02], [h + 0.02, 0.05 * small + 0.022], [h + 0.02, 0.05 * small + 0.045], [0, 0.05 * small + 0.06]], ZINC, ROUND.metal, { sides: detail ? 28 : 10 });
    if (detail) tube(M, [[h * 0.45, -0.05, 0.05 * small + 0.05], [h * 0.45, -0.05, 0.05 * small + 0.09], [h * 0.45, 0.05, 0.05 * small + 0.09], [h * 0.45, 0.05, 0.05 * small + 0.05]], 0.008, STEEL, ROUND.metal, { sides: 7 });
    const aside = (metres) => clamp(metres / R, metres * 0.62, 1.15);
    outlet(turned(F, FRONT - aside(0.35)), wall, plinth, gap, small);
    if (H >= 1.5) ladder(turned(F, FRONT + aside(0.75)), item, wall, [0.28, eave], roofAt);
    if (detail && high > 0.8) {
      // the scale: a white board with marks, and the pointer on its rope
      const S = turned(F, FRONT - aside(1.15)), top = eave - 0.12, foot_ = plinth + 0.2, X = moved(S, [wall + 0.05, 0, 0]);
      box(X, [0, 0.008], [-0.06, 0.06], [foot_, top], WHITE, { skip: [] });
      const marks = Math.round((top - foot_) / 0.1);
      for (let i = 1; i < marks; i++) plate(X, 1, [0.045 - (i % 5 ? 0.025 : 0.055), 0.045], [foot_ + i * 0.1 - 0.006, foot_ + i * 0.1 + 0.006], 0.0095, BLACK, FLAT.paint);
      const level = foot_ + (top - foot_) * 0.72;
      tube(X, [[0.02, -0.035, level], [0.02, -0.035, top + 0.06]], 0.003, STEEL, ROUND.metal, { sides: 5 });
      box(X, [0.010, 0.026], [-0.052, 0.005], [level - 0.03, level + 0.03], RED, { cut: 0.004, skip: [] });
    }
  }
  /** The outlet of a tank along x: a flange on the wall, a gate valve with a red wheel, a bend to the ground. */
  function outlet(F, wall, plinth, gap, small) {
    const r = 0.028 + 0.027 * small, z = plinth + 0.13 + 0.12 * small, P = moved(F, [wall, 0, z]), axis = forward(P), sides = detail ? 18 : 8, k = 0.6 + 0.4 * small;
    const flange = (x) => turnedBody(axis, [[r, x - 0.012], [r * 1.75, x - 0.012], [r * 1.75, x + 0.012], [r, x + 0.012]], STEEL, ROUND.metal, { sides });
    tube(P, [[-0.02, 0, 0], [0.40 * k, 0, 0], [0.47 * k, 0, -0.02 * k], [0.52 * k, 0, -0.09 * k], [0.53 * k, 0, -z - gap - 0.15]], r, ZINC, ROUND.metal, { sides });
    for (const x of [0.02, 0.15 * k, 0.33 * k]) flange(x);
    if (!detail) return;
    turnedBody(moved(P, [0.24 * k, 0, 0]), [[r * 1.35, -r * 1.3], [r * 1.5, 0], [r * 1.25, r * 1.6], [r * 0.6, r * 2.2], [r * 0.5, r * 2.6], [r * 0.25, r * 2.7], [r * 0.25, r * 4]], GRAPHITE, ROUND.paint, { sides });
    const W = moved(P, [0.24 * k, 0, r * 3.8]), R = r * 1.9, wheel = Array.from({ length: 21 }, (_, i) => [R * Math.cos(i * Math.PI / 10), R * Math.sin(i * Math.PI / 10), 0]);
    tube(W, wheel, r * 0.22, RED, ROUND.paint, { sides: 8, caps: false });
    for (let i = 0; i < 2; i++) { const a = i * Math.PI / 2 + 0.4; tube(W, [[-R * Math.cos(a), -R * Math.sin(a), 0], [R * Math.cos(a), R * Math.sin(a), 0]], r * 0.17, RED, ROUND.paint, { sides: 6 }); }
  }
  /** The ladder along the wall of a tank, x away from it; where it is high, in a cage. */
  function ladder(F, { height: H }, wall, [z0, eave], roofAt) {
    const reach = wall + 0.17, w = Math.min(0.2, wall * 0.36), top = Math.min(H, eave + 0.75), S = moved(F, [reach, 0, 0]), step = 0.28;
    for (const v of [-w, w]) {
      const over = top - 0.06, inner = wall - 0.35, lands = inner > 0.15 ? [[inner - reach, v, Math.min(over, roofAt(inner) + 0.02)]] : [];
      tube(S, [[0, v, z0], [0, v, over - 0.05], [-0.03, v, over], [-0.10, v, top - 0.02], ...lands], 0.018, ZINC, ROUND.metal, { sides: detail ? 10 : 5 });
      for (let z = z0 + 0.3; z < eave; z += 1.4) tube(S, [[-0.17, v, z], [0, v, z]], 0.012, ZINC, ROUND.metal, { sides: 6 });
    }
    for (let z = z0 + 0.12; z < eave + 0.02; z += step) tube(S, [[0, -w, z], [0, w, z]], 0.012, ZINC, ROUND.metal, { sides: detail ? 8 : 4, caps: false });
    if (H <= 2.5) return;
    const from = Math.min(2.2, eave - 0.5), high = top - 0.04, hoops = Math.max(2, Math.round((high - from) / 0.8) + 1), R = 0.36;
    // a hoop leaves one stile, goes around the climber and comes back to the other
    const bends = detail ? 14 : 7, hoop = Array.from({ length: bends + 1 }, (_, i) => { const a = -2.1 + 4.2 * i / bends; return [0.33 + R * Math.cos(a), R * Math.sin(a) * 0.96]; });
    const way = [[0, -w], ...hoop, [0, w]], strap = (z, h) => {
      for (let i = 1; i < way.length; i++) {
        const [[a, b], [c, d]] = [way[i - 1], way[i]];
        quad([[a, b, z], [c, d, z], [c, d, z + h], [a, b, z + h]].map((p) => at(S, p)), ZINC, FLAT.metal);
      }
    };
    for (let i = 0; i < hoops; i++) strap(from + (high - 0.05 - from) * i / (hoops - 1), 0.045);
    for (const a of [-1.75, -0.88, 0, 0.88, 1.75]) {
      const [u, v] = [0.33 + (R - 0.004) * Math.cos(a), (R - 0.004) * Math.sin(a) * 0.96], t = [-Math.sin(a) * 0.02, Math.cos(a) * 0.02];
      quad([[u - t[0], v - t[1], from], [u + t[0], v + t[1], from], [u + t[0], v + t[1], high], [u - t[0], v - t[1], high]].map((p) => at(S, p)), ZINC, FLAT.metal);
    }
  }

  const draw = { camera, light, rod, weather, control, gate, fire, tank };
  for (const item of objects) draw[item.type]?.(item);
}
