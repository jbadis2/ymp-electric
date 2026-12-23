import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createShare } from '../assets/js/tools/layout/share.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';

const origin = [23.9, 38.4], frame = localFrame(...origin);
const SITE = [[-70, -60], [70, -60], [70, 60], [-70, 60]].map((q) => frame.toLonLat(...q));

function tool(context) {
  const nodes = new Map(), toasts = [];
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      const calls = {};
      nodes.set(selector, {
        dataset: {}, classList: { toggle() {} }, querySelector: $, focus() {},
        addEventListener(event, call) { calls[event] = call; }, fire: (event) => calls[event]?.(),
      });
    }
    return nodes.get(selector);
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {}, confirm: () => true };
  context.after(() => { delete globalThis.localStorage; delete globalThis.window; });
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false });
  let loads = 0, fail = false;
  const app = {
    $, changed() {}, toast: (text) => toasts.push(text), root: { querySelector: $ }, form: { querySelectorAll: () => [] },
    F: { plain: format, m0: format, m1: format, m2: new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), kwp: format, int: format, pct: format },
    fmtLen: (m) => `${m.toFixed(2)} m`, fmtArea: String, syncControls() {}, syncEditUi() {}, select() {}, stale: false, selection: new Set(),
    map: { redraw() {} }, electricalControls: { refresh() {}, setSelection() {} }, underlay: {}, stamp: () => '',
    setMode() {}, renderZones() {}, toastUndo() {}, clearProjectSession() {}, afterLoad: () => app.restoreLayout(),
    async loadProjectTerrain(_frame, [w, s, e, n]) {
      loads++;
      await null;
      if (fail) throw new Error('no elevations');
      const heights = [];
      for (let j = 0; j <= 20; j++) for (let i = 0; i <= 20; i++) heights.push(200 - 0.1 * (s + (n - s) * j / 20) * (i / 20));
      return createTerrain([w, s, e, n], 20, 20, heights);
    },
  };
  Object.assign(app, createStore(app), { save() {} });
  Object.assign(app, createResults(app), createShare(app));
  Object.assign(app.state, { origin, sites: [SITE], autoPitch: true, terrainPitch: true });
  app.recompute();
  const settle = () => new Promise((done) => { setTimeout(done, 20); });
  return {
    app, state: app.state, toasts, settle, loads: () => loads, fail: (on) => { fail = on; },
    fill: async () => { await $('#ly-fill').fire('click'); await settle(); },
  };
}
const positions = (app) => app.layout.result.tables.map(({ corners }) => corners);

test('the fill loads the heights once, spaces the rows by them and states the range', async (context) => {
  const { app, state, fill, loads } = tool(context);
  await fill();
  assert.ok(app.layout.result.tables.length > 20);
  assert.equal(app.stale, false);
  assert.match(app.pitchRange(), /^\d+\.\d\d–\d+\.\d\d$/);
  const [low, high] = app.pitchRange().split('–').map(Number);
  assert.ok(high > low + 0.5);
  assert.ok(app.summaryLines().some((line) => line.includes(app.pitchRange())));
  await fill();
  assert.equal(loads(), 1);
  state.terrainPitch = false;
  app.recompute();
  assert.equal(app.stale, true, 'another pitch rule needs a new fill');
  state.terrainPitch = true;
  app.recompute();
  assert.equal(app.stale, false);
});

test('without elevations nothing is filled and the layout on the map stays', async (context) => {
  const { app, state, fill, fail, toasts } = tool(context);
  fail(true);
  await fill();
  assert.ok(!app.layout);
  assert.equal(toasts.length, 1);
  state.terrainPitch = false;
  await fill();
  const before = positions(app);
  state.terrainPitch = true;
  app.recompute();
  await fill();
  assert.deepEqual(positions(app), before);
  assert.equal(toasts.length, 2);
  fail(false);
  await fill();
  assert.notDeepEqual(positions(app), before);
});

test('a saved project and undo bring the same tables back without loading elevations', async (context) => {
  const { app, state, fill, loads } = tool(context);
  state.terrainPitch = false;
  app.recompute();
  await fill();
  const flat = positions(app);
  state.terrainPitch = true;
  app.recompute();
  await fill();
  const before = positions(app), saved = JSON.stringify(app.snapshot());
  assert.ok(saved.length < 60000);
  app.undo();
  assert.deepEqual(positions(app), flat);
  assert.equal(state.terrainPitch, false);
  app.redo();
  assert.deepEqual(positions(app), before);
  assert.equal(state.terrainPitch, true);
  Object.assign(state, app.projectDefaults());
  app.loadState(JSON.parse(saved));
  app.restoreLayout();
  assert.deepEqual(positions(app), before);
  assert.equal(app.stale, false);
  assert.equal(loads(), 1);
});

test('a project saved before this option opens as it was', async (context) => {
  const { app, state, fill } = tool(context);
  state.terrainPitch = false;
  app.recompute();
  await fill();
  const before = positions(app), old = JSON.parse(JSON.stringify(app.snapshot()));
  delete old.terrainPitch; delete old.inputs.minGap;
  delete old.fill.params.terrainPitch; delete old.fill.params.minGap;
  Object.assign(state, app.projectDefaults());
  app.loadState(old);
  app.restoreLayout();
  assert.deepEqual(positions(app), before);
  assert.equal(app.stale, false);
  assert.equal(state.terrainPitch, false);
  assert.equal(app.hashParams().has('tp'), false);
  assert.equal(app.hashParams().has('mg'), false);
});

test('a shared link carries the option and is filled once the heights arrive', async (context) => {
  const first = tool(context);
  first.state.inputs.minGap = '1.5';
  first.app.recompute();
  await first.fill();
  const link = first.app.hashParams();
  assert.equal(link.get('tp'), '1');
  assert.equal(link.get('mg'), '1.5');
  const other = tool(context);
  other.state.sites = [];
  other.app.applyHash(link);
  assert.ok(!other.app.layout);
  // the page reads its address again, now with this layout in it, before the heights are here
  other.app.applyHash(other.app.hashParams());
  await other.settle();
  assert.equal(other.state.inputs.minGap, '1.5');
  assert.equal(other.app.layout.result.tables.length, first.app.layout.result.tables.length);
  assert.equal(other.app.stale, false);
});

test('opening another project while the heights load fills nothing', async (context) => {
  const { app, state, fill } = tool(context);
  const filling = fill();
  Object.assign(state, app.projectDefaults(), { origin, sites: [SITE] });
  app.restoreLayout();
  await filling;
  assert.ok(!app.layout);
  assert.equal(state.filled, false);
});

test('a link without elevations opens the site unfilled', async (context) => {
  const { app, state, fail, settle, toasts } = tool(context);
  const link = app.hashParams();
  link.set('f', '1');
  state.sites = [];
  fail(true);
  app.applyHash(link);
  await settle();
  assert.ok(!app.layout);
  assert.equal(state.filled, false);
  assert.equal(state.sites.length, 1);
  assert.equal(toasts.length, 1);
});
