import { clipGround, groundUnder, lerpPoint } from './terrain.js?v=__BUILD__';
import { COMPARTMENTS } from './substation.js?v=__BUILD__';
import { rgbBytes, rise } from './scene-kit.js?v=__BUILD__';

const GRAVEL = [0.58, 0.57, 0.53];
const STORAGE = { container: [0.34, 0.60, 0.57], cabinet: [0.85, 0.88, 0.87], pcs: [0.42, 0.47, 0.70] };

/** PV Layout 3D: inverters, substations, batteries and PCS. */
export function addEquipment({ face, line, solid, color }, terrain, design, overlay) {
  for (const { point, color: css } of design.equipment) {
    const [a, b] = point, h = terrain.height(point);
    const size = 0.68;
    const bottom = [[a - size, b - size], [a + size, b - size], [a + size, b + size], [a - size, b + size]].map((p) => [...p, h]);
    const at = (over) => bottom.map((p) => rise(p, over));
    const cap = color(css);
    solid(bottom, at(0.16), rgbBytes([0.36, 0.39, 0.40]));
    solid(at(0.16), at(1.13), rgbBytes([0.75, 0.78, 0.78]));
    solid(at(1.13), at(1.25), cap);
    for (const z of [0.48, 0.57, 0.66]) {
      line([a - 0.36, b - size - 0.005, h + z], [a + 0.36, b - size - 0.005, h + z], rgbBytes([0.28, 0.31, 0.32]));
    }
  }
  for (const station of design.substations || []) kiosk(station);
  for (const item of design.storage || []) storageBox(item);
  /**
   * A prefabricated concrete station on its plinth: walls, a roof slab that
   * overhangs a little, metal doors on the front for the MV, transformer and
   * LV compartments (the transformer's louvred), a vent grille at the back.
   */
  function kiosk({ corners, height }) {
    const [a, b, , d] = corners;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), width = Math.hypot(d[0] - a[0], d[1] - a[1]);
    if (!(length > 0.1 && width > 0.1)) return;
    const U = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], V = [(d[0] - a[0]) / width, (d[1] - a[1]) / width];
    const at = (u, v) => [a[0] + U[0] * u + V[0] * v, a[1] + U[1] * u + V[1] * v];
    const ground = Math.min(...[...corners, at(length / 2, width / 2)].map((p) => terrain.height(p)));
    const apron = [at(-1.2, -1.6), at(length + 1.2, -1.6), at(length + 1.2, width + 1.0), at(-1.2, width + 1.0)];
    for (const triangle of terrain.trianglesUnder(apron)) {
      face(clipGround(triangle, apron).map(([px, py, h]) => [px, py, h + overlay]), rgbBytes(GRAVEL));
    }
    const box = (u0, v0, u1, v1, z0, z1, rgb) => {
      const ring = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
      solid(ring.map((p) => [...p, ground + z0]), ring.map((p) => [...p, ground + z1]), rgbBytes(rgb));
    };
    const top = height, plinth = 0.22, eave = top - 0.22;
    const CONCRETE = [0.80, 0.79, 0.74], BASEMENT = [0.55, 0.55, 0.52], ROOF = [0.60, 0.61, 0.58];
    const METAL = [0.44, 0.49, 0.47], GRILLE = [0.30, 0.33, 0.32], SLOT = rgbBytes([0.18, 0.20, 0.19]);
    box(-0.12, -0.12, length + 0.12, width + 0.12, -0.35, plinth, BASEMENT);       // plinth, partly buried
    box(0, 0, length, width, plinth, eave, CONCRETE);                              // walls
    box(-0.14, -0.14, length + 0.14, width + 0.14, eave, top - 0.06, ROOF);         // roof slab with overhang
    box(0.12, 0.12, length - 0.12, width - 0.12, top - 0.06, top, ROOF);            // its raised centre
    // the doors, one per compartment, standing 3 cm proud of the front wall
    const doorTop = Math.min(eave - 0.25, 2.25), louvres = [];
    let u = 0;
    COMPARTMENTS.forEach((share, i) => {
      const span = share * length, mid = u + span / 2;
      const doorWidth = Math.min(span - 0.3, i === 1 ? 1.9 : 1.1);
      if (doorWidth > 0.3) {
        box(mid - doorWidth / 2, -0.03, mid + doorWidth / 2, 0, plinth + 0.05, doorTop, METAL);
        if (i === 1) {
          // double doors with louvres for the transformer's air
          line([...at(mid, -0.035), ground + plinth + 0.05], [...at(mid, -0.035), ground + doorTop], SLOT);
          for (let z = plinth + 0.25; z < doorTop - 0.15; z += 0.11) louvres.push([mid - doorWidth / 2 + 0.1, mid + doorWidth / 2 - 0.1, z]);
        } else {
          line([...at(mid + doorWidth / 2 - 0.12, -0.035), ground + Math.min(1.05, doorTop - 0.3)], [...at(mid + doorWidth / 2 - 0.12, -0.035), ground + Math.min(1.2, doorTop - 0.15)], SLOT);
          for (const z of [doorTop - 0.45, doorTop - 0.34, doorTop - 0.23]) louvres.push([mid - doorWidth / 2 + 0.15, mid + doorWidth / 2 - 0.15, z]);
        }
      }
      u += span;
    });
    for (const [u0, u1, z] of louvres) line([...at(u0, -0.035), ground + z], [...at(u1, -0.035), ground + z], SLOT);
    // the vent grille at the back of the transformer compartment
    const t0 = COMPARTMENTS[0] * length, t1 = t0 + COMPARTMENTS[1] * length, grille = Math.min(1.2, (t1 - t0) - 0.4);
    if (grille > 0.3) {
      const mid = (t0 + t1) / 2;
      box(mid - grille / 2, width, mid + grille / 2, width + 0.03, eave - 0.85, eave - 0.2, GRILLE);
      for (let z = eave - 0.78; z < eave - 0.25; z += 0.09) line([...at(mid - grille / 2 + 0.06, width + 0.035), ground + z], [...at(mid + grille / 2 - 0.06, width + 0.035), ground + z], SLOT);
    }
    // the edges of the walls, so the block reads from any side
    const edge = rgbBytes([0.36, 0.37, 0.34]);
    for (const [pu, pv] of [[0, 0], [length, 0], [length, width], [0, width]]) line([...at(pu, pv), ground + plinth], [...at(pu, pv), ground + eave], edge);
  }
  /**
   * A battery container, cabinet or PCS: a box of exactly its length, width and height on the
   * lowest ground under it. The colour and the lines on its long sides tell the types apart:
   * the ribs of a container, the doors of a cabinet, the air louvres of a PCS.
   */
  function storageBox({ type, corners, height }) {
    const ground = groundUnder(corners, terrain), ink = rgbBytes([0.16, 0.20, 0.21]);
    const bottom = corners.map((p) => [...p, ground]), top = corners.map((p) => [...p, ground + height]);
    solid(bottom, top, rgbBytes(STORAGE[type]));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      line(bottom[i], bottom[j], ink);
      line(top[i], top[j], ink);
      line(bottom[i], top[i], ink);
    }
    const [a, b, c, d] = corners;
    for (const [from, to, across] of [[a, b, d], [c, d, b]]) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]), width = Math.hypot(across[0] - from[0], across[1] - from[1]);
      // 1 cm in front of the wall, so the lines show
      const out = [0, 1].map((k) => (from[k] - across[k]) / width * 0.01);
      const at = (u, h) => { const [x0, y0] = lerpPoint(from, to, u); return [x0 + out[0], y0 + out[1], ground + h * height]; };
      if (type === 'pcs') for (let h = 0.5; h < 0.9; h += 0.05) line(at(0.12, h), at(0.88, h), ink);
      else {
        const parts = Math.max(2, Math.round(length / (type === 'container' ? 0.3 : 0.7)));
        for (let i = 1; i < parts; i++) line(at(i / parts, 0.05), at(i / parts, 0.95), ink);
      }
    }
  }
}
