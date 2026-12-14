import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { geographicRoads } from './roads.js?v=__BUILD__';
import { boundsOf, clipGround, lerpPoint, tableSurface } from './terrain.js?v=__BUILD__';

export function terrainDesign(state, layout, electrical, frame) {
  const local = (ring) => ring.map((point) => frame.toLocal(...point));
  const sites = state.sites.map(local);
  const roads = geographicRoads(state.roads, state.sites, state.origin).flatMap(({ body }) => body.map(local));
  const inverters = (electrical?.inverters || []).filter(({ point }) => point)
    .map(({ inverter, point, color }) => ({ point: frame.toLocal(...point), color, inverter }));
  const tables = layout?.result.tables || [];
  const equipment = electrical?.outlet
    ? [...inverters, { point: frame.toLocal(...electrical.outlet), color: '#e8b34d' }]
    : inverters;
  const [w, s, e, n] = boundsOf([...sites, ...roads, equipment.map(({ point }) => point), ...tables.map(({ corners }) => corners)]);
  const pad = Math.max(5, Math.max(e - w, n - s) * 0.10);
  return {
    sites, roads, equipment, tables, bounds: [w - pad, s - pad, e + pad, n + pad],
    projectBounds: [w, s, e, n], tilt: layout?.params.tilt ?? 0,
    removed: state.removed, assignments: layout?.manualAssignments,
  };
}

const GRASS = [0.43, 0.52, 0.35];
const SOIL = [0.31, 0.29, 0.23];
const BASE = [0.21, 0.23, 0.20];
const ROAD = [0.30, 0.32, 0.33];
const EDGE = [0.94, 0.76, 0.45];
const PANEL = [0.13, 0.25, 0.38];
const SUPPORT = [0.46, 0.51, 0.53];
const shade = (color, f) => color.map((i) => i * f);
const UV = [[0, 0], [255, 0], [255, 255], [0, 255]];
const rise = ([x, y, z], h) => [x, y, z + h];
export const TERRAIN_VERTEX_BYTES = 20;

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
      const side = rgb.map((channel) => Math.round(channel * [0.78, 0.57, 0.64, 0.86][i]));
      vertex(triangles, bottom[i], side, bottomLifted);
      vertex(triangles, bottom[j], side, bottomLifted);
      vertex(triangles, top[j], side, topLifted);
      vertex(triangles, bottom[i], side, bottomLifted);
      vertex(triangles, top[j], side, topLifted);
      vertex(triangles, top[i], side, topLifted);
    }
  };
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    for (const triangle of terrain.cell(i, j)) {
      const [a, b, c] = triangle;
      const dx = (a[1] === b[1] ? b[2] - a[2] : b[2] - c[2]) / terrain.dx;
      const dy = (a[1] === b[1] ? c[2] - b[2] : c[2] - a[2]) / terrain.dy;
      const light = (1 + 0.55 * dx - 0.6 * dy) / Math.hypot(dx, dy, 1);
      const tone = 0.69 + 0.34 * Math.max(0, light);
      face(triangle, rgbBytes(shade(GRASS, tone)), false, 1);
    }
  }
  const groundLow = low, groundHigh = high;
  const base = groundLow + z - Math.max(2, (groundHigh - groundLow) * 0.07);
  const side = (a, b, light) => {
    const toe = ([px, py]) => [px, py, base];
    const lip = (point) => rise(point, -0.48);
    face([a, b, lip(b), lip(a)], rgbBytes(shade(SOIL, light)));
    face([lip(a), lip(b), toe(b), toe(a)], rgbBytes(shade(BASE, light)));
  };
  for (let i = 0; i < terrain.columns; i++) {
    side(terrain.point(i, 0), terrain.point(i + 1, 0), 0.97);
    side(terrain.point(i, terrain.rows), terrain.point(i + 1, terrain.rows), 0.78);
  }
  for (let j = 0; j < terrain.rows; j++) {
    side(terrain.point(0, j), terrain.point(0, j + 1), 1.08);
    side(terrain.point(terrain.columns, j), terrain.point(terrain.columns, j + 1), 0.87);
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
  return {
    triangles: triangles.data(), lines: lines.data(),
    width: e - w, height: n - s, low, high, raisedHigh,
    relief: groundHigh - groundLow,
  };
}
