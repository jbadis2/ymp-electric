/** PVCollada 2.0 shading-scene export for PVsyst 8.1.5 and later. */
import { restingPlane, tableSurface } from './terrain.js?v=__BUILD__';
import { substationGeometry } from './substation.js?v=__BUILD__';
import { isObject } from './site-objects.js?v=__BUILD__';
import { footing, groundRing, objectMesh, standing } from './object-solids.js?v=__BUILD__';

const COLLADA = 'http://www.collada.org/2008/03/COLLADASchema';
const PVCOLLADA = 'https://pvcollada.org/2026/XMLSchema';
const esc = (value) => String(value)
  .replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const attr = (value) => esc(value).replace(/"/g, '&quot;');
const scalar = (value) => Number(value.toFixed(7));
const degrees = (value) => Number(value.toFixed(10));      // 0.01 mm
const coords = (values) => values.map(scalar).join(' ');
const technique = (content) => `<extra><technique profile="PVCollada-2.0">${content}</technique></extra>`;

/** Split a table with holes into rectangles of live modules without filling those holes. */
function liveRacks({ modules, cols }, removed) {
  const racks = [];
  let previous = new Map();
  for (let start = 0; start < modules.length; start += cols) {
    const row = modules.slice(start, start + cols);
    const current = new Map();
    for (let col = 0; col < row.length;) {
      if (removed.has(row[col].key)) { col++; continue; }
      const first = col;
      while (col < row.length && !removed.has(row[col].key)) col++;
      const west = row[first].corners, east = row[col - 1].corners;
      const span = `${first}:${col}`;
      const rack = previous.get(span);
      if (rack) {
        rack.rows++;
        rack.corners[2] = east[2];
        rack.corners[3] = west[3];
        current.set(span, rack);
      } else {
        const next = { rows: 1, cols: col - first, corners: [west[0], east[1], east[2], west[3]] };
        racks.push(next);
        current.set(span, next);
      }
    }
    previous = current;
  }
  return racks;
}

function mesh(id, points, indices, material, details) {
  const positions = `${id}-positions`;
  const array = `${positions}-array`;
  const vertices = `${id}-vertices`;
  return `<geometry id="${id}">
  <mesh>
    <source id="${positions}">
      <float_array id="${array}" count="${points.length * 3}">${coords(points.flat())}</float_array>
      <technique_common><accessor source="#${array}" count="${points.length}" stride="3">
        <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
      </accessor></technique_common>
    </source>
    <vertices id="${vertices}"><input semantic="POSITION" source="#${positions}"/></vertices>
    <triangles material="${material}" count="${indices.length / 3}">
      <input semantic="VERTEX" source="#${vertices}" offset="0"/><p>${indices.join(' ')}</p>
    </triangles>
  </mesh>${details === undefined ? '' : `
  ${technique(details)}`}
</geometry>`;
}

function materialBinding(material) {
  return `<bind_material><technique_common><instance_material symbol="${material}" target="#${material}"/></technique_common></bind_material>`;
}

function groundGeometry(terrain, altitude, turn) {
  const { columns, rows, point } = terrain;
  const points = [], indices = [];
  const stride = columns + 1;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const [x, y, z] = point(i, j);
    points.push(turn([x, y, z - altitude]));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * stride + i, b = a + 1, d = a + stride, c = d + 1;
    indices.push(a, b, c, a, c, d);
  }
  return mesh('ground', points, indices, 'terrain', `<pv:terrain>
  <pv:vertex_count>${points.length}</pv:vertex_count><pv:triangle_count>${indices.length / 3}</pv:triangle_count>
</pv:terrain>`);
}

/** Bottom, top and the four walls of a box over a counter-clockwise footprint, faces outward. */
const BOX = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7,
  ...[0, 1, 2, 3].flatMap((i) => { const j = (i + 1) % 4; return [i, j, j + 4, i, j + 4, i + 4]; })];

/** A closed box of its true size lying on the slope under it, as in the 3D view; its floor reaches down into any hollow. */
function restingBox(ring, height, terrain, altitude, turn) {
  const { middle: [x, y, z], axes: [e, w, n], gap } = restingPlane(ring, terrain);
  const length = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), width = Math.hypot(ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]);
  const points = [-gap, height].flatMap((h) => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    .map(([a, b]) => turn([0, 1, 2].map((k) => e[k] * a * length / 2 + w[k] * b * width / 2 + n[k] * h))));
  return { points, place: coords(turn([x, y, z - altitude])) };
}

/**
 * Each substation as a closed box. Plain COLLADA geometry without a PVCollada tag: PVsyst
 * imports it as a generic shading object, under the station's name.
 */
function substationObjects(substations, frame, terrain, altitude, turn) {
  return substations.map((station, k) => {
    const n = k + 1, id = `substation-${n}`;
    const ring = substationGeometry(station).corners.map((p) => frame.toLocal(...p));
    const { points, place } = restingBox(ring, station.height, terrain, altitude, turn);
    const name = attr(station.name?.trim() || `Substation ${n}`);
    return {
      geometry: mesh(id, points, BOX, 'substation'),
      node: `<node id="${id}-node" name="${name}">
  <translate>${place}</translate>
  <instance_geometry url="#${id}">${materialBinding('substation')}</instance_geometry>
</node>`,
    };
  });
}

const STORAGE_COLORS = { container: '0.34 0.6 0.57 1', cabinet: '0.85 0.88 0.87 1', pcs: '0.42 0.47 0.7 1' };
/** Each battery container, cabinet and PCS (storageObjects) in the same way: a named closed box that shades the panels. */
function storageBoxes(storage, frame, terrain, altitude, turn) {
  return storage.map((item, k) => {
    const id = `storage-${k + 1}`, material = `storage-${item.type}`;
    const { points, place } = restingBox(item.corners.map((p) => frame.toLocal(...p)), item.height, terrain, altitude, turn);
    return {
      geometry: mesh(id, points, BOX, material),
      node: `<node id="${id}-node" name="${attr(item.name)}">
  <translate>${place}</translate>
  <instance_geometry url="#${id}">${materialBinding(material)}</instance_geometry>
</node>`,
    };
  });
}

const OBJECT_COLORS = {
  camera: '0.78 0.8 0.82 1', weather: '0.86 0.88 0.9 1', control: '0.93 0.92 0.88 1', gate: '0.3 0.42 0.34 1',
  light: '0.66 0.69 0.72 1', rod: '0.55 0.58 0.62 1', fire: '0.78 0.12 0.12 1', tank: '0.36 0.6 0.78 1',
};
/**
 * The site equipment (storageObjects) at its true size: a slim round pole stays a pole and a tank a
 * round body, in one closed mesh per object, standing plumb with its floor on the ground.
 */
function siteObjects(objects, frame, terrain, altitude, turn) {
  return objects.map((item, k) => {
    const id = `object-${k + 1}`, material = `object-${item.type}`, { angle, centre: [x, y] } = standing(item, frame.toLocal);
    const { floor, low } = footing(groundRing(item, frame.toLocal), terrain), { points, indices } = objectMesh(item, floor - low);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return {
      geometry: mesh(id, points.map(([u, v, z]) => turn([u * cos - v * sin, u * sin + v * cos, z])), indices, material),
      node: `<node id="${id}-node" name="${attr(item.name)}">
  <translate>${coords(turn([x, y, floor - altitude]))}</translate>
  <instance_geometry url="#${id}">${materialBinding(material)}</instance_geometry>
</node>`,
    };
  });
}

/**
 * True north in the plane of the layout, whose axis is grid north in Greece, up to 2.6° off:
 * the angle clockwise from that axis, and the turn of a point (or a vector) to true east, true north, up.
 */
function trueNorth(frame, lon, lat) {
  const [x0, y0] = frame.toLocal(lon, lat), [x1, y1] = frame.toLocal(lon, lat + 1e-3), length = Math.hypot(x1 - x0, y1 - y0);
  const sin = (x1 - x0) / length, cos = (y1 - y0) / length;
  return { angle: Math.atan2(sin, cos) * 180 / Math.PI, turn: ([x, y, z]) => [x * cos - y * sin, x * sin + y * cos, z] };
}

/** PVCollada is true east/north/up in metres. `status`: what the DXF and the sheet say of a layout that is pending or in conflict. */
export function buildPvsyst({ layout, removed, terrain, clearance, project, substations = [], storage: all = [], flat = false, status = [], now = new Date() }) {
  const storage = all.filter((item) => !isObject(item)), equipment = all.filter(isObject);
  const { frame, params, result } = layout;
  const { gapMod, modLen, modWid, wp, tilt, azimuth } = params;
  const [lon, lat] = frame.toLonLat(0, 0);
  const altitude = terrain.height([0, 0]), { angle, turn } = trueNorth(frame, lon, lat);
  // PV Layout measures clockwise from the south of its plane, PVCollada clockwise from true north.
  const bearing = (azimuth + 540 - angle) % 360;
  const longUpSlope = params.orient === 'L' ? modWid > modLen : modLen >= modWid;
  const orientation = longUpSlope ? 'portrait' : 'landscape';
  const models = new Map(), sizes = new Map(), scene = [];
  let moduleCount = 0;
  for (const table of result.tables) {
    const racks = liveRacks(table, removed);
    if (!racks.length) continue;
    // Keep the 3D elevation of the original table even if some panels were removed.
    const surface = tableSurface(table.corners, tilt, clearance, terrain);
    for (const { rows, cols, corners } of racks) {
      const [x0, y0] = corners[0], z0 = surface(corners[0]);
      // tables follow the ground along the row: racks of one size share a model only when they lean alike
      const size = `rack-${rows}x${cols}`, span = Math.hypot(corners[1][0] - x0, corners[1][1] - y0);
      const key = `${size} ${Math.round((surface(corners[1]) - z0) / span * 1000)}`;
      const id = models.get(key)?.id ?? (sizes.set(size, (sizes.get(size) || 0) + 1), sizes.get(size) > 1 ? `${size}-${sizes.get(size)}` : size);
      if (!models.has(key)) {
        const points = corners.map((p) => turn([p[0] - x0, p[1] - y0, surface(p) - z0]));
        const geometry = mesh(id, points, [0, 1, 2, 0, 2, 3], 'modules', `<pv:rack>
  <pv:rack_type>fixed_tilt</pv:rack_type>
  <pv:row_spacing>${scalar(gapMod)}</pv:row_spacing><pv:column_spacing>${scalar(gapMod)}</pv:column_spacing>
  <pv:module_rows>${rows}</pv:module_rows><pv:module_columns>${cols}</pv:module_columns>
  <pv:module_orientation>${orientation}</pv:module_orientation>
  <pv:tilt>${scalar(tilt)}</pv:tilt><pv:azimuth>${scalar(bearing)}</pv:azimuth><pv:module_id>module-model</pv:module_id>
</pv:rack>`);
        const node = `<node id="${id}-table">
  <instance_geometry url="#${id}">${materialBinding('modules')}
    ${technique(`<pv:instance_rack id="${id}-model"/>`)}
  </instance_geometry>
  ${technique('<pv:table><pv:type>fixed</pv:type></pv:table>')}
</node>`;
        models.set(key, { id, geometry, node });
      }
      const n = scene.length + 1;
      scene.push(`<node id="table-${n}" name="Table ${n}">
  <translate>${coords(turn([x0, y0, z0 - altitude]))}</translate>
  <instance_node url="#${id}-table">
    ${technique(`<pv:instance_table id="instance-table-${n}"><pv:instance_racks_array>
      <pv:instance_rack_ref id="instance-rack-${n}" url="#${id}-model"/>
    </pv:instance_racks_array></pv:instance_table>`)}
  </instance_node>
</node>`);
      moduleCount += rows * cols;
    }
  }
  if (!moduleCount) throw new RangeError('A PVsyst scene requires active modules.');
  const time = now.toISOString();
  const name = esc(project?.name?.trim() || 'PV Layout');
  const moduleName = esc(project?.model?.trim() || `PV Layout ${wp} Wp`);
  const ground = flat ? 'Ground elevations unavailable. The scene uses a flat reference terrain.' : 'Terrain elevations are from the PV Layout 3D preview.';
  const comments = esc([ground, ...status].join(' '));
  const moduleData = `<pv:components><pv:modules><pv:module id="module-model">
  <pv:name>${moduleName}</pv:name><pv:nom_power>${scalar(wp)}</pv:nom_power>
  <pv:length>${scalar(Math.max(modLen, modWid) * 1000)}</pv:length><pv:width>${scalar(Math.min(modLen, modWid) * 1000)}</pv:width>
  <pv:depth>0</pv:depth>
</pv:module></pv:modules></pv:components>`;
  const stations = substationObjects(substations, frame, terrain, altitude, turn), batteries = storageBoxes(storage, frame, terrain, altitude, turn);
  const objects = [...stations, ...batteries, ...siteObjects(equipment, frame, terrain, altitude, turn)];
  const materials = [['modules', '0.12 0.26 0.48 1'], ['terrain', '0.42 0.51 0.31 1'],
    ...(stations.length ? [['substation', '0.8 0.79 0.74 1']] : []),
    ...Object.entries(STORAGE_COLORS).filter(([type]) => storage.some((item) => item.type === type)).map(([type, color]) => [`storage-${type}`, color]),
    ...Object.entries(OBJECT_COLORS).filter(([type]) => equipment.some((item) => item.type === type)).map(([type, color]) => [`object-${type}`, color])];
  const after = (items) => items.map((item) => `\n${item}`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<COLLADA xmlns="${COLLADA}" xmlns:pv="${PVCOLLADA}" version="1.5.0">
<asset>
  <contributor><authoring_tool>YMP Electric PV Layout</authoring_tool><comments>${comments}</comments></contributor>
  <coverage><geographic_location><longitude>${degrees(lon)}</longitude><latitude>${degrees(lat)}</latitude>
    <altitude mode="absolute">${scalar(altitude)}</altitude>
  </geographic_location></coverage>
  <created>${time}</created><modified>${time}</modified><unit meter="1" name="meter"/><up_axis>Z_UP</up_axis>
  ${technique(`<pv:software><pv:source>YMP Electric PV Layout</pv:source><pv:target>PVsyst</pv:target></pv:software>
  <pv:project><pv:name>${name}</pv:name><pv:module_count>${moduleCount}</pv:module_count>
    <pv:table_count>${scene.length}</pv:table_count><pv:capacity_dc>${scalar(moduleCount * wp)}</pv:capacity_dc>
  </pv:project>
  ${moduleData}`)}
</asset>
<library_effects>
${materials.map(([id, color]) => `<effect id="${id}-effect"><profile_COMMON><technique sid="common">
  <lambert><diffuse><color>${color}</color></diffuse></lambert>
</technique></profile_COMMON></effect>`).join('\n')}
</library_effects>
<library_materials>
${materials.map(([id]) => `<material id="${id}" name="${id}"><instance_effect url="#${id}-effect"/></material>`).join('\n')}
</library_materials>
<library_geometries>
${groundGeometry(terrain, altitude, turn)}
${[...models.values()].map(({ geometry }) => geometry).join('\n')}${after(objects.map(({ geometry }) => geometry))}
</library_geometries>
<library_nodes>
${[...models.values()].map(({ node }) => node).join('\n')}
</library_nodes>
<library_visual_scenes><visual_scene id="site">
<node id="terrain-node" name="Ground">
  <instance_geometry url="#ground">${materialBinding('terrain')}
    ${technique('<pv:instance_terrain id="site-terrain"/>')}
  </instance_geometry>
</node>
${scene.join('\n')}${after(objects.map(({ node }) => node))}
</visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#site"/></scene>
</COLLADA>
`;
}
