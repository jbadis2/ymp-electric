import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { moveTables } from '../assets/js/tools/layout/edit.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { parseManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { terrainDesign } from '../assets/js/tools/layout/terrain-scene.js';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const ring = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]].map(([x, y]) => frame.toLonLat(x, y));

function fixture(context) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      const callbacks = new Map();
      nodes.set(selector, {
        dataset: {}, classList: { toggle() {} }, querySelector: $, focus() {},
        addEventListener(event, callback) { callbacks.set(event, callback); },
        fire(event) { return callbacks.get(event)?.(); },
      });
    }
    return nodes.get(selector);
  };
  const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {} };
  context.after(() => {
    if (localStorageDescriptor) Object.defineProperty(globalThis, 'localStorage', localStorageDescriptor);
    else delete globalThis.localStorage;
    delete globalThis.window;
  });
  let view, fits = 0;
  const format = new Intl.NumberFormat('el', { maximumFractionDigits: 4, useGrouping: false });
  const app = {
    $, changed() {}, toast() {}, root: { querySelector: $ }, form: { querySelectorAll: () => [] },
    F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, syncControls() {}, syncEditUi() {}, stale: false, selection: new Set(),
    map: { redraw() {}, setBasemap() {}, setClip() {}, setView(...args) { view = args; }, fitLonLat() { fits++; } },
    electricalControls: { refresh() {}, setSelection() {} }, underlay: { discard() {}, sync() {} },
    mapEl: $('#map'), cursorEl: $('#cursor'), allPoints: () => app.state.sites.flat(), aoiMercator: () => null,
    setMode() {}, select() {}, renderZones() {}, closePreview() {}, closeTerrain() {},
  };
  Object.assign(app, createStore(app), { save() {} });
  Object.assign(app, createResults(app), createProject(app));
  const { state } = app;
  Object.assign(state, {
    origin, sites: [ring(-50, -30, 50, 30)],
    zones: [ring(11, 12, 14, 16)],
    roads: [{ points: [frame.toLonLat(0, -30), frame.toLonLat(0, 30)], width: 4, offset: 1 }],
    view: { lon: 23.9002, lat: 38.4001, z: 19.5 },
  });
  async function reopen(data) {
    const dialog = $('#ly-new-dialog');
    dialog.returnValue = 'new';
    dialog.fire('close');
    assert.equal(app.layout, null);
    const file = $('#ly-file');
    file.files = [{ name: 'project.json', text: async () => data }];
    await file.fire('change');
  }
  return { app, state, reopen, view: () => view, fits: () => fits };
}

test('JSON import restores the actual edited fill even while the draft is invalid', async (context) => {
  const { app, state, reopen, view, fits } = fixture(context);
  app.recompute(true);
  const table = app.layout.result.tables[0];
  state.edits = moveTables(state.edits, [table.id], [0.2, 0.1]);
  app.rebuildLayout();
  state.removed.add(app.layout.mods[15].key);
  state.mountHeight = 1.15;
  state.manualElectrical = parseManualElectrical({
    v: 1,
    inverters: [{ id: 2, point: frame.toLonLat(41, 26) }],
    strings: [{ id: 5, inverter: 2, modules: app.layout.mods.slice(0, 3).map(({ ref }) => ref) }],
  });
  app.refreshElectrical();
  const before = app.layout.mods.map(({ key, ref, m }) => [key, ref, [...m]]);
  const siteBefore = structuredClone(state.sites);
  const roadsBefore = structuredClone(state.roads);
  const electricalBefore = structuredClone(state.manualElectrical);
  const removedBefore = [...state.removed];
  const paramsBefore = { ...app.layout.params };
  state.inputs.modWid = '';
  state.sites[0][0] = frame.toLonLat(-47, -28);
  app.siteChanged();
  assert.equal(app.stale, true);

  await reopen(JSON.stringify(app.snapshot()));

  assert.ok(app.layout, 'the last fill survives invalid pending inputs');
  assert.deepEqual(app.layout.mods.map(({ key, ref, m }) => [key, ref, [...m]]), before);
  assert.equal(state.inputs.modWid, '');
  assert.notDeepEqual(state.sites, siteBefore, 'the pending boundary edit survives independently');
  assert.deepEqual(state.roads, roadsBefore);
  assert.deepEqual(state.manualElectrical, electricalBefore);
  assert.deepEqual([...state.removed], removedBefore);
  assert.deepEqual(app.layout.params, paramsBefore);
  assert.equal(state.mountHeight, 1.15);
  assert.equal(app.stale, true);
  assert.deepEqual(view(), [23.9002, 38.4001, 19.5]);
  assert.equal(fits(), 0, 'a saved map extent is kept on import');
  const design = terrainDesign(state, app.layout, app.electricalSolution, app.layout.frame);
  assert.equal(design.tables.length, app.layout.result.tables.length);
  assert.equal(design.equipment.length, 1);
});

test('JSON import preserves the exact active panel assignments, and accepts projects from before the saved fill', async (context) => {
  const { app, state, reopen, fits } = fixture(context);
  app.recompute(true);
  state.manualElectrical = parseManualElectrical({
    v: 1,
    inverters: [{ id: 1, point: frame.toLonLat(12, 18) }],
    strings: [{ id: 4, inverter: 1, modules: app.layout.mods.slice(0, 3).map(({ ref }) => ref) }],
  });
  app.refreshElectrical();
  const assignments = [...app.layout.manualAssignments];
  const view = JSON.stringify(app.snapshot());
  await reopen(view);
  assert.equal(app.stale, false);
  assert.deepEqual([...app.layout.manualAssignments], assignments);

  const legacy = JSON.parse(view);
  delete legacy.fill;
  delete legacy.view;
  await reopen(JSON.stringify(legacy));
  assert.equal(app.stale, false);
  assert.deepEqual([...app.layout.manualAssignments], assignments);
  assert.equal(fits(), 1);
});

test('opening a project lets go of a selected zone that the new one does not have', async (context) => {
  const { app, state, reopen } = fixture(context);
  app.recompute(true);
  const data = JSON.stringify({ ...app.snapshot(), zones: [] });
  app.selectedZone = 0;
  let seen;
  app.setMode = () => { seen ??= [app.selectedZone, state.zones.length]; };   // the tools redraw at once
  await reopen(data);
  assert.deepEqual(seen, [-1, 0]);
  assert.equal(app.selectedZone, -1);
});

test('B3: undo brings the removed panels back as they were, and a refill too', (context) => {
  const { app, state } = fixture(context);
  app.toastDeleted = () => {}; app.toastUndo = () => {};
  app.recompute(true);
  const [table] = app.layout.result.tables;
  app.pushHistory();
  state.edits = moveTables(state.edits, [table.id], [1, 0.5]);
  app.rebuildLayout(); app.afterEdit();
  const edits = structuredClone(state.edits), count = app.layout.mods.length, { tilt } = state.inputs;
  app.$('#ly-unfill').fire('click');
  assert.equal(app.layout, null);
  app.undo();
  assert.equal(app.layout.mods.length, count);
  assert.deepEqual(state.edits, edits, 'the moved table is still moved');
  app.redo();
  assert.equal(app.layout, null);
  app.undo();

  window.confirm = () => true;
  state.inputs.tilt = '35';
  app.$('#ly-fill').fire('click');
  assert.equal(app.layout.params.tilt, 35);
  app.undo();
  assert.equal(app.layout.mods.length, count);
  assert.equal(state.inputs.tilt, tilt, 'with the values that made them, so they are not out of date');
  assert.equal(app.stale, false);
  assert.deepEqual(state.edits, edits);
});

test('a fill saved before roads had rounded junctions keeps its tables, and marks those now on a road', async (context) => {
  const { app, state, reopen } = fixture(context);
  state.inputs.cols = '3';
  state.roads.push({ points: [frame.toLonLat(0, 3), frame.toLonLat(40, 3)], width: 6, offset: 0 });
  app.recompute(true);
  assert.equal(state.fill.junctions, true);
  const fresh = app.layout.mods.map(({ key }) => key);
  await reopen(JSON.stringify(app.snapshot()));
  assert.deepEqual(app.layout.mods.map(({ key }) => key), fresh);
  assert.equal(app.layout.conflicts.size, 0);

  const old = app.snapshot();
  delete old.fill.junctions;
  await reopen(JSON.stringify(old));
  assert.equal(app.stale, false, 'the strings stay in use');
  assert.ok(app.layout.mods.length > fresh.length);
  assert.ok(app.layout.conflicts.size > 0);
  assert.equal(state.fill.junctions, undefined);
  const kept = app.layout.mods.map(({ key }) => key);
  await reopen(JSON.stringify(app.snapshot()));
  assert.deepEqual(app.layout.mods.map(({ key }) => key), kept);
  app.recompute(true);
  assert.deepEqual(app.layout.mods.map(({ key }) => key), fresh, 'a new fill clears the junction');
  assert.equal(app.layout.conflicts.size, 0);
});

test('undo and redo across a fill put every panel back in its exact place', (context) => {
  const { app, state } = fixture(context);
  const places = () => app.layout.result.tables.flatMap(({ modules }) => modules.flatMap(({ corners }) => corners.map((c) => app.layout.frame.toLonLat(...c))));
  app.recompute(true);
  const first = places();
  app.pushHistory();
  state.inputs.setback = '4';
  app.recompute(true);
  const second = places();
  assert.notDeepEqual(second, first);
  app.undo();
  assert.deepEqual(places(), first);
  assert.equal(state.fill.grid, true);
  app.redo();
  assert.deepEqual(places(), second);
});
