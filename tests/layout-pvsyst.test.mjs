import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExports } from '../assets/js/tools/layout/exports.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { shiftTable } from '../assets/js/tools/layout/edit.js';
import { buildPvsyst } from '../assets/js/tools/layout/pvsyst.js';
import { createTerrain, tableSurface } from '../assets/js/tools/layout/terrain.js';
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
