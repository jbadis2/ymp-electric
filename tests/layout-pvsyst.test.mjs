import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExports } from '../assets/js/tools/layout/exports.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { localFrame, planFrame } from '../assets/js/tools/layout/geo.js';
import { shiftTable } from '../assets/js/tools/layout/edit.js';
import { buildPvsyst } from '../assets/js/tools/layout/pvsyst.js';
import { createTerrain, tableSurface } from '../assets/js/tools/layout/terrain.js';
import { blockedTables, newSubstation, substationGeometry } from '../assets/js/tools/layout/substation.js';
import { createHash } from 'node:crypto';
import '../assets/js/tools/layout/strings.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const params = { ...DEFAULTS, cols: 4, orient: 'L', tilt: 23, azimuth: -28, pitch: 7, autoPitch: false };
const boundary = [[-20, -14], [20, -14], [20, 14], [-20, 14]];
const { tables: all } = fill(boundary, [], params);
const tables = [all[0], shiftTable(all[1], [1.75, 0.6])];
const layout = { frame, params, result: { tables } };
const removed = new Set([tables[0].modules[1].key]);
const terrain = createTerrain([-25, -25, 25, 25], 1, 1, [117, 118, 120, 119]);
const clearance = 0.85;

const numbers = (values) => values.trim().split(/\s+/).map(Number);
const count = (xml, tag) => Number(xml.match(new RegExp(`<pv:${tag}>(\\d+)<`))?.[1]);

/** Reconstruct PVsyst module corners from the exported rack rectangles and module metadata. */
function importedCorners(xml, altitude) {
  const rackModels = new Map([...xml.matchAll(/<geometry id="(rack-[^"]+)">([\s\S]*?)<\/geometry>/g)].map(([, id, data]) => {
    const vertex = numbers(data.match(/<float_array[^>]+>([^<]+)/)[1]);
    return [id, {
      first: vertex.slice(0, 3), right: vertex.slice(3, 6), back: vertex.slice(9, 12),
      rows: count(data, 'module_rows'), cols: count(data, 'module_columns'),
    }];
  }));
  const points = [];
  for (const [, placement, id] of xml.matchAll(/<translate>([^<]+)<\/translate>\s*<instance_node url="#(rack-[^"]+)-table">/g)) {
    const translate = numbers(placement);
    translate[2] += altitude;
    const { first, right, back, rows, cols } = rackModels.get(id);
    const width = cols * params.modLen + (cols - 1) * params.gapMod;
    const depth = rows * params.modWid + (rows - 1) * params.gapMod;
    const along = right.map((v, k) => (v - first[k]) / width);
    const uphill = back.map((v, k) => (v - first[k]) / depth);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const offsetX = c * (params.modLen + params.gapMod);
      const offsetY = r * (params.modWid + params.gapMod);
      for (const [x, y] of [[0, 0], [params.modLen, 0], [params.modLen, params.modWid], [0, params.modWid]]) {
        points.push(first.map((v, k) => v + translate[k] + (x + offsetX) * along[k] + (y + offsetY) * uphill[k]));
      }
    }
  }
  return points;
}

test('PVCollada exports active fixed-tilt fields with the exact corners of moved and partially erased tables', () => {
  const xml = buildPvsyst({ layout, removed, terrain, clearance, project: { name: 'Δοκιμή & έλεγχος', model: 'A < B' } });
  assert.match(xml, /xmlns:pv="https:\/\/pvcollada\.org\/2026\/XMLSchema"/);
  assert.match(xml, /<unit meter="1" name="meter"\/><up_axis>Z_UP<\/up_axis>/);
  assert.match(xml, /<longitude>22.42<\/longitude><latitude>39.62<\/latitude>/);
  assert.match(xml, /<pv:azimuth>152<\/pv:azimuth>/);
  assert.match(xml, /<pv:tilt>23<\/pv:tilt>/);
  assert.match(xml, /<pv:module_orientation>landscape<\/pv:module_orientation>/);
  assert.match(xml, /<pv:row_spacing>0.02<\/pv:row_spacing><pv:column_spacing>0.02<\/pv:column_spacing>/);
  assert.match(xml, /<pv:instance_terrain /);
  assert.match(xml, /Δοκιμή &amp; έλεγχος/);
  assert.match(xml, /A &lt; B/);
  assert.equal(count(xml, 'table_count'), 4);
  assert.equal(count(xml, 'module_count'), 15);
  const expected = tables.flatMap((table) => {
    const height = tableSurface(table.corners, params.tilt, clearance, terrain);
    return table.modules.filter(({ key }) => !removed.has(key)).flatMap(({ corners }) => corners.map((p) => [...p, height(p)]));
  });
  const actual = importedCorners(xml, terrain.height([0, 0]));
  assert.equal(actual.length, expected.length);
  for (const correct of expected) assert.ok(actual.some((p) => Math.hypot(...p.map((v, k) => v - correct[k])) < 1e-5), correct.join(','));
});

test('PVsyst button downloads a clearly identified flat scene when elevations fail, and rejects an empty layout', async (context) => {
  const buttons = new Map(), toasts = [];
  const $ = (id) => {
    if (!buttons.has(id)) buttons.set(id, { addEventListener(_type, click) { this.click = click; } });
    return buttons.get(id);
  };
  let download, data, requests = 0;
  const document = { body: { append() {} }, createElement() { return { click() { download = this.download; }, remove() {} }; } };
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
  context.after(() => { delete globalThis.document; });
  context.mock.method(URL, 'createObjectURL', (blob) => {
    assert.equal(blob.type, 'application/xml');
    data = blob.text();
    return 'blob:layout';
  });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const state = {
    origin, sites: [boundary.map((p) => frame.toLonLat(...p))], roads: [],
    mountHeight: clearance, removed, project: { name: 'PVsyst test' },
  };
  const app = {
    $, state, layout, toast: (note) => toasts.push(note),
    async loadProjectTerrain() { requests++; throw new Error('test elevation outage'); },
  };
  createExports(app);
  const button = $('#ly-x-pvsyst');
  const clicked = button.click();
  assert.equal(button.disabled, true);
  await clicked;
  assert.equal(button.disabled, false);
  assert.match(download, /^pv-layout-.*\.pvc2$/);
  const xml = await data;
  assert.match(xml, /Ground elevations unavailable/);
  assert.equal(count(xml, 'module_count'), 15);
  assert.equal(requests, 1);
  assert.equal(toasts.length, 1);
  state.removed = new Set(tables.flatMap(({ modules }) => modules.map(({ key }) => key)));
  download = null;
  await button.click();
  assert.equal(download, null);
  assert.equal(requests, 1);
  assert.equal(toasts.length, 2);
});


const now = new Date('2026-12-18T10:00:00Z');
const golden = (extra = {}) => buildPvsyst({ layout, removed, terrain, clearance, project: { name: 'Golden', model: 'M' }, now, ...extra });
const sha = (text) => createHash('sha256').update(text).digest('hex');
/** Two stations beside the field: a plain one and one turned 30°, its name full of XML characters. */
const stations = [
  { ...newSubstation(0, frame.toLonLat(0, 22)), name: 'ΥΣ-1' },
  { ...newSubstation(1, frame.toLonLat(-10, -21), { rotation: 30, kva: 630 }), height: 3.1, name: 'Kiosk "A" & <B>' },
];

test('a project without substations gives exactly the file it gave before stations existed', () => {
  // the hash of the file built without substations (tables follow the row slope since the cross-slope change)
  const before = 'b4eedf9d4eb273bf5fad7635379f89d8dba4fdd318513856c0b11c4c4bbe3fbd';
  assert.equal(sha(golden()), before);
  assert.equal(sha(golden({ substations: [] })), before);
  assert.doesNotMatch(golden(), /substation/);
});

test('each substation is a named closed box with its real footprint, rotation and height, on the ground', () => {
  const xml = golden({ substations: stations });
  const altitude = terrain.height([0, 0]);
  // the PV part of the file is untouched
  assert.equal(count(xml, 'table_count'), 4);
  assert.equal(count(xml, 'module_count'), 15);
  assert.equal(xml.replace(/\n<(geometry|node) id="substation-\d+(-node)?"[\s\S]*?<\/\1>/g, '')
    .replace(/\n<(effect|material) id="substation[^]*?<\/\1>/g, ''), golden());
  assert.match(xml, /<material id="substation" name="substation">/);
  stations.forEach((station, k) => {
    const n = k + 1;
    const geometry = xml.match(new RegExp(`<geometry id="substation-${n}">([\\s\\S]*?)</geometry>`))[1];
    // no PVCollada tag: PVsyst reads it as a generic shading object
    assert.doesNotMatch(geometry, /<extra>|pv:/);
    const node = xml.match(new RegExp(`<node id="substation-${n}-node" name="([^"]*)">\\s*<translate>([^<]+)</translate>\\s*<instance_geometry url="#substation-${n}">`));
    assert.ok(node, `node ${n}`);
    assert.equal(node[1], k ? 'Kiosk &quot;A&quot; &amp; &lt;B&gt;' : 'ΥΣ-1');
    const [tx, ty, tz] = numbers(node[2]);
    const vertex = numbers(geometry.match(/<float_array[^>]+count="24">([^<]+)/)[1]);
    const points = Array.from({ length: 8 }, (_, i) => [vertex[3 * i] + tx, vertex[3 * i + 1] + ty, vertex[3 * i + 2] + tz + altitude]);
    const footprint = substationGeometry(station).corners.map((p) => frame.toLocal(...p));
    footprint.forEach(([x, y], i) => {
      const floor = points[i], roof = points[i + 4], next = points[(i + 1) % 4];
      assert.ok(Math.hypot(floor[0] - x, floor[1] - y) < 0.01, `${n}:${i} ${floor} ≠ ${[x, y]}`);
      assert.ok(Math.abs(floor[2] - terrain.height(floor)) < 1e-5, 'the floor lies on the ground');
      assert.ok(Math.abs(Math.hypot(...roof.map((v, k) => v - floor[k])) - station.height) < 1e-5);
      assert.ok(Math.abs(Math.hypot(...next.map((v, k) => v - floor[k])) - (i % 2 ? station.width : station.length)) < 1e-3);
    });
    // twelve triangles facing out: the divergence theorem gives the box volume, positive
    const indices = numbers(geometry.match(/<p>([^<]+)<\/p>/)[1]);
    assert.match(geometry, /<triangles material="substation" count="12">/);
    let volume = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3).map((v) => points[v]);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    assert.ok(Math.abs(volume - station.length * station.width * station.height) < 1e-3, `volume ${volume}`);
  });
  const [bx, by] = numbers(xml.match(/<node id="substation-2-node"[^>]*>\s*<translate>([^<]+)/)[1]);
  const along = numbers(xml.match(/<geometry id="substation-2">[\s\S]*?count="24">([^<]+)/)[1]);
  // the long side turns 30° counter-clockwise from east
  assert.ok(Math.abs(Math.atan2(along[4] - along[1], along[3] - along[0]) * (180 / Math.PI) - 30) < 0.01);
  assert.ok(Math.hypot(bx + 10, by + 21) < 1e-3);
});

test('tables of one size on ground that bends keep each its own lean along the row', () => {
  const steps = 10, bend = ([x, y]) => 100 + 0.004 * x * x + 0.01 * y, ground = [];
  for (let j = 0; j <= steps; j++) for (let i = 0; i <= steps; i++) ground.push(bend([i * 5 - 25, j * 5 - 25]));
  const uneven = createTerrain([-25, -25, 25, 25], steps, steps, ground);
  const field = { ...layout, result: { tables: all } };
  const xml = buildPvsyst({ layout: field, removed: new Set(), terrain: uneven, clearance, now });
  const actual = importedCorners(xml, uneven.height([0, 0]));
  assert.ok(all.length > 4 && new Set([...xml.matchAll(/<geometry id="(rack-[^"]+)"/g)].map(([, id]) => id)).size > 1);
  for (const { corners, modules } of all) {
    const height = tableSurface(corners, params.tilt, clearance, uneven);
    for (const p of modules.flatMap((module) => module.corners)) {
      assert.ok(actual.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - height(p)) < 0.02), String(p));
    }
  }
});

test('tables under a station or its keep-out, left out of the layout, are not in the scene', () => {
  const numbered = tables.map((table, id) => ({ ...table, id }));
  const station = newSubstation(0, frame.toLonLat(...numbered[1].corners[0]));
  const blocked = blockedTables(numbered, [station], frame, params.keepout);
  assert.deepEqual([...blocked], [1]);
  const shown = { ...layout, result: { tables: numbered.filter(({ id }) => !blocked.has(id)) } };
  const xml = buildPvsyst({ layout: shown, removed, terrain, clearance, substations: [station], now });
  assert.equal(count(xml, 'module_count'), tables[0].modules.length - 1);
  assert.equal([...xml.matchAll(/<node id="substation-\d+-node"/g)].length, 1);
});

test('the PVsyst button exports the placed stations under their plan names', async (context) => {
  const buttons = new Map();
  const $ = (id) => {
    if (!buttons.has(id)) buttons.set(id, { addEventListener(_type, click) { this.click = click; } });
    return buttons.get(id);
  };
  let data;
  Object.defineProperty(globalThis, 'document', {
    value: { body: { append() {} }, createElement() { return { click() {}, remove() {} }; } }, configurable: true,
  });
  context.after(() => { delete globalThis.document; });
  context.mock.method(URL, 'createObjectURL', (blob) => { data = blob.text(); return 'blob:layout'; });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const unnamed = stations.map(({ name: _, ...station }) => station);
  const state = {
    origin, sites: [boundary.map((p) => frame.toLonLat(...p))], roads: [], mountHeight: clearance, removed,
    project: {}, manualElectrical: { substations: unnamed },
  };
  const app = {
    $, state, layout, toast() {}, electricalControls: { names: { substation: ({ id }) => `SS-${id + 1}` } },
    layoutStatus: () => ['Recalculation pending'],
    async loadProjectTerrain() { return terrain; },
  };
  createExports(app);
  await $('#ly-x-pvsyst').click();
  const xml = await data;
  assert.match(xml, /<node id="substation-1-node" name="SS-1">/);
  assert.match(xml, /<node id="substation-2-node" name="SS-2">/);
  assert.match(xml, /<comments>[^<]+: Recalculation pending<\/comments>/);
});

test('the scene is true east and north although the rows follow the grid: tables, ground, stations and azimuth', () => {
  for (const place of [[22.42, 39.62], [19.85, 39.6], [28.1, 36.2], [26.4, 41.3]]) {
    const plan = planFrame(...place), station = newSubstation(0, plan.toLonLat(0, 22), { rotation: 30 });
    const xml = buildPvsyst({ layout: { ...layout, frame: plan }, removed: new Set(), terrain, clearance, substations: [station], now });
    const [lon, lat] = ['longitude', 'latitude'].map((tag) => Number(xml.match(new RegExp(`<${tag}>([^<]+)`))[1]));
    assert.ok(Math.hypot(...plan.toLocal(lon, lat)) < 1e-4, 'the origin to a tenth of a millimetre');
    const ground = localFrame(lon, lat);      // true east and north about the origin of the scene
    const right = ([x, y], p, what) => {
      const [e, n] = ground.toLocal(...plan.toLonLat(...p)), off = Math.hypot(x - e, y - n);
      assert.ok(off < (what === 'station' ? 0.01 : 0.001) + 0.0014 * Math.hypot(e, n), `${place} ${what}: ${off} m off at ${p}`);      // the scale of the grid, up to 0.13% at Rhodes; a station lies on the slope
    };
    const near = (points, p) => points.reduce((a, b) => (Math.hypot(b[0] - p[0], b[1] - p[1]) < Math.hypot(a[0] - p[0], a[1] - p[1]) ? b : a));
    const actual = importedCorners(xml, 0);
    for (const p of tables.flatMap(({ modules }) => modules.flatMap(({ corners }) => corners))) right(near(actual, ground.toLocal(...plan.toLonLat(...p))), p, 'module');
    const mesh = numbers(xml.match(/<float_array id="ground-positions-array"[^>]*>([^<]+)/)[1]);
    [[-25, -25], [25, -25], [-25, 25], [25, 25]].forEach((p, i) => right(mesh.slice(3 * i), p, 'ground'));
    const [tx, ty] = numbers(xml.match(/<node id="substation-1-node"[^>]*>\s*<translate>([^<]+)/)[1]);
    const box = numbers(xml.match(/<geometry id="substation-1">[\s\S]*?count="24">([^<]+)/)[1]);
    substationGeometry(station).corners.map((p) => plan.toLocal(...p)).forEach((p, i) => right([box[3 * i] + tx, box[3 * i + 1] + ty], p, 'station'));
    // the way the modules face, from two corners on the ground
    const [low, , , high] = tables[0].corners.map((p) => ground.toLocal(...plan.toLonLat(...p)));
    const facing = (Math.atan2(low[0] - high[0], low[1] - high[1]) * 180 / Math.PI + 360) % 360;
    assert.ok(Math.abs(Number(xml.match(/<pv:azimuth>([^<]+)/)[1]) - facing) < 0.01, `${place}: ${facing}`);
    assert.match(xml, /<pv:tilt>23<\/pv:tilt>/);
  }
});

test('the PVsyst file says in its comments that the layout is pending or in conflict', () => {
  assert.match(golden({ status: ['Layout status: pending', 'Layout status: conflict & 2'] }), /<comments>Terrain elevations [^<]+ Layout status: pending Layout status: conflict &amp; 2<\/comments>/);
});
