import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { substationRing } from '../assets/js/tools/layout/substation.js';
import { buildLayoutKML } from '../assets/js/tools/layout/export.js';
import { createExports } from '../assets/js/tools/layout/exports.js';
import { setLang } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js';

// One 2P table of 14 columns, one U-string to one inverter, two substations, a trench and a drawn AC cable.
const COS = Math.cos(20 * Math.PI / 180);
const MP = 2.278 * COS, A = 2 * MP + 0.02, W = 14 * 1.134 + 13 * 0.02;
const L0 = MP / 2, L1 = MP + 0.02 + MP / 2;
const GEOMETRY = { tilt: 20, mountHeight: 0.8, modLen: 2.278, modWid: 1.134, orient: 'P', gapMod: 0.02 };
const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (p) => frame.toLonLat(...p);
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

function plant() {
  const modules = [];
  for (let line = 0; line < 2; line++) for (let c = 0; c < 14; c++) {
    modules.push({ key: `T1-${line}-${c}`, corners: box(c * 1.154, line * (MP + 0.02), 1.134, MP) });
  }
  const tables = [{ id: 'T1', corners: box(0, 0, W, A), modules }];
  const mods = modules.map((m, slot) => ({
    key: m.key, ref: { tableId: 'T1', slot }, center: geo([(m.corners[0][0] + m.corners[2][0]) / 2, (m.corners[0][1] + m.corners[2][1]) / 2]),
  }));
  return { frame, moduleByRef: new Map(mods.map((m) => [manualModuleKey(m.ref), m])), result: { tables }, params: GEOMETRY };
}

function design() {
  const modules = [...Array(14).keys()].reverse().map((c) => ({ tableId: 'T1', slot: c })).concat([...Array(14).keys()].map((c) => ({ tableId: 'T1', slot: 14 + c })));
  return solveManualElectrical({
    layout: plant(),
    project: parseManualElectrical({
      v: 1, strings: [{ id: 0, inverter: 0, modules }], inverters: [{ id: 0, point: geo([20, 6]) }],
      substations: [
        { id: 0, point: geo([40, 6]), kva: 1600, length: 6.06, width: 2.44, height: 2.9, rotation: 0, clearance: 2 },
        { id: 1, point: geo([40, 30]), kva: 800, length: 4.5, width: 2.5, height: 2.6, rotation: 90, clearance: 1.5, name: 'North' },
      ],
      trenches: [[geo([20, 6]), geo([37, 6])]],
      routes: [
        { kind: 'positive', string: 0, inverter: 0, waypoints: [geo([17, L0]), geo([17, 6])] },
        { kind: 'negative', string: 0, inverter: 0, waypoints: [geo([17, L1]), geo([17, 6])] },
        { kind: 'ac', inverter: 0, waypoints: [] },
      ],
    }),
  });
}

/** A small well-formedness check: every tag closes in order, no stray '&' or '<'. */
function assertWellFormed(xml) {
  const body = xml.replace(/^<\?xml[^>]*\?>/, '');
  const stack = [];
  for (const [, close, name, rest] of body.matchAll(/<(\/?)([A-Za-z][\w:]*)([^>]*)>/g)) {
    if (rest.endsWith('/')) continue;
    if (close) assert.equal(stack.pop(), name, `</${name}> closes the open element`);
    else stack.push(name);
  }
  assert.deepEqual(stack, [], 'every element is closed');
  const text = body.replace(/<[^>]*>/g, '');
  assert.doesNotMatch(text, /&(?!(amp|lt|gt|quot|apos);)/, 'every & is an entity');
  assert.doesNotMatch(text, /[<>]/);
}

const placemarks = (xml) => [...xml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)].map(([, inner]) => ({
  name: inner.match(/<name>([^<]*)<\/name>/)?.[1],
  style: inner.match(/<styleUrl>#([^<]*)<\/styleUrl>/)?.[1],
  description: inner.match(/<description>([^<]*)<\/description>/)?.[1] || '',
  inner,
}));
/** The content of a folder, sub-folders included. */
function folderOf(xml, name) {
  const start = xml.indexOf(`<Folder><name>${name}</name>`);
  if (start < 0) return '';
  let depth = 0;
  for (const match of xml.slice(start).matchAll(/<(\/?)Folder>/g)) {
    depth += match[1] ? -1 : 1;
    if (!depth) return xml.slice(start, start + match.index);
  }
  return '';
}
const lineCoords = (inner) => inner.match(/<LineString>.*?<coordinates>([^<]+)/)[1].split(' ').map((c) => c.split(',').map(Number));
const near = (a, b, delta) => assert.ok(Math.abs(a - b) <= delta, `${a} vs ${b}`);

test('KML of the electrical design: two stations, one inverter, one string and its AC cable', () => {
  const solution = design();
  const kml = buildLayoutKML({
    title: 'Test & co', lines: ['1 MWp'], sites: [[geo([-5, -5]), geo([60, -5]), geo([60, 40]), geo([-5, 40])]], zones: [], roads: [], origin,
    modules: [], electrical: solution, keepout: 0,
  });
  assertWellFormed(kml);
  const marks = placemarks(kml);
  const byName = new Map(marks.map((m) => [m.name, m]));
  for (const name of ['Sites', 'Substations', 'Inverters', 'DC', 'DC +', 'DC −', 'Jumpers', 'AC', 'Trenches']) {
    assert.ok(kml.includes(`<Folder><name>${name}</name>`), `folder ${name}`);
  }
  assert.doesNotMatch(kml, /<Folder><name>Modules<\/name>/, 'no empty folders');

  // stations: an extruded box at their real height, a roof label, the keep-out on the ground
  const ss1 = byName.get('SS-1 · 1600 kVA'), ss2 = byName.get('North · 800 kVA');
  assert.ok(ss1 && ss2, 'both stations, named with their rating');
  assert.match(ss1.inner, /<Polygon><extrude>1<\/extrude><altitudeMode>relativeToGround<\/altitudeMode>/);
  const roof = ss1.inner.match(/<LinearRing><coordinates>([^<]+)/)[1].split(' ').map((c) => c.split(',').map(Number));
  assert.equal(roof.length, 5);
  for (const [, , h] of roof) near(h, 2.9, 1e-6);
  const [x0, y0] = frame.toLocal(roof[0][0], roof[0][1]);
  near(x0, 40 - 6.06 / 2, 0.01); near(y0, 6 - 2.44 / 2, 0.01);
  assert.match(ss2.inner, /,2\.600 /, 'the second station at its own height');
  assert.match(ss1.description, /Inverters: INV-1/);
  assert.doesNotMatch(ss2.description, /Inverters/, 'the second station feeds nothing');
  const keep = byName.get('SS-1 keep-out 2.0 m');
  assert.equal(keep.style, 'keepout');
  const keepRing = keep.inner.match(/<coordinates>([^<]+)/)[1].split(' ').map((c) => c.split(',').map(Number));
  const expected = substationRing(solution.substationById.get(0), 2);
  near(keepRing[0][0], expected[0][0], 1e-8); near(keepRing[0][1], expected[0][1], 1e-8);
  assert.ok(byName.has('North keep-out 1.5 m'));

  // the inverter with the station it feeds
  const inv = byName.get('INV-1');
  assert.equal(inv.style, 'inv');
  assert.match(inv.description, /Substation: SS-1/);
  const [ilon, ilat] = inv.inner.match(/<Point><coordinates>([^<]+)/)[1].split(',').map(Number);
  const [ix, iy] = frame.toLocal(ilon, ilat);
  near(ix, 20, 1e-3); near(iy, 6, 1e-3);

  // cables: named by tag, with the installed length of the schedule
  const byTag = new Map(solution.schedule.cables.map((cable) => [cable.tag, cable]));
  for (const [tag, style, folder] of [['INV1-S01+', 'dcPos', 'DC'], ['INV1-S01−', 'dcNeg', 'DC'], ['INV1-S01-J1', 'jumper', 'DC'], ['INV1-AC', 'ac', 'AC']]) {
    const mark = byName.get(tag);
    assert.ok(mark, `cable ${tag}`);
    assert.equal(mark.style, style);
    assert.ok(folderOf(kml, folder).includes(`<name>${tag}</name>`), `${tag} in ${folder}`);
    assert.match(mark.description, new RegExp(`Installed \\(m\\): ${byTag.get(tag).total.toFixed(1)}`));
    assert.match(mark.inner, new RegExp(`<Data name="installed_m"><value>${byTag.get(tag).total.toFixed(1)}</value></Data>`));
  }
  assert.match(byName.get('INV1-AC').description, /To: SS-1/);
  // + and − on their lanes, 0.10 m apart, as on the map and in the DXF
  const plus = lineCoords(byName.get('INV1-S01+').inner).map(([lon, lat]) => frame.toLocal(lon, lat));
  const minus = lineCoords(byName.get('INV1-S01−').inner).map(([lon, lat]) => frame.toLocal(lon, lat));
  near(Math.abs(plus.at(-2)[0] - minus.at(-2)[0]), 0.10, 0.01);
  // the AC cable ends at the LV panel of its station
  const ac = lineCoords(byName.get('INV1-AC').inner);
  const panel = solution.substationById.get(0).panel;
  near(ac.at(-1)[0], panel[0], 1e-8); near(ac.at(-1)[1], panel[1], 1e-8);

  // the trench, with its length
  const trench = byName.get('Trench 1');
  assert.equal(trench.style, 'trench');
  assert.match(trench.description, /Length \(m\): 17\.0/);
  assert.doesNotMatch(kml, /Test & co/, 'the title is escaped');
});

test('KML without an electrical design keeps only the site and its folders', () => {
  const kml = buildLayoutKML({ title: 'x', lines: [], sites: [[geo([0, 0]), geo([10, 0]), geo([10, 10])]], zones: [], roads: [], origin, modules: [] });
  assertWellFormed(kml);
  assert.match(kml, /<Folder><name>Sites<\/name>/);
  assert.doesNotMatch(kml, /Substations|Inverters|<Style id="ss">/);
});

test('KML download carries the electrical design with Greek folder names', async (context) => {
  setLang('el');
  context.after(() => setLang('en'));
  const solution = design();
  let kml;
  Object.defineProperty(globalThis, 'document', {
    value: { body: { append() {} }, createElement() { return { click() {}, remove() {} }; } }, configurable: true,
  });
  context.after(() => { delete globalThis.document; });
  context.mock.method(URL, 'createObjectURL', (blob) => { kml = blob.text(); return 'blob:layout'; });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const buttons = new Map();
  const $ = (id) => {
    if (!buttons.has(id)) buttons.set(id, { addEventListener(_type, click) { this.click = click; } });
    return buttons.get(id);
  };
  createExports({
    $, toast() {}, summaryLines: () => [], F: { int: new Intl.NumberFormat('el-GR') },
    state: { origin, sites: [[geo([-5, -5]), geo([60, -5]), geo([60, 40])]], zones: [], roads: [], removed: new Set() },
    layout: null, electricalSolution: solution,
    electricalControls: { names: { inverter: ({ id, name }) => name || `INV-${id + 1}`, substation: ({ id, name }) => name || `ΥΣ-${id + 1}`, string: (id) => `STR ${id + 1}` } },
  });
  await $('#ly-x-kml').click();
  const text = await kml;
  assertWellFormed(text);
  for (const name of ['Οικόπεδα', 'Υποσταθμοί', 'Inverters', 'DC', 'AC', 'Χαντάκια']) assert.match(text, new RegExp(`<Folder><name>${name}</name>`));
  assert.match(text, /<name>ΥΣ-1 · 1\.600 kVA<\/name>/);
  assert.match(text, /<name>INV1-AC<\/name><description>Κωδικός: INV1-AC/);
  assert.match(text, /<name>Χαντάκι 1<\/name>/);
});
