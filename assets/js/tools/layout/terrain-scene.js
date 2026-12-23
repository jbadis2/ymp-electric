import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { boundsOf, clipGround, groundUnder, lerpPoint, tableSurface } from './terrain.js?v=__BUILD__';
import { COMPARTMENTS } from './substation.js?v=__BUILD__';
import { storageCorners } from './storage.js?v=__BUILD__';

export function terrainDesign(state, layout, electrical, frame) {
  const local = (ring) => ring.map((point) => frame.toLocal(...point));
  const sites = state.sites.map(local);
  const roads = geographicRoads(state.roads, state.sites, state.origin).roads.flatMap(({ body }) => body.map(local));
  const inverters = (electrical?.inverters || []).filter(({ point }) => point)
    .map(({ inverter, point, color }) => ({ point: frame.toLocal(...point), color, inverter }));
  const tables = layout?.result.tables || [];
  const equipment = electrical?.outlet
    ? [...inverters, { point: frame.toLocal(...electrical.outlet), color: '#c8f03c' }]
    : inverters;
  const substations = (electrical?.substations || []).map(({ corners, height }) => ({ corners: local(corners), height }));
  const storage = (state.storage || []).map((item) => ({ type: item.type, corners: local(storageCorners(item)), height: item.height }));
  const [w, s, e, n] = boundsOf([...sites, ...roads, equipment.map(({ point }) => point), ...tables.map(({ corners }) => corners),
    ...substations.map(({ corners }) => corners), ...storage.map(({ corners }) => corners)]);
  const pad = Math.max(5, Math.max(e - w, n - s) * 0.10);
  return {
    sites, roads, equipment, tables, substations, storage, bounds: [w - pad, s - pad, e + pad, n + pad],
    projectBounds: [w, s, e, n], tilt: layout?.params.tilt ?? 0,
    latitude: frame.toLonLat(0, 0)[1], azimuth: layout?.params.azimuth ?? 0,
    removed: state.removed, assignments: layout?.manualAssignments,
  };
}

const GRASS = [0.36, 0.50, 0.27];
const SOIL = [0.31, 0.29, 0.23];
const BASE = [0.21, 0.23, 0.20];
const ROAD = [0.30, 0.32, 0.33];
const EDGE = [0.78, 0.94, 0.24];
const GRAVEL = [0.58, 0.57, 0.53];
const PANEL = [0.07, 0.12, 0.20];
const SUPPORT = [0.62, 0.66, 0.68];
const STORAGE = { container: [0.34, 0.60, 0.57], cabinet: [0.85, 0.88, 0.87], pcs: [0.42, 0.47, 0.70] };
const UV = [[0, 0], [255, 0], [255, 255], [0, 255]];
const rise = ([x, y, z], h) => [x, y, z + h];
export const TERRAIN_VERTEX_BYTES = 20;

/**
 * Direction toward the sun in the local frame (x east, y north, z up): a
 * mid-morning sun at the equinox, slightly east of the way the tables face
 * (azimuth 0° south, +90° west), so the rows show light and shaded sides.
 */
export function sunDirection(latitude = 38, azimuth = 0) {
  const toward = (azimuth - 35) * Math.PI / 180;
  const lat = Math.abs(latitude) * Math.PI / 180;
  const elevation = Math.asin(Math.max(Math.sin(0.35), Math.min(Math.sin(1.13), Math.cos(lat) * Math.cos(0.61))));
  const flat = Math.cos(elevation);
  return [-Math.sin(toward) * flat, -Math.cos(toward) * flat, Math.sin(elevation)];
}

function colorReader() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  return (css) => {
    if (!cache.has(css)) {
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      cache.set(css, ctx.getImageData(0, 0, 1, 1).data);
    }
    return cache.get(css);
  };
}

// XYZ, RGB + lift flag, and UV + surface type for the fragment shader.
function meshWriter() {
  let bytes = new Uint8Array(4096);
  let coords = new Float32Array(bytes.buffer);
  let offset = 0;
  return {
    vertex(x, y, z, rgb, lifted, [u, v], material) {
      if (offset + TERRAIN_VERTEX_BYTES > bytes.length) {
        const next = new Uint8Array(bytes.length * 2);
        next.set(bytes);
        bytes = next;
        coords = new Float32Array(bytes.buffer);
      }
      const i = offset / Float32Array.BYTES_PER_ELEMENT;
      coords[i] = x;
      coords[i + 1] = y;
      coords[i + 2] = z;
      bytes[offset + 12] = rgb[0];
      bytes[offset + 13] = rgb[1];
      bytes[offset + 14] = rgb[2];
      bytes[offset + 15] = lifted ? 255 : 0;
      bytes[offset + 16] = u;
      bytes[offset + 17] = v;
      bytes[offset + 18] = material;
      offset += TERRAIN_VERTEX_BYTES;
    },
    data: () => bytes.subarray(0, offset),
  };
}

const rgbBytes = (rgb) => rgb.map((value) => Math.round(Math.max(0, Math.min(1, value)) * 255));

export function terrainScene(terrain, design) {
  const [w, s, e, n] = terrain.bounds;
  const x = (w + e) / 2, y = (s + n) / 2, z = terrain.height([x, y]);
  const triangles = meshWriter(), lines = meshWriter();
  let low = Infinity, high = -Infinity, raisedHigh = -Infinity;
  let readColor;
  const color = (css) => (readColor ??= colorReader())(css);
  const roadColor = rgbBytes(ROAD), edge = rgbBytes(EDGE);
  const panel = rgbBytes(PANEL);
  const inverterColors = new Map();
  const vertex = (buffer, [px, py, pz], rgb, lifted = false, uv = UV[0], material = 0) => {
    const height = pz - z;
    low = Math.min(low, height);
    if (lifted) raisedHigh = Math.max(raisedHigh, height);
    else high = Math.max(high, height);
    buffer.vertex(px - x, py - y, height, rgb, lifted, uv, material);
  };
  const face = (ring, rgb, lifted, material, uv = UV) => {
    for (let i = 1; i < ring.length - 1; i++) {
      vertex(triangles, ring[0], rgb, lifted, uv[0], material);
      vertex(triangles, ring[i], rgb, lifted, uv[i], material);
      vertex(triangles, ring[i + 1], rgb, lifted, uv[i + 1], material);
    }
  };
  const line = (a, b, rgb, lifted) => {
    vertex(lines, a, rgb, lifted);
    vertex(lines, b, rgb, lifted);
  };
  const solid = (bottom, top, rgb, topLifted, bottomLifted) => {
    face(top, rgb, topLifted);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      vertex(triangles, bottom[i], rgb, bottomLifted);
      vertex(triangles, bottom[j], rgb, bottomLifted);
      vertex(triangles, top[j], rgb, topLifted);
      vertex(triangles, bottom[i], rgb, bottomLifted);
      vertex(triangles, top[j], rgb, topLifted);
      vertex(triangles, top[i], rgb, topLifted);
    }
  };
  const grass = rgbBytes(GRASS);
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    for (const triangle of terrain.cell(i, j)) face(triangle, grass, false, 1);
  }
  const groundLow = low, groundHigh = high;
  const base = groundLow + z - Math.max(2, (groundHigh - groundLow) * 0.07);
  const soil = rgbBytes(SOIL), bedrock = rgbBytes(BASE);
  const side = (a, b) => {
    const toe = ([px, py]) => [px, py, base];
    const lip = (point) => rise(point, -0.48);
    face([a, b, lip(b), lip(a)], soil);
    face([lip(a), lip(b), toe(b), toe(a)], bedrock);
  };
  for (let i = 0; i < terrain.columns; i++) {
    side(terrain.point(i, 0), terrain.point(i + 1, 0));
    side(terrain.point(i, terrain.rows), terrain.point(i + 1, terrain.rows));
  }
  for (let j = 0; j < terrain.rows; j++) {
    side(terrain.point(0, j), terrain.point(0, j + 1));
    side(terrain.point(terrain.columns, j), terrain.point(terrain.columns, j + 1));
  }
  const overlay = Math.max(0.06, Math.max(e - w, n - s) * 0.00006);
  for (const road of design.roads) for (const triangle of terrain.trianglesUnder(road)) {
    face(clipGround(triangle, road).map(([a, b, h]) => [a, b, h + overlay]), roadColor);
  }
  for (const ring of design.sites) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const count = Math.ceil(2 * Math.hypot((b[0] - a[0]) / terrain.dx, (b[1] - a[1]) / terrain.dy));
    const onGround = (point) => [...point, terrain.height(point) + 2 * overlay];
    let start = onGround(a);
    for (let k = 1; k <= count; k++) {
      const end = onGround(lerpPoint(a, b, k / count));
      line(start, end, edge);
      start = end;
    }
  }
  for (const table of design.tables) {
    const [a, b, c, d] = table.corners;
    const at = (u, v) => lerpPoint(lerpPoint(a, b, u), lerpPoint(d, c, u), v);
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]), depth = Math.hypot(d[0] - a[0], d[1] - a[1]);
    const postU = 0.045 / width, postV = 0.045 / depth;
    const rackFootprint = (u0, v0, u1, v1) => [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    let top;
    let active = 0;
    const onTable = (point) => [...point, top(point)];
    for (const { key, corners } of table.modules) {
      if (design.removed.has(key)) continue;
      active++;
      top ??= tableSurface(table.corners, design.tilt, 0, terrain);
      const inverter = design.assignments?.get(key)?.inverter;
      let rgb = panel;
      if (inverter != null && inverter >= 0) {
        if (!inverterColors.has(inverter)) {
          const tint = color(inverterColor(inverter));
          inverterColors.set(inverter, panel.map((channel, i) => Math.round(channel * 0.65 + tint[i] * 0.35)));
        }
        rgb = inverterColors.get(inverter);
      }
      const surface = corners.map(onTable);
      const length = (p) => Math.hypot(...p.map((coordinate, i) => coordinate - surface[0][i]));
      face(surface, rgb, true, length(surface[1]) <= length(surface[3]) ? 2 : 3);
    }
    if (!top) continue;
    if (active === table.modules.length) {
      // Fade a contact shadow along the grade beneath each complete rack.
      const padU = Math.min(0.12, 0.55 / width), padV = Math.min(0.16, 0.65 / depth);
      const shadow = rackFootprint(-padU, -padV, 1 + padU, 1 + padV);
      const [p, q, , r] = shadow;
      const uv = ([px, py]) => {
        const tx = px - p[0], ty = py - p[1];
        const project = ([endX, endY]) => {
          const dx = endX - p[0], dy = endY - p[1];
          return Math.round(255 * Math.max(0, Math.min(1, (tx * dx + ty * dy) / (dx * dx + dy * dy))));
        };
        return [project(q), project(r)];
      };
      for (const triangle of terrain.trianglesUnder(shadow)) {
        const ring = clipGround(triangle, shadow);
        face(ring.map((p) => rise(p, overlay * 0.4)), [17, 26, 19], false, 4, ring.map(uv));
      }
    }
    // Rails and posts make height visible even on flat sites.
    const steel = rgbBytes(SUPPORT);
    for (const v of [0.19, 0.81]) {
      const rail = rackFootprint(0.01, v - postV, 0.99, v + postV).map(onTable);
      solid(rail.map((p) => rise(p, -0.13)), rail.map((p) => rise(p, -0.035)), steel, true, true);
      for (const u of [0.19, 0.81]) {
        const foot = rackFootprint(u - postU, v - postV, u + postU, v + postV);
        solid(foot.map((p) => [...p, terrain.height(p)]), foot.map((p) => rise(onTable(p), -0.08)), steel, true, false);
      }
    }
  }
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
  return {
    triangles: triangles.data(), lines: lines.data(),
    width: e - w, height: n - s, low, high, raisedHigh,
    relief: groundHigh - groundLow, sun: sunDirection(design.latitude, design.azimuth),
  };
}
