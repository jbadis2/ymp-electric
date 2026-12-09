import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, DXF_ELECTRICAL_LAYERS, DXF_LAYERS } from '../assets/js/tools/layout/export.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const LL = (pts) => pts.map(([x, y]) => frame.toLonLat(x, y));
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

function project(extra = {}) {
  const tables = [], modules = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 4; col++) {
      const x = -56 + col * 28, y = -60 + row * 12;
      if (Math.abs(y) < 5) continue;
      tables.push(LL(rect(x, y, 26, 4.4)));
      for (let m = 0; m < 23; m++) modules.push(LL(rect(x + m * 1.13, y, 1.11, 2.17)));
    }
  }
  return {
    sites: [LL(rect(-60, -65, 60, 130)), LL(rect(0, -65, 60, 130))],
    zones: [LL(rect(20, 30, 15, 15))],
    roads: [{ points: LL([[-55, 0], [55, 0]]), width: 4, offset: 1 }],
    origin, tables, modules,
    lines: ['Φ/Β διάταξη', '500 kWp · 1000 × 500 Wp', '2026-12-09'],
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
  return { pairs, header, tables: records(sections.TABLES), entities: records(sections.ENTITIES), blocks: sections.BLOCKS };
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
      const x = Number(e.g[k][0]), y = Number(e.g[k + 10][0]);
      assert.ok(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1], `${e.type} ${x},${y} outside extents`);
    }
    n++;
  }
  assert.ok(n > 1000);
});

test('DXF entities are plain, editable model-space geometry on PV layers', () => {
  const p = project();
  const dxf = parse(buildLayoutDXF(p));
  assert.equal(dxf.blocks.length, 0, 'no blocks');
  assert.ok(!dxf.pairs.some(([c, v]) => c === 67 && v.trim() === '1'), 'no paper-space entities');
  const layers = new Set(dxf.tables.filter((r) => r.type === 'LAYER').map((r) => r.g[2][0]));
  const layerTable = dxf.tables.find((r) => r.type === 'TABLE' && r.g[2]?.[0] === 'LAYER');
  assert.equal(Number(layerTable.g[70][0]), layers.size);
  const colours = dxf.tables.filter((r) => r.type === 'LAYER' && r.g[2][0] !== '0').map((r) => r.g[62][0]);
  assert.equal(new Set(colours).size, colours.length, 'each PV layer has its own colour');
  for (const layer of Object.values(DXF_LAYERS)) assert.ok(layers.has(layer), layer);

  const count = {};
  const last = {};
  let open = null, vertices = 0;
  dxf.entities.forEach((e, i) => {
    const layer = e.g[8]?.[0];
    assert.ok(layer?.startsWith('PV-') && layers.has(layer), `${e.type} on layer ${layer}`);
    assert.ok(['POLYLINE', 'VERTEX', 'SEQEND', 'TEXT', 'SOLID', 'LINE'].includes(e.type), e.type);
    assert.equal(e.g[62], undefined, 'colour ByLayer');
    last[layer] = i;
    if (e.type === 'SOLID' || e.type === 'LINE') {
      assert.equal(open, null);
      count[`${layer} ${e.type}`] = (count[`${layer} ${e.type}`] || 0) + 1;
      if (e.type === 'SOLID') {
        // R12 order 1, 2, 4, 3: the edges 1→2 and 3→4 run the same way, so the fill is not a bow tie
        const P = [10, 11, 12, 13].map((k) => [Number(e.g[k][0]), Number(e.g[k + 10][0])]);
        const dot = (P[1][0] - P[0][0]) * (P[3][0] - P[2][0]) + (P[1][1] - P[0][1]) * (P[3][1] - P[2][1]);
        assert.ok(dot > 0, 'solid is a rectangle');
      }
      return;
    }
    if (e.type === 'POLYLINE') {
      assert.equal(open, null);
      assert.equal(e.g[66][0], '1');
      assert.equal(Number(e.g[70][0]) & 1, 1, 'closed');
      open = layer; vertices = 0;
      count[layer] = (count[layer] || 0) + 1;
    } else if (e.type === 'VERTEX') {
      assert.equal(layer, open); vertices++;
    } else if (e.type === 'SEQEND') {
      assert.ok(vertices >= 3); open = null;
    } else {
      assert.equal(open, null);
      count[layer] = (count[layer] || 0) + 1;
      assert.match(e.g[1][0], /^[\x20-\x7e]*$/, 'text is ASCII with \\U+ escapes');
    }
  });
  assert.equal(open, null);
  assert.equal(count[DXF_LAYERS.BOUNDARY], 2);
  assert.equal(count[DXF_LAYERS.ZONES], 1);
  assert.equal(count[DXF_LAYERS.ROADS], 1);
  assert.equal(count[DXF_LAYERS.TABLES], p.tables.length);
  assert.equal(count[DXF_LAYERS.MODULES], p.modules.length);
  // one fill (SOLID) and one half-cut LINE per module, each on its own layer
  assert.equal(count[`${DXF_LAYERS.MODULES_FILL} SOLID`], p.modules.length);
  assert.equal(count[`${DXF_LAYERS.MODULES_SPLIT} LINE`], p.modules.length);
  assert.equal(count[DXF_LAYERS.TEXT], p.lines.length);
  // table outlines are drawn last, over the module edges
  for (const l of [DXF_LAYERS.MODULES, DXF_LAYERS.MODULES_FILL, DXF_LAYERS.MODULES_SPLIT]) assert.ok(last[DXF_LAYERS.TABLES] > last[l], l);
  // module layers keep distinct colours
  const colour = (n) => dxf.tables.find((r) => r.type === 'LAYER' && r.g[2][0] === n).g[62][0];
  assert.notEqual(colour(DXF_LAYERS.MODULES), colour(DXF_LAYERS.MODULES_FILL));
});

test('DXF half-cut line crosses the middle of the long side of each module', () => {
  const dxf = parse(buildLayoutDXF(project()));
  const lines = dxf.entities.filter((e) => e.type === 'LINE');
  const solids = dxf.entities.filter((e) => e.type === 'SOLID');
  assert.equal(lines.length, solids.length);
  const pts = (e, keys) => keys.map((k) => [Number(e.g[k][0]), Number(e.g[k + 10][0])]);
  lines.forEach((ln, i) => {
    const [p, q] = pts(ln, [10, 11]);
    const [a, b, d, c] = pts(solids[i], [10, 11, 12, 13]);
    const len = (u, v) => Math.hypot(v[0] - u[0], v[1] - u[1]);
    // the line is as long as the short side and runs through the centre of the module
    assert.ok(Math.abs(len(p, q) - Math.min(len(a, b), len(a, d))) < 1e-3);
    const centre = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    assert.ok(len([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], centre) < 1e-3);
  });
});

test('DXF summary text sits beside the plan at a readable height', () => {
  const dxf = parse(buildLayoutDXF(project()));
  const plan = dxf.entities.filter((e) => e.type === 'VERTEX').map((e) => Number(e.g[10][0]));
  const right = Math.max(...plan);
  const texts = dxf.entities.filter((e) => e.type === 'TEXT');
  assert.equal(texts[0].g[1][0], '\\U+03A6/\\U+0392 \\U+03B4\\U+03B9\\U+03AC\\U+03C4\\U+03B1\\U+03BE\\U+03B7');
  for (const t of texts) {
    assert.ok(Number(t.g[10][0]) > right, 'text right of the plan');
    const h = Number(t.g[40][0]);
    assert.ok(h >= 1 && h <= 5, `text height ${h} m`);
  }
});

test('DXF without roads has no road layers; without text no PV-TEXT entities', () => {
  const dxf = parse(buildLayoutDXF(project({ roads: [], lines: [] })));
  const layers = dxf.tables.filter((r) => r.type === 'LAYER').map((r) => r.g[2][0]);
  assert.ok(!layers.includes(DXF_LAYERS.ROADS) && !layers.includes(DXF_LAYERS.ROAD_MARGIN));
  assert.ok(!dxf.entities.some((e) => e.type === 'TEXT'));
  assert.equal(dxf.header.$TILEMODE[70], '1');
});

test('electrical DXF exports equipment and open conductor paths on separate layers', () => {
  const { INVERTERS, OUTLET, TRENCHES, DC, AC } = DXF_ELECTRICAL_LAYERS;
  const tail = LL([[20, 85], [95, 85], [95, 100]]);
  const outlet = tail.at(-1);
  const point = tail[0];
  const dcPath = LL([[20, 62], [20, 80], [20, 85]]);
  const electrical = {
    inverters: [{ inverter: 2, point, color: '#dc4d58' }], outlet,
    trenches: [tail], dc: [{ inverter: 2, string: 0, kind: 'positive', points: dcPath }],
    ac: [{ inverter: 2, points: tail }, { inverter: 7, points: tail }],
  };
  const entries = parse(buildLayoutDXF(project({ electrical })));
  const namedLayers = entries.tables.filter((record) => record.type === 'LAYER').map((record) => record.g[2][0]);
  for (const layer of [INVERTERS, OUTLET, TRENCHES, DC, `${AC}-INV-3`, `${AC}-INV-8`]) assert.ok(namedLayers.includes(layer));
  for (const layer of [DC, `${AC}-INV-3`, `${AC}-INV-8`, TRENCHES]) {
    const records = entries.entities.filter((record) => record.g[8]?.[0] === layer);
    assert.deepEqual(records.map(({ type }) => type), ['POLYLINE', 'VERTEX', 'VERTEX', 'VERTEX', 'SEQEND']);
    assert.equal(records[0].g[70][0], '0', 'conductor is an open polyline');
    const [lon, lat] = (layer === DC ? dcPath : tail)[0];
    const [x, y] = wgsToEgsa(lon, lat);
    assert.ok(Math.abs(Number(records[1].g[10][0]) - x) < 0.0001);
    assert.ok(Math.abs(Number(records[1].g[20][0]) - y) < 0.0001);
  }
  for (const [layer, name] of [[INVERTERS, 'INV-3'], [OUTLET, 'AC']]) {
    assert.ok(entries.entities.some((e) => e.type === 'TEXT' && e.g[8][0] === layer && e.g[1][0] === name));
  }
  const [x, y] = wgsToEgsa(...outlet);
  assert.ok(Number(entries.header.$EXTMAX[10]) > x && Number(entries.header.$EXTMAX[20]) > y);
  const hidden = parse(buildLayoutDXF(project({ electrical: { inverters: [], outlet } })));
  for (const layer of [DC, AC, TRENCHES, INVERTERS]) {
    assert.ok(!hidden.tables.some((record) => record.type === 'LAYER' && record.g[2][0] === layer));
  }
});
