import { test } from 'node:test';
import { BUSY, besideSpot, takenCells } from '../assets/js/tools/layout/label-spots.js';
import assert from 'node:assert/strict';
import { localFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF, buildLayoutKML } from '../assets/js/tools/layout/export.js';
import { buildPvsyst } from '../assets/js/tools/layout/pvsyst.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';
import { newStorageItem } from '../assets/js/tools/layout/storage.js';
import { OBJECT_TYPES, gateOnBoundary, objectOutline, objectPlace, objectSolids } from '../assets/js/tools/layout/site-objects.js';
import { objectMesh } from '../assets/js/tools/layout/object-solids.js';
import { objectSheet, storageLines, storageObjects, storageSheet } from '../assets/js/tools/layout/storage-report.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import { setLang } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js';

setLang('en');
const frame = localFrame(22.42, 39.62), geo = (p) => frame.toLonLat(...p);
const rect = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]];
const near = (a, b, tolerance, note = '') => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} vs ${b}`);
const sites = [rect(-40, -30, 40, 30).map(geo)];
const put = (id, type, at, size = {}) => { const item = newStorageItem(id, type, geo(at), size); return type === 'gate' ? gateOnBoundary(item, geo(at), sites) : item; };
const items = [
  put(1, 'camera', [-35, -25], { height: 7, option: 3, rotation: 25 }), put(2, 'weather', [0, 25]), put(3, 'control', [30, 20], { length: 8, rotation: 30 }),
  put(4, 'gate', [10, -30], { length: 7, option: 2 }), put(5, 'light', [-35, 25], { option: 2 }), put(6, 'rod', [35, -25], { height: 14 }),
  put(7, 'fire', [-25, 25]), put(8, 'tank', [30, 5], { length: 9, height: 4 }),
];
const battery = put(9, 'container', [-30, 0]);
const objects = storageObjects(items), numbers = (s) => s.trim().split(/\s+/).map(Number);
const terrain = createTerrain([-60, -60, 60, 60], 1, 1, [[-60, -60], [60, -60], [-60, 60], [60, 60]].map(([x, y]) => 100 + 0.08 * x - 0.05 * y));
const params = { gapMod: 0.02, modLen: 2, modWid: 1, wp: 600, tilt: 20, azimuth: 0, orient: 'P', stack: 1, pitch: 6, keepout: 1 };
const layout = { frame, params, result: { tables: [{ corners: rect(0, 0, 1, 1.88), modules: [{ key: 'a', corners: rect(0, 0, 1, 1.88) }], cols: 1 }] } };
const fmt = { int: String, plain: String };

/** Entities of a DXF text: [{ type, codes: [[code, value]], block }] */
function readDxf(text) {
  const L = text.split(/\r?\n/), out = [];
  let block = null;
  for (let i = 0; i + 1 < L.length; i += 2) {
    if (+L[i] === 0) { out.push({ type: L[i + 1], codes: [], block }); if (L[i + 1] === 'ENDBLK') block = null; } else {
      const e = out.at(-1); e.codes.push([+L[i], L[i + 1]]);
      if (e.type === 'BLOCK' && +L[i] === 2) block = L[i + 1];
    }
  }
  return out;
}
const code = (e, c) => e.codes.find(([k]) => k === c)?.[1];

test('DXF: each object is one block at its place, on the layer of its kind, with its name; none leaves the file as it was', () => {
  const data = { sites, zones: [], roads: [], modules: [[rect(0, 0, 1, 2).map(geo)]].flat(), info: { title: 'T', rows: [] }, date: new Date(0) };
  const all = readDxf(buildLayoutDXF({ ...data, storage: objects }));
  const inserts = all.filter((e) => e.type === 'INSERT' && !e.block && items.some((_, i) => code(e, 2) === `${code(e, 8)}-1` && i >= 0));
  assert.equal(inserts.length, items.length);
  for (const item of objects) {
    const [x, y] = wgsToEgsa(...item.point), insert = inserts.find((e) => Math.hypot(+code(e, 10) - x, +code(e, 20) - y) < 1e-3);
    assert.ok(insert, item.type);
    const body = all.filter((e) => e.block === code(insert, 2) && !/^(BLOCK|ENDBLK)$/.test(e.type));
    assert.ok(body.every((e) => code(e, 8) === code(insert, 8)), `${item.type}: one layer`);
    assert.ok(body.some((e) => e.type === 'TEXT' && code(e, 1).startsWith(item.name)), `${item.type}: named`);
  }
  const tank = all.filter((e) => e.block === 'PV-WATER-TANK-1' && e.type === 'CIRCLE').map((e) => +code(e, 40));
  assert.equal(Math.max(...tank), 4.5);
  assert.ok(!/PV-(CAMERA|GATE|WATER|FIRE|LIGHT|CONTROL|WEATHER)/.test(buildLayoutDXF(data)), 'no layer without its object');
});

test('PVsyst: each object is a closed body of its true size, standing plumb with its foot in the ground', () => {
  const xml = buildPvsyst({ layout, removed: new Set(), terrain, clearance: 0.8, project: {}, storage: storageObjects([...items, battery]) });
  items.forEach((item, k) => {
    const mesh = xml.match(new RegExp(`<geometry id="object-${k + 1}">([^]*?)</geometry>`))[1];
    const v = numbers(mesh.match(/<float_array[^>]*>([^<]+)/)[1]), idx = numbers(mesh.match(/<p>([^<]+)/)[1]), edges = new Map();
    for (let i = 0; i < idx.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const e = `${idx[i + a]}>${idx[i + b]}`; edges.set(e, (edges.get(e) || 0) + 1); }
    assert.ok([...edges].every(([e, n]) => n === 1 && edges.get(e.split('>').reverse().join('>')) === 1), `${item.type}: closed`);
    const z = v.filter((_, i) => i % 3 === 2);
    near(Math.max(...z), item.height + (item.type === 'gate' ? 0.15 : 0), 0.011, `${item.type}: height`);
    assert.ok(Math.min(...z) < 0 && Math.min(...z) > -1.5, `${item.type}: reaches the ground under it`);
  });
  assert.match(xml, /<node id="storage-1-node"/);                       // the battery stays with its own kind
  assert.equal((xml.match(/<node id="object-\d+-node"/g) || []).length, items.length);
});

test('the bodies of an object stay on the ground it takes', () => {
  for (const item of items) {
    const { points } = objectMesh(item), out = objectOutline(item), reach = { camera: 0.6, light: 1.1, gate: 0.2 }[item.type] || 0.01;
    for (const axis of [0, 1]) {
      assert.ok(Math.max(...points.map((p) => p[axis])) <= Math.max(...out.map((p) => p[axis])) + reach, item.type);
      assert.ok(Math.min(...points.map((p) => p[axis])) >= Math.min(...out.map((p) => p[axis])) - reach, item.type);
    }
    assert.ok(objectSolids(item).length && objectPlace(item)([0, 0]).every((v, i) => Math.abs(v - item.point[i]) < 1e-9));
  }
});

test('KML: a folder of the site equipment, each with its sizes and its real height; the batteries keep theirs', () => {
  const kml = buildLayoutKML({ sites, zones: [], roads: [], modules: [], storage: storageObjects([...items, battery]) });
  const folder = kml.split('<Folder><name>Site equipment</name>')[1].split('</Folder>')[0], marks = folder.match(/<Placemark>.*?<\/Placemark>/gs);
  assert.equal(marks.length, items.length);
  marks.forEach((mark, i) => {
    assert.ok(mark.includes(objects[i].name));
    const top = Math.max(...[...mark.matchAll(/[\d.]+,[\d.]+,([\d.]+)/g)].map((m) => +m[1]));
    near(top, items[i].height + (items[i].type === 'gate' ? 0.15 : 0), 0.011, items[i].type);
  });
  assert.ok(kml.split('<Folder><name>Storage</name>')[1].includes('Battery 1'));
  assert.ok(!buildLayoutKML({ sites, zones: [], roads: [], modules: [] }).includes('Site equipment'));
});

test('sheet: every object is drawn where it stands, with its name, and counted in the legend', () => {
  const sheet = (storage) => renderSheet({
    size: 'A3', orient: 'landscape', sites, zones: [], roads: [], pv: [], fits: [sites[0]], storage,
    tx: { sub: '', legend: {}, legendHead: 'Legend', dataHead: '', rows: [], sourcesHead: '', sources: [], sourceNote: '', block: [], scaleLbl: 'Scale', stamp: '', storage: storageLines(storage, fmt) },
  }).svg;
  const svg = sheet(objects);
  assert.deepEqual([...svg.matchAll(/data-object="\d+" data-type="(\w+)"/g)].map((m) => m[1]).sort(), [...OBJECT_TYPES].sort());
  for (const { name } of objects) assert.ok(svg.includes(name), name);
  assert.match(svg, /R=4\.5 H=4 m/);
  assert.ok(!/NaN|undefined/.test(svg));
  assert.ok(!sheet([]).includes('data-layer="object"'));
});

test('Excel: the site equipment has its own sheet, with only the sizes each kind has', () => {
  assert.equal(objectSheet(storageObjects([battery])), null);
  assert.equal(storageSheet(objects), null);
  const rows = objectSheet(objects).rows.slice(2).map((cells) => (cells.cells || cells).map(({ v }) => v));
  const row = (type) => rows.find(([name]) => name === objects.find((item) => item.type === type).name).slice(2);
  assert.deepEqual(row('tank'), ['', '', 4.5, '', 4, '']);
  assert.deepEqual(row('control'), [8, 2.5, '', '', 2.8, '']);
  assert.deepEqual(row('gate').slice(0, 5), ['', '', '', 7, 2]);
  assert.deepEqual(row('fire'), ['', '', '', '', '', '']);
});

test('a name keeps off the roads and the cables, and goes a row further where all the near places are taken', () => {
  const taken = takenCells(0.5), thing = [0, 0, 1, 1];
  assert.deepEqual(besideSpot(taken, thing, 4, 1, 0.5).box, [1.5, 0, 5.5, 1]);
  taken.area([[[1.2, -20], [8, -20], [8, 20], [1.2, 20]]], 3);                 // a road on the right
  assert.ok(besideSpot(taken, thing, 4, 1, 0.5).box[2] < 0, 'on the left');
  taken.area([[[-9, -2.4], [9, -2.4], [9, 2.6], [-9, 2.6]]], BUSY);             // and things all around
  const near = besideSpot(taken, thing, 4, 1, 0.5), far = besideSpot(taken, thing, 4, 1, 0.5, true);
  assert.ok(near.cost >= BUSY);
  assert.ok(far.cost < BUSY && (far.box[1] > 2.6 || far.box[3] < -2.4));
  const hole = takenCells(0.5);
  hole.area([[[0, 0], [10, 0], [10, 10], [0, 10]], [[3, 3], [7, 3], [7, 7], [3, 7]]], 3);
  assert.equal(hole.cost([4, 4, 6, 6]), 0);
  assert.ok(hole.cost([1, 4, 2, 6]) > 0);
});
