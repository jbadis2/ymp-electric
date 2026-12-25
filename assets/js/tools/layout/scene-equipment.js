import { clipGround, restingPlane } from './terrain.js?v=__BUILD__';
import { COMPARTMENTS } from './substation.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';

/** Surface types of shader-equipment.js. */
export const SURFACE = {
  paint: 10, ribs: 11, louvre: 12, concrete: 13, metal: 14, fan: 15, screen: 16, label: 17, gravel: 18, doors: 19,
  mark: 30, light: 31, gloss: 32, plaster: 33, fins: 34,
};
// Signal white (RAL 9003) and light grey (RAL 7035), as makers paint cabinets, containers and PCS alike.
const WHITE = [0.81, 0.825, 0.82], PALE = [0.68, 0.70, 0.70], VENT = [0.58, 0.60, 0.605], SEAM = [0.13, 0.14, 0.15], FRAME = [0.215, 0.235, 0.25];
const GRILLE = [0.33, 0.355, 0.37], ZINC = [0.70, 0.725, 0.735], SLAB = [0.69, 0.685, 0.66], GRAVEL = [0.62, 0.60, 0.565];
const CABLE = [0.09, 0.10, 0.10], BLACK = [0.055, 0.06, 0.07], LAMP = [1, 0.86, 0.62], YELLOW = [0.93, 0.80, 0.12], RED = [0.74, 0.07, 0.06];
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

  /** A string inverter on a galvanised frame, under a sunshade: plain metal, or in the colour of its strings. */
  function inverter({ point, color: css }, detail) {
    const L = 1.6, W = 1.05, s = around(point, L, W), own = design.inverterColors ? cssColor(css) : null;
    for (const u of [0.24, L - 0.30]) {
      s.box(0, [u, u + 0.06], [-0.66, -0.60], [-0.3, 1.42], ZINC, metal);
      s.box(0, [u, u + 0.06], [-0.24, -0.18], [-0.3, 1.34], ZINC, metal);
      if (detail) s.box(0, [u - 0.09, u + 0.15], [-0.75, -0.09], [-0.2, 0.05], SLAB, concrete);
    }
    if (detail) for (const z of [0.62, 1.12]) s.box(0, [0.2, L - 0.2], [-0.60, -0.57], [z, z + 0.05], ZINC, metal);
    // the body: fins at the back, a pale cover with a small dark display in front, a dark connection box below
    const u0 = 0.30, u1 = L - 0.30;
    s.body([u0, u1], [0.24, 0.55], [0.62, 1.24], WHITE, { cut: 0.035, foot: 0.92 });
    s.plate(2, [L - u1 + 0.05, L - u0 - 0.05], [0.67, 1.18], 0.556 - W, ZINC, SURFACE.fins, [24, 1]);
    s.box(0, [u0 + 0.05, u1 - 0.05], [-0.52, -0.27], [0.49, 0.62], FRAME);
    s.box(0, [u0 + 0.06, u1 - 0.06], [-0.24, -0.225], [0.83, 1.17], own ? mix(own, [1, 1, 1], 0.1) : PALE, { back: false });
    if (detail) {
      s.plate(0, [L / 2 - 0.13, L / 2 + 0.13], [1.03, 1.11], -0.222, BLACK, SURFACE.gloss);
      s.plate(0, [L / 2 - 0.10, L / 2 - 0.08], [1.06, 1.08], -0.220, [0.25, 0.95, 0.35], SURFACE.light);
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
    const c = rgbBytes(rgb ? mix(rgb, [0.5, 0.5, 0.5], 0.18) : PALE), under = rgbBytes(ZINC), ring = [[0, 0, z0], [L, 0, z0], [L, W, z1], [0, W, z1]];
    const low = ring.map(([u, v, z]) => s.at(u, v, z)), high = ring.map(([u, v, z]) => s.at(u, v, z + 0.045));
    s.quad(high, [c, c, c, c], SURFACE.paint);
    s.quad(low, [under, under, under, under], SURFACE.metal);
    for (let i = 0; i < 4; i++) s.quad([low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]], [c, c, c, c], SURFACE.paint);
  }

  /** The AC outlet: a low distribution cabinet on a concrete base, grey as those of the network. */
  function outlet({ point }) {
    const L = 1.36, W = 0.72, s = around(point, L, W);
    s.border(0, 0.3, overlay, SLAB, SURFACE.concrete, 0.55);
    s.box(0, [0, L], [-W, 0], [-0.3, 0.16], SLAB, { ...concrete, foot: 0.8 });
    s.body([0.08, L - 0.08], [0.08, W - 0.08], [0.16, 1.24], WHITE, { foot: 0.88 });
    s.body([0.02, L - 0.02], [0.02, W - 0.02], [1.24, 1.32], PALE, { cut: 0.02 });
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
      // gutters down the back, the earthing strip along the plinth, covers over the cable trench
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
   * A battery container, cabinet or PCS of exactly its length, width and height, in the white of
   * the real ones: sheet steel doors and grilles, a dark plinth, no colour of its own.
   */
  function storageBox({ type, corners, height }, detail) {
    const s = onCorners(corners);
    if (!s) return;
    if (!detail) simpleBox(s, type, height);
    else if (type === 'container') container(s, height);
    else cabinet(s, type === 'pcs', height);
    s.border(0, 0.45, overlay, SLAB, SURFACE.concrete, 0.5);
  }

  /** One box with the doors drawn by the shader: for parks with hundreds of them. */
  function simpleBox({ length: L, width: W, box, plate }, type, H) {
    const base = Math.min(0.16, H * 0.08), band = Math.min(0.1, H * 0.05);
    box(0, [0, L], [-W, 0], [H - band, H], PALE, { topKind: type === 'container' ? SURFACE.ribs : SURFACE.paint, topCount: [L / 0.3, 1] });
    box(0, [0, L], [-W, 0], [base, H - band], WHITE, { kind: SURFACE.doors, count: [L / 0.85, 1], foot: 0.86 });
    box(0, [0, L], [-W, 0], [0, base], FRAME, { foot: 0.7 });
    const grille = (side, s, z) => plate(side, s, z, 0.004, VENT, SURFACE.louvre, [1, (z[1] - z[0]) / 0.07]);
    if (type === 'pcs') for (const side of [0, 1, 2, 3]) grille(side, (side % 2 ? [W * 0.14, W * 0.86] : [L * 0.1, L * 0.9]), [H * 0.12, H * (side === 2 ? 0.84 : 0.42)]);
    if (type === 'cabinet') for (const side of [0, 2]) grille(side, side ? [L * 0.1, L * 0.9] : [L * 0.6, L * 0.92], [H * (side ? 0.12 : 0.42), H * (side ? 0.4 : 0.8)]);
    if (type !== 'container') return;
    const size = Math.min(W * 0.34, H * 0.36);
    for (const side of [0, 2]) grille(side, side ? [0.2, 0.2 + L * 0.09] : [L * 0.91 - 0.2, L - 0.2], [base + 0.12, H - band - 0.1]);
    for (const z of [0.12, 0.52]) plate(1, [W * 0.56, W * 0.56 + size], [H * z, H * z + size], 0.004, VENT, SURFACE.fan);
  }

  /** The red button that stops it all, on its yellow plate. */
  function stopButton({ plate, box }, side, s, z, out) {
    plate(side, [s - 0.05, s + 0.05], [z - 0.05, z + 0.05], out + 0.003, YELLOW);
    box(side, [s - 0.024, s + 0.024], [out, out + 0.03], [z - 0.024, z + 0.024], RED, { back: false });
  }

  /**
   * A 20-foot container of liquid-cooled batteries: tall plain doors in pairs along both sides with
   * their lock rods, an air grille beside the cooling unit in the right end, corrugated doors in the left.
   */
  function container(s, H) {
    const { length: L, width: W, box, plate, deck } = s;
    const post = Math.min(0.15, L * 0.1, W * 0.1), base = Math.min(0.17, H * 0.1), band = Math.min(0.13, H * 0.06);
    const cast = Math.min(0.13, base), z0 = base + 0.03, z1 = H - band - 0.02, tall = z1 - z0;
    // roof: a corrugated sheet inside the rails, with the panels that give way to pressure
    deck([post, L - post], [post, W - post], H - 0.03, PALE, SURFACE.ribs, [L / 0.28, 1]);
    const vents = Math.min(6, Math.max(1, Math.round(L / 2))), half = Math.min(0.42, W * 0.2, L * 0.3 / vents);
    for (let i = 0; i < vents; i++) {
      const mid = L * (i + 0.5) / vents;
      box(0, [mid - half, mid + half], [-W / 2 - half * 0.8, -W / 2 + half * 0.8], [H - 0.03, H - 0.004], WHITE);
    }
    box(0, [0.05, L - 0.05], [-W + 0.05, -0.05], [base, H - 0.05], SEAM);   // the dark inside that shows in the joints
    // the frame: rails, corner posts and a casting at every corner, all in the same white
    for (let side = 0; side < 4; side++) {
      const span = side % 2 ? W : L;
      box(side, [post, span - post], [-0.10, -0.012], [H - band, H], WHITE);
      box(side, [post, span - post], [-0.10, -0.012], [0, base], PALE, { foot: 0.72 });
      if (side % 2 === 0 && span > 2.5) for (const share of [0.34, 0.66]) {
        plate(side, [span * share - 0.17, span * share + 0.17], [base * 0.25, base * 0.8], -0.008, tint(SEAM, 0.5));   // forklift pockets
      }
      box(side, [0, post], [-post, 0], [cast, H - cast], WHITE, { foot: 0.84 });
      for (const z of [0, H - cast]) {
        box(side, [0, post + 0.03], [-post - 0.03, 0], [z, z + cast], PALE);
        const other = side % 2 ? L : W;
        for (const [face, mid] of [[side, post * 0.55], [(side + 3) % 4, other - post * 0.55]]) {
          plate(face, [mid - post * 0.25, mid + post * 0.25], [z + cast * 0.25, z + cast * 0.75], 0.003, tint(SEAM, 0.45));
        }
      }
    }
    // the long sides
    const usable = L - 2 * post, air = usable > 3 ? Math.min(0.62, usable * 0.12) : 0;
    const pairs = Math.max(1, Math.round((usable - air) / 1.75)), w = (usable - air) / pairs / 2;
    const rod = (side, a, z = [z0 + 0.05, z1 - 0.05]) => {
      box(side, [a, a + 0.026], [-0.008, 0.02], z, PALE, { back: false });
      for (const k of [0.04, 0.5, 0.93]) box(side, [a - 0.015, a + 0.041], [-0.008, 0.026], [z[0] + (z[1] - z[0]) * k, z[0] + (z[1] - z[0]) * k + 0.05], ZINC, metal);
    };
    for (const side of [0, 2]) {
      const from = side ? post + air : post;
      for (let i = 0; i < pairs * 2; i++) {
        const a = from + i * w + (i % 2 ? 0.007 : 0.016), b = from + (i + 1) * w - (i % 2 ? 0.016 : 0.007), left = i % 2 === 0;
        box(side, [a, b], [-0.05, -0.008], [z0, z1], WHITE, { back: false, foot: 0.88 });
        for (const z of [0.06, 0.35, 0.63, 0.91]) box(side, left ? [a, a + 0.035] : [b - 0.035, b], [-0.008, 0.012], [z0 + tall * z, z0 + tall * z + 0.09], PALE);
        if (w < 0.3) continue;
        rod(side, left ? b - 0.09 : a + 0.064);
        if (!left) box(side, [a + 0.11, a + 0.31], [-0.008, 0.022], [z0 + tall * 0.42, z0 + tall * 0.42 + 0.03], FRAME, metal);   // the handle
        const mid = (a + b) / 2, sign = Math.min(0.2, w * 0.3);
        if (left) plate(side, [mid - sign / 2, mid + sign / 2], [z0 + tall * 0.60, z0 + tall * 0.60 + sign * 0.9], 0, WHITE, SURFACE.label);
        if (i === 1) plate(side, [mid - w * 0.2, mid + w * 0.2], [z0 + tall * 0.70, z0 + tall * 0.70 + w * 0.4], 0, WHITE, SURFACE.mark);
      }
      if (!air) continue;
      const a = side ? post : L - post - air;
      box(side, [a + 0.012, a + air - 0.012], [-0.05, -0.008], [z0, z1], WHITE, { back: false, foot: 0.88 });
      plate(side, [a + 0.07, a + air - 0.07], [z0 + 0.1, z1 - 0.1], -0.003, VENT, SURFACE.louvre, [1, (tall - 0.2) / 0.075]);
    }
    // the right end: the control panel in one door, the fans of the cooling unit in the other
    const wide = (W - 2 * post) / 2, middle = post + wide;
    for (const a of [post, middle]) box(1, [a + 0.01, a + wide - 0.01], [-0.05, -0.008], [z0, z1], WHITE, { back: false, foot: 0.88 });
    const size = Math.min(wide * 0.8, tall * 0.36), fan = middle + wide / 2;
    for (const k of [0.32, 0.74]) plate(1, [fan - size / 2, fan + size / 2], [z0 + tall * k - size / 2, z0 + tall * k + size / 2], -0.003, VENT, SURFACE.fan);
    const panel = Math.min(0.17, wide * 0.24), mid = post + wide / 2;
    plate(1, [mid - panel, mid + panel], [z0 + tall * 0.62, z0 + tall * 0.62 + panel * 1.3], -0.002, PALE, SURFACE.screen);
    plate(1, [mid - panel, mid + panel], [z0 + tall * 0.1, z0 + tall * 0.34], -0.003, VENT, SURFACE.louvre, [1, tall * 0.24 / 0.055]);
    if (wide > 0.5) {
      stopButton(s, 1, mid, z0 + tall * 0.53, -0.008);
      box(1, [middle - 0.08, middle - 0.05], [-0.008, 0.02], [z0 + tall * 0.42, z0 + tall * 0.54], FRAME, metal);
    }
    // the left end: a corrugated double door with its lock rods
    for (let i = 0; i < 2; i++) {
      const a = post + 0.01 + i * wide, b = a + wide - 0.02;
      box(3, [a, b], [-0.05, -0.02], [z0, z1], WHITE, { kind: SURFACE.ribs, count: [Math.max(2, wide / 0.2), 1], back: false, foot: 0.86 });
      for (const k of [0.25, 0.72]) box(3, [a + (b - a) * k, a + (b - a) * k + 0.035], [-0.02, 0.02], [z0 + 0.04, z1 - 0.04], PALE);
    }
  }

  /**
   * An outdoor cabinet under a roof that stands out over it, on a dark plinth with pockets for the forks.
   * Batteries: the cooling unit hangs in the right door, the display in the left. PCS: perforated lower
   * halves for the air, state lights at the top, exhaust at the back.
   */
  function cabinet(s, pcs, H) {
    const { length: L, width: W, box, plate } = s;
    const inset = Math.min(0.06, L * 0.08, W * 0.08), base = Math.min(0.13, H * 0.08);
    const cap = Math.min(0.07, H * 0.05), gap = pcs ? 0.045 : 0.02, z0 = base + 0.02, z1 = H - cap - gap - 0.02, tall = z1 - z0;
    const wall = -inset, face = wall + 0.018, u0 = inset + 0.012, u1 = L - u0;
    box(0, [0, L], [-W, 0], [H - cap, H], PALE);
    box(0, [inset + 0.02, L - inset - 0.02], [-W + inset + 0.02, -inset - 0.02], [z1, H - cap], SEAM);   // the air gap under the roof
    box(0, [inset, L - inset], [-W + inset, -inset], [base, z1 + 0.02], WHITE, { foot: 0.88 });
    box(0, [0, L], [-W, 0], [0, base], FRAME, { foot: 0.7 });
    if (L > 0.9) for (const side of [0, 2]) for (const share of [0.28, 0.72]) plate(side, [L * share - 0.09, L * share + 0.09], [base * 0.25, base * 0.78], 0.003, tint(SEAM, 0.5));
    const grille = (side, span, z, out, pitch = 0.05) => plate(side, span, z, out, VENT, SURFACE.louvre, [1, (z[1] - z[0]) / pitch]);
    const doors = Math.max(1, Math.round(L / 0.8)), w = (u1 - u0) / doors;
    for (const side of [0, 2]) {
      plate(side, [u0 - 0.006, u1 + 0.006], [z0 - 0.006, z1 + 0.006], wall + 0.002, SEAM);
      for (let i = 0; i < doors; i++) {
        const a = u0 + i * w + 0.003, b = u0 + (i + 1) * w - 0.003, mid = (a + b) / 2, right = doors > 1 && i % 2 === 0, sign = Math.min(0.17, w * 0.28);
        box(side, [a, b], [wall, face], [z0, z1], WHITE, { back: false, foot: 0.9 });
        if (side === 2) {
          grille(2, [a + 0.08, b - 0.08], [z0 + tall * (pcs ? 0.5 : 0.08), z0 + tall * (pcs ? 0.92 : 0.28)], face + 0.002);
          if (pcs) grille(2, [a + 0.08, b - 0.08], [z0 + tall * 0.07, z0 + tall * 0.38], face + 0.002);
          continue;
        }
        const hinge = right ? a : b - 0.02;
        for (const z of [0.08, 0.5, 0.88]) box(0, [hinge, hinge + 0.02], [face, face + 0.012], [z0 + tall * z, z0 + tall * z + 0.07], PALE);
        // the swing handle in its dark recess
        if (doors === 1 || !right || i === doors - 1) {
          const grip = right ? b - 0.075 : a + 0.03;
          box(0, [grip, grip + 0.036], [face, face + 0.022], [z0 + tall * 0.45, z0 + tall * 0.45 + 0.22], BLACK, metal);
        }
        const cooling = !pcs && (i % 2 === 1 || doors === 1);
        if (cooling) {
          // the cooling unit in the door: a fan over a grille in a frame of its own
          const half = Math.min(w * 0.33, 0.27), low = z0 + tall * 0.32, high = Math.min(z1 - 0.08, low + half * 3.6), middle = mid + w * 0.05;
          box(0, [middle - half, middle + half], [face, Math.max(face + 0.01, -0.004)], [low, high], PALE, { back: false });
          const front = Math.max(face + 0.01, -0.004) + 0.002, blade = Math.min(half * 0.84, (high - low) * 0.26);
          plate(0, [middle - blade, middle + blade], [high - half * 0.16 - blade * 2, high - half * 0.16], front, VENT, SURFACE.fan);
          grille(0, [middle - half * 0.84, middle + half * 0.84], [low + half * 0.16, high - half * 0.4 - blade * 2], front);
        } else {
          const head = z0 + tall * 0.8;
          if (pcs) {
            grille(0, [a + 0.07, b - 0.07], [z0 + tall * 0.06, z0 + tall * 0.38], face + 0.002, 0.035);
            if (i === 0) for (const [k, lamp] of [[-1, [0.25, 0.95, 0.35]], [0, YELLOW], [1, RED]]) {
              const at = mid + k * w * 0.13;
              plate(0, [at - 0.017, at + 0.017], [z1 - 0.13, z1 - 0.096], face + 0.004, k < 0 ? lamp : tint(lamp, 0.55), k < 0 ? SURFACE.light : SURFACE.paint);
            }
          }
          if (i === 0 && w > 0.35) {
            plate(0, [mid - w * 0.17, mid + w * 0.17], [head - w * 0.24, head], face + 0.003, PALE, SURFACE.screen);
            stopButton(s, 0, mid, head - w * 0.24 - 0.12, face);
          }
          if (pcs && i === 1 && w > 0.4) plate(0, [mid - w * 0.13, mid + w * 0.13], [head - w * 0.22, head + w * 0.04], face + 0.003, WHITE, SURFACE.mark);
          if (!pcs && i === 0 && w > 0.4) plate(0, [mid - w * 0.13, mid + w * 0.13], [z1 - 0.06 - w * 0.26, z1 - 0.06], face + 0.003, WHITE, SURFACE.mark);
          plate(0, [mid - sign / 2, mid + sign / 2], [z0 + tall * (pcs ? 0.46 : 0.42), z0 + tall * (pcs ? 0.46 : 0.42) + sign * 0.9], face + 0.003, WHITE, SURFACE.label);
        }
      }
    }
    // the ends: one plain sheet each, with a grille near the foot, on the PCS one near the roof too
    for (const side of [1, 3]) {
      box(side, [u0, W - u0], [wall, wall + 0.012], [z0, z1], WHITE, { back: false, foot: 0.9 });
      grille(side, [W * 0.22, W * 0.78], [z0 + tall * 0.07, z0 + tall * 0.24], wall + 0.014);
      if (pcs) grille(side, [W * 0.22, W * 0.78], [z0 + tall * 0.74, z0 + tall * 0.92], wall + 0.014);
    }
  }
}
