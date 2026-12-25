import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame, planFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, buildLayoutKML } from '../assets/js/tools/layout/export.js';
import { createExports } from '../assets/js/tools/layout/exports.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { buildPvsyst } from '../assets/js/tools/layout/pvsyst.js';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createStore } from '../assets/js/tools/layout/state.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';
import { newStorageItem } from '../assets/js/tools/layout/storage.js';
import { storageLines, storageName, storageObjects } from '../assets/js/tools/layout/storage-report.js';
import { newSubstation, substationGeometry } from '../assets/js/tools/layout/substation.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import { terrainDesign, terrainScene, TERRAIN_VERTEX_BYTES } from '../assets/js/tools/layout/terrain-scene.js';
import { setLang } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js';

const origin = [22.42, 39.62], RAD = Math.PI / 180;
const frame = localFrame(...origin);
const geo = (p) => frame.toLonLat(...p);
const rect = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]];
const near = (a, b, tolerance, note = '') => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} vs ${b}`);
const near2 = (p, q, tolerance, note = '') => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= tolerance, `${note} ${p} vs ${q}`);

/** The corners of a turned rectangle worked out here, without the code under test. */
const turned = ([x, y], length, width, degrees) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
  const u = a * length / 2, v = b * width / 2, c = Math.cos(degrees * RAD), s = Math.sin(degrees * RAD);
  return [x + u * c - v * s, y + u * s + v * c];
});
/** Metres east and north of the origin from the textbook length of a degree on the ellipsoid. */
const metresFrom = ([lon, lat]) => {
  const f = origin[1] * RAD;
  return [(lon - origin[0]) * (111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f)), (lat - origin[1]) * (111132.92 - 559.82 * Math.cos(2 * f) + 1.175 * Math.cos(4 * f))];
};

const SPEC = [
  { type: 'container', at: [30, 12], length: 6.06, width: 2.44, height: 2.9, rotation: 0 },
  { type: 'container', at: [30, -14], length: 12.2, width: 2.5, height: 3.1, rotation: 30, name: 'Μπαταρία «Βόρεια» & <Α>' },
  { type: 'cabinet', at: [-34, 10], length: 1.3, width: 1.4, height: 2.3, rotation: -55 },
  { type: 'pcs', at: [-34, -9], length: 1.6, width: 1, height: 2.2, rotation: 90 },
];
const items = SPEC.map(({ type, at, name, ...size }, id) => ({ ...newStorageItem(id, type, geo(at), size), ...(name && { name }) }));
const sites = [rect(-20, -20, 20, 20).map(geo)];
const slope = ([x, y]) => 100 + 0.12 * x - 0.07 * y;
const terrainOver = ([w, s, e, n]) => createTerrain([w, s, e, n], 1, 1, [[w, s], [e, s], [w, n], [e, n]].map(slope));

const params = { gapMod: 0.02, modLen: 2, modWid: 1, wp: 600, tilt: 20, azimuth: 0, orient: 'P', stack: 1, pitch: 6, keepout: 1 };
const layout = { frame, params, result: { tables: [{ corners: rect(0, 0, 2.02, 1.88), modules: [
  { key: 'a', corners: rect(0, 0, 1, 1.88) }, { key: 'b', corners: rect(1.02, 0, 2.02, 1.88) }], cols: 2 }] } };

test('names: the own one, else the type with its number; counts per type and size', (context) => {
  context.after(() => setLang('el'));
  setLang('el');
  assert.deepEqual(items.map((item) => storageName(items, item)), ['Μπαταρία 1', 'Μπαταρία «Βόρεια» & <Α>', 'Καμπίνα 1', 'PCS 1']);
  setLang('en');
  assert.equal(storageName(items, items[2]), 'Cabinet 1');
  const fmt = { int: String, plain: String };
  assert.deepEqual(storageLines(items, fmt).map(({ label, value }) => [label, value]), [
    ['Battery', '1 · 6.06 × 2.44 × 2.9 m'], ['Battery', '1 · 12.2 × 2.5 × 3.1 m'], ['Cabinet', '1 · 1.3 × 1.4 × 2.3 m'], ['PCS', '1 · 1.6 × 1 × 2.2 m']]);
  const many = [3, 3, 4, 5].map((length, id) => newStorageItem(id, 'cabinet', origin, { length }));
  assert.deepEqual(storageLines(many, fmt), [{ type: 'cabinet', label: 'Cabinet', value: '4 · 3 sizes' }]);
  assert.deepEqual([storageObjects(undefined), storageLines(undefined, fmt)], [[], []]);
});

/* ── 3D ── */
const vertices = (bytes) => {
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  return Array.from({ length: bytes.length / TERRAIN_VERTEX_BYTES }, (_, i) => ({
    p: [...floats.subarray(i * 5, i * 5 + 3)], rgb: [...bytes.subarray(i * 20 + 12, i * 20 + 15)].join(), lifted: bytes[i * 20 + 15], material: bytes[i * 20 + 18],
  }));
};
const designOf = (storage, extra = {}) => terrainDesign({ sites, roads: [], origin, removed: new Set(), storage }, null, { inverters: [], ...extra }, frame);

test('3D: a box of the true size, turned about its centre, lying on the slope under it', () => {
  const design = { ...designOf(items), sites: [] }, terrain = terrainOver(design.bounds);
  const [w, s, e, n] = design.bounds, mid = [(w + e) / 2, (s + n) / 2];
  const colours = new Set(), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (v) => v.map((x) => x / Math.hypot(...v));
  const up = unit([-0.12, 0.07, 1]);   // square to slope()
  for (const [i, spec] of SPEC.entries()) {
    const only = { ...design, storage: [design.storage[i]] };
    const plain = vertices(terrainScene(terrain, { ...design, storage: [] }).triangles).length;
    const scene = terrainScene(terrain, only), added = vertices(scene.triangles).slice(plain);
    const c = Math.cos(spec.rotation * RAD), sn = Math.sin(spec.rotation * RAD);
    const along = unit([c, sn, 0.12 * c - 0.07 * sn]);
    const across = [up[1] * along[2] - up[2] * along[1], up[2] * along[0] - up[0] * along[2], up[0] * along[1] - up[1] * along[0]];
    const body = added.filter(({ material }) => material !== 13).map((v) => {   // without the slab on the ground around it
      const d = [v.p[0] + mid[0] - spec.at[0], v.p[1] + mid[1] - spec.at[1], v.p[2] + slope(mid) - slope(spec.at)];
      return { ...v, q: [dot(d, along), dot(d, across), dot(d, up)] };
    });
    const roof = body.filter(({ q }) => Math.abs(q[2] - spec.height) < 1e-3).map(({ rgb }) => rgb);
    colours.add(roof.sort((a, b) => roof.filter((v) => v === b).length - roof.filter((v) => v === a).length)[0]);
    assert.ok(body.every(({ lifted }) => lifted === 0), 'the mounting height of the panels does not lift it');
    const seen = new Set();
    for (const { q: [x, y, z] } of body) {
      const k = turned([0, 0], spec.length, spec.width, 0).findIndex((corner) => Math.hypot(corner[0] - x, corner[1] - y) < 3e-3);
      if (k >= 0 && Math.abs(z - spec.height) < 1e-3) seen.add(`${k} top`);
      if (k >= 0 && Math.abs(z) < 1e-3) seen.add(`${k} base`);
      // handles and hinges stand out of the walls by a few centimetres; nothing goes into the ground
      assert.ok(Math.abs(x) < spec.length / 2 + 0.05 && Math.abs(y) < spec.width / 2 + 0.05, `${spec.type} vertex ${x}, ${y}`);
      assert.ok(z > -1e-3 && z < spec.height + 1e-3, `${spec.type} height ${z}`);
    }
    assert.equal(seen.size, 8, 'all eight corners');
  }
  // white or light grey, as the real ones are: batteries and PCS alike
  for (const colour of colours) {
    const rgb = String(colour).split(',').map(Number);
    assert.ok(rgb.length >= 3 && Math.min(...rgb.slice(0, 3)) > 150 && Math.max(...rgb.slice(0, 3)) - Math.min(...rgb.slice(0, 3)) < 12, `roof ${colour}`);
  }
});

test('3D: the bounds take in an item far from the plot, without any panels; none or undefined changes nothing', () => {
  const far = newStorageItem(0, 'container', geo([400, -250]), { rotation: 45 });
  const { bounds, projectBounds } = designOf([far]);
  const [x, y] = turned([400, -250], 6.06, 2.44, 45).reduce(([a, b], [c, d]) => [Math.max(a, c), Math.min(b, d)], [-Infinity, Infinity]);
  near(projectBounds[2], x, 0.01);
  near(projectBounds[1], y, 0.01);
  assert.ok(bounds[2] > x && bounds[1] < y);
  assert.deepEqual(designOf(undefined), designOf([]));
});

test('3D: a low substation is drawn at its own height', () => {
  for (const height of [1.5, 2.9]) {
    const station = { ...newSubstation(0, geo([0, 0]), { rotation: 20 }), height };
    const design = { ...designOf([], { substations: [{ ...station, ...substationGeometry(station) }] }), sites: [] };   // without the fence
    const flat = createTerrain(design.bounds, 1, 1, [5, 5, 5, 5]);
    near(terrainScene(flat, design).high, height, 1e-6);
  }
});

/* ── PVsyst ── */
const numbers = (text) => text.trim().split(/\s+/).map(Number);
const now = new Date('2026-12-23T10:00:00Z');

test('PVsyst: each item is a closed z-up box with its place, turn, height and name, lying on the slope', (context) => {
  context.after(() => setLang('el'));
  setLang('el');
  const terrain = terrainOver([-60, -60, 60, 60]);
  const file = (extra) => buildPvsyst({ layout, removed: new Set(), terrain, clearance: 0.8, project: {}, now, ...extra });
  const xml = file({ storage: storageObjects(items) });
  assert.match(xml, /<up_axis>Z_UP<\/up_axis>/);
  assert.equal(Number(xml.match(/<pv:module_count>(\d+)</)[1]), 2);
  const names = ['Μπαταρία 1', 'Μπαταρία «Βόρεια» &amp; &lt;Α&gt;', 'Καμπίνα 1', 'PCS 1'];
  SPEC.forEach((spec, i) => {
    const [, name, move] = xml.match(new RegExp(`<node id="storage-${i + 1}-node" name="([^"]*)">\\s*<translate>([^<]+)</translate>\\s*<instance_geometry url="#storage-${i + 1}">`));
    assert.equal(name, names[i]);
    const geometry = xml.match(new RegExp(`<geometry id="storage-${i + 1}">([^]*?)</geometry>`))[1];
    assert.doesNotMatch(geometry, /pv:|<extra>/, 'a plain shading object');
    assert.ok(xml.includes(`<material id="storage-${spec.type}"`) && geometry.includes(`material="storage-${spec.type}" count="12"`));
    const [tx, ty, tz] = numbers(move), v = numbers(geometry.match(/count="24">([^<]+)/)[1]);
    const points = Array.from({ length: 8 }, (_, k) => [v[3 * k] + tx, v[3 * k + 1] + ty, v[3 * k + 2] + tz + slope([0, 0])]);
    turned(spec.at, spec.length, spec.width, spec.rotation).forEach((corner, k) => {
      near2(points[k], corner, 0.07);   // a slope of 14 % makes 12 m a little shorter on the plan
      near(points[k][2], slope(points[k]), 1e-5, 'the floor on the ground');
      near(Math.hypot(...points[k + 4].map((v, i) => v - points[k][i])), spec.height, 1e-5);
      near(Math.hypot(...points[(k + 1) % 4].map((v, i) => v - points[k][i])), k % 2 ? spec.width : spec.length, 2e-3);
    });
    const index = numbers(geometry.match(/<p>([^<]+)</)[1]);
    let volume = 0;
    for (let k = 0; k < 36; k += 3) {
      const [a, b, c] = index.slice(k, k + 3).map((n) => points[n]);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    near(volume, spec.length * spec.width * spec.height, 0.01, 'faces outward');
  });
  assert.equal(file({}), file({ storage: [] }));
  assert.doesNotMatch(file({}), /storage/);
});

/* ── KML ── */
test('KML: a folder of boxes extruded from the ground to their height, with name and dimensions', () => {
  const data = { title: 'T', lines: [], sites, zones: [], roads: [], origin, modules: [] };
  const kml = buildLayoutKML({ ...data, storage: storageObjects(items) });
  const inside = kml.match(/<Folder><name>Storage<\/name>([^]*?)<\/Folder>/)[1];
  const marks = [...inside.matchAll(/<Placemark>(.*?)<\/Placemark>/g)].map(([, mark]) => mark);
  assert.equal(marks.length, 4);
  SPEC.forEach((spec, i) => {
    assert.ok(marks[i].includes(`<styleUrl>#st-${spec.type}</styleUrl>`) && kml.includes(`<Style id="st-${spec.type}">`));
    assert.match(marks[i], /<Polygon><extrude>1<\/extrude><altitudeMode>relativeToGround<\/altitudeMode>/);
    const ring = marks[i].match(/<LinearRing><coordinates>([^<]+)/)[1].split(' ').map((c) => c.split(',').map(Number));
    assert.deepEqual(ring[0], ring[4]);
    turned(spec.at, spec.length, spec.width, spec.rotation).forEach((corner, k) => {
      near2(metresFrom(ring[k]), corner, 0.01);
      assert.equal(ring[k][2], spec.height);
    });
    assert.ok(marks[i].includes(`${spec.length.toFixed(2)} × ${spec.width.toFixed(2)} × ${spec.height.toFixed(2)}`));
  });
  assert.ok(marks[1].includes('<name>Μπαταρία «Βόρεια» &amp; &lt;Α&gt;</name>'));
  assert.equal(buildLayoutKML(data), buildLayoutKML({ ...data, storage: [] }));
  assert.doesNotMatch(buildLayoutKML(data), /st-container|Storage/);
});

test('KML: on a slope the roof stays level; control characters in a name are left out', () => {
  const slope = ([lon]) => (lon - origin[0]) * 1000, item = newStorageItem(0, 'container', origin, { name: 'A\u0001\u000bB' });
  const roof = (corners, height) => { const low = Math.min(...corners.map(slope)); return (p) => low + height - slope(p); };
  const kml = buildLayoutKML({ title: 'T', lines: [], sites, zones: [], roads: [], origin, modules: [], storage: storageObjects([item]), roof });
  const ring = kml.match(/<Placemark><name>AB<\/name>.*?<LinearRing><coordinates>([^<]+)/s)[1].split(' ').map((c) => c.split(',').map(Number));
  const tops = ring.map((p) => p[2] + slope(p));
  assert.ok(Math.max(...tops) - Math.min(...tops) < 0.002);
  assert.ok(new Set(ring.map((p) => p[2])).size > 1);
});

/* ── DXF ── */
function parseDxf(dxf) {
  const lines = dxf.split('\r\n');
  assert.equal(lines.pop(), '');
  assert.equal(lines.length % 2, 0);
  const records = [];
  for (let i = 0; i < lines.length; i += 2) {
    assert.match(lines[i], /^\d+$/);
    if (lines[i] === '0') records.push({ type: lines[i + 1], g: {} });
    else (records.at(-1).g[lines[i]] ??= []).push(lines[i + 1]);
  }
  return records;
}
const plain = (s) => s.replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

test('DXF: PV-STORAGE holds each outline at its exact place and scale and its name inside it', (context) => {
  context.after(() => setLang('el'));
  setLang('el');
  const data = { sites, zones: [], roads: [], origin, modules: [] };
  const dxf = buildLayoutDXF({ ...data, storage: storageObjects(items) });
  assert.doesNotMatch(dxf, /[^\x00-\x7f]/);
  assert.doesNotMatch(dxf, /KEEPOUT/);
  const records = parseDxf(dxf);
  assert.equal(records[0].g[1][0], 'AC1015');
  assert.equal(records.filter(({ type, g }) => type === 'LAYER' && g[2][0] === 'PV-STORAGE').length, 1);
  const own = records.filter(({ g }) => g[8]?.[0] === 'PV-STORAGE');
  assert.deepEqual([...new Set(own.map(({ type }) => type))].sort(), ['LWPOLYLINE', 'TEXT']);
  const [outlines, texts] = ['LWPOLYLINE', 'TEXT'].map((type) => own.filter((r) => r.type === type));
  assert.deepEqual(outlines.map(({ g }) => g[90][0]), ['4', '4', '4', '4']);
  const all = records.filter(({ type }) => type === 'LWPOLYLINE').flatMap(({ g }) => g[10].map(Number));
  SPEC.forEach((spec, i) => {
    const { g } = outlines[i], ring = g[10].map((x, k) => [Number(x), Number(g[20][k])]);
    const [E, N] = wgsToEgsa(...items[i].point);
    const side = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    near2([(ring[0][0] + ring[2][0]) / 2, (ring[0][1] + ring[2][1]) / 2], [E, N], 1e-3);
    // ΕΓΣΑ87 metres: 0.9996 of the ground at the central meridian
    near(side(ring[0], ring[1]), spec.length, spec.length * 5e-4);
    near(side(ring[1], ring[2]), spec.width, spec.width * 5e-4);
    // west of 24° E true east lies clockwise of grid east, by (24 − λ)·sin φ
    const grid = Math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0]) / RAD;
    near(grid, spec.rotation - (24 - origin[0]) * Math.sin(origin[1] * RAD), 0.02);
    const text = texts[i].g, h = Number(text[40][0]);
    assert.equal(plain(text[1][0]), storageName(items, items[i]));
    near2([Number(text[11][0]), Number(text[21][0])], [E, N], 1e-3);
    assert.ok(h > 0 && h <= Math.min(spec.length, spec.width) / 2 + 1e-6);
    const along = (Number(text[50][0]) - grid - (spec.type === 'cabinet' ? 90 : 0)) / 180;
    near(along, Math.round(along), 1e-3, 'along the longer side');
  });
  // the drawing opens on everything, the items outside the plot included
  const max = Number(dxf.match(/\$EXTMAX\r\n10\r\n([^\r]+)/)[1]);
  assert.ok(max >= Math.max(...all));
  assert.equal(buildLayoutDXF(data), buildLayoutDXF({ ...data, storage: [] }));
});

/* ── sheet ── */
const tx = { sub: '', legend: ['Site', 'Zone', 'Panels'], dataHead: 'Data', rows: [], legendHead: 'Legend', sourcesHead: 'Sources', sources: [],
  sourceNote: '', block: [['Project', 'P']], scaleLbl: 'Scale', stamp: 'Signature' };
const sheetInput = (extra) => ({ size: 'A3', orient: 'landscape', sites, zones: [], roads: [], origin, pv: [], ...extra, tx: { ...tx, ...extra?.tx } });

test('sheet: footprints to scale, turned the right way, named, and in the legend with counts and dimensions', (context) => {
  context.after(() => setLang('el'));
  setLang('el');
  const lines = storageLines(items, { int: String, plain: String });
  for (const size of ['A3', 'A4']) for (const orient of ['landscape', 'portrait']) {
    const { svg, ratio } = renderSheet(sheetInput({ size, orient, storage: storageObjects(items), tx: { storage: lines } }));
    const rings = SPEC.map((_, i) => [...svg.match(new RegExp(`data-storage="${i}"><path d="([^"]+)"`))[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]));
    const mm = 1000 / ratio, centre = (r) => [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2];
    SPEC.forEach((spec, i) => {
      const [a, b, c] = rings[i];
      near(Math.hypot(b[0] - a[0], b[1] - a[1]), spec.length * mm, 0.02 + spec.length * mm * 0.004);
      near(Math.hypot(c[0] - b[0], c[1] - b[1]), spec.width * mm, 0.02 + spec.width * mm * 0.004);
      const [p, q] = [centre(rings[0]), centre(rings[i])];
      near2([q[0] - p[0], p[1] - q[1]], [(spec.at[0] - SPEC[0].at[0]) * mm, (spec.at[1] - SPEC[0].at[1]) * mm], 0.02 + 70 * mm * 0.004);
    });
    // paper y runs down: 30° counter-clockwise climbs to the right
    const [a, b] = rings[1];
    near(Math.atan2(a[1] - b[1], b[0] - a[0]) / RAD, 30, 0.2);
    assert.ok(svg.includes('>Μπαταρία «Βόρεια» &amp; &lt;Α&gt;</text>'));
    for (const text of ['>Μπαταρία: 1 · 6.06 × 2.44 × 2.9 m<', '>Καμπίνα: 1 · 1.3 × 1.4 × 2.3 m<', '>PCS: 1 · 1.6 × 1 × 2.2 m<']) assert.ok(svg.includes(text), `${size} ${orient} ${text}`);
  }
  assert.equal(renderSheet(sheetInput()).svg, renderSheet(sheetInput({ storage: [], tx: { storage: [] } })).svg);
});

/* ── the app: buttons and sheet data ── */
const F = Object.fromEntries(['int', 'plain', 'kwp', 'm0', 'm1', 'm2', 'pct'].map((key) => [key, new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false })]));

test('the download buttons pass the items on, with and without panels', async (context) => {
  context.after(() => setLang('el'));
  setLang('el');
  Object.defineProperty(globalThis, 'document', {
    value: { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) }, configurable: true,
  });
  context.after(() => { delete globalThis.document; });
  let file;
  context.mock.method(URL, 'createObjectURL', (blob) => { file = blob.text(); return 'blob:x'; });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const filled = { ...DEFAULTS, cols: 4, pitch: 7, autoPitch: false };
  const panels = { frame, params: filled, result: fill(rect(-18, -18, 18, 18), [], filled) };
  assert.ok(panels.result.tables.length);
  for (const shown of [null, panels]) {
    const buttons = new Map(), grounds = [];
    const $ = (id) => {
      if (!buttons.has(id)) buttons.set(id, { addEventListener(_type, click) { this.click = click; } });
      return buttons.get(id);
    };
    createExports({
      $, F, toast() {}, summaryLines: () => [], layoutStatus: () => [], fmtLen: String, layout: shown,
      state: { origin, sites, zones: [], roads: [], removed: new Set(), project: {}, mountHeight: 0.8, storage: items },
      electricalSolution: null, electricalDrawing: null,
      async loadProjectTerrain(_frame, bounds) { grounds.push(bounds); return terrainOver(bounds); },
    });
    await $('#ly-x-dxf').click();
    const texts = parseDxf(await file).filter(({ type }) => type === 'TEXT').map(({ g }) => plain(g[1][0]));
    for (const text of ['Μπαταρία 1', '1 · 6.06 × 2.44 × 2.9 m', '1 · 1.6 × 1 × 2.2 m']) assert.ok(texts.includes(text), text);
    await $('#ly-x-kml').click();
    assert.match(await file, /<Folder><name>Αποθήκευση<\/name>[^]*<name>Καμπίνα 1<\/name><description>Είδος: Καμπίνα/);
    if (!shown) continue;
    await $('#ly-x-pvsyst').click();
    assert.match(await file, /<node id="storage-3-node" name="Καμπίνα 1">/);
    // the ground is fetched as far as the items reach
    for (const [w, , e] of grounds) assert.ok(w < -35 && e > 36);
  }
});

test('sheetData gives the sheet the items with their names and counts', (context) => {
  setLang('el');
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, { dataset: {}, classList: { toggle() {} }, addEventListener() {}, querySelector: $ });
    return nodes.get(id);
  };
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {} };
  context.after(() => {
    delete globalThis.window;
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage;
  });
  const app = {
    $, F, root: { querySelector: $ }, form: { querySelectorAll: () => [] }, changed() {}, toast() {}, fmtLen: String, fmtArea: String, syncControls() {},
    syncEditUi() {}, renderZones() {}, stamp: () => '2026-12-23', stale: false, selection: new Set(), map: { redraw() {} },
    underlay: { sheetPaths: () => [] }, electricalControls: { refresh() {}, loads: () => [], names: {} },
  };
  Object.assign(app, createStore(app), { save() {} });
  Object.assign(app, createResults(app));
  Object.assign(app.state, { origin, sites });
  app.recompute();
  const before = app.sheetData();
  assert.deepEqual([before.storage, before.tx.storage], [[], []]);
  app.state.storage = items;
  const data = app.sheetData();
  assert.deepEqual(data.storage.map(({ name }) => name), items.map((item) => storageName(items, item)));
  assert.match(renderSheet(data).svg, />Μπαταρία: 1 · 6\.06 × 2\.44 × 2\.9 m</);
  // rows laid out on the ΕΓΣΑ87 grid use the same corners
  const plan = planFrame(...origin), [a, b] = data.storage[0].corners.map((p) => plan.toLocal(...p));
  near(Math.hypot(b[0] - a[0], b[1] - a[1]), 6.06, 0.004);
});

test('Excel: a Storage sheet with the dimensions, only when there are items', () => {
  const solution = { dc: [], ac: [], strings: [], inverters: [] };
  const names = (project) => cableReportWorkbook(solution, project).sheets.map(({ name }) => name);
  setLang('el');
  assert.deepEqual(names({ storage: [] }), names({}));
  const sheet = cableReportWorkbook(solution, { storage: storageObjects(items) }).sheets.find(({ name }) => name === 'Αποθήκευση');
  assert.deepEqual(sheet.rows.slice(2).map((row) => row.map(({ v }) => v)), SPEC.map(({ type, length, width, height }, i) => [
    storageName(items, items[i]), { container: 'Μπαταρία', cabinet: 'Καμπίνα', pcs: 'PCS' }[type], length, width, height]));
});
