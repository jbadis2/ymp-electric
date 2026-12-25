import { test } from 'node:test';
import assert from 'node:assert/strict';
import { egsaToWgs, localFrame, planFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, DXF_ELECTRICAL_LAYERS, DXF_LAYERS } from '../assets/js/tools/layout/export.js';
import { joinSegments, nearestAci, unionOutline } from '../assets/js/tools/layout/dxf-geometry.js';
import { importDxf, parseDxf } from '../assets/js/tools/layout/dxf-import.js';
import { drawnRoads } from '../assets/js/tools/layout/dxf-roads.js';
import { geographicRoads, roadNetwork } from '../assets/js/tools/layout/road-junctions.js';
import { DEFAULTS, fill, tableGeom } from '../assets/js/tools/layout/fill.js';
import { conductorShape } from '../assets/js/tools/layout/cable-clearance.js';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';
import { manualElectricalLayers, manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const LL = (pts) => pts.map(([x, y]) => frame.toLonLat(x, y));
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
/** Tables of 23 portrait modules (1.11 × 2.17 m, 2 cm apart), a road through the middle. */
function project(extra = {}) {
  const modules = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 4; col++) {
      const x = -56 + col * 28, y = -60 + row * 12;
      if (Math.abs(y) < 5) continue;
      for (let m = 0; m < 23; m++) modules.push(LL(rect(x + m * 1.13, y, 1.11, 2.17)));
    }
  }
  return {
    sites: [LL(rect(-60, -65, 60, 130)), LL(rect(0, -65, 60, 130))],
    zones: [LL(rect(20, 30, 15, 15))],
    roads: [{ points: LL([[-55, 0], [55, 0]]), width: 4, offset: 1 }],
    origin, modules,
    info: {
      title: 'Φ/Β διάταξη', subtitle: 'Σχέδιο χωροθέτησης',
      rows: [['Ημερομηνία', '2026-12-09'], ['Ισχύς', '500 kWp'], ['Σύστημα συντεταγμένων', 'ΕΓΣΑ87 (EPSG:2100)']],
    },
    ...extra,
  };
}

/** Parses a DXF into sections of [code, value] pairs; asserts the pairing. */
function parse(dxf) {
  const lines = dxf.split('\r\n');
  assert.equal(lines.pop(), '', 'file ends with CRLF');
  assert.equal(lines.length % 2, 0, 'group codes and values are paired');
  const pairs = [];
  for (let i = 0; i < lines.length; i += 2) {
    assert.match(lines[i], /^\s*-?\d+$/, `group code at line ${i + 1}`);
    pairs.push([Number(lines[i]), lines[i + 1]]);
  }
  const sections = {};
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION') {
      const end = pairs.findIndex((p, j) => j > i && p[0] === 0 && p[1] === 'ENDSEC');
      sections[pairs[i + 1][1]] = pairs.slice(i + 2, end);
    }
  }
  const header = {};
  let name = null;
  for (const [c, v] of sections.HEADER) {
    if (c === 9) { name = v; header[name] = {}; } else header[name][c] = v;
  }
  const records = (section) => {
    const out = [];
    for (const [c, v] of section) {
      if (c === 0) out.push({ type: v, g: {} });
      else if (out.length) (out.at(-1).g[c] ??= []).push(v);
    }
    return out;
  };
  const tables = records(sections.TABLES);
  const layers = new Map(tables.filter((r) => r.type === 'LAYER').map((r) => [r.g[2][0], { color: Number(r.g[62][0]), ltype: r.g[6][0] }]));
  return { pairs, header, tables, layers, entities: records(sections.ENTITIES), blocks: records(sections.BLOCKS), objects: records(sections.OBJECTS) };
}

const xy = (e, k = 10) => [Number(e.g[k][0]), Number(e.g[k + 10][0])];
const on = (dxf, layer, type) => dxf.entities.filter((e) => e.g[8]?.[0] === layer && (!type || e.type === type));
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const distance = (p, a, b) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
};
const edgeDistance = (p, ring) => Math.min(...ring.map((a, i) => distance(p, a, ring[(i + 1) % ring.length])));

function moduleOutlines(dxf, layer, modules) {
  const entities = on(dxf, layer);
  assert.equal(entities.length, modules.length);
  return modules.map((module, index) => {
    const { type, g } = entities[index];
    assert.equal(type, 'LWPOLYLINE');
    assert.equal(g[90][0], '4');
    assert.equal(g[70][0], '1', 'one closed 2D entity');
    assert.equal(g[42], undefined, 'straight segments, with no bulge');
    const corners = module.map((point) => wgsToEgsa(...point));
    return pointsOf(entities[index]).map((point, i) => {
      assert.ok(len(point, corners[i]) < 0.00008, `panel ${index}, corner ${i}`);
      return point;
    });
  });
}

/** Polylines as point lists: [{ layer, closed, points }]. */
function polylines(dxf) {
  return dxf.entities.filter(({ type }) => type === 'LWPOLYLINE')
    .map((e) => ({ layer: e.g[8][0], closed: (Number(e.g[70][0]) & 1) === 1, points: pointsOf(e) }));
}
function pointsOf({ g }) { return g[10].map((x, i) => [Number(x), Number(g[20][i])]); }
/** The closed paths of a HATCH, by their point counts. */
function pathsOf({ g }) {
  const points = pointsOf({ g }).slice(1);                  // the first pair is its elevation point
  return g[93].map((count) => points.splice(0, Number(count)));
}
/** The hatches a road fill is made of, in drawing coordinates: its block, and the block turned the other way under it. */
function hatchesOf(dxf, { g }, place = (p) => p) {
  const from = dxf.blocks.findIndex(({ type, g: block }) => type === 'BLOCK' && block[2][0] === g[2][0]);
  assert.ok(from >= 0, `block ${g[2][0]}`);
  const inside = dxf.blocks.slice(from + 1, dxf.blocks.findIndex(({ type }, i) => i > from && type === 'ENDBLK'));
  const angle = (Number(g[50][0]) * Math.PI) / 180, [ox, oy] = xy({ g });
  const out = ([x, y]) => place([ox + x * Math.cos(angle) - y * Math.sin(angle), oy + x * Math.sin(angle) + y * Math.cos(angle)]);
  return inside.flatMap((e) => (e.type === 'INSERT' ? hatchesOf(dxf, e, out) : [{ ...e, paths: pathsOf(e).map((ring) => ring.map(out)) }]));
}
/** The closed paths of a road fill: the same in both of its hatches. */
function fillPaths(dxf, insert) {
  const [under, top, ...rest] = hatchesOf(dxf, insert);
  assert.equal(rest.length, 0);
  for (const { type, g } of [under, top]) { assert.equal(type, 'HATCH'); assert.equal(g[2][0], 'SOLID'); assert.equal(g[8][0], DXF_LAYERS.ROADS_FILL); }
  top.paths.forEach((ring, i) => ring.forEach((p, k) => assert.ok(len(p, under.paths[i][k]) < 1e-4)));
  return top.paths;
}

test('DXF opens in model space with the active viewport on the plan', () => {
  const dxf = parse(buildLayoutDXF(project()));
  assert.deepEqual(dxf.pairs.at(-1), [0, 'EOF']);
  assert.equal(dxf.header.$ACADVER[1], 'AC1015');
  assert.equal(dxf.header.$TILEMODE[70], '1');
  assert.equal(Number(dxf.header.$INSUNITS[70]), 6, 'metres');
  assert.equal(Number(dxf.header.$MEASUREMENT[70]), 1);
  const min = [Number(dxf.header.$EXTMIN[10]), Number(dxf.header.$EXTMIN[20])];
  const max = [Number(dxf.header.$EXTMAX[10]), Number(dxf.header.$EXTMAX[20])];
  // ΕΓΣΑ87 metres, not a local or sheet frame.
  assert.ok(min[0] > 300000 && max[0] < 900000 && min[1] > 3800000 && max[1] < 4600000, `${min} ${max}`);
  assert.deepEqual([Number(dxf.header.$LIMMIN[10]), Number(dxf.header.$LIMMIN[20])], min);
  assert.deepEqual([Number(dxf.header.$LIMMAX[10]), Number(dxf.header.$LIMMAX[20])], max);

  const vport = dxf.tables.find((r) => r.type === 'VPORT' && r.g[2][0] === '*ACTIVE');
  assert.ok(vport, 'VPORT *ACTIVE exists');
  // the view centre is measured from the target point
  const [cx, cy] = [Number(vport.g[17][0]) + Number(vport.g[12][0]), Number(vport.g[27][0]) + Number(vport.g[22][0])];
  assert.ok(cx > min[0] && cx < max[0] && cy > min[1] && cy < max[1], 'view centre inside the extents');
  const height = Number(vport.g[40][0]), aspect = Number(vport.g[41][0]);
  assert.ok(height >= (max[1] - min[1]) * 0.98 && height * aspect >= max[0] - min[0], 'view covers the extents');
  assert.ok(height < (max[1] - min[1]) * 3, 'view is zoomed on the plan');

  // Every vertex, solid / line point and text insertion point lies inside $EXTMIN/$EXTMAX.
  let n = 0;
  for (const e of dxf.entities) {
    if (e.type === 'LWPOLYLINE') for (const [x, y] of pointsOf(e)) assert.ok(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1], `${x},${y} outside extents`);
    n++;
    if (!['TEXT', 'SOLID', 'LINE'].includes(e.type)) continue;
    for (const k of e.type === 'SOLID' ? [10, 11, 12, 13] : e.type === 'LINE' ? [10, 11] : [10]) {
      const [x, y] = xy(e, k);
      assert.ok(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1], `${e.type} ${x},${y} outside extents`);
    }
  }
  assert.ok(n > 700);
});

test('a layout filled before the grid opens with level rows: the view, the cursor and the text turn with true north, the coordinates stay in the grid', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  const [a, b] = p.modules[0].map((point) => wgsToEgsa(...point));
  const row = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  assert.ok(Math.abs(row) > 0.5, 'grid and true north differ at the site');
  const vport = dxf.tables.find((r) => r.type === 'VPORT' && r.g[2][0] === '*ACTIVE');
  assert.ok(Math.abs(Number(vport.g[51][0]) + row) < 1e-3, 'view twist');
  assert.ok(Math.abs(Number(vport.g[50][0]) - ((row + 360) % 360)) < 1e-3, 'cursor and ortho along the rows, from 0 to 360 as AutoCAD asks');
  for (const text of dxf.entities.filter(({ type }) => type === 'TEXT')) assert.ok(Math.abs(Number(text.g[50][0]) - row) < 1e-3);
  const [frame4] = polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.TITLE);
  const [c, e] = frame4.points;
  assert.ok(Math.abs((Math.atan2(e[1] - c[1], e[0] - c[0]) * 180) / Math.PI - row) < 1e-3, 'info block along the rows');
});

test('panels filled on the grid are square to the drawing and have their exact size', () => {
  const grid = planFrame(...origin), p = { ...DEFAULTS, setback: 1, pitch: 8 }, { a, W } = tableGeom({ ...p, stack: 1, cols: 1 });
  const site = rect(-40, -30, 80, 60);
  const { tables } = fill(site, [], p);
  const ll = (pts) => pts.map((q) => grid.toLonLat(...q));
  const dxf = parse(buildLayoutDXF({ sites: [ll(site)], roads: [], origin, modules: tables.flatMap((t) => t.modules.map((m) => ll(m.corners))) }));
  const vport = dxf.tables.find((r) => r.type === 'VPORT' && r.g[2][0] === '*ACTIVE');
  assert.equal(Number(vport.g[50][0]), 0);
  assert.equal(Number(vport.g[51][0]), 0);
  const panels = polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.MODULES);
  assert.ok(panels.length > 100);
  for (const { points: [q0, q1, q2, q3] } of panels) {
    assert.ok(Math.abs(len(q0, q1) - W) < 1e-6 && Math.abs(len(q1, q2) - a) < 1e-6, `size ${len(q0, q1)} × ${len(q1, q2)}`);
    assert.ok(Math.abs(q0[1] - q1[1]) < 1e-6 && Math.abs(q1[0] - q2[0]) < 1e-6 && Math.abs(q0[0] - q3[0]) < 1e-6, 'along the axes');
  }
});

test('cable segments join into a straight trunk with its branches', () => {
  const paths = joinSegments([[[5, 0], [10, 0]], [[0, 0], [5, 0]], [[5, 0], [5, 4]], [[5, 0], [0, 0]], [[10, 0], [10, 3]]]);
  const ends = paths.map((path) => [path[0], path.at(-1)].map(String).sort().join(' ')).sort();
  assert.deepEqual(ends, ['0,0 10,3', '5,0 5,4']);
  assert.equal(joinSegments([[[0, 0], [9, 0]], [[4, 0], [9, 0]]]).length, 2, 'no path turns back on itself');
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  assert.equal(joinSegments(square.map((p, i) => [p, square[(i + 1) % 4]])).length, 1, 'a loop is one path');
});

test('DXF writes the number of each string inside one of its panels', () => {
  const p = project();
  const centre = (ring) => [0, 1].map((k) => ring.reduce((s, q) => s + q[k], 0) / 4);
  const electrical = { inverters: [], stringLabels: [{ string: 0, inverter: 0, point: centre(p.modules[11]) }] };
  const dxf = parse(buildLayoutDXF({ ...p, electrical, cableOverview: true }));
  const [text] = on(dxf, DXF_ELECTRICAL_LAYERS.STRINGS, 'TEXT');
  assert.equal(text.g[1][0], 'STR 1');
  assert.ok(len(xy(text, 11), wgsToEgsa(...centre(p.modules[11]))) < 0.001);
  assert.ok(Number(text.g[40][0]) < 0.3, 'fits in the panel');
});

test('DXF is plain ByLayer line work on named PV layers, without zones, table outlines or module fill', () => {
  const dxf = parse(buildLayoutDXF(project()));
  const names = dxf.blocks.filter(({ type }) => type === 'BLOCK').map(({ g }) => g[2][0]);
  assert.deepEqual(names.slice(0, 2), ['*Model_Space', '*Paper_Space']);
  assert.ok(names.slice(2).every((name) => /^PV-ROAD-\d+(-UNDER)?$/.test(name)), 'no blocks but the layouts and the road fills');
  assert.ok(!dxf.entities.some(({ g }) => g[67]), 'no paper-space entities');
  const layerTable = dxf.tables.find((r) => r.type === 'TABLE' && r.g[2]?.[0] === 'LAYER');
  assert.equal(Number(layerTable.g[70][0]), dxf.layers.size);
  for (const name of ['PV-ZONES', 'PV-TABLES', 'PV-MODULES-FILL', 'PV-ROAD-MARGIN', 'PV-TEXT']) assert.ok(!dxf.layers.has(name), name);
  const ltypes = new Set(dxf.tables.filter((r) => r.type === 'LTYPE').map((r) => r.g[2][0]));
  for (const [name, { color, ltype }] of dxf.layers) {
    assert.ok(name === '0' || name.startsWith('PV-'), name);
    assert.ok(color >= 1 && color <= 255, `${name} colour ${color}`);
    assert.ok(ltypes.has(ltype), `${name} linetype ${ltype}`);
  }
  for (const e of dxf.entities) {
    const layer = e.g[8]?.[0];
    assert.ok(layer?.startsWith('PV-') && dxf.layers.has(layer), `${e.type} on layer ${layer}`);
    assert.ok(['LWPOLYLINE', 'INSERT', 'TEXT', 'SOLID', 'LINE'].includes(e.type), e.type);
    assert.equal(e.g[62], undefined, 'colour ByLayer');
    assert.equal(e.g[6], undefined, 'linetype ByLayer');
    if (e.type === 'TEXT') assert.match(e.g[1][0], /^[\x20-\x7e]*$/, 'text is ASCII with \\U+ escapes');
    if (e.type === 'SOLID') assert.ok([DXF_LAYERS.NORTH, DXF_LAYERS.SCALE].includes(layer), `no fill on ${layer}`);
    if (e.type === 'INSERT') assert.equal(layer, DXF_LAYERS.ROADS_FILL);
  }
  // Only the two site perimeters are drawn on the boundary layer.
  assert.equal(polylines(dxf).filter((p) => p.layer === DXF_LAYERS.BOUNDARY).length, 2);
  assert.equal(dxf.layers.get(DXF_LAYERS.BOUNDARY).ltype, 'PV-DASHDOT');
});

test('DXF exports every panel as one closed polyline with four straight sides at its projected corners', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  moduleOutlines(dxf, DXF_LAYERS.MODULES, p.modules);
  assert.equal(dxf.layers.get(DXF_LAYERS.MODULES).ltype, 'CONTINUOUS');
  assert.ok(![...dxf.layers.keys()].some((layer) => layer.endsWith('-SPLIT')));
});

test('DXF preserves the 2 cm gaps on both axes between rotated panels', () => {
  const w = 1.11, h = 2.17, gap = 0.02;
  const c = Math.cos(0.52), s = Math.sin(0.52);
  const rotate = (ring) => LL(ring.map(([x, y]) => [x * c - y * s, x * s + y * c]));
  const modules = [[0, 0], [w + gap, 0], [0, h + gap], [w + gap, h + gap]]
    .map(([x, y]) => rotate(rect(x, y, w, h)));
  const dxf = parse(buildLayoutDXF(project({ modules })));
  const [bottomLeft, bottomRight, topLeft, topRight] = moduleOutlines(dxf, DXF_LAYERS.MODULES, modules);
  for (const [left, right] of [[bottomLeft, bottomRight], [topLeft, topRight]]) {
    assert.ok(Math.abs(len(left[1], right[0]) - gap) < 0.0002);
    assert.ok(Math.abs(len(left[2], right[3]) - gap) < 0.0002);
  }
  for (const [bottom, top] of [[bottomLeft, topLeft], [bottomRight, topRight]]) {
    assert.ok(Math.abs(len(bottom[3], top[0]) - gap) < 0.0002);
    assert.ok(Math.abs(len(bottom[2], top[1]) - gap) < 0.0002);
  }
});

test('DXF roads: one grey fill covering the road, its outline, no clearance band', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  const outline = polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.ROADS);
  assert.equal(outline.length, 1);
  assert.ok(outline[0].closed);
  const area = (pts) => Math.abs(pts.reduce((s, [x, y], i) => {
    const [x2, y2] = pts[(i + 1) % pts.length];
    return s + x * y2 - x2 * y;
  }, 0)) / 2;
  const fills = on(dxf, DXF_LAYERS.ROADS_FILL);
  assert.deepEqual(fills.map(({ type }) => type), ['INSERT']);
  assert.equal(fillPaths(dxf, fills[0]).length, 1);
  const filled = area(fillPaths(dxf, fills[0])[0]);
  assert.ok(Math.abs(filled - area(outline[0].points)) < 0.01, `${filled} vs ${area(outline[0].points)}`);
  assert.ok(Math.abs(area(outline[0].points) - 4 * 110) < 2, 'the 4 m road, not its clearance');
  const { color } = dxf.layers.get(DXF_LAYERS.ROADS_FILL);
  assert.ok(color === 8 || color === 9 || color >= 250, 'grey');
});

test('the DXF read back by the app is in metres, at the same coordinates', () => {
  const p = project({ info: undefined }), dxf = buildLayoutDXF(p);
  assert.equal(parseDxf(dxf).insunits, 6);
  const { underlay } = importDxf(dxf, 'own'), index = underlay.layers.findIndex(({ name }) => name === DXF_LAYERS.BOUNDARY);
  const [, , flat] = underlay.lines.find(([layer, closed]) => layer === index && closed);
  p.sites[0].forEach(([lon, lat], i) => {
    const [e, n] = frame.toLocal(lon, lat), [x, y] = frame.toLocal(flat[2 * i], flat[2 * i + 1]);
    assert.ok(Math.hypot(e - x, n - y) < 0.002, `${x},${y} for ${e},${n}`);
  });
});

test('DXF roads have their exact width in the drawing', () => {
  for (const place of [origin, [25.1, 35.2], [19.85, 39.6], [26.4, 41.3]]) {
    const o = planFrame(...place), road = { points: [[-50, 0], [50, 0]].map((p) => o.toLonLat(...p)), width: 5, offset: 1 };
    const [{ outline: [{ points }], fills }] = drawnRoads([road], [rect(-60, -40, 120, 80).map((p) => o.toLonLat(...p))], place, (p) => wgsToEgsa(...p));
    for (const ring of [points, fills[0][0]]) {
      const n = ring.map(([, y]) => y), width = Math.max(...n) - Math.min(...n);
      assert.ok(Math.abs(width - 5) < 2e-4, `${width}`);
    }
  }
});

test('DXF roads: no outline without area where two pieces of a road nearly share an edge', () => {
  const site = LL(rect(-60, -60, 120, 120)), size = ([x, y], i, ring) => { const [u, v] = ring[(i + 1) % ring.length], [a, b] = ring[0]; return ((x - a) * (v - b) - (u - a) * (y - b)) / 2; };
  for (const points of [[[13, -5], [14, -14], [19, -40]], [[-5, 7], [1, -20], [4, -31]]]) {
    const [{ outline, fills }] = drawnRoads([{ points: LL(points), width: 5, offset: 0 }], [site], origin, (p) => wgsToEgsa(...p));
    for (const ring of [...outline.filter(({ closed }) => closed).map((line) => line.points), ...fills.flat()]) {
      assert.ok(Math.abs(ring.reduce((sum, p, i) => sum + size(p, i, ring), 0)) > 1e-3, `a ring of ${ring.length} points without area`);
    }
    assert.equal(outline.length, 1);
  }
});

test('DXF roads that meet: each is one fill and its own outline in a group, and together they are the joined roads', () => {
  const site = rect(-60, -65, 120, 130), at = (points, width = 5, more = {}) => ({ points: LL(points), width, offset: 1, ...more });
  const p = project({ sites: [LL(site)], modules: [], roads: [
    at(site, 5, { shift: -2.5, closed: true }), at([[-60, 0], [60, 4]]), at([[0, 2], [10, 65]], 4), at([[-30, -40], [-30, 40]], 4), at([[80, 0], [80, 30]], 4)] });
  const dxf = parse(buildLayoutDXF(p));
  const fills = on(dxf, DXF_LAYERS.ROADS_FILL), lines = on(dxf, DXF_LAYERS.ROADS), groups = dxf.objects.filter(({ type }) => type === 'GROUP');
  assert.equal(fills.length, 5, 'one fill per road');
  assert.equal(fillPaths(dxf, fills[0]).length, 2, 'the loop is empty in the middle');
  const names = dxf.objects.find(({ g }) => g[3]?.[0] === 'PV-ROAD-1');
  assert.deepEqual(names.g[3], [1, 2, 3, 4, 5].map((n) => `PV-ROAD-${n}`));
  assert.deepEqual(names.g[350], groups.map(({ g }) => g[5][0]));
  const members = groups.map(({ g }) => g[340]);
  assert.deepEqual(members.map(([first]) => first), fills.map(({ g }) => g[5][0]), 'each group starts with its fill');
  assert.deepEqual(members.flat().sort(), [...fills, ...lines].map(({ g }) => g[5][0]).sort(), 'every piece in one group');

  const { surfaces } = geographicRoads(p.roads, p.sites, origin);
  const outline = surfaces.flatMap(({ body, outlined }) => {
    const rings = body.map((ring) => ring.map((q) => wgsToEgsa(...q)));
    return outlined ? rings : unionOutline(rings).map(({ points }) => points);
  });
  const length = (points) => points.slice(1).reduce((sum, q, i) => sum + len(q, points[i]), 0);
  const around = outline.reduce((sum, ring) => sum + length([...ring, ring[0]]), 0);
  const drawn = polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.ROADS);
  assert.ok(Math.abs(drawn.reduce((sum, { points, closed }) => sum + length(closed ? [...points, points[0]] : points), 0) - around) < 0.02, 'no line across a junction');
  for (const { points } of drawn) for (const q of points) assert.ok(Math.min(...outline.map((ring) => edgeDistance(q, ring))) < 0.001);

  const inside = ([x, y], ring) => ring.reduce((odd, [x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd;
  }, false);
  const odd = (q, rings) => rings.filter((ring) => inside(q, ring)).length % 2 === 1;
  const paths = fills.map((fill) => fillPaths(dxf, fill));
  for (let x = -64.137; x < 86; x += 1.713) for (let y = -68.219; y < 68; y += 1.717) {     // off the seams between the fills
    const q = wgsToEgsa(...LL([[x, y]])[0]);
    if (Math.min(...outline.map((ring) => edgeDistance(q, ring))) < 0.01) continue;
    assert.equal(paths.some((rings) => odd(q, rings)), odd(q, outline), `fill at ${x}, ${y}`);
  }
});

test('DXF roads that meet: no fill ends in the middle of the asphalt without another one under it, so no hairline shows', () => {
  const site = rect(-60, -65, 120, 130), road = (points, width, more = {}) => ({ points, width, offset: 1, ...more });
  const roads = [road(site, 5, { shift: -2.5, closed: true }), road([[-60, 0], [0, 1], [60, 4]], 5), road([[0, 2], [10, 65]], 4),
    road([[-30, -40], [-30, 40]], 4), road([[58, 30], [95, 42]], 6), road([[30, -65], [30, 3]], 4)];
  const inside = ([x, y], ring) => ring.reduce((odd, [x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd;
  }, false);
  const bodies = roadNetwork(roads, [site]).roads.flatMap(({ body }) => body), paved = (p) => bodies.some((ring) => inside(p, ring));
  const frame = localFrame(...origin);
  const drawn = drawnRoads(roads.map((r) => ({ ...r, points: r.points.map((p) => frame.toLonLat(...p)) })), [site.map((p) => frame.toLonLat(...p))], origin,
    (p) => frame.toLocal(...p));
  assert.deepEqual(drawn.map(({ fills }) => fills.length), roads.map(() => 1));
  const fills = drawn.map(({ fills: [rings] }) => (p) => rings.filter((ring) => inside(p, ring)).length % 2 === 1);
  let shared = 0;
  drawn.forEach(({ fills: [rings] }, own) => rings.forEach((ring) => ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], l = len(a, b);
    if (l < 0.05) return;
    for (const t of [0.1, 0.37, 0.63, 0.9]) {
      const at = (d) => [a[0] + (b[0] - a[0]) * t + ((b[1] - a[1]) / l) * d, a[1] + (b[1] - a[1]) * t - ((b[0] - a[0]) / l) * d];
      assert.ok(paved(at(-0.02)), 'a fill stays on the asphalt');
      if (!paved(at(0.02))) continue;
      shared++;
      assert.ok(fills.some((fill, k) => k !== own && fill(at(0.02)) && fill(at(-0.02))), `road ${own} at ${at(0)}`);
    }
  })));
  assert.ok(shared > 50);
});

test('DXF for AutoCAD 2000: every handle is its own, below the seed, and every owner and member exists', () => {
  const dxf = parse(buildLayoutDXF(project()));
  const records = [...dxf.tables, ...dxf.blocks, ...dxf.entities, ...dxf.objects].filter(({ type }) => type !== 'ENDTAB');
  const handles = records.map(({ type, g }) => (type === 'DIMSTYLE' ? g[105] : g[5])[0]);
  const known = new Set(handles);
  assert.equal(known.size, handles.length);
  assert.ok(Math.max(...handles.map((h) => parseInt(h, 16))) < parseInt(dxf.header.$HANDSEED[5], 16));
  for (const { type, g } of records) for (const code of [330, 340, 350, 390]) for (const to of g[code] || []) assert.ok(to === '0' || known.has(to), `${type} ${code} ${to}`);
});

test('DXF info block, north arrow and scale bar sit beside the plan at plot-scale sizes', () => {
  const dxf = parse(buildLayoutDXF(project()));
  const plan = Math.max(...polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.BOUNDARY).flatMap(({ points }) => points.map(([x]) => x)));
  const texts = on(dxf, DXF_LAYERS.TITLE, 'TEXT');
  assert.equal(texts[0].g[1][0], '\\U+03A6/\\U+0392 \\U+03B4\\U+03B9\\U+03AC\\U+03C4\\U+03B1\\U+03BE\\U+03B7');
  assert.ok(texts.some((t) => t.g[1][0] === 'YMP electric'));
  assert.ok(texts.some((t) => t.g[1][0] === '\\U+0395\\U+0393\\U+03A3\\U+039187 (EPSG:2100)'));
  for (const t of texts) assert.ok(xy(t)[0] > plan, 'block right of the plan');
  // 130 m plan → 1:750, so 2.5 mm text is 1.875 m and the 4.5 mm title 3.375 m
  const heights = texts.map((t) => Number(t.g[40][0]));
  assert.equal(Math.min(...heights), 1.875);
  assert.equal(Math.max(...heights), 3.375);
  assert.equal(Number(dxf.header.$TEXTSIZE[40]), 1.875);
  assert.equal(polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.TITLE).length, 1, 'one frame');
  assert.ok(on(dxf, DXF_LAYERS.TITLE_GRID, 'LINE').length >= 3);
  assert.ok(on(dxf, DXF_LAYERS.NORTH, 'TEXT').some((t) => t.g[1][0] === 'N'));
  assert.equal(on(dxf, DXF_LAYERS.NORTH, 'SOLID').length, 1);
  const bar = on(dxf, DXF_LAYERS.SCALE, 'TEXT').map((t) => t.g[1][0]);
  assert.match(bar.at(-1), /^\d+(\.\d)? m$/);
  for (const e of [...on(dxf, DXF_LAYERS.NORTH), ...on(dxf, DXF_LAYERS.SCALE)]) {
    if (e.g[10]) assert.ok(xy(e)[0] > plan);
  }
});

test('DXF scales text to the plant and falls back to summary lines', () => {
  const small = (s) => [LL(rect(0, 0, s, s * 0.6))];
  const height = (size) => {
    const dxf = parse(buildLayoutDXF({ sites: small(size), roads: [], modules: [], lines: ['PV', 'Date: 2026-12-10'] }));
    const rows = on(dxf, DXF_LAYERS.TITLE, 'TEXT');
    assert.ok(rows.some((t) => t.g[1][0] === 'Date') && rows.some((t) => t.g[1][0] === '2026-12-10'));
    return Number(dxf.header.$TEXTSIZE[40]);
  };
  assert.ok(height(30) < height(400) && height(400) < height(3000));
  assert.equal(height(30), 0.5);        // 1:200
  assert.equal(height(3000), 37.5);     // 1:15 000
  const none = parse(buildLayoutDXF({ sites: small(50), roads: [], modules: [] }));
  assert.ok(!none.layers.has(DXF_LAYERS.TITLE) && !none.layers.has(DXF_LAYERS.ROADS));
});

test('DXF colours modules per inverter on their own layers', () => {
  const p = project();
  const half = p.modules.length / 2;
  const moduleGroups = [
    { inverter: 1, color: '#dc4d58', modules: p.modules.slice(half) },
    { inverter: 0, color: '#3878dc', modules: p.modules.slice(0, half) },
  ];
  const dxf = parse(buildLayoutDXF({ ...p, moduleGroups }));
  assert.ok(!dxf.layers.has(DXF_LAYERS.MODULES));
  for (const [n, color] of [[1, '#3878dc'], [2, '#dc4d58']]) {
    const name = `${DXF_LAYERS.MODULES}-INV-${n}`;
    assert.equal(dxf.layers.get(name).color, nearestAci(color));
    moduleOutlines(dxf, name, moduleGroups.find(({ inverter }) => inverter + 1 === n).modules);
  }
  const names = [...dxf.layers.keys()];
  assert.ok(names.indexOf(`${DXF_LAYERS.MODULES}-INV-1`) < names.indexOf(`${DXF_LAYERS.MODULES}-INV-2`));
});

test('electrical DXF: equipment symbols with labels, cables per inverter on their own layers', () => {
  const { INVERTERS, OUTLET, TRENCHES, DC, AC } = DXF_ELECTRICAL_LAYERS;
  const tail = LL([[20, 85], [95, 85], [95, 100]]);
  const outlet = tail.at(-1);
  const point = tail[0];
  const dcPath = LL([[20, 62], [20, 80], [20, 85]]);
  const electrical = {
    inverters: [{ inverter: 2, point, color: '#dc4d58' }], outlet,
    trenches: [tail], dc: [{ inverter: 2, string: 0, kind: 'pair', points: dcPath }],
    ac: [{ inverter: 2, points: tail }, { inverter: 7, points: tail }],
  };
  const dxf = parse(buildLayoutDXF(project({ electrical, labels: { outlet: 'AC panel' } })));
  for (const layer of [INVERTERS, OUTLET, TRENCHES, `${DC}-INV-3`, `${AC}-INV-3`, `${AC}-INV-8`]) assert.ok(dxf.layers.has(layer), layer);
  assert.equal(dxf.layers.get(TRENCHES).ltype, 'PV-DASHED');
  for (const layer of [`${DC}-INV-3`, `${AC}-INV-3`, `${AC}-INV-8`, TRENCHES]) {
    const records = on(dxf, layer);
    // the DC path is one straight run: its middle vertex goes
    assert.deepEqual(records.map(({ type }) => type), ['LWPOLYLINE']);
    assert.equal(pointsOf(records[0]).length, layer.startsWith(DC) ? 2 : 3);
    assert.equal(Number(records[0].g[70][0]) & 1, 0, 'conductor is an open polyline');
    const [x, y] = wgsToEgsa(...(layer.startsWith(DC) ? dcPath : tail)[0]);
    assert.ok(len(xy(records[0]), [x, y]) < 0.0001);
  }
  const label = (layer, s) => on(dxf, layer, 'TEXT').find((e) => e.g[1][0] === s);
  for (const [layer, name, at] of [[INVERTERS, 'INV-3', point], [OUTLET, 'AC panel', outlet]]) {
    const text = label(layer, name);
    assert.ok(text, name);
    assert.equal(text.g[72][0], '1', 'centred');
    const [x, y] = wgsToEgsa(...at);
    const [tx, ty] = xy(text, 11);
    assert.ok(Math.abs(tx - x) < 1e-3 && ty > y, 'label above the symbol');
    assert.ok(on(dxf, layer, 'LWPOLYLINE').length >= 1);
  }
  assert.equal(on(dxf, OUTLET, 'SOLID').length, 1);
  const [x, y] = wgsToEgsa(...outlet);
  assert.ok(Number(dxf.header.$EXTMAX[10]) > x && Number(dxf.header.$EXTMAX[20]) > y);
  const hidden = parse(buildLayoutDXF(project({ electrical: { inverters: [], outlet } })));
  for (const layer of [DC, `${AC}-INV`, TRENCHES, INVERTERS]) assert.ok(![...hidden.layers.keys()].some((n) => n.startsWith(layer)), layer);
  assert.ok(hidden.layers.has(OUTLET));
  assert.ok(!hidden.layers.has(DXF_ELECTRICAL_LAYERS.TERMINALS));
});

test('electrical DXF keeps crowded equipment callouts off the modules and preserves inverter cable endpoints', () => {
  const { INVERTERS, LEADERS, DC_POS } = DXF_ELECTRICAL_LAYERS;
  const modules = Array.from({ length: 15 }, (_, i) => LL(rect((i % 5) * 1.13, Math.floor(i / 5) * 2.19, 1.11, 2.17)));
  const [a, b] = LL([[2.8, 3.2], [3.95, 4.8]]);
  const electrical = {
    inverters: [{ inverter: 0, point: a }, { inverter: 1, point: b }],
    dc: [{ inverter: 0, kind: 'positive', points: [LL([[-3, 3]])[0], a] }],
  };
  const dxf = parse(buildLayoutDXF({ sites: [LL(rect(-6, -6, 18, 19))], modules, electrical }));
  const outline = moduleOutlines(dxf, DXF_LAYERS.MODULES, modules).flat();
  const span = (ring, k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))];
  const clear = (shape) => [0, 1].some((k) => {
    const [a0, a1] = span(shape, k), [b0, b1] = span(outline, k);
    return a1 < b0 || a0 > b1;
  });
  const symbols = polylines(dxf).filter(({ layer }) => layer === INVERTERS);
  const labels = on(dxf, INVERTERS, 'TEXT');
  const leaders = on(dxf, LEADERS, 'LINE');
  assert.equal(leaders.length, 2);
  [a, b].forEach((anchor, i) => {
    assert.ok(clear(symbols[i].points), 'symbol occupies clear space');
    const [x, y] = xy(labels[i], 11), h = Number(labels[i].g[40][0]);
    assert.ok(clear([[x - 2 * h, y - 0.3 * h], [x + 2 * h, y + 1.1 * h]]), 'text occupies clear space');
    assert.ok(len(xy(leaders[i]), wgsToEgsa(...anchor)) < 0.00008, 'leader points to actual equipment');
    assert.ok(edgeDistance(xy(leaders[i], 11), symbols[i].points) < 0.00015, 'leader touches the symbol');
  });
  const homeRun = polylines(dxf).find(({ layer }) => layer === `${DC_POS}-INV-1`);
  assert.ok(len(homeRun.points.at(-1), wgsToEgsa(...a)) < 0.00008, 'the detailed conductor reaches the actual inverter');
});

test('electrical DXF: + and − at the string terminals', () => {
  const { TERMINALS } = DXF_ELECTRICAL_LAYERS;
  const [plus, minus] = LL([[20, 62], [24, 62]]);
  const electrical = { inverters: [], terminals: [
    { inverter: 0, string: 0, polarity: 'positive', point: plus }, { inverter: 0, string: 0, polarity: 'negative', point: minus },
  ] };
  const dxf = parse(buildLayoutDXF(project({ electrical })));
  const texts = on(dxf, TERMINALS, 'TEXT');
  assert.deepEqual(texts.map((e) => e.g[1][0]), ['+', '\\U+2212']);
  texts.forEach((text, i) => {
    const [x, y] = wgsToEgsa(...[plus, minus][i]);
    const [tx, ty] = xy(text, 11);
    assert.ok(Math.abs(tx - x) < 1e-3 && Math.abs(ty - y) < 1e-3, 'centred on the module');
  });
});

test('electrical DXF opens on shared routes and retains the detailed layers', () => {
  const { DC_ROUTES, AC_ROUTES, DC_POS, AC, INVERTERS, OUTLET, TERMINALS } = DXF_ELECTRICAL_LAYERS;
  const [string, inverter, secondInverter, junction, outlet] = LL([[0, 60], [20, 85], [35, 75], [35, 85], [70, 85]]);
  const electrical = {
    inverters: [{ inverter: 0, point: inverter }, { inverter: 1, point: secondInverter }],
    outlet,
    bundles: [{ points: [string, inverter], count: 2 }],
    dc: [{ inverter: 0, string: 0, kind: 'positive', points: [string, inverter] }],
    terminals: [{ inverter: 0, string: 0, polarity: 'positive', point: string }],
    ac: [{ inverter: 0, points: [inverter, junction, outlet] }, { inverter: 1, points: [secondInverter, junction, outlet] }],
  };
  const dxf = parse(buildLayoutDXF(project({ electrical, cableOverview: true })));
  for (const layer of [DC_ROUTES, AC_ROUTES, INVERTERS, OUTLET]) assert.ok(dxf.layers.get(layer).color > 0, layer);
  for (const layer of [`${DC_POS}-INV-1`, `${AC}-INV-1`, `${AC}-INV-2`, TERMINALS]) {
    assert.ok(dxf.layers.get(layer).color < 0 && on(dxf, layer).length, layer);
  }
  const routes = (layer) => polylines(dxf).filter((entry) => entry.layer === layer).map(({ points }) => points);
  for (const layer of [DC_ROUTES, AC_ROUTES]) for (const { g } of on(dxf, layer, 'LWPOLYLINE')) {
    assert.ok(Number(g[43][0]) > 0.05, 'routes have a width');
  }
  const [dc] = routes(DC_ROUTES);
  assert.ok(len(dc[0], wgsToEgsa(...string)) < 0.001);
  const inverterSymbol = polylines(dxf).find(({ layer }) => layer === INVERTERS);
  assert.ok(edgeDistance(dc.at(-1), inverterSymbol.points) < 0.00015, 'visible route stops at the edge of the inverter symbol');
  const ac = routes(AC_ROUTES);
  assert.equal(ac.length, 2, 'a trunk and one branch, the shared trench written once');
  const outletSymbol = polylines(dxf).find(({ layer }) => layer === OUTLET);
  const last = ac.flat().sort((a, b) => len(a, wgsToEgsa(...outlet)) - len(b, wgsToEgsa(...outlet)))[0];
  assert.ok(edgeDistance(last, outletSymbol.points) < 0.00015, 'AC route stops at the edge of the outlet symbol');
  assert.ok(on(dxf, INVERTERS, 'TEXT').some(({ g }) => g[1][0] === 'INV-2'));
});

test('a shared road crossing exports once in the overview with each DC conductor editable', () => {
  const { DC_ROUTES, DC_POS, DC_NEG } = DXF_ELECTRICAL_LAYERS;
  const site = rect(-24, -12, 42, 34);
  const road = { points: [[-4, -20], [5, 25]], width: 4, offset: 0 };
  const inverter = [6, 8], kinds = ['positive', 'negative'];
  const tables = [0, 7].map((y, id) => ({ id: String(id), corners: rect(-18 + id, y, 12, 2) }));
  const targets = tables.map(({ id, corners: [[x, y]] }) => ({
    key: id, inverter: 0,
    positive: { tableId: id, point: [x + 0.6, y + 1] },
    negative: { tableId: id, point: [x + 11.4, y + 1] },
  }));
  const runs = routeStringCables({ tables, sites: [site], roads: [road], strings: targets, inverters: new Map([[0, inverter]]) });
  const moduleByRef = new Map(), strings = [], routes = [];
  for (const [id, target] of targets.entries()) {
    const modules = kinds.map((kind, slot) => {
      const ref = { tableId: target.key, slot }, key = manualModuleKey(ref);
      moduleByRef.set(key, { key, center: LL([target[kind].point])[0] });
      routes.push({ kind, string: id, inverter: 0, waypoints: LL(runs.get(target.key)[kind]) });
      return ref;
    });
    strings.push({ id, inverter: 0, modules });
  }
  const layout = { frame, moduleByRef };
  const saved = parseManualElectrical({ v: 1, strings, routes, inverters: [{ id: 0, point: LL([inverter])[0] }] });
  const solution = solveManualElectrical({ project: saved, layout });
  const electrical = manualElectricalLayers(solution);
  const dxf = parse(buildLayoutDXF({ origin, sites: [LL(site)], roads: [{ ...road, points: LL(road.points) }], electrical, cableOverview: true }));
  const toLocal = (point) => frame.toLocal(...egsaToWgs(...point));
  const roadSide = ([x, y]) => x - 0.2 * y;
  const crosses = ([a, b]) => roadSide(a) * roadSide(b) < 0;
  const bundles = electrical.bundles.filter(({ points }) => crosses(points.map((point) => frame.toLocal(...point))));
  const crossings = polylines(dxf).filter(({ layer }) => layer === DC_ROUTES)
    .flatMap(({ points }) => points.slice(1).map((point, i) => [points[i], point].map(toLocal))).filter(crosses);
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].count, 2);
  assert.equal(crossings.length, 1);
  assert.ok(Math.abs(crossings[0][0][1] - frame.toLocal(...bundles[0].points[0])[1]) < 0.003);

  for (const [kind, layer] of [['positive', `${DC_POS}-INV-1`], ['negative', `${DC_NEG}-INV-1`]]) {
    assert.ok(dxf.layers.get(layer).color < 0, 'detailed editable routes start hidden');
    const details = polylines(dxf).filter((entry) => entry.layer === layer);
    assert.equal(details.length, strings.length);
    details.forEach(({ points }, i) => {
      // the route, moved to its lane: + and − of a string 0.10 m apart, strings 0.25 m apart
      const route = electrical.dc.find((entry) => entry.kind === kind && entry.string === i);
      const expected = conductorShape(route.points.map((point) => wgsToEgsa(...point)), route);
      assert.equal(points.length, expected.length);
      points.forEach((point, j) => assert.ok(len(point, expected[j]) < 0.00008));
    });
  }
  // at the inverter, where + and − of a string share the route, they lie 0.10 m apart
  const end = (layer, i) => polylines(dxf).filter((entry) => entry.layer === layer)[i].points.at(-1);
  for (const i of [0, 1]) assert.ok(Math.abs(len(end(`${DC_POS}-INV-1`, i), end(`${DC_NEG}-INV-1`, i)) - 0.10) < 0.01, '+ and − are not one polyline');
});

test('electrical DXF: + and − home runs on their own layers, the string wiring under the modules, nothing twice', () => {
  const { DC_POS, DC_NEG, DC_STRING } = DXF_ELECTRICAL_LAYERS;
  const inverter = LL([[20, 90]])[0];
  // a straight run with inner vertices on it, and a repeated link path
  const links = LL([[0, 61], [5, 61], [10, 61], [15, 61]]);
  const electrical = {
    inverters: [{ inverter: 0, point: inverter }],
    dc: [
      { inverter: 0, string: 0, kind: 'links', points: links },
      { inverter: 0, string: 0, kind: 'links', points: [...links].reverse() },
      { inverter: 0, string: 0, kind: 'return', polarity: 'negative', points: LL([[15, 61.1], [0, 61.1]]) },
      { inverter: 0, string: 0, kind: 'positive', points: LL([[0, 61], [0, 80], [5, 80], [12, 80], [19.6, 80], [19.6, 90]]) },
      { inverter: 0, string: 0, kind: 'negative', points: LL([[0.2, 61], [0.2, 80.2], [19.4, 80.2], [19.4, 89.6]]) },
    ],
  };
  const dxf = parse(buildLayoutDXF(project({ electrical })));
  const pos = `${DC_POS}-INV-1`, neg = `${DC_NEG}-INV-1`, wiring = `${DC_STRING}-INV-1`;
  assert.equal(dxf.layers.get(pos).color, 10, 'red');
  assert.equal(dxf.layers.get(neg).color, 172, 'dark blue');
  assert.ok([8, 9].includes(dxf.layers.get(wiring).color), 'neutral grey');
  assert.ok(!dxf.layers.has('PV-DC-INV-1'));
  const lines = polylines(dxf);
  // the link path once (its reverse is the same conductor), the return beside it
  assert.equal(lines.filter(({ layer }) => layer === wiring).length, 2);
  // straight runs are single segments: [0,61] → [0,80] → [19.6,80] → [19.6,90]
  const plus = lines.find(({ layer }) => layer === pos);
  assert.equal(plus.points.length, 4);
  assert.equal(lines.find(({ layer }) => layer === wiring).points.length, 2);
  // the string wiring lies under the module outlines, the home runs above them
  const first = (layer) => dxf.entities.findIndex((e) => e.g[8]?.[0] === layer);
  assert.ok(first(wiring) < first(DXF_LAYERS.MODULES) && first(DXF_LAYERS.MODULES) < first(pos));
});

test('electrical DXF: the inverter symbol is never crossed by the conductors that end at it', () => {
  const { INVERTERS, DC_POS, DC_NEG } = DXF_ELECTRICAL_LAYERS;
  const centre = [20, 90];
  // conductors from two directions on side-by-side lanes, ending 0.4 m before the centre
  const dc = [];
  for (const [k, lane] of [-0.3, -0.1, 0.1, 0.3].entries()) {
    dc.push({ inverter: 0, string: k, kind: k % 2 ? 'negative' : 'positive', points: LL([[0, 90 + lane], [19.6, 90 + lane]]) });
    dc.push({ inverter: 0, string: 4 + k, kind: k % 2 ? 'negative' : 'positive', points: LL([[20 + lane, 70], [20 + lane, 89.6]]) });
  }
  const dxf = parse(buildLayoutDXF(project({ electrical: { inverters: [{ inverter: 0, point: LL([centre])[0] }], dc } })));
  const [symbol] = polylines(dxf).filter(({ layer }) => layer === INVERTERS);
  assert.equal(symbol.points.length, 4);
  const [cx, cy] = wgsToEgsa(...LL([centre])[0]);
  const half = Math.max(...symbol.points.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  assert.ok(half > 0.2 && half <= 0.4 + 1e-6, `${half}`);
  // no conductor vertex or segment comes inside the circle around the square
  for (const { layer, points } of polylines(dxf)) {
    if (![DC_POS, DC_NEG].some((base) => layer.startsWith(base))) continue;
    for (let i = 1; i < points.length; i++) assert.ok(distance([cx, cy], points[i - 1], points[i]) >= half - 1e-6);
  }
});
