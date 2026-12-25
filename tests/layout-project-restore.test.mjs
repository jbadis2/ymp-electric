import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { createShare } from '../assets/js/tools/layout/share.js';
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

  // such a project was filled on the local plane, not on the ΕΓΣΑ87 grid
  const older = JSON.parse(view);
  delete older.fill.grid;
  await reopen(JSON.stringify(older));
  const refs = app.layout.mods.slice(0, 3).map(({ ref }) => ref);
  older.manualElectrical.strings[0].modules = refs;
  await reopen(JSON.stringify(older));
  const before = [...app.layout.manualAssignments];
  assert.equal(before.length, 3);
  const legacy = JSON.parse(JSON.stringify(app.snapshot()));
  delete legacy.fill;
  delete legacy.view;
  await reopen(JSON.stringify(legacy));
  assert.equal(app.stale, false);
  assert.deepEqual([...app.layout.manualAssignments], before);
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
  assert.equal(state.fill.grid, 2);
  app.redo();
  assert.deepEqual(places(), second);
});

test('a fill of the first day of the grid opens with its edits, whichever conversion made it', async (context) => {
  const { app, state, reopen } = fixture(context);
  app.recompute(true);
  const made = structuredClone(state.fill);
  for (const grid of [1, 2]) {
    state.edits = { del: [], move: {}, add: [], n: 1 };
    state.removed = new Set();
    state.fill = { ...made, grid };
    app.restoreLayout();
    state.edits.del = app.layout.result.tables.map(({ id }) => id).slice(1);
    app.rebuildLayout();
    state.removed = new Set([app.layout.mods[0].key]);
    const saved = JSON.parse(JSON.stringify(app.snapshot())), left = app.layout.mods.map(({ key }) => key);
    saved.fill.grid = true;
    await reopen(JSON.stringify(saved));
    assert.deepEqual(app.layout.mods.map(({ key }) => key), left);
    assert.equal(state.removed.size, 1);
    assert.ok([1, 2].includes(state.fill.grid));
  }
});

test('a shared link opens the panels on the plane they were made on, and an old address keeps the saved work', (context) => {
  const { app, state } = fixture(context);
  Object.assign(app, { clearProjectSession() {}, afterLoad: () => app.restoreLayout(), siteCentre: () => origin });
  const share = createShare(app);
  const angle = () => {
    const [a, b] = app.layout.result.tables[0].corners.map((c) => frame.toLocal(...app.layout.frame.toLonLat(...c)));
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  app.recompute(true);
  const { grid, ...before } = state.fill;
  for (const fill of [{ ...before, grid }, before]) {
    state.fill = structuredClone(fill);
    app.restoreLayout();
    const sent = angle(), link = share.hashParams();
    Object.assign(state, app.projectDefaults());        // another browser, with no project
    share.applyHash(link);
    assert.ok(Math.abs(angle() - sent) < 1e-6);
    assert.equal(!!state.fill.grid, !!fill.grid);
  }
  state.removed = new Set([app.layout.mods[0].key]);
  const old = share.hashParams();
  old.set('sites', state.sites[0].map((p) => p.map((v) => v.toFixed(7)).join(',')).join(';'));
  share.applyHash(old);
  assert.equal(state.removed.size, 1, 'the address repeats the saved work');
});

test('a link with another design of the plot that is open asks which one to keep', async (context) => {
  const { app, state } = fixture(context);
  Object.assign(app, { clearProjectSession() {}, afterLoad: () => app.restoreLayout(), siteCentre: () => origin });
  const dialog = app.$('#ly-link-dialog');
  let shown = 0;
  Object.assign(dialog, { showModal() { shown++; } });
  const share = createShare(app), turn = () => new Promise((resolve) => setTimeout(resolve, 5));
  app.recompute(true);
  const own = share.hashParams();
  own.set('v', '38.000000,23.000000,12.00');
  own.set('tool', 'layout');
  share.applyHash(own);
  await turn();
  assert.equal(shown, 0, 'its own address never asks');

  const link = share.hashParams(), tilt = state.inputs.tilt;
  link.set('b', '33');
  link.delete('zones');
  for (const [answer, value, zones] of [['mine', tilt, 1], ['', tilt, 1], ['link', '33', 0]]) {
    shown = 0;
    share.applyHash(link);
    await turn();
    assert.equal(shown, 1, answer);
    assert.equal(state.inputs.tilt, tilt, 'nothing changes before the answer');
    dialog.returnValue = answer;
    dialog.fire('close');
    assert.equal(state.inputs.tilt, value, answer);
    assert.equal(state.zones.length, zones, answer);
  }
  shown = 0;
  share.applyHash(link);
  await turn();
  assert.equal(shown, 0, 'the link that was opened is now the project');

  // a link to another plot would replace the project: it asks too
  const mine = state.sites, other = new URLSearchParams(link);
  other.set('sites', ring(-9, -9, 9, 9).map((p) => p.map((v) => v.toFixed(10)).join(',')).join(';'));
  for (const answer of ['mine', 'link']) {
    shown = 0;
    share.applyHash(other);
    await turn();
    assert.deepEqual([shown, state.sites === mine], [1, true], 'nothing changes before the answer');
    dialog.returnValue = answer;
    dialog.fire('close');
    assert.equal(state.sites === mine, answer === 'mine');
  }
});

test('a link carries moved, deleted and erased panels to another browser', (context) => {
  const { app, state } = fixture(context);
  // the boundary was changed after the first fill: its plane is no longer the centre of the plot
  Object.assign(app, { clearProjectSession() {}, afterLoad: () => app.restoreLayout(), siteCentre: () => [origin[0] + 1e-4, origin[1]] });
  const share = createShare(app);
  app.recompute(true);
  const [first, second] = app.layoutBase.tables;
  state.edits = moveTables(state.edits, [first.id], [0.35, -0.2]);
  state.edits.del.push(second.id);
  app.rebuildLayout();
  state.removed = new Set([app.layout.mods.at(-1).key]);
  const seen = () => app.layout.mods.filter(({ key }) => !state.removed.has(key)).map(({ m }) => [...m]);
  const sent = seen(), link = new URLSearchParams(share.hashParams().toString());
  assert.equal(share.shareNote(), '');
  app.stale = true;                       // inputs changed after the fill: the link would show another layout
  assert.notEqual(share.shareNote(), '');
  app.stale = false;

  Object.assign(state, app.projectDefaults());
  share.applyHash(link);
  const got = seen();
  assert.equal(got.length, sent.length);
  assert.ok(got.every((quad, i) => quad.every((v, k) => Math.abs(v - sent[i][k]) < 1e-3)));

  // too many for a link: it says so
  state.removed = new Set(Array.from({ length: 900 }, (_, i) => `${1000 + i}:${2000 + i}`));
  assert.equal(share.hashParams().has('ed'), false);
  assert.notEqual(share.shareNote(), '');
});
