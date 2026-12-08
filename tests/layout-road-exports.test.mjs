import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, buildLayoutKML, DXF_LAYERS } from '../assets/js/tools/layout/export.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const toLonLat = (point) => frame.toLonLat(...point);
const sites = [[[-40, -30], [40, -30], [40, 30], [-40, 30]].map(toLonLat)];
const roads = [{ points: [[0, -20], [0, 20]].map(toLonLat), width: 6, offset: 2 }];

test('CAD and KML exports preserve the road and its separately defined clearance', () => {
  const project = { sites, zones: [], roads, origin, tables: [], modules: [], lines: [] };
  const dxf = buildLayoutDXF(project);
  for (const layer of [DXF_LAYERS.ROADS, DXF_LAYERS.ROAD_MARGIN]) {
    assert.ok(dxf.includes(`POLYLINE\r\n8\r\n${layer}\r\n`));
  }
  const noMargin = { ...project, roads: roads.map((road) => ({ ...road, offset: 0 })) };
  assert.ok(!buildLayoutDXF(noMargin).includes(`POLYLINE\r\n8\r\n${DXF_LAYERS.ROAD_MARGIN}\r\n`));
  const kml = buildLayoutKML({
    ...project, title: 'Road test',
    names: { site: String, zone: String, road: (n) => `Road ${n}`, roadMargin: (n) => `Road ${n} clearance` },
  });
  assert.match(kml, /<name>Road 1<\/name><styleUrl>#road<\/styleUrl><MultiGeometry><Polygon>/);
  assert.match(kml, /<name>Road 1 clearance<\/name><styleUrl>#roadMargin<\/styleUrl><MultiGeometry><Polygon>/);
});

test('PDF prints 6 m of road and the full 10 m exclusion band at its drawing scale', () => {
  const result = renderSheet({
    size: 'A4', orient: 'landscape', sites, zones: [], roads, origin, pv: [],
    tx: {
      sub: 'PV layout', legend: ['Site', 'Zone', 'Panels'], road: 'Road', roadMargin: 'Road clearance',
      dataHead: 'Data', rows: [], legendHead: 'Legend', sourcesHead: 'Sources', sources: [],
      sourceNote: '', block: [['Project', 'Road test']], scaleLbl: 'Scale', stamp: 'Signature',
    },
  });
  function dimensions(color) {
    const path = result.svg.match(new RegExp(`<path d="([^"]+)" fill="${color}"`))[1];
    const points = [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)];
    const extent = (coordinate) => Math.max(...points.map((point) => point[coordinate]))
      - Math.min(...points.map((point) => point[coordinate]));
    return [extent(1), extent(2)];
  }
  const [roadWidth, roadLength] = dimensions('#cbd4ce');
  const [bandWidth, bandLength] = dimensions('#e1e9c2');
  const closeAtScale = (actual, metres) => {
    const mm = metres * 1000 / result.ratio;
    // The print sheet uses a spherical map scale, the road uses ellipsoidal metres.
    assert.ok(Math.abs(actual - mm) <= mm * 0.003 + 0.011, `${actual} mm vs ${mm} mm`);
  };
  closeAtScale(roadWidth, 6);
  closeAtScale(bandWidth, 10);
  for (const length of [roadLength, bandLength]) closeAtScale(length, 40);
  assert.match(result.svg, /stroke="#edf2ea"[^>]+stroke-dasharray=/);
  assert.match(result.svg, />Road clearance<\/text>/);
});
