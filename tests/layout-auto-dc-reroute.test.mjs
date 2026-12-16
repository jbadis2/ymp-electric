import { test } from 'node:test';
import assert from 'node:assert/strict';
import { t } from '../assets/js/i18n.js?v=__BUILD__';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createManualElectricalControls } from '../assets/js/tools/layout/manual-electrical-controls.js';
import { manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { createStore } from '../assets/js/tools/layout/state.js';
import '../assets/js/tools/layout/strings.js';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (point) => frame.toLonLat(...point);
const local = (point) => frame.toLocal(...point);
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const pointer = ([x, y], keys = {}) => {
  const [lon, lat] = geo([x, y]);
  return { sx: 20 * x, sy: 20 * y, lon, lat, e: keys };
};
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

function setup(context, rects, { sites = [box(-4, -4, 33, 22)], inverters = [[11.5, 5], [25, 5]], legacy = [], acPoint = null } = {}) {
  const confirmations = [];
  let answer = false;
  const h = new Map();
  for (const [name, value] of Object.entries({
    document: { createElement: () => ({}) },
    localStorage: { getItem() { return null; }, setItem() {} },
    window: { addEventListener() {}, confirm(message) { confirmations.push(message); return answer; } },
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    context.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  const $ = (selector) => {
    if (!h.has(selector)) h.set(selector, {
      value: '', dataset: {}, open: true, events: {}, querySelectorAll: () => [], setAttribute() {}, focus() {},
      replaceChildren(...options) { this.options = options; },
      addEventListener(type, cb) { this.events[type] = cb; },
    });
    return h.get(selector);
  };
  const tables = rects.map(({ corners, points }, index) => {
    const id = `table-${index}`;
    const modules = points.map((point, slot) => ({ key: `${id}-${slot}`, ref: { tableId: id, slot }, center: geo(point) }));
    return { id, corners, cols: modules.length, modules };
  });
  const mods = tables.flatMap(({ modules }) => modules);
  const layout = { frame, result: { tables }, mods, moduleByRef: new Map(mods.map((md) => [manualModuleKey(md.ref), md])) };
  const map = { lonLatToScreen: (...point) => local(point).map((v) => v * 20), screenToLonLat: (x, y) => geo([x / 20, y / 20]), redraw() {} };
  const app = { $, map, layout, F: { plain: new Intl.NumberFormat('en') }, insideAoi: () => true, stale: false, toast() {} };
  Object.assign(app, createStore(app));
  const { state } = app;
  Object.assign(state, { origin, sites: sites.map((ring) => ring.map(geo)) });
  state.manualElectrical = parseManualElectrical({
    v: 1, strings: tables.map(({ modules }, id) => ({ id, inverter: rects[id].inverter, modules: modules.map(({ ref }) => ref) })),
    inverters: inverters.map((point, id) => ({ id, point: geo(point) })),
    routes: legacy, acPoint: acPoint && geo(acPoint),
  });
  let commits = 0;
  const controls = createManualElectricalControls(app, {
    begin() {}, end() {}, status() {},
    commit(next, history = true) {
      commits++;
      if (history) app.pushHistory();
      state.manualElectrical = parseManualElectrical(next);
      app.afterEdit();
    },
  });
  app.electricalControls = controls;
  app.mapEl = $('#ly-map');
  app.countOf = (kind, n) => `${n} ${kind}`;
  app.select = (next) => { controls.setSelection(next); controls.refresh(); };
  app.afterEdit = () => {
    app.electricalSolution = solveManualElectrical({
      project: state.manualElectrical, sites: state.sites, layout, stale: app.stale, removed: state.removed,
    });
    controls.refresh();
  };
  app.afterEdit();
  const element = (id) => $(`#ly-el-${id}`);
  const click = (id) => element(id).events.click();
  const select = (kind, ...ids) => app.select({ kind, ids: new Set(ids) });
  const move = (from, to) => {
    assert.ok(controls.startDrag(pointer(from)));
    controls.dragTo(pointer(to));
    const view = controls.dragPreview();
    assert.equal(view.routes, state.manualElectrical.routes, 'pointer movement never recalculates saved routes');
    controls.finishDrag(pointer(to), true);
  };
  return {
    app, controls, element, click, select, move, confirmations,
    approveAuto() { answer = true; },
    project: () => state.manualElectrical,
    route: (string, kind = 'positive') => state.manualElectrical.routes.find((r) => r.string === string && r.kind === kind),
    commits: () => commits,
  };
}

const field = [
  { corners: box(0, 0, 10, 2), points: [[2, 1.8], [6, 1.8]], inverter: 0 },
  { corners: box(0, 6, 10, 2), points: [[2, 7.8], [6, 7.8]], inverter: 0 },
  { corners: box(16, 0, 8, 2), points: [[18, 1.8], [21, 1.8]], inverter: 1 },
  { corners: box(16, 10, 7, 2), points: [[18, 11.8], [21, 11.8]], inverter: 0 },
];

test('moving an inverter reroutes its automatic DC only and the whole move survives Undo, Redo and project JSON', (context) => {
  const fixture = setup(context, field, {
    legacy: [{ kind: 'ac', inverter: 0, waypoints: [geo([12, 11])] }], acPoint: [24, 12],
  });
  const { app, controls, click, select, route, project, move } = fixture;
  click('auto-route');
  assert.equal(project().routes.filter(({ automatic }) => automatic).length, 8);

  // Drawing over an automatic path makes that conductor manual.
  controls.drawRoutes(['negative:1']);
  controls.registerPoint(geo([4, 10]));
  controls.finish();
  assert.equal(route(1, 'negative').automatic, undefined);
  assert.deepEqual(route(1, 'negative').waypoints, [geo([4, 10])]);

  // Dragging one conductor (Alt) also makes only that one manual.
  const { drawing } = app.electricalSolution.dc[0];
  const positive = drawing.find(({ kind }) => kind === 'positive').points;
  const negative = drawing.find(({ kind }) => kind === 'negative').points;
  const has = (points, { a, b }) => points.some((point, i) => i && same(points[i - 1], a) && same(point, b));
  const [x0, y0, x1, y1] = positive.slice(1).map((b, i) => ({ a: positive[i], b })).filter((segment) => !has(negative, segment))
    .map(({ a, b }) => [...local(a), ...local(b)]).find(([ax, ay, bx, by]) => Math.hypot(bx - ax, by - ay) > 0.5);
  const len = Math.hypot(x1 - x0, y1 - y0), at = [(x0 + x1) / 2, (y0 + y1) / 2];
  assert.ok(controls.startDrag(pointer(at, { altKey: true }), true));
  controls.finishDrag(pointer([at[0] - (y1 - y0) / len, at[1] + (x1 - x0) / len]), true);
  assert.equal(route(0).automatic, undefined);
  assert.equal(route(0, 'negative').automatic, true);

  // Existing projects with no recorded provenance keep those waypoints.
  const data = app.snapshot();
  data.manualElectrical = {
    ...project(), routes: project().routes.map((r) => r.string === 3 && r.kind === 'positive' ? { ...r, automatic: undefined } : r),
  };
  app.loadState(JSON.parse(JSON.stringify(data)));
  app.afterEdit();
  const before = project(), commits = fixture.commits();
  move([11.5, 5], [9, 15]);
  const after = project();
  assert.equal(fixture.commits(), commits + 1);
  for (const r of before.routes) {
    const moved = after.routes.find(({ kind, string, inverter }) => kind === r.kind && string === r.string && inverter === r.inverter);
    if (r.automatic && r.inverter === 0) {
      assert.equal(moved.automatic, true);
      assert.notDeepEqual(moved.waypoints, r.waypoints);
      assert.ok(!moved.pending);
    } else assert.deepEqual(moved, r);
  }
  const endpoint = after.inverters[0].point;
  assert.ok(app.electricalSolution.dc.filter(({ inverter }) => inverter === 0).every(({ drawing }) =>
    drawing.filter(({ kind }) => kind !== 'links').every(({ points }) => same(points.at(-1), endpoint))));
  assert.deepEqual(app.electricalSolution.ac[0].points[0], endpoint, 'AC keeps its waypoints and follows the moved endpoint');

  app.undo();
  assert.deepEqual(project(), before);
  app.redo();
  assert.deepEqual(project(), after);
  app.loadState(JSON.parse(JSON.stringify(app.snapshot())));
  app.afterEdit();
  assert.deepEqual(project(), after);

  // The Move button uses the same commit path as dragging the map symbol.
  select('inverter', 0);
  controls.startMove();
  controls.registerPoint(geo([11.5, 5]));
  assert.notDeepEqual(route(1).waypoints, after.routes.find(({ string, kind }) => string === 1 && kind === 'positive').waypoints);
  assert.deepEqual(route(1, 'negative').waypoints, [geo([4, 10])]);
});

test('replacing a legacy route is explicit and automatic routes with unavailable terminals wait for retry', (context) => {
  const legacy = { kind: 'positive', string: 0, inverter: 0, waypoints: [geo([-2, 4])] };
  const fixture = setup(context, field.slice(0, 1), { legacy: [legacy] });
  const { app, click, move, route, project, element, confirmations, approveAuto } = fixture;
  const before = project();
  click('auto-route');
  assert.equal(confirmations.length, 1);
  assert.equal(project(), before, 'declining leaves the old route intact');
  approveAuto();
  click('auto-route');
  assert.equal(route(0).automatic, true);

  app.state.removed.add(app.layout.mods[0].key);
  app.afterEdit();
  move([11.5, 5], [12, 10]);
  assert.equal(route(0).pending, true);
  assert.deepEqual(route(0).waypoints, []);
  assert.deepEqual(app.electricalSolution.dc[0].drawing, []);
  assert.equal(element('route-warning').hidden, false);

  // Pending is saved separately from a legitimate direct path with no waypoints.
  app.loadState(JSON.parse(JSON.stringify(app.snapshot())));
  assert.equal(route(0).pending, true);
  app.state.removed.clear();
  app.afterEdit();
  assert.deepEqual(app.electricalSolution.dc[0].drawing.map(({ kind }) => kind), ['links']);
  move([12, 10], [11.5, 5]);
  assert.equal(route(0).pending, undefined);
  assert.equal(app.electricalSolution.dc[0].drawing.length, 3);
  assert.equal(element('route-warning').hidden, true);
});

test('an out-of-site warning finds a narrow recess but accepts the union of adjacent parcels', (context) => {
  const parcel = [[0, 0], [10, 0], [10, 8], [3, 8], [3, 4], [2, 4], [2, 8], [0, 8]];
  const legacy = [
    { kind: 'positive', string: 0, inverter: 0, waypoints: [] },
    { kind: 'negative', string: 0, inverter: 0, waypoints: [] },
  ];
  const { app, controls, element, select } = setup(context, [
    { corners: box(0.5, 3, 0.9, 2.2), points: [[1, 5], [1, 3.5]], inverter: 0 },
  ], { sites: [parcel], inverters: [[9, 5]], legacy });
  const [entry] = app.electricalSolution.dc;
  assert.deepEqual(entry.issues, ['outside-site']);
  assert.equal(entry.drawing.find(({ kind }) => kind === 'positive').issue, 'outside-site', 'both endpoints and midpoint are inside');
  assert.equal(entry.drawing.find(({ kind }) => kind === 'negative').issue, undefined);
  assert.equal(element('route-warning').textContent, t('ly.manual.outsideRoutes', { n: 1 }));
  select('cable', 'positive:0', 'negative:0');
  assert.deepEqual(controls.cableParts().map(({ kind, state }) => [kind, state]), [['positive', 'outside'], ['negative', 'saved']]);
  const status = cableReportWorkbook(app.electricalSolution).sheets[1].rows.flat();
  assert.ok(status.some(({ v }) => v === t('ly.el.xlsx.dc.outside-site')));

  app.state.sites = [box(0, 0, 5, 5), box(5, 0, 5, 5)].map((ring) => ring.map(geo));
  app.afterEdit();
  assert.deepEqual(app.electricalSolution.dc[0].issues, [], 'a segment can follow the shared upper edge of both sites');
  assert.equal(element('route-warning').hidden, true);
});
