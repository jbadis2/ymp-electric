import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, DXF_LAYERS } from '../assets/js/tools/layout/export.js';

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

  // Every vertex and text insertion point lies inside $EXTMIN/$EXTMAX.
  let n = 0;
  for (const e of dxf.entities) {
    if (e.type !== 'VERTEX' && e.type !== 'TEXT') continue;
    const x = Number(e.g[10][0]), y = Number(e.g[20][0]);
    assert.ok(x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1], `${e.type} ${x},${y} outside extents`);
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
  let open = null, vertices = 0;
  for (const e of dxf.entities) {
    const layer = e.g[8]?.[0];
    assert.ok(layer?.startsWith('PV-') && layers.has(layer), `${e.type} on layer ${layer}`);
    assert.ok(['POLYLINE', 'VERTEX', 'SEQEND', 'TEXT'].includes(e.type), e.type);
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
  }
  assert.equal(open, null);
  assert.equal(count[DXF_LAYERS.BOUNDARY], 2);
  assert.equal(count[DXF_LAYERS.ZONES], 1);
  assert.equal(count[DXF_LAYERS.ROADS], 1);
  assert.equal(count[DXF_LAYERS.TABLES], p.tables.length);
  assert.equal(count[DXF_LAYERS.MODULES], p.modules.length);
  assert.equal(count[DXF_LAYERS.TEXT], p.lines.length);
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
