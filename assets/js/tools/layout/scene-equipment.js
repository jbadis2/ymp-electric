import { clipGround, restingPlane } from './terrain.js?v=__BUILD__';
import { COMPARTMENTS } from './substation.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';

/** Surface types of shader-equipment.js. */
export const SURFACE = {
  paint: 10, ribs: 11, louvre: 12, concrete: 13, metal: 14, fan: 15, screen: 16, label: 17, gravel: 18, doors: 19,
  mark: 30, light: 31, gloss: 32, plaster: 33, fins: 34,
};
/** The colour of each storage type, as on the map: its rails, and the strip of light under them. */
const STORAGE = { container: [0.10, 0.47, 0.45], cabinet: [0.74, 0.77, 0.77], pcs: [0.27, 0.32, 0.62] };
const STRIP = { container: [0.22, 0.86, 0.80], cabinet: [0.72, 0.90, 0.20], pcs: [0.45, 0.55, 1.00] };
const WHITE = [0.90, 0.91, 0.905], PALE = [0.76, 0.775, 0.78], SEAM = [0.13, 0.14, 0.15], FRAME = [0.215, 0.235, 0.25];
const GRAPHITE = [0.275, 0.30, 0.32], GRILLE = [0.33, 0.355, 0.37], ZINC = [0.70, 0.725, 0.735], SLAB = [0.69, 0.685, 0.66], GRAVEL = [0.62, 0.60, 0.565];
const CABLE = [0.09, 0.10, 0.10], BLACK = [0.055, 0.06, 0.07], LAMP = [1, 0.86, 0.62], YELLOW = [0.93, 0.80, 0.12];
const FULL_DETAIL = { storage: 200, inverters: 150, substations: 40 };   // with more items, fewer small parts on each

const tint = (rgb, k) => rgb.map((value) => value * k);
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const TRIANGLES = [0, 1, 2, 0, 2, 3], SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** UV that count the slats, ribs or doors across a face: the shader reads two steps of UV per piece. */
const cells = (count) => {
  const [u, v] = count.map((n) => Math.min(127, Math.max(1, Math.round(n))) * 2);
  return [[0, 0], [u, 0], [u, v], [0, v]];
};

/** PV Layout 3D: inverters, substations, batteries and PCS. */
export function addEquipment({ vertex, triangles, color }, terrain, design, overlay) {
  /**
   * An object on the ground: a rectangle `length` x `width` from the corner `a` along the unit
   * vector U, laid on the slope under it. Its parts are given per side, as someone facing that
   * side sees them (0 front, 1 right, 2 back, 3 left): s from the left, out from the wall, z up.
   */
  function stand(a, U, length, width) {
    const V = [-U[1], U[0]];
    const flat = (u, v) => [a[0] + U[0] * u + V[0] * v, a[1] + U[1] * u + V[1] * v];
    const { middle, axes: [E, W, N], gap } = restingPlane([flat(0, 0), flat(length, 0), flat(length, width), flat(0, width)], terrain);
    const at = (u, v, z) => [0, 1, 2].map((k) => middle[k] + E[k] * (u - length / 2) + W[k] * (v - width / 2) + N[k] * z);
    const place = [
      (s, out, z) => at(s, -out, z), (s, out, z) => at(length + out, s, z),
      (s, out, z) => at(length - s, width + out, z), (s, out, z) => at(-out, width - s, z),
    ];
    const quad = (points, colors, kind, uv = UV) => {
      for (const i of TRIANGLES) vertex(triangles, points[i], colors[i], false, uv[i], kind);
    };
    /** A flat rectangle just in front of a side. */
    const plate = (side, [s0, s1], [z0, z1], out, rgb, kind = SURFACE.paint, count) => {
      if (s1 - s0 < 0.02 || z1 - z0 < 0.02) return;
      const p = place[side], c = rgbBytes(rgb);
      quad([p(s0, out, z0), p(s1, out, z0), p(s1, out, z1), p(s0, out, z1)], [c, c, c, c], kind, count && cells(count));
    };
    /** A box on a side, without its underside. `foot` darkens the lower edge, `back: false` leaves out the face on the wall. */
    const box = (side, [s0, s1], [o0, o1], [z0, z1], rgb, { kind = SURFACE.paint, topKind = kind, topCount, count, foot = 1, back = true } = {}) => {
      const p = place[side], c = rgbBytes(rgb), f = rgbBytes(tint(rgb, foot)), walls = [f, f, c, c], uv = count && cells(count);
      quad([p(s0, o1, z1), p(s1, o1, z1), p(s1, o0, z1), p(s0, o0, z1)], [c, c, c, c], topKind, topCount && cells(topCount));
      quad([p(s0, o1, z0), p(s1, o1, z0), p(s1, o1, z1), p(s0, o1, z1)], walls, kind, uv);
      quad([p(s1, o1, z0), p(s1, o0, z0), p(s1, o0, z1), p(s1, o1, z1)], walls, kind, uv);
      if (back) quad([p(s1, o0, z0), p(s0, o0, z0), p(s0, o0, z1), p(s1, o0, z1)], walls, kind, uv);
      quad([p(s0, o0, z0), p(s0, o1, z0), p(s0, o1, z1), p(s0, o0, z1)], walls, kind, uv);
    };
    /** The main body of a thing: a box whose upright and upper edges are cut by `cut` metres, so that they catch the light. */
    const body = ([u0, u1], [v0, v1], [z0, z1], rgb, { kind = SURFACE.paint, topKind = kind, topCount, count, foot = 1, cut = 0.03 } = {}) => {
      const c = rgbBytes(rgb), f = rgbBytes(tint(rgb, foot)), rim = rgbBytes(mix(rgb, [1, 1, 1], 0.12));
      const inner = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [u + (u === u0 ? cut : -cut), v + (v === v0 ? cut : -cut)]);
      const ring = (z) => inner.map((p, i) => {
        const side = (n) => at(p[0] + SIDES[n][0] * cut, p[1] + SIDES[n][1] * cut, z);
        return [side((i + 3) % 4), side(i)];
      });
      const low = ring(z0), high = ring(z1 - cut), top = inner.map(([u, v]) => at(u, v, z1));
      quad(top, [c, c, c, c], topKind, topCount && cells(topCount));
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        quad([low[i][1], low[j][0], high[j][0], high[i][1]], [f, f, c, c], kind, count && cells(i % 2 ? [count[0] * (v1 - v0) / (u1 - u0), count[1]] : count));
        quad([low[i][0], low[i][1], high[i][1], high[i][0]], [f, f, rim, rim], SURFACE.paint);
        quad([high[i][1], high[j][0], top[j], top[i]], [rim, rim, rim, rim], SURFACE.paint);
        quad([high[i][0], high[i][1], top[i], top[i]], [rim, rim, rim, rim], SURFACE.paint);
      }
    };
    /** A flat rectangle lying at height z, seen from above. */
    const deck = ([u0, u1], [v0, v1], z, rgb, kind = SURFACE.paint, count) => {
      const c = rgbBytes(rgb);
      quad([at(u0, v0, z), at(u1, v0, z), at(u1, v1, z), at(u0, v1, z)], [c, c, c, c], kind, count && cells(count));
    };
    /** A border on the ground from `inner` to `outer` metres around the rectangle, darker next to the walls. */
    const border = (inner, outer, lift, rgb, kind, near = 1) => {
      const ring = (d) => [flat(-d, -d), flat(length + d, -d), flat(length + d, width + d), flat(-d, width + d)];
      const from = ring(inner), to = ring(outer);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, piece = [from[i], from[j], to[j], to[i]];
        const n = [0, 1].map((k) => U[k] * SIDES[i][0] + V[k] * SIDES[i][1]);
        for (const triangle of terrain.trianglesUnder(piece)) {
          const cut = clipGround(triangle, piece).map(([x, y, h]) => {
            const t = Math.max(0, Math.min(1, ((x - from[i][0]) * n[0] + (y - from[i][1]) * n[1]) / (outer - inner)));
            return { p: [x, y, h + lift], c: rgbBytes(tint(rgb, near + (1 - near) * Math.sqrt(t))) };
          });
          for (let k = 1; k < cut.length - 1; k++) for (const q of [cut[0], cut[k], cut[k + 1]]) vertex(triangles, q.p, q.c, false, UV[0], kind);
        }
      }
    };
    // on uneven ground, a concrete base that reaches down into the hollows
    if (gap > 0.02) box(0, [0.01, length - 0.01], [-width + 0.01, -0.01], [-gap - 0.1, 0], SLAB, { kind: SURFACE.concrete, foot: 0.8 });
    return { at, quad, plate, box, body, deck, border, length, width };
  }
  const onCorners = ([a, b, , d]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), width = Math.hypot(d[0] - a[0], d[1] - a[1]);
    return length > 0.1 && width > 0.1 ? stand(a, [(b[0] - a[0]) / length, (b[1] - a[1]) / length], length, width) : null;
  };
  const cssColor = (css) => [...color(css)].slice(0, 3).map((value) => value / 255);
  const metal = { kind: SURFACE.metal }, concrete = { kind: SURFACE.concrete };

  const inverters = design.equipment, storage = design.storage || [], substations = design.substations || [];
  for (const item of inverters) (item.inverter === undefined ? outlet : inverter)(item, inverters.length <= FULL_DETAIL.inverters);
  for (const station of substations) kiosk(station, substations.length <= FULL_DETAIL.substations);
  for (const item of storage) storageBox(item, storage.length <= FULL_DETAIL.storage);

  /** A free-standing item around its point, facing the way the tables face. */
  function around([x, y], length, width) {
    const angle = -(design.azimuth || 0) * Math.PI / 180, U = [Math.cos(angle), Math.sin(angle)], V = [-U[1], U[0]];
    const a = [x - (U[0] * length + V[0] * width) / 2, y - (U[1] * length + V[1] * width) / 2];
    return stand(a, U, length, width);
  }

  /** A string inverter on a galvanised frame, under a sunshade in the colour of its strings. */
  function inverter({ point, color: css }, detail) {
    const L = 1.6, W = 1.05, s = around(point, L, W), own = cssColor(css);
    for (const u of [0.24, L - 0.30]) {
      s.box(0, [u, u + 0.06], [-0.66, -0.60], [-0.3, 1.42], ZINC, metal);
      s.box(0, [u, u + 0.06], [-0.24, -0.18], [-0.3, 1.34], ZINC, metal);
      if (detail) s.box(0, [u - 0.09, u + 0.15], [-0.75, -0.09], [-0.2, 0.05], SLAB, concrete);
    }
    if (detail) for (const z of [0.62, 1.12]) s.box(0, [0.2, L - 0.2], [-0.60, -0.57], [z, z + 0.05], ZINC, metal);
    // the body: fins at the back, a gloss black front with its display and a strip in its colour, a dark connection box below
    const u0 = 0.30, u1 = L - 0.30;
    s.body([u0, u1], [0.24, 0.55], [0.62, 1.24], WHITE, { cut: 0.035, foot: 0.92 });
    s.plate(2, [L - u1 + 0.05, L - u0 - 0.05], [0.67, 1.18], 0.556 - W, ZINC, SURFACE.fins, [24, 1]);
    s.box(0, [u0 + 0.05, u1 - 0.05], [-0.52, -0.27], [0.49, 0.62], FRAME);
    s.plate(0, [u0 + 0.06, u1 - 0.06], [0.86, 1.17], -0.236, BLACK, SURFACE.gloss);
    s.plate(0, [u0 + 0.06, u1 - 0.06], [0.835, 0.855], -0.235, mix(own, [1, 1, 1], 0.25), SURFACE.light);
    if (detail) {
      s.plate(0, [u0 + 0.36, u1 - 0.36], [0.94, 1.08], -0.232, BLACK, SURFACE.screen);
      s.plate(0, [u0 + 0.09, u0 + 0.21], [0.68, 0.80], -0.236, WHITE, SURFACE.mark);
      s.plate(0, [u1 - 0.18, u1 - 0.07], [0.68, 0.79], -0.236, WHITE, SURFACE.label);
      s.box(0, [L / 2 - 0.05, L / 2 + 0.05], [-0.27, -0.235], [0.515, 0.60], BLACK);     // the DC switch
      for (let i = 0; i < 8; i++) {
        const u = u0 + 0.10 + i * 0.112;
        s.box(0, [u, u + 0.035], [-0.42, -0.385], [0.42, 0.49], CABLE);
        s.box(0, [u + 0.008, u + 0.027], [-0.412, -0.393], [0.26, 0.42], CABLE);
      }
      s.box(0, [u0 + 0.06, u1 - 0.06], [-0.47, -0.34], [0.20, 0.27], ZINC, metal);
      s.box(0, [u1 - 0.17, u1 - 0.08], [-0.45, -0.36], [-0.1, 0.21], CABLE);
      s.border(-0.15, 0.25, overlay, GRAVEL, SURFACE.gravel, 0.7);
    }
    sunshade(s, L, W, [1.34, 1.48], own);
  }
  /** A thin sloping roof, lower at the front. */
  function sunshade(s, L, W, [z0, z1], rgb) {
    const c = rgbBytes(mix(rgb, [0.5, 0.5, 0.5], 0.18)), under = rgbBytes(ZINC), ring = [[0, 0, z0], [L, 0, z0], [L, W, z1], [0, W, z1]];
    const low = ring.map(([u, v, z]) => s.at(u, v, z)), high = ring.map(([u, v, z]) => s.at(u, v, z + 0.045));
    s.quad(high, [c, c, c, c], SURFACE.paint);
    s.quad(low, [under, under, under, under], SURFACE.metal);
    for (let i = 0; i < 4; i++) s.quad([low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]], [c, c, c, c], SURFACE.paint);
  }

  /** The AC outlet: a low distribution cabinet on a concrete base, with a cap in its colour. */
  function outlet({ point, color: css }) {
    const L = 1.36, W = 0.72, s = around(point, L, W);
    s.border(0, 0.3, overlay, SLAB, SURFACE.concrete, 0.55);
    s.box(0, [0, L], [-W, 0], [-0.3, 0.16], SLAB, { ...concrete, foot: 0.8 });
    s.body([0.08, L - 0.08], [0.08, W - 0.08], [0.16, 1.24], WHITE, { foot: 0.88 });
    s.body([0.02, L - 0.02], [0.02, W - 0.02], [1.24, 1.32], GRAPHITE, { cut: 0.02 });
    s.plate(0, [0.12, L - 0.12], [1.185, 1.21], -0.068, mix(cssColor(css), [1, 1, 1], 0.2), SURFACE.light);
    for (const u of [0.12, L / 2 + 0.01]) {
      const w = L / 2 - 0.13;
      s.box(0, [u, u + w], [-0.08, -0.06], [0.22, 1.16], PALE, { back: false });
      s.plate(0, [u + 0.09, u + w - 0.09], [0.94, 1.08], -0.055, GRILLE, SURFACE.louvre, [1, 4]);
    }
    s.box(0, [L / 2 + 0.05, L / 2 + 0.08], [-0.06, -0.03], [0.58, 0.80], FRAME, metal);
    s.plate(0, [0.26, 0.48], [0.56, 0.76], -0.055, WHITE, SURFACE.label);
  }

  /**
   * A prefabricated concrete station on its plinth: walls, a roof slab that overhangs a little,
   * metal doors on the front for the MV, transformer and LV compartments (the transformer's
   * louvred), a vent grille at the back, gravel with a kerb around it.
   */
  function kiosk({ corners, height }, detail) {
    const s = onCorners(corners);
    if (!s) return;
    const { length, width, box, plate, body, deck } = s;
    const WALL = [0.86, 0.85, 0.82], BASEMENT = [0.47, 0.475, 0.475], ROOF = [0.74, 0.74, 0.72], METAL = [0.26, 0.29, 0.305];
    const top = height, plinth = 0.30, eave = top - 0.24;
    s.border(0, 1.25, overlay, GRAVEL, SURFACE.gravel, 0.62);
    s.border(1.25, 1.40, overlay + 0.05, SLAB, SURFACE.concrete);
    box(0, [-0.10, length + 0.10], [-width - 0.10, 0.10], [-0.35, plinth], BASEMENT, { ...concrete, foot: 0.8 });   // plinth, partly buried
    body([0, length], [0, width], [plinth, eave + 0.04], WALL, { kind: SURFACE.plaster, cut: 0.05, foot: 0.93, count: [Math.max(1, length / 2.0), 1] });
    // the roof: a slab with an edge of dark metal, falling a little to all sides
    body([-0.18, length + 0.18], [-0.18, width + 0.18], [eave + 0.02, top - 0.05], METAL, { cut: 0.025, topKind: SURFACE.concrete });
    body([-0.10, length + 0.10], [-0.10, width + 0.10], [top - 0.06, top], ROOF, { ...concrete, cut: 0.05 });
    for (let side = 0; side < 4; side++) plate(side, [0.06, (side % 2 ? width : length) - 0.06], [eave - 0.04, eave + 0.02], 0.004, SEAM);   // shadow gap under it
    if (detail) {
      // a vent on the roof, gutters down the back, the earthing strip along the plinth, covers over the cable trench
      if (length > 2.4 && width > 1.6) {
        body([length * 0.5 - 0.35, length * 0.5 + 0.35], [width * 0.5 - 0.35, width * 0.5 + 0.35], [top, top + 0.16], PALE, { cut: 0.03 });
        deck([length * 0.5 - 0.27, length * 0.5 + 0.27], [width * 0.5 - 0.27, width * 0.5 + 0.27], top + 0.165, PALE, SURFACE.fan);
      }
      for (const u of [0.12, length - 0.20]) box(2, [u, u + 0.08], [0, 0.08], [0, eave], METAL, metal);
      for (const side of [1, 3]) plate(side, [0.02, width - 0.02], [plinth * 0.55, plinth * 0.55 + 0.03], 0.105, ZINC, SURFACE.metal);
      const covers = Math.max(2, Math.round(length / 0.62));
      for (let i = 0; i < covers; i++) box(0, [length * i / covers + 0.012, length * (i + 1) / covers - 0.012], [0.62, 1.12], [-0.2, 0.09], tint(SLAB, 0.94 + 0.08 * (i % 3) / 2), { ...concrete, foot: 0.8 });
      const mark = Math.min(0.42, width * 0.2);
      plate(1, [width * 0.5 - mark / 2, width * 0.5 + mark / 2], [plinth + 0.45, plinth + 0.45 + mark], 0.004, WHITE, SURFACE.mark);
    }
    // the doors, one per compartment, standing 3 cm proud of the front wall
    const doorTop = Math.min(eave - 0.25, 2.30), z0 = plinth + 0.05, h = doorTop - z0;
    let u = 0;
    COMPARTMENTS.forEach((share, i) => {
      const span = share * length, mid = u + span / 2, doorWidth = Math.min(span - 0.3, i === 1 ? 1.9 : 1.1);
      u += span;
      if (doorWidth <= 0.3) return;
      const left = mid - doorWidth / 2, right = mid + doorWidth / 2, transformer = i === 1;
      box(0, [left - 0.06, right + 0.06], [0, 0.015], [z0 - 0.02, doorTop + 0.06], tint(METAL, 0.62), { back: false });
      const leaves = transformer ? [[left, mid - 0.01], [mid + 0.01, right]] : [[left, right]];
      for (const [k, [from, to]] of leaves.entries()) {
        box(0, [from, to], [0.015, 0.035], [z0, doorTop], METAL, { back: false, foot: 0.9 });
        const vents = transformer ? [[z0 + 0.12, z0 + h * 0.44], [z0 + h * 0.56, doorTop - 0.12]] : [[doorTop - 0.52, doorTop - 0.14]];
        for (const [low, high] of vents) plate(0, [from + 0.12, to - 0.12], [low, high], 0.04, GRILLE, SURFACE.louvre, [1, (high - low) / 0.075]);
        if (!detail) continue;
        const grip = k ? from + 0.05 : to - 0.09, hinge = k ? to - 0.03 : from;
        box(0, [grip, grip + 0.035], [0.035, 0.075], [z0 + h * 0.42, z0 + h * 0.42 + 0.2], ZINC, metal);
        for (const z of [0.12, 0.5, 0.84]) box(0, [hinge, hinge + 0.03], [0.035, 0.05], [z0 + h * z, z0 + h * z + 0.1], ZINC, metal);
        const sign = transformer ? 0.16 : 0.24;
        if (!k) plate(0, [(from + to - sign) / 2, (from + to + sign) / 2], [z0 + h * 0.5 - sign * 0.45, z0 + h * 0.5 + sign * 0.45], 0.041, WHITE, SURFACE.label);
      }
      // a step up to each door
      if (!detail) return;
      box(0, [left - 0.05, right + 0.05], [0.10, 0.46], [-0.35, plinth * 0.55], SLAB, concrete);
      // a lamp over it, under a small hood
      box(0, [mid - 0.16, mid + 0.16], [0, 0.10], [doorTop + 0.13, doorTop + 0.17], METAL, { back: false });
      plate(0, [mid - 0.13, mid + 0.13], [doorTop + 0.095, doorTop + 0.13], 0.03, LAMP, SURFACE.light);
    });
    // the vent grille at the back of the transformer compartment, and one on each end
    const vent = (side, mid, size) => {
      if (size <= 0.3 || eave - 0.9 < plinth) return;
      box(side, [mid - size / 2, mid + size / 2], [0, 0.03], [eave - 0.9, eave - 0.22], tint(METAL, 0.8), { back: false });
      plate(side, [mid - size / 2 + 0.05, mid + size / 2 - 0.05], [eave - 0.85, eave - 0.27], 0.034, GRILLE, SURFACE.louvre, [1, 8]);
    };
    vent(2, length * (1 - COMPARTMENTS[0] - COMPARTMENTS[1] / 2), Math.min(1.4, COMPARTMENTS[1] * length - 0.4));
    for (const side of [1, 3]) vent(side, width / 2, Math.min(0.9, width - 0.8));
  }

  /**
   * A battery container, cabinet or PCS of exactly its length, width and height. Roof and band carry the colour of the type.
   */
  function storageBox({ type, corners, height }, detail) {
    const s = onCorners(corners);
    if (!s) return;
    if (!detail) simpleBox(s, type, height);
    else if (type === 'container') container(s, height);
    else cabinet(s, type, height);
    s.border(0, 0.45, overlay, SLAB, SURFACE.concrete, 0.5);
  }

  /** One box with the doors drawn by the shader: for parks with hundreds of them. */
  function simpleBox({ length: L, width: W, box, plate, deck }, type, H) {
    const base = Math.min(0.16, H * 0.08), band = H * (type === 'cabinet' ? 0.04 : 0.09), dark = type === 'pcs';
    box(0, [0, L], [-W, 0], [H - band, H], STORAGE[type], { topKind: type === 'container' ? SURFACE.ribs : SURFACE.paint, topCount: [L / 0.3, 1] });
    if (type === 'container') deck([0.12, L - 0.12], [0.12, W - 0.12], H + 0.003, PALE, SURFACE.ribs, [L / 0.3, 1]);
    box(0, [0, L], [-W, 0], [base, H - band], dark ? GRAPHITE : WHITE, { kind: SURFACE.doors, count: [L / 0.85, 1], foot: 0.86 });
    box(0, [0, L], [-W, 0], [0, base], FRAME, { foot: 0.7 });
    for (const side of [0, 2]) plate(side, [0.02, L - 0.02], [H - band - 0.035, H - band], 0.004, STRIP[type], SURFACE.light);
    const grille = (side, s, z) => plate(side, s, z, 0.004, GRILLE, SURFACE.louvre, [1, (z[1] - z[0]) / 0.07]);
    if (type === 'pcs') for (const side of [0, 1, 2, 3]) grille(side, (side % 2 ? [W * 0.14, W * 0.86] : [L * 0.1, L * 0.9]), [H * 0.12, H * (side % 2 ? 0.84 : 0.48)]);
    if (type === 'cabinet') for (const side of [0, 2]) grille(side, [L * 0.1, L * 0.9], [H * 0.09, H * (side ? 0.84 : 0.26)]);
    if (type !== 'container') return;
    const cool = Math.min(0.9, L * 0.18), size = Math.min(W * 0.4, H * 0.36);
    grille(0, [L - cool - 0.2, L - 0.2], [base + 0.12, H - band - 0.1]);
    grille(2, [0.2, cool + 0.2], [base + 0.12, H - band - 0.1]);
    grille(1, [W * 0.12, W * 0.88], [base + 0.12, H - band - 0.25 - size]);
    for (const mid of [0.27, 0.73]) plate(1, [W * mid - size / 2, W * mid + size / 2], [H - band - 0.1 - size, H - band - 0.1], 0.004, WHITE, SURFACE.fan);
  }

  function container({ length: L, width: W, box, plate, deck }, H) {
    const own = STORAGE.container, post = Math.min(0.15, L * 0.1, W * 0.1), base = Math.min(0.17, H * 0.1), band = Math.min(0.2, H * 0.09);
    const cast = Math.min(0.13, base), z0 = base + 0.04, z1 = H - band - 0.03, tall = z1 - z0;
    // roof: a pale ribbed sheet inside the coloured rails; half of it carries the fans of the cooling, the rest pressure relief panels
    deck([post, L - post], [post, W - post], H - 0.035, PALE, SURFACE.ribs, [L / 0.28, 1]);
    const bays = Math.min(12, Math.max(1, Math.floor((L - 2 * post) / 1.25))), bay = (L - 2 * post) / bays, half = Math.min(0.40, W * 0.18, bay * 0.42);
    for (let i = 0; i < bays; i++) {
      const mid = post + bay * (i + 0.5);
      if (i >= bays - Math.ceil(bays / 2)) {
        for (const v of [W * 0.29, W * 0.71]) {
          box(0, [mid - half - 0.03, mid + half + 0.03], [-v - half - 0.03, -v + half + 0.03], [H - 0.035, H - 0.012], GRAPHITE);
          deck([mid - half, mid + half], [v - half, v + half], H - 0.008, GRAPHITE, SURFACE.fan);
        }
      } else box(0, [mid - half * 0.8, mid + half * 0.8], [-W / 2 - half * 1.3, -W / 2 + half * 1.3], [H - 0.03, H - 0.010], WHITE);
    }
    box(0, [0.05, L - 0.05], [-W + 0.05, -0.05], [base, H - 0.06], SEAM);   // the dark inside that shows in the joints
    // rails and corner posts, with a casting at every corner
    for (let side = 0; side < 4; side++) {
      const span = side % 2 ? W : L, other = side % 2 ? L : W;
      box(side, [post, span - post], [-0.10, -0.012], [H - band, H], own);
      box(side, [post, span - post], [-0.10, -0.012], [0, base], FRAME, { foot: 0.72 });
      if (side % 2 === 0 && span > 2.5) for (const share of [0.3, 0.7]) {
        plate(side, [span * share - 0.17, span * share + 0.17], [base * 0.25, base * 0.8], -0.008, tint(SEAM, 0.5));   // forklift pockets
      }
      box(side, [0, post], [-post, 0], [cast, H - cast], GRAPHITE, { foot: 0.84 });
      plate(side, [post, span - post], [H - band - 0.032, H - band - 0.004], 0.006, STRIP.container, SURFACE.light);
      for (const z of [0, H - cast]) {
        box(side, [0, post + 0.03], [-post - 0.03, 0], [z, z + cast], ZINC, metal);
        for (const [face, from] of [[side, 0.3], [(side + 3) % 4, 0.7]]) {
          const mid = face === side ? post * 0.55 : other - post * 0.55;
          if (from) plate(face, [mid - post * 0.25, mid + post * 0.25], [z + cast * 0.25, z + cast * 0.75], 0.003, tint(SEAM, 0.45));
        }
      }
    }
    // the long sides: battery doors, and a bay with the cooling unit at the right end
    const usable = L - 2 * post, cool = usable > 3 ? Math.min(1.1, usable * 0.2) : 0;
    const doors = Math.max(1, Math.round((usable - cool) / 0.82)), w = (usable - cool) / doors;
    for (const side of [0, 2]) {
      const from = side ? post + cool : post;
      for (let i = 0; i < doors; i++) {
        const a = from + i * w + 0.014, b = from + (i + 1) * w - 0.014, right = i % 2 === 0 && i < doors - 1;
        const grip = right ? b - 0.085 : a + 0.05, hinge = right ? a : b - 0.03;
        box(side, [a, b], [-0.05, 0], [z0, z1], WHITE, { back: false, foot: 0.86 });
        box(side, [grip, grip + 0.035], [0, 0.035], [z0 + tall * 0.30, z0 + tall * 0.62], FRAME, metal);
        for (const z of [0.08, 0.36, 0.64, 0.9]) box(side, [hinge, hinge + 0.03], [0, 0.018], [z0 + tall * z, z0 + tall * z + 0.09], ZINC, metal);
        plate(side, [a + w * 0.2, b - w * 0.2], [z0 + 0.1, z0 + 0.1 + tall * 0.13], 0.004, GRILLE, SURFACE.louvre, [1, tall * 0.13 / 0.05]);
        if (i === 0 && w > 0.4) plate(side, [(a + b) / 2 - w * 0.26, (a + b) / 2 + w * 0.26], [z0 + tall * 0.68, z0 + tall * 0.68 + w * 0.52], 0.005, WHITE, SURFACE.mark);
        if (i === 1) plate(side, [(a + b) / 2 - 0.1, (a + b) / 2 + 0.1], [z0 + tall * 0.66, z0 + tall * 0.66 + 0.18], 0.005, WHITE, SURFACE.label);
      }
      if (cool) {
        const a = side ? post : L - post - cool;
        box(side, [a + 0.014, a + cool - 0.014], [-0.05, -0.004], [z0, z1], GRAPHITE, { back: false, foot: 0.86 });
        plate(side, [a + 0.09, a + cool - 0.09], [z0 + 0.1, z1 - 0.1], 0.001, GRILLE, SURFACE.louvre, [1, (tall - 0.2) / 0.075]);
      }
    }
    // the right end: fans over a grille; the left end: a ribbed double door with its lock rods
    const wide = W - 2 * post, fans = Math.max(1, Math.round(wide)), size = Math.min(wide / fans * 0.86, tall * 0.42);
    box(1, [post + 0.014, W - post - 0.014], [-0.05, 0], [z0, z1], GRAPHITE, { back: false, foot: 0.86 });
    for (let i = 0; i < fans; i++) {
      const mid = post + wide * (i + 0.5) / fans;
      plate(1, [mid - size / 2, mid + size / 2], [z1 - 0.1 - size, z1 - 0.1], 0.004, GRAPHITE, SURFACE.fan);
    }
    plate(1, [post + 0.14, W - post - 0.14], [z0 + 0.12, z1 - 0.22 - size], 0.004, GRILLE, SURFACE.louvre, [1, (tall - 0.34 - size) / 0.075]);
    for (let i = 0; i < 2; i++) {
      const a = post + 0.014 + i * wide / 2, b = a + wide / 2 - 0.028;
      box(3, [a, b], [-0.05, -0.02], [z0, z1], WHITE, { kind: SURFACE.ribs, count: [Math.max(2, wide / 2 / 0.2), 1], back: false, foot: 0.86 });
      for (const k of [0.25, 0.72]) box(3, [a + (b - a) * k, a + (b - a) * k + 0.035], [-0.02, 0.03], [z0 + 0.04, z1 - 0.04], ZINC, metal);
    }
  }

  /** The battery cabinet, white with a gloss black window, and the PCS: graphite, large air grilles, a screen; each with its strip of light. */
  function cabinet({ length: L, width: W, box, plate, body: shell, deck }, type, H) {
    const pcs = type === 'pcs', own = STORAGE[type], body = pcs ? GRAPHITE : WHITE, inset = 0.03;
    const base = Math.min(0.12, H * 0.08), cap = Math.min(pcs ? 0.2 : 0.09, H * 0.12), z0 = base + 0.02, z1 = H - cap - 0.025, tall = z1 - z0;
    shell([0, L], [0, W], [H - cap, H], own, { cut: Math.min(0.025, cap * 0.4) });
    const fan = Math.min(L, W) * 0.36;
    if (fan > 0.15) {
      deck([L / 2 - fan - 0.04, L / 2 + fan + 0.04], [W / 2 - fan - 0.04, W / 2 + fan + 0.04], H + 0.002, GRAPHITE);
      deck([L / 2 - fan, L / 2 + fan], [W / 2 - fan, W / 2 + fan], H + 0.005, GRAPHITE, SURFACE.fan);
    }
    for (let side = 0; side < 4; side++) plate(side, [0.02, (side % 2 ? W : L) - 0.02], [H - cap - 0.028, H - cap - 0.002], 0.006, STRIP[type], SURFACE.light);
    box(0, [inset, L - inset], [-W + inset, -inset], [base, H - cap], SEAM);
    box(0, [0, L], [-W, 0], [0, base], FRAME, { foot: 0.7 });
    const doors = Math.max(1, Math.round(L / 0.8)), w = L / doors;
    for (const side of [0, 2]) for (let i = 0; i < doors; i++) {
      const a = i * w + 0.008, b = (i + 1) * w - 0.008, right = doors > 1 && i % 2 === 0, mid = (a + b) / 2;
      box(side, [a, b], [-inset, 0], [z0, z1], body, { back: false, foot: 0.87 });
      if (side === 2) { plate(side, [a + 0.09, b - 0.09], [z0 + tall * 0.12, z0 + tall * 0.84], 0.004, GRILLE, SURFACE.louvre, [1, tall * 0.72 / 0.06]); continue; }
      const grip = right ? b - 0.075 : a + 0.04, hinge = right ? a : b - 0.025, share = pcs ? 0.40 : 0.2, sign = Math.min(0.2, w * 0.3);
      box(side, [grip, grip + 0.03], [0, 0.035], [z0 + tall * 0.50, z0 + tall * 0.64], FRAME, metal);
      for (const z of [0.07, 0.48, 0.88]) box(side, [hinge, hinge + 0.025], [0, 0.014], [z0 + tall * z, z0 + tall * z + 0.07], ZINC, metal);
      plate(side, [a + 0.09, b - 0.09], [z0 + 0.09, z0 + 0.09 + tall * share], 0.004, GRILLE, SURFACE.louvre, [1, tall * share / 0.055]);
      if (!pcs || i !== 0) plate(side, [a + 0.07, b - 0.07], [z0 + tall * 0.70, z1 - 0.07], 0.003, BLACK, SURFACE.gloss);
      if (!pcs && i === 0 && w > 0.4) plate(side, [mid - w * 0.13, mid + w * 0.13], [z0 + tall * 0.34, z0 + tall * 0.34 + w * 0.26], 0.004, WHITE, SURFACE.mark);
      if (pcs ? i === 0 : i % 3 === 0) plate(side, [mid - w * 0.2, mid + w * 0.2], [z0 + tall * 0.74, z0 + tall * 0.74 + Math.min(0.24, w * 0.3)], 0.006, BLACK, SURFACE.screen);
      if (i % 3 === 0) plate(side, [mid - sign / 2, mid + sign / 2], [z0 + tall * 0.55, z0 + tall * 0.55 + sign * 0.9], 0.005, body, SURFACE.label);
    }
    for (const side of [1, 3]) {
      const size = Math.min(W * 0.62, tall * 0.36);
      box(side, [0.02, W - 0.02], [-inset, 0], [z0, z1], body, { back: false, foot: 0.87 });
      if (pcs) { plate(side, [W * 0.14, W * 0.86], [z0 + tall * 0.1, z0 + tall * 0.9], 0.004, GRILLE, SURFACE.louvre, [1, tall * 0.8 / 0.055]); continue; }
      plate(side, [(W - size) / 2, (W + size) / 2], [z1 - 0.1 - size, z1 - 0.1], 0.004, body, SURFACE.fan);
      plate(side, [W * 0.2, W * 0.8], [z0 + 0.1, z0 + 0.1 + tall * 0.2], 0.004, GRILLE, SURFACE.louvre, [1, tall * 0.2 / 0.055]);
    }
  }
}
