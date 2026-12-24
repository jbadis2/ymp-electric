import { clipGround } from './terrain.js?v=__BUILD__';
import { COMPARTMENTS } from './substation.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';

/** Surface types of shader-equipment.js. */
export const SURFACE = {
  paint: 10, ribs: 11, louvre: 12, concrete: 13, metal: 14, fan: 15, screen: 16, label: 17, gravel: 18, doors: 19,
};
/** The colour of each storage type, as on the map: roof and band of a container and a PCS, the whole of a cabinet. */
const STORAGE = { container: [0.34, 0.60, 0.57], cabinet: [0.85, 0.88, 0.87], pcs: [0.42, 0.47, 0.70] };
const WHITE = [0.89, 0.905, 0.90], PALE = [0.76, 0.78, 0.78], SEAM = [0.20, 0.22, 0.23], FRAME = [0.29, 0.315, 0.325];
const GRILLE = [0.36, 0.385, 0.39], ZINC = [0.66, 0.69, 0.70], SLAB = [0.66, 0.655, 0.62], GRAVEL = [0.60, 0.585, 0.545];
const CABLE = [0.09, 0.10, 0.10];
const FULL_DETAIL = { storage: 200, inverters: 150, substations: 40 };   // with more items, fewer small parts on each

const tint = (rgb, k) => rgb.map((value) => value * k);
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const TRIANGLES = [0, 1, 2, 0, 2, 3], SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** UV that count the slats, ribs or doors across a face: the shader reads two steps of UV per piece. */
const cells = (count) => {
  const [u, v] = count.map((n) => Math.min(127, Math.max(1, Math.round(n))) * 2);
  return [[0, 0], [u, 0], [u, v], [0, v]];
};

/**
 * How a box stands on the ground: the plane that follows the slope under its rectangle, raised
 * until no ground comes through. Returns its middle, its axes (length, width, up; orthonormal)
 * and `gap`, the deepest hollow left under it.
 */
export function restingPlane(corners, terrain) {
  const [a, b, c, d] = corners, mid = [0, 1].map((k) => (a[k] + c[k]) / 2);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), width = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const U = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], V = [-U[1], U[0]];
  const GRID = [-0.5, -0.25, 0, 0.25, 0.5], SPREAD = 0.625;   // sum of the squares of GRID
  let level = 0, alongU = 0, alongV = 0;
  for (const i of GRID) for (const j of GRID) {
    const h = terrain.height([mid[0] + U[0] * i * length + V[0] * j * width, mid[1] + U[1] * i * length + V[1] * j * width]);
    level += h / 25;
    alongU += h * i / (5 * SPREAD * length);
    alongV += h * j / (5 * SPREAD * width);
  }
  let above = -Infinity, below = Infinity;
  for (const triangle of terrain.trianglesUnder(corners)) for (const [x, y, h] of clipGround(triangle, corners)) {
    const dx = x - mid[0], dy = y - mid[1];
    const over = h - level - alongU * (dx * U[0] + dy * U[1]) - alongV * (dx * V[0] + dy * V[1]);
    above = Math.max(above, over);
    below = Math.min(below, over);
  }
  if (!Number.isFinite(above)) above = below = 0;
  const lu = Math.hypot(1, alongU), lup = Math.hypot(1, alongU, alongV);
  const E = [U[0] / lu, U[1] / lu, alongU / lu];
  const N = [(-U[0] * alongU - V[0] * alongV) / lup, (-U[1] * alongU - V[1] * alongV) / lup, 1 / lup];
  const W = [N[1] * E[2] - N[2] * E[1], N[2] * E[0] - N[0] * E[2], N[0] * E[1] - N[1] * E[0]];
  return { middle: [...mid, level + above], axes: [E, W, N], gap: above - below };
}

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
    return { at, quad, plate, box, border, length, width };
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
    // the body: fins at the back, a dark connection box under it, a stripe of its colour in front
    const u0 = 0.32, u1 = L - 0.32;
    s.box(0, [u0, u1], [-0.55, -0.26], [0.62, 1.22], WHITE);
    s.plate(2, [L - u1 + 0.04, L - u0 - 0.04], [0.66, 1.18], 0.555 - W, GRILLE, SURFACE.ribs, [22, 1]);
    s.box(0, [u0 + 0.05, u1 - 0.05], [-0.52, -0.29], [0.50, 0.62], FRAME);
    s.plate(0, [u0, u1], [1.10, 1.17], -0.255, own);
    if (detail) {
      s.plate(0, [u0 + 0.33, u1 - 0.33], [0.90, 1.02], -0.255, FRAME, SURFACE.screen);
      s.plate(0, [u1 - 0.17, u1 - 0.07], [0.68, 0.78], -0.255, WHITE, SURFACE.label);
      for (let i = 0; i < 8; i++) {
        const u = u0 + 0.10 + i * 0.108;
        s.box(0, [u, u + 0.035], [-0.42, -0.385], [0.43, 0.50], CABLE);
        s.box(0, [u + 0.008, u + 0.027], [-0.412, -0.393], [0.26, 0.43], CABLE);
      }
      s.box(0, [u0 + 0.06, u1 - 0.06], [-0.45, -0.36], [0.20, 0.27], ZINC, metal);
      s.box(0, [u1 - 0.16, u1 - 0.09], [-0.44, -0.37], [-0.1, 0.21], CABLE);
    }
    sunshade(s, L, W, [1.34, 1.48], own);
  }
  /** A thin sloping roof, lower at the front. */
  function sunshade(s, L, W, [z0, z1], rgb) {
    const c = rgbBytes(rgb), under = rgbBytes(ZINC), ring = [[0, 0, z0], [L, 0, z0], [L, W, z1], [0, W, z1]];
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
    s.box(0, [0.08, L - 0.08], [-W + 0.08, -0.08], [0.16, 1.22], WHITE, { foot: 0.86 });
    s.box(0, [0, L], [-W, 0], [1.22, 1.32], cssColor(css));
    for (const u of [0.12, L / 2 + 0.01]) {
      const w = L / 2 - 0.13;
      s.box(0, [u, u + w], [-0.08, -0.06], [0.22, 1.16], PALE, { back: false });
      s.plate(0, [u + 0.09, u + w - 0.09], [0.94, 1.08], -0.055, GRILLE, SURFACE.louvre, [1, 4]);
    }
    s.box(0, [L / 2 + 0.05, L / 2 + 0.08], [-0.06, -0.03], [0.58, 0.80], ZINC, metal);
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
    const { length, width, box, plate } = s;
    const CONCRETE = [0.81, 0.80, 0.76], BASEMENT = [0.56, 0.56, 0.53], ROOF = [0.68, 0.685, 0.665], METAL = [0.40, 0.455, 0.44];
    const top = height, plinth = 0.22, eave = top - 0.22;
    s.border(0, 1.25, overlay, GRAVEL, SURFACE.gravel, 0.55);
    s.border(1.25, 1.40, overlay + 0.05, SLAB, SURFACE.concrete);
    box(0, [-0.12, length + 0.12], [-width - 0.12, 0.12], [-0.35, plinth], BASEMENT, { ...concrete, foot: 0.8 });   // plinth, partly buried
    box(0, [0, length], [-width, 0], [plinth, eave], CONCRETE, { ...concrete, foot: 0.9 });
    box(0, [-0.14, length + 0.14], [-width - 0.14, 0.14], [eave, top - 0.06], ROOF, concrete);   // roof slab with overhang
    box(0, [0.12, length - 0.12], [-width + 0.12, -0.12], [top - 0.06, top], ROOF, concrete);    // its raised centre
    for (let side = 0; side < 4; side++) plate(side, [0, side % 2 ? width : length], [eave - 0.05, eave], 0.004, SEAM);   // shadow gap under it
    // the doors, one per compartment, standing 3 cm proud of the front wall
    const doorTop = Math.min(eave - 0.25, 2.25), z0 = plinth + 0.05, h = doorTop - z0;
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
      if (detail) box(0, [left - 0.05, right + 0.05], [0.12, 0.46], [-0.35, plinth * 0.55], SLAB, concrete);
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
  function simpleBox({ length: L, width: W, box, plate }, type, H) {
    const base = Math.min(0.16, H * 0.08), band = H * (type === 'cabinet' ? 0.03 : 0.09);
    box(0, [0, L], [-W, 0], [H - band, H], STORAGE[type], { topKind: type === 'container' ? SURFACE.ribs : SURFACE.paint, topCount: [L / 0.3, 1] });
    box(0, [0, L], [-W, 0], [base, H - band], type === 'pcs' ? PALE : WHITE, { kind: SURFACE.doors, count: [L / 0.85, 1], foot: 0.86 });
    box(0, [0, L], [-W, 0], [0, base], FRAME, { foot: 0.7 });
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

  function container({ at, quad, length: L, width: W, box, plate }, H) {
    const own = STORAGE.container, post = Math.min(0.15, L * 0.1, W * 0.1), base = Math.min(0.17, H * 0.1), band = Math.min(0.2, H * 0.09);
    const cast = Math.min(0.13, base), z0 = base + 0.04, z1 = H - band - 0.03, tall = z1 - z0;
    // roof: a ribbed sheet inside the top rails, with its pressure relief panels
    const roof = rgbBytes(mix(own, WHITE, 0.22)), ribs = Math.min(127, Math.round(L / 0.28)) * 2;
    quad([at(post, post, H - 0.035), at(L - post, post, H - 0.035), at(L - post, W - post, H - 0.035), at(post, W - post, H - 0.035)],
      [roof, roof, roof, roof], SURFACE.ribs, [[0, 0], [ribs, 0], [ribs, 2], [0, 2]]);
    const reliefs = Math.min(12, Math.floor((L - 2 * post) / 1.35)), half = Math.min(0.32, W * 0.16);
    for (let i = 0; i < reliefs; i++) {
      const mid = post + (L - 2 * post) * (i + 0.5) / reliefs;
      box(0, [mid - half, mid + half], [-W / 2 - half, -W / 2 + half], [H - 0.03, H - 0.012], mix(own, WHITE, 0.62));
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
      box(side, [0, post], [-post, 0], [cast, H - cast], WHITE, { foot: 0.84 });
      for (const z of [0, H - cast]) {
        box(side, [0, post + 0.03], [-post - 0.03, 0], [z, z + cast], PALE, metal);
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
        if (i === 1) plate(side, [(a + b) / 2 - 0.1, (a + b) / 2 + 0.1], [z0 + tall * 0.66, z0 + tall * 0.66 + 0.18], 0.005, WHITE, SURFACE.label);
      }
      if (cool) {
        const a = side ? post : L - post - cool;
        box(side, [a + 0.014, a + cool - 0.014], [-0.05, -0.004], [z0, z1], PALE, { back: false, foot: 0.86 });
        plate(side, [a + 0.09, a + cool - 0.09], [z0 + 0.1, z1 - 0.1], 0.001, GRILLE, SURFACE.louvre, [1, (tall - 0.2) / 0.075]);
      }
    }
    // the right end: fans over a grille; the left end: a ribbed double door with its lock rods
    const wide = W - 2 * post, fans = Math.max(1, Math.round(wide)), size = Math.min(wide / fans * 0.86, tall * 0.42);
    box(1, [post + 0.014, W - post - 0.014], [-0.05, 0], [z0, z1], PALE, { back: false, foot: 0.86 });
    for (let i = 0; i < fans; i++) {
      const mid = post + wide * (i + 0.5) / fans;
      plate(1, [mid - size / 2, mid + size / 2], [z1 - 0.1 - size, z1 - 0.1], 0.004, PALE, SURFACE.fan);
    }
    plate(1, [post + 0.14, W - post - 0.14], [z0 + 0.12, z1 - 0.22 - size], 0.004, GRILLE, SURFACE.louvre, [1, (tall - 0.34 - size) / 0.075]);
    for (let i = 0; i < 2; i++) {
      const a = post + 0.014 + i * wide / 2, b = a + wide / 2 - 0.028;
      box(3, [a, b], [-0.05, -0.02], [z0, z1], WHITE, { kind: SURFACE.ribs, count: [Math.max(2, wide / 2 / 0.2), 1], back: false, foot: 0.86 });
      for (const k of [0.25, 0.72]) box(3, [a + (b - a) * k, a + (b - a) * k + 0.035], [-0.02, 0.03], [z0 + 0.04, z1 - 0.04], ZINC, metal);
    }
  }

  /** The battery cabinet, all white, and the PCS: indigo roof and band, large air grilles, a screen. */
  function cabinet({ length: L, width: W, box, plate }, type, H) {
    const pcs = type === 'pcs', own = STORAGE[type], body = pcs ? PALE : WHITE, inset = 0.03;
    const base = Math.min(0.12, H * 0.08), cap = Math.min(pcs ? 0.2 : 0.09, H * 0.12), z0 = base + 0.02, z1 = H - cap - 0.025, tall = z1 - z0;
    box(0, [0, L], [-W, 0], [H - cap, H], own);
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
      if (pcs ? i === 0 : i % 3 === 0) plate(side, [mid - w * 0.2, mid + w * 0.2], [z0 + tall * 0.74, z0 + tall * 0.74 + Math.min(0.24, w * 0.3)], 0.004, FRAME, SURFACE.screen);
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
