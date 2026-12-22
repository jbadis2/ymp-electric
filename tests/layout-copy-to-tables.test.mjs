import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createManualElectricalControls } from '../assets/js/tools/layout/manual-electrical-controls.js';
import { parseManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { patternFits, planCopies } from '../assets/js/tools/layout/manual-stringing.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createStore } from '../assets/js/tools/layout/state.js';

// A table: `lines` module lines × `cols` modules, rows along x.
function table(id, x0, y0, cols, lines = 2) {
  const quad = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const modules = Array.from({ length: lines * cols }, (_, i) => ({ corners: quad(x0 + (i % cols) * 1.12, y0 + Math.floor(i / cols) * 2.32, 1.1, 2.3) }));
  return { id, corners: quad(x0, y0, cols * 1.12, lines * 2.32 - 0.02), modules };
}
const TABLES = [table('A', 0, 0, 4), table('B', 6, 0, 4), table('C', 0, 8, 4), table('D', 12, 0, 3), table('E', 12, 8, 4)];
const line = (...slots) => slots.map((slot) => ({ tableId: 'A', slot }));
const TWO = [line(0, 1, 2, 3), line(4, 5, 6, 7)];
const slotsOn = (plan) => plan.copies.map((cells) => `${cells[0].tableId}:${cells.map(({ slot }) => slot).join()}`);

test('only the chosen tables get a copy; the source and the dissimilar ones never do', () => {
  const fits = patternFits({ tables: TABLES, source: 'A', strings: TWO });
  assert.equal(fits.has('A'), false);
  const plan = planCopies(fits, new Set(['A', 'C', 'D']));
  assert.deepEqual(slotsOn(plan), ['C:0,1,2,3', 'C:4,5,6,7']);
  assert.deepEqual([plan.tables, plan.partial, plan.skipped], [1, 0, { taken: 0, size: 1, removed: 0 }]);
  assert.equal(planCopies(fits).tables, 3, 'without targets: the whole park');
  assert.equal(planCopies(fits, new Set()).copies.length, 0, 'no target is not the whole park');
});

test('wired and erased modules are left alone and counted; mirror turns the copies', () => {
  const options = { tables: TABLES, source: 'A', strings: TWO, taken: (id) => id === 'B', skip: (id, slot) => id === 'C' && slot === 5 };
  const plan = planCopies(patternFits(options));
  assert.deepEqual(slotsOn(plan), ['C:0,1,2,3', 'E:0,1,2,3', 'E:4,5,6,7']);
  assert.deepEqual([plan.tables, plan.partial, plan.skipped], [2, 1, { taken: 1, size: 1, removed: 0 }]);
  const gone = planCopies(patternFits({ ...options, strings: [TWO[1]] }), new Set(['C']));
  assert.deepEqual(gone.skipped, { taken: 0, size: 0, removed: 1 });
  assert.deepEqual(slotsOn(planCopies(patternFits({ ...options, mirror: true }), new Set(['E']))), ['E:3,2,1,0', 'E:7,6,5,4']);
});

/* ── the step on the map, with the real project, history and fill ── */
const origin = [23.9, 38.4], frame = localFrame(...origin);
function open(t) {
  const storage = new Map();
  for (const [name, value] of Object.entries({
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, item) => storage.set(key, item) },
    window: { addEventListener() {} }, document: { createElement: () => ({}) },
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  const nodes = new Map(), messages = [];
  const query = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', dataset: {}, open: true, events: {}, querySelector: query, querySelectorAll: () => [],
      classList: { toggle() {} }, setAttribute() {}, replaceChildren() {}, focus() {},
      addEventListener(event, callback) { this.events[event] = callback; },
    });
    return nodes.get(selector);
  };
  const format = new Intl.NumberFormat('en');
  const app = {
    $: query, changed() {}, toast: (text) => messages.push(text), root: { querySelector: query }, form: { querySelectorAll: () => [] },
    F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, map: { redraw() {}, lonLatToScreen: (...point) => frame.toLocal(...point) },
    stale: false, selection: new Set(), syncControls() {}, syncEditUi() {}, setMode() { controls.reset(); controls.refresh(); },
  };
  Object.assign(app, createStore(app));
  const { state } = app;
  let commits = 0;
  const controls = createManualElectricalControls(app, {
    commit(next) { commits++; app.pushHistory(); state.manualElectrical = parseManualElectrical(next); app.refreshElectrical(); }, begin() {}, end() {},
  });
  app.electricalControls = controls;
  app.mapEl = query('#ly-map');
  app.select = (next) => { controls.setSelection(next); controls.refresh(); };
  Object.assign(app, createResults(app));
  state.origin = origin;
  state.sites = [[[-30, -30], [30, -30], [30, 30], [-30, 30]].map((point) => frame.toLonLat(...point))];
  app.recompute(true);
  const ids = app.layout.result.tables.map(({ id }) => id), { cols } = app.layout.result.tables[0];
  const add = (...strings) => {
    const next = state.manualElectrical.strings.length;
    const refs = strings.map((cells) => cells.map(([index, slot]) => app.layout.mods.find(({ ref }) => ref.tableId === ids[index] && ref.slot === slot).ref));
    state.manualElectrical = parseManualElectrical({
      ...state.manualElectrical, strings: [...state.manualElectrical.strings, ...refs.map((modules, i) => ({ id: next + i, modules, inverter: null, reversed: false }))],
    });
    app.refreshElectrical();
  };
  const row = (index, from = 0) => Array.from({ length: cols }, (_, i) => [index, from + i]);
  return {
    app, controls, ids, cols, add, row, messages, query, commits: () => commits, strings: () => state.manualElectrical.strings,
    pick: (...strings) => app.select({ kind: 'strings', ids: new Set(strings) }),
    on: (index) => state.manualElectrical.strings.filter(({ modules }) => modules[0].tableId === ids[index]),
  };
}

test('the picked tables get every string of the source in one undo step, and the copies are selected', (t) => {
  const { app, controls, ids, cols, add, row, pick, on, strings, commits } = open(t);
  assert.ok(ids.length > 6);
  add(row(0), row(0, cols), row(3), row(3, cols));
  pick(1);
  controls.startCopy();
  assert.equal(controls.copying(), true);
  controls.boxTargets([ids[0], ids[1], ids[3]]);
  assert.equal(controls.copyInfo().tables, 1, 'counted while the box is drawn');
  controls.boxTargets([ids[0], ids[1], ids[3]], true);
  controls.boxTargets([ids[2]], true);
  controls.pickTarget(ids[4]);
  controls.pickTarget(ids[5]);
  controls.pickTarget(ids[5]);
  assert.deepEqual([controls.copyInfo().tables, controls.copyInfo().strings], [3, 6], 'boxes add up, a second click takes a table off');
  controls.finish();
  assert.equal(commits(), 1);
  assert.equal(controls.drawing(), false);
  assert.deepEqual([1, 2, 3, 4, 5].map((index) => on(index).length), [2, 2, 2, 2, 0]);
  assert.deepEqual(on(1).map(({ modules }) => modules.map(({ slot }) => slot)), on(0).map(({ modules }) => modules.map(({ slot }) => slot)));
  assert.deepEqual([...controls.selected().ids].sort(), [1, 2, 4].flatMap((index) => on(index).map(({ id }) => id)).sort());
  app.undo();
  assert.equal(strings().length, 4);
  app.redo();
  assert.equal(strings().length, 10);
});

test('only the selected string, mirrored; back, cancel and select all', (t) => {
  const { controls, ids, cols, add, row, pick, on, strings, commits, query } = open(t);
  add(row(0), row(0, cols));
  pick(1);
  controls.startCopy();
  controls.setCopy({ only: true, mirror: true });
  controls.pickTarget(ids[1]);
  controls.pickTarget(ids[2]);
  assert.equal(controls.back(), true);
  controls.finish();
  assert.deepEqual([on(1).length, on(2).length], [1, 0]);
  assert.deepEqual(on(1)[0].modules.map(({ slot }) => slot), on(0)[1].modules.map(({ slot }) => slot).reverse());
  assert.ok(!query('#ly-el-mirror').checked, 'the setting of the panel is not touched');

  pick(0);
  controls.startCopy();
  assert.equal(controls.copyInfo().mirror, false);
  controls.pickTarget(ids[2]);
  controls.cancel();
  assert.deepEqual([strings().length, commits(), [...controls.selected().ids]], [3, 1, [0]], 'cancel changes nothing and keeps the source selected');

  controls.startCopy();
  controls.allTargets();
  controls.pickTarget(ids[2]);
  controls.finish();
  assert.equal(on(2).length, 0, 'all but one');
  assert.ok(ids.slice(3).every((_, i) => on(i + 3).length === 2));
  pick(0);
  controls.startCopy();
  controls.allTargets();
  controls.finish();
  assert.equal(on(2).length, 2);
  assert.equal(controls.selected(), null, 'the whole park is not left selected');
});

test('strings of several tables, or one that joins tables, are refused with a reason', (t) => {
  const { controls, add, row, pick, messages } = open(t);
  add(row(0), row(1), [...row(2), ...row(3)]);
  for (const chosen of [[0, 1], [2], []]) {
    pick(...chosen);
    controls.startCopy();
    assert.equal(controls.copying(), false);
  }
  assert.equal(new Set(messages).size, 3);
});
