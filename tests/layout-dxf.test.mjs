import { test } from 'node:test';
import assert from 'node:assert/strict';
import { egsaToWgs, localFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, DXF_ELECTRICAL_LAYERS, DXF_LAYERS, splitLayer } from '../assets/js/tools/layout/export.js';
import { lighterAci, nearestAci } from '../assets/js/tools/layout/dxf-geometry.js';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';
import { manualElectricalLayers, manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const LL = (pts) => pts.map(([x, y]) => frame.toLonLat(x, y));
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const TABLE_WIDTH = 23 * 1.13 - 0.02;

/** 40 tables of 23 portrait modules (1.11 × 2.17 m, 2 cm apart), a road through the middle. */
function project(extra = {}) {
  const tables = [], modules = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 4; col++) {
      const x = -56 + col * 28, y = -60 + row * 12;
      if (Math.abs(y) < 5) continue;
      const table = [];
      for (let m = 0; m < 23; m++) table.push(LL(rect(x + m * 1.13, y, 1.11, 2.17)));
      tables.push(table);
      modules.push(...table);
    }
  }
  return {
    sites: [LL(rect(-60, -65, 60, 130)), LL(rect(0, -65, 60, 130))],
    zones: [LL(rect(20, 30, 15, 15))],
    roads: [{ points: LL([[-55, 0], [55, 0]]), width: 4, offset: 1 }],
    origin, modules, tables,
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
  return { pairs, header, tables, layers, entities: records(sections.ENTITIES), blocks: sections.BLOCKS };
}

const xy = (e, k = 10) => [Number(e.g[k][0]), Number(e.g[k + 10][0])];
const on = (dxf, layer, type) => dxf.entities.filter((e) => e.g[8]?.[0] === layer && (!type || e.type === type));
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Polylines as point lists: [{ layer, closed, points }]. */
function polylines(dxf) {
  const out = [];
  for (const e of dxf.entities) {
    if (e.type === 'POLYLINE') out.push({ layer: e.g[8][0], closed: (Number(e.g[70][0]) & 1) === 1, points: [] });
    else if (e.type === 'VERTEX') out.at(-1).points.push(xy(e));
  }
  return out;
}

test('DXF opens in model space with the active viewport on the plan', () => {
  const dxf = parse(buildLayoutDXF(project()));
  assert.deepEqual(dxf.pairs.at(-1), [0, 'EOF']);
  assert.equal(dxf.header.$ACADVER[1], 'AC1009');
  assert.equal(dxf.header.$TILEMODE[70], '1');
  const min = [Number(dxf.header.$EXTMIN[10]), Number(dxf.header.$EXTMIN[20])];
  const max = [Number(dxf.header.$EXTMAX[10]), Number(dxf.header.$EXTMAX[20])];
  // ΕΓΣΑ87 metres, not a local or sheet frame.
  assert.ok(min[0] > 300000 && max[0] < 900000 && min[1] > 3800000 && max[1] < 4600000, `${min} ${max}`);
  assert.deepEqual([Number(dxf.header.$LIMMIN[10]), Number(dxf.header.$LIMMIN[20])], min);
  assert.deepEqual([Number(dxf.header.$LIMMAX[10]), Number(dxf.header.$LIMMAX[20])], max);

  const vport = dxf.tables.find((r) => r.type === 'VPORT' && r.g[2][0] === '*ACTIVE');
  assert.ok(vport, 'VPORT *ACTIVE exists');
  const [cx, cy] = [Number(vport.g[12][0]), Number(vport.g[22][0])];
  assert.ok(cx > min[0] && cx < max[0] && cy > min[1] && cy < max[1], 'view centre inside the extents');
  const height = Number(vport.g[40][0]), aspect = Number(vport.g[41][0]);
  assert.ok(height >= max[1] - min[1] && height * aspect >= max[0] - min[0], 'view covers the extents');
  assert.ok(height < (max[1] - min[1]) * 3, 'view is zoomed on the plan');

  // Every vertex, solid / line point and text insertion point lies inside $EXTMIN/$EXTMAX.
  let n = 0;
  for (const e of dxf.entities) {
    if (!['VERTEX', 'TEXT', 'SOLID', 'LINE'].includes(e.type)) continue;
    for (const k of e.type === 'SOLID' ? [10, 11, 12, 13] : e.type === 'LINE' ? [10, 11] : [10]) {
      const [x, y] = xy(e, k);
      assert.ok(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1], `${e.type} ${x},${y} outside extents`);
    }
    n++;
  }
  assert.ok(n > 1000);
});

test('DXF is plain ByLayer line work on named PV layers, without zones, table outlines or module fill', () => {
  const dxf = parse(buildLayoutDXF(project()));
  assert.equal(dxf.blocks.length, 0, 'no blocks');
  assert.ok(!dxf.pairs.some(([c, v]) => c === 67 && v.trim() === '1'), 'no paper-space entities');
  const layerTable = dxf.tables.find((r) => r.type === 'TABLE' && r.g[2]?.[0] === 'LAYER');
  assert.equal(Number(layerTable.g[70][0]), dxf.layers.size);
  for (const name of ['PV-ZONES', 'PV-TABLES', 'PV-MODULES-FILL', 'PV-ROAD-MARGIN', 'PV-TEXT']) assert.ok(!dxf.layers.has(name), name);
  const ltypes = new Set(dxf.tables.filter((r) => r.type === 'LTYPE').map((r) => r.g[2][0]));
  for (const [name, { color, ltype }] of dxf.layers) {
    assert.ok(name === '0' || name.startsWith('PV-'), name);
    assert.ok(color >= 1 && color <= 255, `${name} colour ${color}`);
    assert.ok(ltypes.has(ltype), `${name} linetype ${ltype}`);
  }
  let open = null;
  for (const e of dxf.entities) {
    const layer = e.g[8]?.[0];
    assert.ok(layer?.startsWith('PV-') && dxf.layers.has(layer), `${e.type} on layer ${layer}`);
    assert.ok(['POLYLINE', 'VERTEX', 'SEQEND', 'TEXT', 'SOLID', 'LINE'].includes(e.type), e.type);
    assert.equal(e.g[62], undefined, 'colour ByLayer');
    assert.equal(e.g[6], undefined, 'linetype ByLayer');
    if (e.type === 'POLYLINE') { assert.equal(open, null); assert.equal(e.g[66][0], '1'); open = layer; }
    else if (e.type === 'VERTEX') assert.equal(layer, open);
    else if (e.type === 'SEQEND') open = null;
    else assert.equal(open, null);
    if (e.type === 'TEXT') assert.match(e.g[1][0], /^[\x20-\x7e]*$/, 'text is ASCII with \\U+ escapes');
    if (e.type === 'SOLID') assert.ok([DXF_LAYERS.ROADS_FILL, DXF_LAYERS.NORTH, DXF_LAYERS.SCALE].includes(layer), `no fill on ${layer}`);
  }
  assert.equal(open, null);
  // zones are not drawn at all: nothing inside the keep-out square that is not a module grid line
  assert.equal(polylines(dxf).filter((p) => p.layer === DXF_LAYERS.BOUNDARY).length, 2);
  assert.equal(dxf.layers.get(DXF_LAYERS.BOUNDARY).ltype, 'PV-DASHDOT');
});

test('DXF module grid: every shared edge is one line, no duplicates, in the glass colour', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  const lines = on(dxf, DXF_LAYERS.MODULES, 'LINE').map((e) => [xy(e, 10), xy(e, 11)]);
  assert.equal(on(dxf, DXF_LAYERS.MODULES).length, lines.length, 'modules are LINEs only');
  // per table: bottom and top edges across the table, and 24 cross lines (23 modules share 22 inner edges)
  assert.equal(lines.length, p.tables.length * (2 + 24));
  const long = lines.filter(([a, b]) => len(a, b) > 20);
  assert.equal(long.length, p.tables.length * 2);
  for (const [a, b] of long) assert.ok(Math.abs(len(a, b) - TABLE_WIDTH) < 0.01, `${len(a, b)}`);
  const short = lines.filter(([a, b]) => len(a, b) < 20);
  for (const [a, b] of short) assert.ok(Math.abs(len(a, b) - 2.17) < 0.01);
  // no two module lines overlap
  const key = ([a, b]) => [a, b].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).sort().join('|');
  assert.equal(new Set(lines.map(key)).size, lines.length);
  // the colour of the app's glass, a lighter shade of the same hue for the half-cut line
  const glass = dxf.layers.get(DXF_LAYERS.MODULES).color;
  assert.equal(dxf.layers.get(splitLayer(DXF_LAYERS.MODULES)).color, lighterAci(glass));
  assert.equal(Math.floor(glass / 10), Math.floor(lighterAci(glass) / 10), 'same hue');
});

test('DXF half-cut line runs once across each table, through the middle of the long side', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  const splits = on(dxf, splitLayer(DXF_LAYERS.MODULES), 'LINE').map((e) => [xy(e, 10), xy(e, 11)]);
  assert.equal(splits.length, p.tables.length);
  const centres = p.tables.map((table) => {
    const pts = [table[0][0], table.at(-1)[2]].map(([lon, lat]) => wgsToEgsa(lon, lat));
    return [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
  });
  for (const [a, b] of splits) {
    assert.ok(Math.abs(len(a, b) - TABLE_WIDTH) < 0.01);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    assert.ok(centres.some((c) => len(c, mid) < 0.01), 'through a table centre');
  }
});

test('DXF roads: a grey fill of SOLID triangles covering the road, its outline, no clearance band', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  const outline = polylines(dxf).filter(({ layer }) => layer === DXF_LAYERS.ROADS);
  assert.equal(outline.length, 1);
  assert.ok(outline[0].closed);
  const area = (pts) => Math.abs(pts.reduce((s, [x, y], i) => {
    const [x2, y2] = pts[(i + 1) % pts.length];
    return s + x * y2 - x2 * y;
  }, 0)) / 2;
  const solids = on(dxf, DXF_LAYERS.ROADS_FILL, 'SOLID').map((e) => [10, 11, 12, 13].map((k) => xy(e, k)));
  assert.ok(solids.length >= 2);
  for (const s of solids) assert.deepEqual(s[2], s[3], 'triangles (third point repeated)');
  const filled = solids.reduce((sum, [a, b, c]) => sum + area([a, b, c]), 0);
  assert.ok(Math.abs(filled - area(outline[0].points)) < 0.01, `${filled} vs ${area(outline[0].points)}`);
  assert.ok(Math.abs(area(outline[0].points) - 4 * 110) < 2, 'the 4 m road, not its clearance');
  const { color } = dxf.layers.get(DXF_LAYERS.ROADS_FILL);
  assert.ok(color === 8 || color === 9 || color >= 250, 'grey');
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
    if (e.g[10] && e.type !== 'POLYLINE') assert.ok(xy(e)[0] > plan);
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
    assert.equal(dxf.layers.get(splitLayer(name)).color, lighterAci(nearestAci(color)));
    assert.equal(on(dxf, name, 'LINE').length, (p.tables.length / 2) * 26);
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
    const vertices = layer.startsWith(DC) ? ['VERTEX', 'VERTEX'] : ['VERTEX', 'VERTEX', 'VERTEX'];
    assert.deepEqual(records.map(({ type }) => type), ['POLYLINE', ...vertices, 'SEQEND']);
    assert.equal(Number(records[0].g[70][0]) & 1, 0, 'conductor is an open polyline');
    const [x, y] = wgsToEgsa(...(layer.startsWith(DC) ? dcPath : tail)[0]);
    assert.ok(len(xy(records[1]), [x, y]) < 0.0001);
  }
  const label = (layer, s) => on(dxf, layer, 'TEXT').find((e) => e.g[1][0] === s);
  for (const [layer, name, at] of [[INVERTERS, 'INV-3', point], [OUTLET, 'AC panel', outlet]]) {
    const text = label(layer, name);
    assert.ok(text, name);
    assert.equal(text.g[72][0], '1', 'centred');
    const [x, y] = wgsToEgsa(...at);
    const [tx, ty] = xy(text, 11);
    assert.ok(Math.abs(tx - x) < 1e-3 && ty > y, 'label above the symbol');
    assert.ok(on(dxf, layer, 'POLYLINE').length >= 1);
  }
  assert.equal(on(dxf, OUTLET, 'SOLID').length, 1);
  const [x, y] = wgsToEgsa(...outlet);
  assert.ok(Number(dxf.header.$EXTMAX[10]) > x && Number(dxf.header.$EXTMAX[20]) > y);
  const hidden = parse(buildLayoutDXF(project({ electrical: { inverters: [], outlet } })));
  for (const layer of [DC, `${AC}-INV`, TRENCHES, INVERTERS]) assert.ok(![...hidden.layers.keys()].some((n) => n.startsWith(layer)), layer);
  assert.ok(hidden.layers.has(OUTLET));
  assert.ok(!hidden.layers.has(DXF_ELECTRICAL_LAYERS.TERMINALS));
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
  const [dc] = on(dxf, DC_ROUTES, 'LINE');
  assert.ok(len(xy(dc), wgsToEgsa(...string)) < 0.001);
  assert.ok(len(xy(dc, 11), wgsToEgsa(...inverter)) > 1, 'visible route stops at the inverter symbol');
  const ac = on(dxf, AC_ROUTES, 'LINE');
  assert.equal(ac.length, 3, 'shared trench is written once');
  assert.ok(ac.every((line) => [xy(line), xy(line, 11)].every((p) => len(p, wgsToEgsa(...outlet)) > 1)));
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
  const crossings = on(dxf, DC_ROUTES, 'LINE').map((line) => [xy(line), xy(line, 11)].map(toLocal)).filter(crosses);
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].count, 2);
  assert.equal(crossings.length, 1);
  assert.ok(Math.abs(crossings[0][0][1] - frame.toLocal(...bundles[0].points[0])[1]) < 0.003);

  for (const [kind, layer] of [['positive', `${DC_POS}-INV-1`], ['negative', `${DC_NEG}-INV-1`]]) {
    assert.ok(dxf.layers.get(layer).color < 0, 'detailed editable routes start hidden');
    const details = polylines(dxf).filter((entry) => entry.layer === layer);
    assert.equal(details.length, strings.length);
    details.forEach(({ points }, i) => {
      const expected = electrical.dc.find((entry) => entry.kind === kind && entry.string === i).points.map((point) => wgsToEgsa(...point));
      assert.equal(points.length, expected.length);
      points.forEach((point, j) => assert.ok(len(point, expected[j]) < 0.00008));
      const local = points.map(toLocal);
      const metres = local.slice(1).reduce((sum, point, j) => sum + len(local[j], point), 0);
      assert.ok(Math.abs(metres - solution.dc[i].lengths[kind]) < 0.002, kind);
    });
  }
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
  // the string wiring lies under the module grid, the home runs above it
  const first = (layer) => dxf.entities.findIndex((e) => e.g[8]?.[0] === layer);
  assert.ok(first(wiring) < first(DXF_LAYERS.MODULES) && first(DXF_LAYERS.MODULES) < first(pos));
});

test('electrical DXF: the inverter square is never crossed by the conductors that end at it', () => {
  const { INVERTERS, DC_POS, DC_NEG } = DXF_ELECTRICAL_LAYERS;
  const centre = [20, 90];
  // conductors from two directions on side-by-side lanes, ending 0.4 m before the centre
  const dc = [];
  for (const [k, lane] of [-0.3, -0.1, 0.1, 0.3].entries()) {
    dc.push({ inverter: 0, string: k, kind: k % 2 ? 'negative' : 'positive', points: LL([[0, 90 + lane], [19.6, 90 + lane]]) });
    dc.push({ inverter: 0, string: 4 + k, kind: k % 2 ? 'negative' : 'positive', points: LL([[20 + lane, 70], [20 + lane, 89.6]]) });
  }
  const dxf = parse(buildLayoutDXF(project({ electrical: { inverters: [{ inverter: 0, point: LL([centre])[0] }], dc } })));
  const [square] = polylines(dxf).filter(({ layer }) => layer === INVERTERS);
  assert.equal(square.points.length, 4);
  const [cx, cy] = wgsToEgsa(...LL([centre])[0]);
  const half = Math.max(...square.points.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  assert.ok(half > 0.2 && half <= 0.4 + 1e-6, `${half}`);
  // no conductor vertex or segment comes inside the circle around the square
  const distance = (p, a, b) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
  };
  for (const { layer, points } of polylines(dxf)) {
    if (![DC_POS, DC_NEG].some((base) => layer.startsWith(base))) continue;
    for (let i = 1; i < points.length; i++) assert.ok(distance([cx, cy], points[i - 1], points[i]) >= half - 1e-6);
  }
});
