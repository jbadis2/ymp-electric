import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { boundsOf } from './terrain.js?v=__BUILD__';
import { storageCorners } from './storage.js?v=__BUILD__';
import { gateLines, isObject } from './site-objects.js?v=__BUILD__';
import { MATERIAL, rgbBytes, sceneKit } from './scene-kit.js?v=__BUILD__';
import { addTables } from './scene-tables.js?v=__BUILD__';
import { addEquipment } from './scene-equipment.js?v=__BUILD__';
import { addObjects, objectBlock } from './scene-objects.js?v=__BUILD__';
import { addRoads, addSites } from './scene-roads.js?v=__BUILD__';
import { addFence } from './scene-fence.js?v=__BUILD__';

export { TERRAIN_VERTEX_BYTES } from './scene-kit.js?v=__BUILD__';

export function terrainDesign(state, layout, electrical, frame) {
  const local = (ring) => ring.map((point) => frame.toLocal(...point));
  const sites = state.sites.map(local);
  const network = geographicRoads(state.roads, state.sites, state.origin);
  const roads = network.roads.flatMap(({ body }) => body.map(local));
  const roadEnds = network.roads.flatMap(({ axis }) => (axis.length ? local([axis[0], axis.at(-1)]) : []));
  const roadSurfaces = network.surfaces.map(({ width, outlined, body, lines }) => ({
    width, outlined, body: body.map(local), lines: lines.map((line) => ({ ...line, points: local(line.points) })),
  }));
  const inverters = (electrical?.inverters || []).filter(({ point }) => point)
    .map(({ inverter, point, color }) => ({ point: frame.toLocal(...point), color, inverter }));
  const tables = layout?.result.tables || [];
  const equipment = electrical?.outlet
    ? [...inverters, { point: frame.toLocal(...electrical.outlet), color: '#c8f03c' }]
    : inverters;
  const substations = (electrical?.substations || []).map(({ corners, height }) => ({ corners: local(corners), height }));
  const all = state.storage || [];
  const storage = all.filter((item) => !isObject(item)).map((item) => ({ type: item.type, corners: local(storageCorners(item)), height: item.height }));
  // the site equipment (site-objects.js), and the two ends of each gate for the fence
  const objects = all.filter(isObject).map((item) => ({
    type: item.type, corners: local(storageCorners(item)), length: item.length, width: item.width, height: item.height, ...(item.option && { option: item.option }),
  }));
  const gates = gateLines(all, frame.toLocal);
  const [w, s, e, n] = boundsOf([...sites, ...roads, equipment.map(({ point }) => point), ...tables.map(({ corners }) => corners),
    ...substations.map(({ corners }) => corners), ...storage.map(({ corners }) => corners), ...objects.map(({ corners }) => corners)]);
  const pad = Math.max(5, Math.max(e - w, n - s) * 0.10);
  return {
    sites, roads, roadSurfaces, roadEnds, equipment, tables, substations, storage, objects, gates, bounds: [w - pad, s - pad, e + pad, n + pad],
    projectBounds: [w, s, e, n], tilt: layout?.params.tilt ?? 0,
    latitude: frame.toLonLat(0, 0)[1], azimuth: layout?.params.azimuth ?? 0,
    removed: state.removed, assignments: layout?.manualAssignments,
  };
}

const GRASS = [0.425, 0.468, 0.278];
const SOIL = [0.42, 0.36, 0.28];

/**
 * Direction toward the sun in the local frame (x east, y north, z up): a
 * mid-afternoon sun at the equinox, west of the way the tables face (azimuth 0°
 * south, +90° west): from the opening view its shadows fall across the picture.
 */
export function sunDirection(latitude = 38, azimuth = 0) {
  const toward = (azimuth + 42) * Math.PI / 180;
  const lat = Math.abs(latitude) * Math.PI / 180;
  const elevation = Math.asin(Math.max(Math.sin(0.35), Math.min(Math.sin(1.13), Math.cos(lat) * Math.cos(0.73))));
  const flat = Math.cos(elevation);
  return [-Math.sin(toward) * flat, -Math.cos(toward) * flat, Math.sin(elevation)];
}

/** The heights of the ground as the renderer reads them: from the middle, row by row from the south-west. */
function groundGrid({ bounds: [w, s], columns, rows, dx, dy, point }, [x, y, z]) {
  const heights = new Float32Array((columns + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) heights[j * (columns + 1) + i] = point(i, j)[2] - z;
  return { west: w - x, south: s - y, dx, dy, columns, rows, heights };
}

/** The equipment one cannot walk through, as upright blocks from the middle of the scene. */
function thingsOf({ storage = [], substations = [], objects = [] }, terrain, [x, y, z]) {
  return [...storage, ...substations, ...objects.map(objectBlock)].map(({ corners, height }) => {
    const ground = corners.map((corner) => terrain.height(corner) - z);
    const turn = corners.reduce((sum, [a, b], i) => { const [u, v] = corners[(i + 1) % corners.length]; return sum + a * v - u * b; }, 0);
    const outline = corners.map(([a, b]) => [a - x, b - y]);
    return { corners: turn < 0 ? outline.reverse() : outline, low: Math.min(...ground), high: Math.max(...ground) + height };
  });
}

export function terrainScene(terrain, design) {
  const [w, s, e, n] = terrain.bounds;
  const x = (w + e) / 2, y = (s + n) / 2, z = terrain.height([x, y]);
  const kit = sceneKit([x, y, z]);
  const { face } = kit;
  const grass = rgbBytes(GRASS);
  // The slope at each grid point goes in the UV, so the ground is lit as one soft surface.
  const slope = [];
  for (let j = 0; j <= terrain.rows; j++) for (let i = 0; i <= terrain.columns; i++) {
    const [west, east] = [terrain.point(Math.max(0, i - 1), j), terrain.point(Math.min(terrain.columns, i + 1), j)];
    const [south, north] = [terrain.point(i, Math.max(0, j - 1)), terrain.point(i, Math.min(terrain.rows, j + 1))];
    slope.push([(west[2] - east[2]) / (east[0] - west[0]), (south[2] - north[2]) / (north[1] - south[1])]
      .map((value) => Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, value)))));
  }
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    const [a, b, c, d] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([k, l]) => slope[l * (terrain.columns + 1) + k]);
    const [lower, upper] = terrain.cell(i, j);
    face(lower, grass, false, 1, [a, b, c]);
    face(upper, grass, false, 1, [a, c, d]);
  }
  const { low: groundLow, high: groundHigh } = kit.bounds();
  const base = groundLow + z - Math.max(2, (groundHigh - groundLow) * 0.07, Math.max(e - w, n - s) * 0.016);
  const soil = rgbBytes(SOIL);
  const side = (a, b) => face([a, b, [b[0], b[1], base], [a[0], a[1], base]], soil, false, MATERIAL.section);
  for (let i = 0; i < terrain.columns; i++) {
    side(terrain.point(i, 0), terrain.point(i + 1, 0));
    side(terrain.point(i, terrain.rows), terrain.point(i + 1, terrain.rows));
  }
  for (let j = 0; j < terrain.rows; j++) {
    side(terrain.point(0, j), terrain.point(0, j + 1));
    side(terrain.point(terrain.columns, j), terrain.point(terrain.columns, j + 1));
  }
  const overlay = Math.max(0.06, Math.max(e - w, n - s) * 0.00006);
  addRoads(kit, terrain, design, overlay);
  addSites(kit, terrain, design, overlay);
  addTables(kit, terrain, design, overlay);
  addEquipment(kit, terrain, design, overlay);
  addObjects(kit, terrain, design, overlay);
  addFence(kit, terrain, design);
  return {
    triangles: kit.triangles.data(), lines: kit.lines.data(),
    width: e - w, height: n - s, ...kit.bounds(),
    plot: (design.sites || []).flat().map((point) => [point[0] - x, point[1] - y, terrain.height(point) - z]),
    origin: [x, y, z],
    groundAt: (px, py) => terrain.height([x + px, y + py]) - z,
    grid: groundGrid(terrain, [x, y, z]), things: thingsOf(design, terrain, [x, y, z]),
    relief: groundHigh - groundLow, sun: sunDirection(design.latitude, design.azimuth),
  };
}
