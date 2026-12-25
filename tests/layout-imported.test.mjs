import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { parseManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { parseStorage } from '../assets/js/tools/layout/storage.js';
import { GRIDS } from '../assets/js/tools/layout/systems.js';
import { t } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js?v=__BUILD__';

/** The project actions on a bare app: no page, the map and the panels only remember that they were called. */
function fixture(context, drawing = null) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      const callbacks = new Map();
      nodes.set(selector, {
        dataset: {}, value: '', textContent: '', disabled: false, classList: { toggle() {} }, querySelector: $, focus() {}, showModal() {}, close() {}, append() {}, replaceChildren() {},
        addEventListener(event, fn) { callbacks.set(event, fn); }, closest: $, fire: (event, arg) => callbacks.get(event)?.(arg),
      });
    }
    return nodes.get(selector);
  };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {} };
  globalThis.document = { createElement: () => ({ append() {}, setAttribute() {}, addEventListener() {}, add() {} }) };
  globalThis.Option = class {};
  context.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage;
    delete globalThis.window; delete globalThis.document; delete globalThis.Option;
  });
  const calls = { computed: 0, toasts: [], undo: [], adopted: [] };
  const app = {
    $, mode: 'pan', changed() {}, toast: (s) => calls.toasts.push(s), root: { querySelector: $ }, F: Object.fromEntries(['int', 'plain', 'm0', 'm2', 'kwp', 'pct'].map((k) => [k, new Intl.NumberFormat('el')])), fmtSurvey: (a) => `${a.toFixed(2)} m²`,
    map: { redraw() {}, setBasemap() {}, setClip() {}, setView() {}, fitLonLat() {} }, mapEl: $('#map'), cursorEl: $('#cursor'),
    allPoints: () => [], aoiMercator: () => null, insideAoi: () => true, setMode() {}, renderZones() {}, restoreLayout() {}, rebuildLayout() {}, afterEdit() {},
    select: (s) => { calls.selected = s; }, siteChanged() { calls.computed++; }, toastUndo: (s) => calls.undo.push(s),
    underlay: { active: !!drawing, discard() {}, sync() {}, adopt: (u) => calls.adopted.push(u), setPicking() {} }, onHistory() {},
  };
  Object.assign(app, createStore(app), { save() {} });
  Object.assign(app, createProject(app));
  const open = async (name, text) => { const file = $('#ly-file'); file.files = [{ name, text: async () => text }]; await file.fire('change'); };
  return { app, state: app.state, calls, open, $ };
}
const at = (x, y, w = 0.001) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w]];
const polygon = (...rings) => ({ type: 'Polygon', coordinates: rings.map((r) => [...r, r[0]]) });
const file = (...geometries) => JSON.stringify({ type: 'FeatureCollection', features: geometries.map((geometry) => ({ type: 'Feature', geometry })) });

test('a file with several plots and a hole goes in as one step, computed once', async (context) => {
  const { app, state, calls, open } = fixture(context);
  const plots = Array.from({ length: 40 }, (_, i) => at(23.5 + i / 100, 38.1)), hole = at(23.5002, 38.1002, 0.0003);
  await open('a.geojson', file(polygon(plots[0], hole), ...plots.slice(1).map((p) => polygon(p))));
  assert.equal(state.sites.length, 40);
  assert.equal(state.zones.length, 1);
  assert.equal(calls.computed, 1);
  assert.equal(calls.selected.ids.size, 40);
  assert.equal(calls.toasts.length, 1);
  assert.ok(calls.toasts[0].includes('40') && / 1 /.test(calls.toasts[0]) && calls.toasts[0].includes('WGS84'), calls.toasts[0]);
  app.undo();
  assert.deepEqual([state.sites.length, state.zones.length], [0, 0]);
});

test('hundreds of polygons open as a drawing to choose from, and do not push out the one that is there', async (context) => {
  const many = file(...Array.from({ length: 400 }, (_, i) => polygon(at(23 + i / 100, 38.1))));
  const empty = fixture(context);
  await empty.open('a.geojson', many);
  assert.equal(empty.state.sites.length, 0);
  assert.equal(empty.calls.adopted[0].lines.length, 400);
  const taken = fixture(context, true);
  await taken.open('a.geojson', many);
  assert.equal(taken.calls.adopted.length, 0);
  assert.equal(taken.$('#ly-site-err').textContent, t('ly.file.err.many', { n: 400 }));
});

test('an open line and a cut file say what is wrong', async (context) => {
  const { state, open, $ } = fixture(context);
  await open('a.geojson', file({ type: 'LineString', coordinates: at(23.5, 38.1) }));
  assert.equal($('#ly-site-err').textContent, t('ly.file.err.open'));
  await open('a.kml', '<kml><Polygon><coordinates>23.5,38.1');
  assert.equal($('#ly-site-err').textContent, t('ly.file.err.cut'));
  assert.equal(state.sites.length, 0);
});

test('typed coordinates are applied only when every line reads', (context) => {
  const { state, $ } = fixture(context);
  const type = (text) => { $('#ly-dlg-text').value = text; $('#ly-dlg-text').fire('input'); };
  type('1 397100 4335100\n2 397200 4335100\n3 397200 435200\n4 397100 4335200');
  assert.equal($('#ly-dlg-apply').disabled, true);
  assert.ok($('#ly-dlg-info').textContent.includes('3 397200 435200'));
  type('Χ Υ\n1 397100 4335100\n2 397200 4335100\n3 397200 4335200\n4 397100 4335200');
  assert.equal($('#ly-dlg-apply').disabled, false);
  $('#ly-dlg-apply').fire('click');
  assert.equal(state.sites[0].length, 4);
});

test('another system for the drawing takes along the plot and what is on it, and undo brings both back', (context) => {
  const { app, state, calls } = fixture(context);
  const E = 397100, N = 4335100, grid = (sys, list) => list.map(([x, y]) => GRIDS[sys].toWgs(E + x, N + y));
  const site = [[0, 0], [200, 0], [200, 150], [0, 150]], hand = [[20, 20], [30, 20], [30, 30]];
  state.sites = [grid('egsa', site)]; state.zones = [grid('egsa', hand)]; state.origin = app.siteCentre(state.sites[0]);
  state.roads = [{ points: grid('egsa', [[0, 50], [200, 50]]), width: 4, offset: 1 }];
  state.storage = parseStorage([{ id: 0, type: 'container', point: grid('egsa', [[90, 90]])[0], rotation: 10 }]);
  state.manualElectrical = parseManualElectrical({ v: 1, inverters: [{ id: 2, point: grid('egsa', [[100, 20]])[0] }] });
  const was = structuredClone([state.sites, state.zones, state.roads, state.origin]);
  const shown = [];
  const move = (lon, lat) => GRIDS.utm34.toWgs(...GRIDS.egsa.fromWgs(lon, lat));
  const mine = JSON.stringify(state.sites[0]);
  assert.equal(app.moveOnto({ from: 'egsa', to: 'utm34', by: 'assumed', move, lies: (r) => JSON.stringify(r) === mine, show: (...args) => shown.push(args) }), true);
  const close = (got, want) => got.forEach((p, i) => assert.ok(Math.hypot(p[0] - want[i][0], p[1] - want[i][1]) < 1e-9, `${p} ${want[i]}`));
  close(state.sites[0], grid('utm34', site)); close(state.zones[0], grid('utm34', hand)); close(state.roads[0].points, grid('utm34', [[0, 50], [200, 50]]));
  close([state.storage[0].point, state.manualElectrical.inverters[0].point], grid('utm34', [[90, 90], [100, 20]]));
  // the angle is kept towards the grid: the meridians converge differently
  const [a, b] = [0, 1].map((k) => GRIDS.utm34.fromWgs(state.storage[0].point[0] + k * 1e-5 * Math.cos(state.storage[0].rotation * Math.PI / 180) / Math.cos(state.storage[0].point[1] * Math.PI / 180), state.storage[0].point[1] + k * 1e-5 * Math.sin(state.storage[0].rotation * Math.PI / 180)));
  const inUtm = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  const p0 = grid('egsa', [[90, 90]])[0], [c, d] = [0, 1].map((k) => GRIDS.egsa.fromWgs(p0[0] + k * 1e-5 * Math.cos(Math.PI / 18) / Math.cos(p0[1] * Math.PI / 180), p0[1] + k * 1e-5 * Math.sin(Math.PI / 18)));
  assert.ok(Math.abs(inUtm - Math.atan2(d[1] - c[1], d[0] - c[0]) * 180 / Math.PI) < 0.02);
  assert.equal(calls.undo.length, 1);
  app.undo();
  assert.deepEqual([state.sites, state.zones, state.roads, state.origin], was);
  assert.deepEqual(shown.at(-1), ['egsa', 'assumed']);
  app.redo();
  assert.deepEqual(shown.at(-1), ['utm34', 'user']);
});

test('a plot that did not come from the drawing stays where it is', (context) => {
  const { app, state, calls } = fixture(context);
  state.sites = [at(23.5, 38.1)]; state.origin = app.siteCentre(state.sites[0]);
  assert.equal(app.moveOnto({ from: 'egsa', to: 'utm34', by: 'assumed', move: (x, y) => [x + 1, y], lies: () => false, show() {} }), false);
  assert.deepEqual([state.sites, calls.undo], [[at(23.5, 38.1)], []]);
});
