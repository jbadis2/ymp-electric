/** PVCollada 2.0 shading-scene export for PVsyst 8.1.5 and later. */
import { tableSurface } from './terrain.js?v=__BUILD__';

const COLLADA = 'http://www.collada.org/2008/03/COLLADASchema';
const PVCOLLADA = 'https://pvcollada.org/2026/XMLSchema';
const esc = (value) => String(value)
  .replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const scalar = (value) => Number(value.toFixed(7));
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
  </mesh>
  ${technique(details)}
</geometry>`;
}

function materialBinding(material) {
  return `<bind_material><technique_common><instance_material symbol="${material}" target="#${material}"/></technique_common></bind_material>`;
}

function groundGeometry(terrain, altitude) {
  const { columns, rows, point } = terrain;
  const points = [], indices = [];
  const stride = columns + 1;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const [x, y, z] = point(i, j);
    points.push([x, y, z - altitude]);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * stride + i, b = a + 1, d = a + stride, c = d + 1;
    indices.push(a, b, c, a, c, d);
  }
  return mesh('ground', points, indices, 'terrain', `<pv:terrain>
  <pv:vertex_count>${points.length}</pv:vertex_count><pv:triangle_count>${indices.length / 3}</pv:triangle_count>
</pv:terrain>`);
}

/** The layout frame and PVCollada both use east/north/up in metres. */
export function buildPvsyst({ layout, removed, terrain, clearance, project, flat = false, now = new Date() }) {
  const { frame, params, result } = layout;
  const { gapMod, modLen, modWid, wp, tilt, azimuth } = params;
  const [lon, lat] = frame.toLonLat(0, 0);
  const altitude = terrain.height([0, 0]);
  // PV Layout measures clockwise from south, PVCollada clockwise from north.
  const bearing = (azimuth + 180) % 360;
  const longUpSlope = params.orient === 'L' ? modWid > modLen : modLen >= modWid;
  const orientation = longUpSlope ? 'portrait' : 'landscape';
  const models = new Map(), scene = [];
  let moduleCount = 0;
  for (const table of result.tables) {
    const racks = liveRacks(table, removed);
    if (!racks.length) continue;
    // Keep the 3D elevation of the original table even if some panels were removed.
    const surface = tableSurface(table.corners, tilt, clearance, terrain);
    for (const { rows, cols, corners } of racks) {
      const [x0, y0] = corners[0], z0 = surface(corners[0]);
      const id = `rack-${rows}x${cols}`;
      if (!models.has(id)) {
        const points = corners.map((p) => [p[0] - x0, p[1] - y0, surface(p) - z0]);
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
        models.set(id, { geometry, node });
      }
      const n = scene.length + 1;
      scene.push(`<node id="table-${n}" name="Table ${n}">
  <translate>${coords([x0, y0, z0 - altitude])}</translate>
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
  const comments = flat ? 'Ground elevations unavailable. The scene uses a flat reference terrain.' : 'Terrain elevations are from the PV Layout 3D preview.';
  const moduleData = `<pv:components><pv:modules><pv:module id="module-model">
  <pv:name>${moduleName}</pv:name><pv:nom_power>${scalar(wp)}</pv:nom_power>
  <pv:length>${scalar(Math.max(modLen, modWid) * 1000)}</pv:length><pv:width>${scalar(Math.min(modLen, modWid) * 1000)}</pv:width>
  <pv:depth>0</pv:depth>
</pv:module></pv:modules></pv:components>`;
  const materials = [['modules', '0.12 0.26 0.48 1'], ['terrain', '0.42 0.51 0.31 1']];
  return `<?xml version="1.0" encoding="UTF-8"?>
<COLLADA xmlns="${COLLADA}" xmlns:pv="${PVCOLLADA}" version="1.5.0">
<asset>
  <contributor><authoring_tool>YMP Electric PV Layout</authoring_tool><comments>${comments}</comments></contributor>
  <coverage><geographic_location><longitude>${scalar(lon)}</longitude><latitude>${scalar(lat)}</latitude>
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
${groundGeometry(terrain, altitude)}
${[...models.values()].map(({ geometry }) => geometry).join('\n')}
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
${scene.join('\n')}
</visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#site"/></scene>
</COLLADA>
`;
}
