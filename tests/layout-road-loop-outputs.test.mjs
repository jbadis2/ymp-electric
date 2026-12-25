// Shifted roads and loops in everything that saves or uses roads. One plot of 100 × 60 m, one road 5 m wide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { createShare } from '../assets/js/tools/layout/share.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { localFrame, egsaToWgs } from '../assets/js/tools/layout/geo.js';
import { fitChecker } from '../assets/js/tools/layout/edit.js';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';
import { roadNetwork } from '../assets/js/tools/layout/road-junctions.js';
import { buildLayoutDXF, buildLayoutKML, DXF_LAYERS } from '../assets/js/tools/layout/export.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';
import { terrainDesign } from '../assets/js/tools/layout/terrain-scene.js';

const origin = [23.9, 38.4], frame = localFrame(...origin);
const toLonLat = (ring) => ring.map((p) => frame.toLonLat(...p)), toLocal = (ring) => ring.map((p) => frame.toLocal(...p));
const plot = [[-50, -30], [50, -30], [50, 30], [-50, 30]];
const loop = { points: plot, width: 5, offset: 1, closed: true };
// the asphalt across the east side and across the south side (the open road runs from south to north): [from, to]
const cases = {
  inside: { road: { ...loop, shift: -2.5 }, x: [45, 50], y: [-30, -25] },
  centred: { road: loop, x: [47.5, 52.5], y: [-32.5, -27.5] },
  outside: { road: { ...loop, shift: 2.5 }, x: [50, 55], y: [-35, -30] },
  // the direction it was drawn in does not matter
  reversed: { road: { ...loop, points: [...plot].reverse(), shift: -2.5 }, x: [45, 50], y: [-30, -25] },
  open: { road: { points: [[0, -30], [0, 30]], width: 5, offset: 1, shift: -2.5 }, x: [0, 5] },
};
const saved = ({ points, ...road }) => ({ points: toLonLat(points), ...road });

function fixture(context, roads) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} }, querySelector: $, focus() {}, addEventListener() {} });
    return nodes.get(selector);
  };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {} };
  context.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete globalThis.localStorage;
    delete globalThis.window;
  });
  const format = new Intl.NumberFormat('el', { maximumFractionDigits: 4, useGrouping: false });
  const app = {
    $, changed() {}, toast() {}, root: { querySelector: $ }, form: { querySelectorAll: () => [] },
    F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, syncControls() {}, syncEditUi() {}, stale: false, selection: new Set(),
    map: { redraw() {}, setBasemap() {}, setClip() {}, setView() {}, fitLonLat() {} },
    electricalControls: { refresh() {}, setSelection() {} }, underlay: { discard() {}, sync() {} },
    mapEl: $('#map'), cursorEl: $('#cursor'), allPoints: () => [], aoiMercator: () => null,
    setMode() {}, select() {}, renderZones() {}, closePreview() {}, closeTerrain() {},
  };
  Object.assign(app, createStore(app), { save() {} });
  Object.assign(app, createResults(app), createProject(app), createShare(app));
  Object.assign(app.state, { origin, sites: [toLonLat(plot)], roads: roads.map(saved), view: { lon: 23.9, lat: 38.4, z: 18 } });
  return app;
}
const tableIds = (app) => app.layout.result.tables.map(({ id, corners }) => [id, corners.map((c) => c.map((v) => +v.toFixed(6)))]);

/** Where the asphalt lies on the line y = at (axis 0) or x = at (axis 1), as merged [from, to]. */
function across(rings, axis, at) {
  const spans = [];
  for (const ring of rings) {
    const hits = ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length], k = 1 - axis;
      return (a[k] < at) === (b[k] < at) ? [] : [a[axis] + (b[axis] - a[axis]) * (at - a[k]) / (b[k] - a[k])];
    }).sort((a, b) => a - b);
    for (let i = 1; i < hits.length; i += 2) spans.push([hits[i - 1], hits[i]]);
  }
  return spans.sort((a, b) => a[0] - b[0]).reduce((out, [from, to]) => {
    if (out.length && from <= out.at(-1)[1] + 1e-6) out.at(-1)[1] = Math.max(out.at(-1)[1], to);
    else out.push([from, to]);
    return out;
  }, []);
}
function assertPlace(rings, { x, y }, tolerance, label) {
  const near = (actual, expected, what) => expected.forEach((v, i) =>
    assert.ok(Math.abs(actual[i] - v) <= tolerance, `${label} ${what}: ${actual} instead of ${expected}`));
  const row = across(rings, 0, 1.3);
  assert.equal(row.length, y ? 2 : 1, `${label}: crossed once per side`);
  near(row.at(-1), x, 'east');
  if (!y) return;
  near(row[0], [-x[1], -x[0]], 'west');
  const column = across(rings, 1, 3.7);
  assert.equal(column.length, 2);
  near(column[0], y, 'south');
  near(column[1], [-y[1], -y[0]], 'north');
}

for (const [name, item] of Object.entries(cases)) {
  test(`${name}: the project file, the saved fill, undo and the link keep the road and its panels`, (context) => {
    const app = fixture(context, [item.road]), { state } = app, road = structuredClone(state.roads[0]);
    app.recompute(true);
    const tables = tableIds(app);
    assert.ok(tables.length > 20);
    assert.deepEqual(state.fill.roads, [road]);

    const other = fixture(context, []);
    other.loadState(JSON.parse(JSON.stringify(app.snapshot())));
    other.restoreLayout();
    assert.deepEqual(other.state.roads, [road]);
    assert.deepEqual(other.state.fill.roads, [road]);
    assert.deepEqual(tableIds(other), tables);
    assert.equal(other.stale, false);

    app.pushHistory();
    state.roads = [];
    app.siteChanged();
    assert.deepEqual([tableIds(app), app.stale], [tables, true], 'the panels stay, out of date');
    app.undo();
    assert.deepEqual(state.roads, [road]);
    assert.deepEqual(tableIds(app), tables);
    assert.equal(app.stale, false);
    app.redo();
    assert.deepEqual(state.roads, []);
    app.undo();

    const link = app.hashParams();
    const [size] = link.get('roads').split('~');
    assert.equal(size, { inside: '5,1,-2.5,1', centred: '5,1,0,1', outside: '5,1,2.5,1', reversed: '5,1,-2.5,1', open: '5,1,-2.5' }[name]);
    const opened = fixture(context, []);
    opened.state.sites = [];
    opened.applyHash(new URLSearchParams(link.toString()));
    const [{ points, ...rest }] = opened.state.roads, { points: drawn, ...expected } = road;
    assert.deepEqual(rest, expected);
    assert.ok(points.length === drawn.length && points.every((p, i) => p.every((v, k) => Math.abs(v - drawn[i][k]) < 1e-9)));
    assert.equal(opened.state.filled, true);
    assert.equal(opened.layout.result.tables.length, tables.length);
  });

  test(`${name}: panels keep the clearance from the asphalt, and one moved onto it is a conflict`, (context) => {
    const app = fixture(context, [item.road]);
    app.state.inputs.setback = '0';
    app.recompute(true);
    const { frame: f, result, params } = app.layout;
    const local = (ring) => toLonLat(ring).map((p) => f.toLocal(...p));
    const asphalt = roadNetwork([{ ...item.road, offset: 0 }], [plot]).roads[0].body;
    const samples = asphalt.flatMap((ring) => ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return [0, 0.25, 0.5, 0.75].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    })).map((p) => local([p])[0]);
    const distance = ([x, y], corners) => {
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      return Math.hypot(Math.max(Math.min(...xs) - x, 0, x - Math.max(...xs)), Math.max(Math.min(...ys) - y, 0, y - Math.max(...ys)));
    };
    for (const { id, corners } of result.tables) for (const p of samples) assert.ok(distance(p, corners) > 0.98, `table ${id} at ${p}`);
    const fits = fitChecker([local(plot)], [], params, [{ ...item.road, points: local(item.road.points) }]);
    for (const { corners } of result.tables) assert.ok(fits(corners));
    if (name === 'outside') return;                         // the clearance alone reaches into the plot
    const east = result.tables.reduce((a, b) => (Math.max(...b.corners.map((c) => c[0])) > Math.max(...a.corners.map((c) => c[0])) ? b : a));
    const by = name === 'open' ? 2.5 - (east.corners[0][0] + east.corners[1][0]) / 2 : item.x[0] + 0.5 - Math.max(...east.corners.map((c) => c[0]));
    assert.equal(fits(east.corners.map(([x, y]) => [x + by, y])), false);
  });

  test(`${name}: DXF, KML, sheet and 3D draw the asphalt in the same place`, (context) => {
    const app = fixture(context, [item.road]);
    const design = { sites: app.state.sites, zones: [], roads: app.state.roads, origin, tables: [], modules: [], lines: [], title: 'x' };
    const kml = buildLayoutKML({ ...design, names: { road: (n) => `Road ${n}` } });
    const polygons = kml.match(/<name>Road 1<\/name>.*?<\/Placemark>/s)[0].match(/<coordinates>[^<]+/g)
      .map((text) => toLocal(text.slice(13).trim().split(/\s+/).map((p) => p.split(',').map(Number).slice(0, 2))));
    assertPlace(polygons, item, 0.02, 'KML');

    // outline of the road in the file: ΕΓΣΑ87 metres
    const lines = buildLayoutDXF(design).split('\r\n'), outlines = [];
    let on = null;
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const [code, value] = [lines[i].trim(), lines[i + 1]];
      if (code === '0') on = value === 'LWPOLYLINE' ? [] : null;
      else if (code === '8' && on && value === DXF_LAYERS.ROADS) outlines.push(on);
      else if (code === '10') on?.push([Number(value)]);
      else if (code === '20') on?.at(-1).push(Number(value));
    }
    assert.equal(outlines.length, item.road.closed ? 2 : 1, 'one outline, and one for the hole of a loop');
    const ring = (points) => toLocal(points.map(([E, N]) => { const p = egsaToWgs(E, N); return Array.isArray(p) ? p : [p.lon, p.lat]; }));
    const [outer, hole] = outlines.map(ring).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
    const rings = hole ? across([outer], 0, 1.3).concat(across([hole], 0, 1.3)) : across([outer], 0, 1.3);
    if (hole) {
      assert.ok(Math.abs(rings[0][1] - item.x[1]) < 0.02 && Math.abs(rings[1][1] - item.x[0]) < 0.02, `DXF ${rings}`);
    } else assert.ok(Math.abs(rings[0][0] - item.x[0]) < 0.02 && Math.abs(rings[0][1] - item.x[1]) < 0.02, `DXF ${rings}`);

    app.recompute(true);
    const { roads, projectBounds } = terrainDesign(app.state, app.layout, null, frame);
    assertPlace(roads, item, 0.02, '3D');
    assert.ok(projectBounds[2] >= Math.max(50, item.x[1]) - 0.02);

    const { svg, ratio } = renderSheet({
      size: 'A4', orient: 'landscape', ...design, pv: [],
      tx: { sub: '', legend: ['Site', 'Zone', 'Panels'], road: 'Road', roadMargin: 'Clear', dataHead: '', rows: [], legendHead: '', sourcesHead: '', sources: [], sourceNote: '', block: [['P', 'x']], scaleLbl: '', stamp: '' },
    });
    const path = (colour) => [...svg.match(new RegExp(`<path d="([^"]+)" fill="${colour}"`))[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const asphalt = path('#cbd4ce'), extent = (k) => Math.max(...asphalt.map((p) => p[k])) - Math.min(...asphalt.map((p) => p[k]));
    const wide = item.road.closed ? 2 * item.x[1] : 5;
    assert.ok(Math.abs(extent(0) * ratio / 1000 - wide) < wide * 0.003 + 0.02 * ratio / 1000, `sheet: ${extent(0) * ratio / 1000} m`);
  });
}

test('the sheet makes room for a road outside a small plot; a road left with nothing is in no file', () => {
  const small = [[-6, -5], [6, -5], [6, 5], [-6, 5]];
  const sheet = (road) => {
    const { svg, ratio } = renderSheet({
      size: 'A4', orient: 'landscape', sites: [toLonLat(small)], zones: [], roads: road ? [saved(road)] : [], origin, pv: [],
      tx: { sub: '', legend: ['Site', 'Zone', 'Panels'], road: 'Road', roadMargin: 'Clear', dataHead: '', rows: [], legendHead: '', sourcesHead: '', sources: [], sourceNote: '', block: [['P', 'x']], scaleLbl: '', stamp: '' },
    });
    const [, x, y, w, h] = svg.match(/<clipPath id="lyMapClip"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/).map(Number);
    return { svg, ratio, x, y, w, h };
  };
  const out = sheet({ points: small, width: 8, offset: 0, closed: true, shift: 4 });
  assert.ok(out.ratio > sheet(null).ratio);
  assert.ok(26 * 1000 / out.ratio <= out.h && 28 * 1000 / out.ratio <= out.w);
  const gone = { sites: [toLonLat(small)], zones: [], roads: [saved({ points: small, width: 20, offset: 0, closed: true, shift: -10 })], origin, tables: [], modules: [], lines: [], title: 'x' };
  assert.doesNotMatch(buildLayoutKML(gone), /<MultiGeometry><\/MultiGeometry>/);
  assert.doesNotMatch(buildLayoutDXF(gone), /NaN/);
});

test('a link with a bad shift or loop mark drops the road and does not fill', (context) => {
  const app = fixture(context, [cases.inside.road]);
  app.recompute(true);
  const link = app.hashParams(), text = link.get('roads');
  for (const size of ['5,1,x', '5,1,', '5,1,-2.5,2', '5,1,-2.5,', '5,1,-2.5,1,1', '5,1,2000,1']) {
    link.set('roads', text.replace('5,1,-2.5,1', size));
    const opened = fixture(context, []);
    opened.state.sites = [];
    opened.applyHash(new URLSearchParams(link.toString()));
    assert.deepEqual([opened.state.roads.length, opened.state.filled], [0, false], size);
  }
});

/* ── cables ──────────────────────────────────────────────────────────── */
const turned = (deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return ([x, y]) => [x * c - y * s, x * s + y * c]; };
/** Rows of tables 14 × 3 m at an angle to the plot, clear of the asphalt; one string on each. */
function field(turn, clear) {
  const tables = [], strings = [];
  for (let row = -4; row <= 4; row++) for (let col = -3; col <= 3; col++) {
    const x = col * 14.5 - 7, y = row * 6;
    const corners = [[x, y], [x + 14, y], [x + 14, y + 3], [x, y + 3]].map(turn), id = `${row}:${col}`;
    if (!corners.every(clear)) continue;
    tables.push({ id, corners });
    strings.push({
      key: id, inverter: 0, positive: { tableId: id, point: turn([x + 0.5, y + 1.5]) }, negative: { tableId: id, point: turn([x + 13.5, y + 1.5]) },
    });
  }
  return { tables, strings };
}
/** Metres of the longest single stretch of a path under the asphalt. */
function underAsphalt(points, body) {
  const boxed = body.map((ring) => ({ ring, box: [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))]) }));
  const deep = (p) => boxed.some(({ ring, box: [w, e, s, n] }) => p[0] > w && p[0] < e && p[1] > s && p[1] < n && ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return length < 1e-9 || ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length > -1e-6;
  }));
  let longest = 0, run = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(length / 0.1);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      run = deep([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) ? run + length / n : 0;
      longest = Math.max(longest, run);
    }
  }
  return longest;
}

for (const deg of [0, 17]) for (const [name, x] of [['inside', 43], ['centred', 45.5], ['outside', 48]]) {
  test(`cables of rows turned ${deg}° cross a loop ${name} the boundary straight, on any side of it`, () => {
    const { road } = cases[name], { tables, strings } = field(turned(deg), ([px, py]) => Math.abs(px) < x && Math.abs(py) < x - 20);
    const [{ body }] = roadNetwork([road], [plot]).roads;
    for (const point of [[60, 4], [-60, -3], [5, 41], [60, 38], [2, 0.5]]) {
      if (tables.some(({ corners: [a, b, , d] }) => { const u = [(point[0] - a[0]), (point[1] - a[1])]; const at = (e, l) => (u[0] * (e[0] - a[0]) + u[1] * (e[1] - a[1])) / l / l; const s = at(b, 14), t = at(d, 3); return s > -0.05 && s < 1.05 && t > -0.2 && t < 1.2; })) continue;
      const runs = routeStringCables({ tables, sites: [plot], roads: [road], strings, inverters: new Map([[0, point]]), tilt: 20 });
      const inside = Math.abs(point[0]) < 40 && Math.abs(point[1]) < 20;
      for (const string of strings) for (const kind of ['positive', 'negative']) {
        const run = runs.get(string.key)?.[kind];
        assert.ok(run, `${string.key} to ${point}`);
        const length = underAsphalt([string[kind].point, ...run, point], body);
        assert.ok(inside ? length === 0 : length > 4.8 && length < 5 * 1.5, `${string.key} ${kind} to ${point}: ${length.toFixed(1)} m under the asphalt`);
      }
    }
  });
}

test('cables run beside a loop round a zone, not under it, and into it by one crossing', () => {
  const zone = [[-9, -8], [10, -7], [9, 8], [-8, 7]], road = { points: zone, width: 4, offset: 0, closed: true, shift: 2 };
  const { tables, strings } = field(turned(10), ([x, y]) => (Math.abs(x) > 15 || Math.abs(y) > 13) && Math.abs(x) < 49 && Math.abs(y) < 29);
  const [{ body }] = roadNetwork([road], [plot]).roads;
  for (const [point, most] of [[[60, 2], 0], [[0, -36], 0], [[1, 1], 6.5]]) {
    const runs = routeStringCables({ tables, sites: [plot], roads: [road], strings, inverters: new Map([[0, point]]), tilt: 20 });
    for (const string of strings) for (const kind of ['positive', 'negative']) {
      const length = underAsphalt([string[kind].point, ...runs.get(string.key)[kind], point], body);
      assert.ok(length <= most, `${string.key} ${kind} to ${point}: ${length.toFixed(1)} m`);
    }
  }
});

test('a loop that fills the neck of the plot is crossed on both sides', () => {
  const strip = [[-50, -8], [50, -8], [50, 8], [-50, 8]], ring = [[-8, -8], [8, -8], [8, 8], [-8, 8]];
  const road = { points: ring, width: 4, offset: 0, closed: true, shift: -2 };
  const table = { id: 't', corners: [[-40, -2], [-20, -2], [-20, 1], [-40, 1]] };
  const far = { id: 'u', corners: [[20, -2], [40, -2], [40, 1], [20, 1]] };
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 't', point: [-39, 0] }, negative: { tableId: 't', point: [-21, 0] } }];
  const point = [45, 0];
  const runs = routeStringCables({ tables: [table, far], sites: [strip], roads: [road], strings, inverters: new Map([[0, point]]), tilt: 20 });
  const [{ body }] = roadNetwork([road], [strip]).roads;
  for (const kind of ['positive', 'negative']) {
    const length = underAsphalt([strings[0][kind].point, ...runs.get('s')[kind], point], body);
    assert.ok(length > 3.8 && length < 4.5, `${kind}: ${length.toFixed(1)} m in one stretch`);
  }
});

/* ── nothing changes without the new keys ────────────────────────────── */
function plainOutputs(app) {
  const { state } = app;
  app.recompute(true);
  const round = (key, value) => (typeof value === 'number' ? +value.toFixed(7) : value);
  const design = { sites: state.sites, zones: [], roads: state.roads, origin, tables: [], modules: [], lines: [], title: 'x' };
  const roads = state.roads.map(({ points, width }) => ({ points: toLocal(points), width }));
  const { tables } = app.layout.result, centre = ({ corners }) => [0, 1].map((k) => corners.reduce((sum, c) => sum + c[k] / 4, 0));
  const strings = tables.filter((_, i) => i % 4 === 0).map((tb) => ({
    key: tb.id, inverter: 0, positive: { tableId: tb.id, point: centre(tb.modules[0]) }, negative: { tableId: tb.id, point: centre(tb.modules.at(-1)) },
  }));
  return {
    link: app.hashParams().toString(),
    file: JSON.stringify(app.snapshot().roads) + JSON.stringify(app.snapshot().fill.roads),
    panels: JSON.stringify(tables.map(({ corners }) => corners), round),
    cables: JSON.stringify([...routeStringCables({ tables, sites: [plot], roads, strings, inverters: new Map([[0, [-20, 40]]]), tilt: 20 })], round),
    dxf: buildLayoutDXF(design), kml: buildLayoutKML(design),
  };
}
test('roads without shift and closed give the same output as before those existed', (context) => {
  const app = fixture(context, [
    { points: [[-50, -10], [-10, -8], [12, 14], [50, 12]], width: 5, offset: 1 }, { points: [[-10, -8], [4, -30]], width: 3.5, offset: 0 },
  ]);
  const digests = Object.fromEntries(Object.entries(plainOutputs(app)).map(([key, text]) => [key, createHash('sha1').update(text).digest('hex').slice(0, 12)]));
  // taken with the code of 292bed8; the KML since it leaves out zones and clearances, the DXF since it is of AutoCAD 2000 and its fills overlap; both since a road is drawn in the plane of the layout (3 mm); the cables since they keep off the tables of others and run in the middle of the aisles
  assert.deepEqual(digests, {
    link: 'fa294132bff4', file: '5711aa86202d', panels: '19a4e6ff0f51', cables: '2e30857aab1d', dxf: '5ee8715e72fb', kml: 'ddab9b80983c',
  });
});
