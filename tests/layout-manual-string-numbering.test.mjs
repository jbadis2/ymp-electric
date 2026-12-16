import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createManualElectricalControls } from '../assets/js/tools/layout/manual-electrical-controls.js';
import { parseManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createStore } from '../assets/js/tools/layout/state.js';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (point) => frame.toLonLat(...point);

test('string creation reuses vacant numbers across deletes, reloads, refill, history and pattern copies', (t) => {
  const storage = new Map();
  const globals = {
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    window: { addEventListener() {} },
    document: { createElement: () => ({}) },
  };
  for (const [name, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }

  function open() {
    const nodes = new Map();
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
      $: query, changed() {}, toast() {}, root: { querySelector: query }, form: { querySelectorAll: () => [] },
      F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
      fmtLen: String, fmtArea: String, map: { redraw() {}, lonLatToScreen: (...point) => frame.toLocal(...point) },
      stale: false, selection: new Set(), syncControls() {}, syncEditUi() {},
    };
    Object.assign(app, createStore(app));
    const { state } = app;
    const commit = (next) => {
      app.pushHistory();
      state.manualElectrical = parseManualElectrical(next);
      app.refreshElectrical();
    };
    const controls = createManualElectricalControls(app, { commit, begin() {}, end() {}, status() {} });
    app.electricalControls = controls;
    app.mapEl = query('#ly-map');
    app.select = (next) => { controls.setSelection(next); controls.refresh(); };
    Object.assign(app, createResults(app));
    if (!state.sites.length) {
      state.origin = origin;
      state.sites = [[[-30, -30], [30, -30], [30, 30], [-30, 30]].map(geo)];
    }
    if (state.filled) app.restoreLayout();
    else app.recompute(true);

    const click = (id) => query(`#ly-el-${id}`).events.click();
    const select = (...ids) => app.select({ kind: 'strings', ids: new Set(ids) });
    const panelsOn = (index) => app.layout.mods.filter(({ ref }) => ref.tableId === app.layout.result.tables[index].id);
    function draw(index) {
      if (!controls.autoWiring()) click('add-string');
      const panels = panelsOn(index);
      controls.addModules([panels[0]]);
      controls.addModules([panels[app.layout.result.tables[index].cols - 1]]);
    }
    return { app, controls, click, select, panelsOn, draw, commit, manual: () => state.manualElectrical };
  }

  let fixture = open();
  for (let index = 0; index < 6; index++) fixture.draw(index);
  assert.deepEqual(fixture.manual().strings.map(({ id }) => id), [0, 1, 2, 3, 4, 5]);
  fixture.click('cancel');
  fixture.select(5);
  fixture.controls.deleteSelected();
  assert.equal(fixture.manual().nextString, 5);

  const manual = fixture.manual();
  fixture.commit({
    ...manual,
    strings: [{ ...manual.strings[0], inverter: 12 }, ...manual.strings.slice(1)],
    inverters: [{ id: 12, point: geo([-24, -23]) }],
    routes: [{ kind: 'positive', string: 0, inverter: 12, waypoints: [geo([-20, -23])] }],
  });
  const retained = fixture.manual().strings[0];
  const routes = fixture.manual().routes;
  fixture.app.save(true);
  const legacy = JSON.parse(storage.get('ymp:layout:v1'));
  legacy.manualElectrical.nextString = 90;
  storage.set('ymp:layout:v1', JSON.stringify(legacy));

  fixture = open();
  fixture.draw(5);
  assert.equal(fixture.manual().strings.at(-1).id, 5, 'the old autosave still recreates String 6');
  fixture.app.undo();
  assert.equal(fixture.manual().nextString, 5);
  fixture.app.redo();
  assert.equal(fixture.manual().nextString, 6);
  fixture.click('cancel');

  fixture.app.loadState(JSON.parse(JSON.stringify(legacy)));
  fixture.app.restoreLayout();
  assert.equal(fixture.manual().nextString, 5, 'opening an older project JSON uses the live strings');
  fixture.draw(5);
  assert.equal(fixture.manual().strings.at(-1).id, 5);
  fixture.click('cancel');
  const [x, y] = frame.toLocal(...fixture.panelsOn(2)[0].center);
  assert.equal(fixture.controls.eraseIn(x - 0.1, y - 0.1, x + 0.1, y + 0.1), true);
  assert.equal(fixture.manual().nextString, 2);
  fixture.app.state.inputs.wp = '600';
  fixture.app.recompute(true);
  fixture.select(0);
  fixture.click('pattern');
  assert.deepEqual(fixture.manual().strings.slice(5, 7).map(({ id }) => id), [2, 6], 'copies skip all occupied IDs');
  assert.deepEqual(fixture.manual().strings[0], retained);
  assert.deepEqual(fixture.manual().routes, routes);

  fixture.select(...fixture.manual().strings.map(({ id }) => id));
  fixture.controls.deleteSelected();
  assert.equal(fixture.manual().nextString, 0);
  fixture.draw(0);
  assert.deepEqual(fixture.manual().strings.map(({ id }) => id), [0]);
  fixture.app.save(true);
});
