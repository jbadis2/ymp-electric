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
    removed: state.removed, assignments: layout?.allocation?.assignments,
  };
}

const SOIL = [0.27, 0.29, 0.23];
const ROAD = [0.34, 0.35, 0.35];
const EDGE = [0.98, 0.77, 0.33];
const PANEL = [0.15, 0.31, 0.51];
const FRAME = [0.08, 0.13, 0.20];
const SUPPORT = [0.58, 0.63, 0.68];
const shade = (color, f) => color.map((i) => i * f);
export const TERRAIN_VERTEX_BYTES = 16;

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

// Three float32 coordinates followed by RGB and a normalized byte marking
// vertices that move when the mounting clearance changes.
function meshWriter() {
  let bytes = new Uint8Array(4096);
  let coords = new Float32Array(bytes.buffer);
  let offset = 0;
  return {
    vertex(x, y, z, rgb, lifted) {
      if (offset === bytes.length) {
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
  const soil = rgbBytes(SOIL), roadColor = rgbBytes(ROAD), edge = rgbBytes(EDGE);
  const panel = rgbBytes(PANEL), frame = rgbBytes(FRAME), support = rgbBytes(SUPPORT);
  const inverterColors = new Map();
  const vertex = (buffer, [px, py, pz], rgb, lifted = false) => {
    const height = pz - z;
    low = Math.min(low, height);
    if (lifted) raisedHigh = Math.max(raisedHigh, height);
    else high = Math.max(high, height);
    buffer.vertex(px - x, py - y, height, rgb, lifted);
  };
  const face = (ring, rgb, lifted) => {
    for (let i = 1; i < ring.length - 1; i++) {
      vertex(triangles, ring[0], rgb, lifted);
      vertex(triangles, ring[i], rgb, lifted);
      vertex(triangles, ring[i + 1], rgb, lifted);
    }
  };
  const line = (a, b, rgb, lifted) => {
    vertex(lines, a, rgb, lifted);
    vertex(lines, b, rgb, lifted);
  };
  const outline = (ring, rgb, lifted) => ring.forEach((point, i) => line(point, ring[(i + 1) % ring.length], rgb, lifted));
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    for (const triangle of terrain.cell(i, j)) {
      const [a, b, c] = triangle;
      const dx = (a[1] === b[1] ? b[2] - a[2] : b[2] - c[2]) / terrain.dx;
      const dy = (a[1] === b[1] ? c[2] - b[2] : c[2] - a[2]) / terrain.dy;
      const light = (1 + 0.55 * dx - 0.6 * dy) / Math.hypot(dx, dy, 1);
      const tone = 0.74 + 0.30 * Math.max(0, light);
      face(triangle, rgbBytes(shade([0.49, 0.57, 0.41], tone)));
    }
  }
  const groundLow = low, groundHigh = high;
  const base = groundLow + z - Math.max(2, (groundHigh - groundLow) * 0.07);
  const side = (a, b) => face([a, b, [b[0], b[1], base], [a[0], a[1], base]], soil);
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
    let top;
    const onTable = (point) => [...point, top(point)];
    for (const { key, corners } of table.modules) {
      if (design.removed.has(key)) continue;
      top ??= tableSurface(table.corners, design.tilt, 0, terrain);
      const inverter = design.assignments?.get(key)?.inverter;
      let rgb = panel;
      if (inverter != null && inverter >= 0) {
        if (!inverterColors.has(inverter)) inverterColors.set(inverter, color(inverterColor(inverter)));
        rgb = inverterColors.get(inverter);
      }
      const surface = corners.map(onTable);
      face(surface, rgb, true);
      outline(surface.map(([px, py, pz]) => [px, py, pz + 0.009]), frame, true);
    }
    if (!top) continue;
    const [a, b, c, d] = table.corners;
    for (const along of [0.19, 0.81]) for (const depth of [0.18, 0.82]) {
      const p = lerpPoint(lerpPoint(a, b, along), lerpPoint(d, c, along), depth);
      vertex(lines, [...p, terrain.height(p)], support);
      vertex(lines, onTable(p), support, true);
    }
  }
  for (const { point, color: css } of design.equipment) {
    const [a, b] = point, h = terrain.height(point);
    const size = 0.68;
    const bottom = [[a - size, b - size], [a + size, b - size], [a + size, b + size], [a - size, b + size]].map((p) => [...p, h]);
    const lid = bottom.map(([px, py, pz]) => [px, py, pz + 1.25]);
    const rgb = color(css);
    face(lid, rgb);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const sideColor = [0, 1, 2].map((channel) => Math.round(rgb[channel] * (i % 2 ? 0.65 : 0.82)));
      face([bottom[i], bottom[j], lid[j], lid[i]], sideColor);
    }
    outline(lid.map(([px, py, pz]) => [px, py, pz + 0.012]), frame);
  }
  return {
    triangles: triangles.data(), lines: lines.data(),
    width: e - w, height: n - s, low, high, raisedHigh,
    relief: groundHigh - groundLow,
  };
}
