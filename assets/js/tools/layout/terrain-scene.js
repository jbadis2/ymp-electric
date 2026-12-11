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

function colorReader() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  return (css) => {
    if (!cache.has(css)) {
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      cache.set(css, Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (n) => n / 255));
    }
    return cache.get(css);
  };
}

export function terrainScene(terrain, design, clearance) {
  const [w, s, e, n] = terrain.bounds;
  const x = (w + e) / 2, y = (s + n) / 2, z = terrain.height([x, y]);
  const triangles = [], lines = [];
  let low = Infinity, high = -Infinity;
  const color = colorReader();
  const add = (buffer, points, rgb) => {
    for (const [px, py, pz] of points) {
      low = Math.min(low, pz - z);
      high = Math.max(high, pz - z);
      buffer.push(px - x, py - y, pz - z, ...rgb);
    }
  };
  const face = (ring, rgb) => {
    for (let i = 1; i < ring.length - 1; i++) add(triangles, [ring[0], ring[i], ring[i + 1]], rgb);
  };
  const outline = (ring, rgb) => ring.forEach((point, i) => add(lines, [point, ring[(i + 1) % ring.length]], rgb));
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    for (const triangle of terrain.cell(i, j)) {
      const [a, b, c] = triangle;
      const dx = (a[1] === b[1] ? b[2] - a[2] : b[2] - c[2]) / terrain.dx;
      const dy = (a[1] === b[1] ? c[2] - b[2] : c[2] - a[2]) / terrain.dy;
      const light = (1 + 0.55 * dx - 0.6 * dy) / Math.hypot(dx, dy, 1);
      const tone = 0.74 + 0.30 * Math.max(0, light);
      face(triangle, shade([0.49, 0.57, 0.41], tone));
    }
  }
  const groundLow = low, groundHigh = high;
  const base = groundLow + z - Math.max(2, (groundHigh - groundLow) * 0.07);
  const side = (a, b) => face([a, b, [b[0], b[1], base], [a[0], a[1], base]], SOIL);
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
    face(clipGround(triangle, road).map(([a, b, h]) => [a, b, h + overlay]), ROAD);
  }
  for (const ring of design.sites) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const count = Math.ceil(2 * Math.hypot((b[0] - a[0]) / terrain.dx, (b[1] - a[1]) / terrain.dy));
    const onGround = (point) => [...point, terrain.height(point) + 2 * overlay];
    for (let k = 0; k < count; k++) add(lines, [onGround(lerpPoint(a, b, k / count)), onGround(lerpPoint(a, b, (k + 1) / count))], EDGE);
  }
  for (const table of design.tables) {
    const modules = table.modules.filter(({ key }) => !design.removed.has(key));
    if (!modules.length) continue;
    const top = tableSurface(table.corners, design.tilt, clearance, terrain);
    const onTable = (point) => [...point, top(point)];
    for (const { key, corners } of modules) {
      const inverter = design.assignments?.get(key)?.inverter;
      const rgb = inverter == null || inverter < 0 ? PANEL : color(inverterColor(inverter));
      face(corners.map(onTable), rgb);
      outline(corners.map((point) => [...point, top(point) + 0.009]), FRAME);
    }
    const [a, b, c, d] = table.corners;
    for (const along of [0.19, 0.81]) for (const depth of [0.18, 0.82]) {
      const p = lerpPoint(lerpPoint(a, b, along), lerpPoint(d, c, along), depth);
      add(lines, [[...p, terrain.height(p)], onTable(p)], SUPPORT);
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
      face([bottom[i], bottom[j], lid[j], lid[i]], shade(rgb, i % 2 ? 0.65 : 0.82));
    }
    outline(lid.map(([px, py, pz]) => [px, py, pz + 0.012]), FRAME);
  }
  return {
    triangles: new Float32Array(triangles), lines: new Float32Array(lines),
    span: Math.hypot(e - w, n - s, high - low) / 2, centreZ: (low + high) / 2,
    relief: groundHigh - groundLow,
  };
}
