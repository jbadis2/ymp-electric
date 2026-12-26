import { test } from 'node:test';
import assert from 'node:assert/strict';
import { t } from '../assets/js/i18n.js?v=__BUILD__';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createManualElectricalControls } from '../assets/js/tools/layout/manual-electrical-controls.js';
import { createManualElectricalMode } from '../assets/js/tools/layout/modes/manual-electrical.js';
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
  const confirmations = [], toasts = [];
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
  const app = { $, map, layout, F: { plain: new Intl.NumberFormat('en') }, insideAoi: () => true, stale: false, toast: (text) => toasts.push(text) };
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
  app.electricalSolutionFor = (project) => solveManualElectrical({ project, sites: state.sites, layout, stale: app.stale, removed: state.removed });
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
    app, controls, element, click, select, move, confirmations, toasts,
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

test('hand-drawn cable uses the same straight run in preview, on click and after saving', (context) => {
  const { app, controls, route, commits } = setup(context, field);
  app.map.metresPerPixel = () => 0.05;
  app.modes = {};
  app.snapDraw = (pt) => pt;
  createManualElectricalMode(app);
  controls.drawRoutes(['positive:0']);
  const anchor = local(app.electricalSolution.stringById.get(0).terminals.positive);
  const cursor = pointer([anchor[0] + 1, anchor[1] + 0.14]);
  const preview = controls.preview(controls.drawingPoint(cursor), app.insideAoi);
  assert.equal(preview.points.length, 2, 'before the click no line is drawn away from the cursor');
  assert.ok(Math.abs(local(preview.points[1])[1] - anchor[1]) < 1e-4);
  app.modes.electrical.click(cursor);
  app.modes.electrical.click(pointer([anchor[0] + 2, anchor[1] - 0.13]));
  const bend = pointer([anchor[0] + 3, anchor[1] + 1.2], { altKey: true });
  app.modes.electrical.click(bend);
  controls.finish();
  const saved = route(0);
  assert.equal(saved.waypoints.length, 2, 'the extra collinear click is removed');
  assert.ok(Math.abs(local(saved.waypoints[0])[1] - anchor[1]) < 1e-4);
  assert.deepEqual(saved.waypoints[1], [bend.lon, bend.lat]);
  assert.equal(commits(), 1);
  app.undo();
  assert.equal(route(0), undefined);
});

test('drawing alignment does not make the destination hit area disagree with the click', (context) => {
  const { app, controls, route, commits } = setup(context, field);
  app.map.metresPerPixel = () => 0.05;
  app.modes = {};
  app.snapDraw = (pt) => pt;
  createManualElectricalMode(app);
  controls.drawRoutes(['positive:0']);
  controls.registerPoint(geo([11.5, 4]));
  const cursor = pointer([11.71, 5.58]);
  const preview = controls.preview(controls.drawingPoint(cursor), app.insideAoi);
  assert.ok(local(preview.points.at(-1))[1] > 5.5, 'a click outside the destination still adds a waypoint');
  app.modes.electrical.click(cursor);
  assert.equal(commits(), 0);
  app.modes.electrical.click(pointer([11.5, 5]));
  assert.equal(commits(), 1);
  assert.ok(route(0).waypoints.some((point) => local(point)[1] > 5.5));
});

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
  // + and − leave along one module line under the table: grab the + just on its side (left toward the inverter)
  const len = Math.hypot(x1 - x0, y1 - y0), at = [(x0 + x1) / 2 + 0.02 * (y1 - y0) / len, (y0 + y1) / 2 - 0.02 * (x1 - x0) / len];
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
  app.electricalControls.followTables([]);          // a battery or station left: the string is whole again
  assert.equal(route(0).pending, undefined);
  move([12, 10], [11.5, 5]);
  assert.equal(route(0).pending, undefined);
  assert.equal(app.electricalSolution.dc[0].drawing.length, 3);
  assert.equal(element('route-warning').hidden, true);
});

test('a battery or a substation on the way of automatic cables sends them round it', (context) => {
  const { app, controls, click, project } = setup(context, field);
  click('auto-route');
  const before = project().routes, [a, b] = app.electricalSolution.dc[1].drawing.find(({ kind }) => kind === 'positive').points.slice(-2).map(local);
  const at = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], inside = ([x, y]) => Math.abs(x - at[0]) < 0.4 && Math.abs(y - at[1]) < 0.4;
  assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) > 1.2);
  app.state.storage = [{ id: 0, type: 'cabinet', point: geo(at), rotation: 0, length: 0.8, width: 0.8, height: 2 }];
  controls.followBlocked();
  assert.notDeepEqual(project().routes, before);
  for (const { drawing } of app.electricalSolution.dc) for (const { kind, points } of drawing) {
    if (kind === 'links') continue;
    const line = points.map(local);
    line.slice(1).forEach((q, i) => { for (let k = 0; k <= 1; k += 0.01) assert.ok(!inside([line[i][0] + (q[0] - line[i][0]) * k, line[i][1] + (q[1] - line[i][1]) * k])); });
  }
  const now = project();
  controls.followBlocked();
  assert.equal(project(), now, 'nothing in the way: nothing changes');
});

test('the site equipment is no obstacle to the cables, and its equipment is placed clear of it', (context) => {
  const { app, controls, click, project } = setup(context, field);
  click('auto-route');
  const before = project().routes, [a, b] = app.electricalSolution.dc[1].drawing.find(({ kind }) => kind === 'positive').points.slice(-2).map(local);
  app.state.storage = [{ id: 0, type: 'camera', point: geo([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), rotation: 0, length: 0.6, width: 0.6, height: 6, option: 2 }];
  controls.followBlocked();
  assert.deepEqual(project().routes, before);
  click('auto-route');
  assert.deepEqual(project().routes, before, 'drawn anew: the same');
  // an inverter that would stand on it is not placed
  const asked = [], count = project().inverters.length;
  let answer = true;
  app.storageControls = { refuses: (...args) => { asked.push(args); return answer; } };
  controls.placeInverter();
  controls.registerPoint(geo([25, 10]));
  assert.equal(project().inverters.length, count);
  assert.deepEqual(asked.map(([kind, , point]) => [kind, point]), [['inverter', geo([25, 10])]]);
  answer = false;
  controls.registerPoint(geo([25, 10]));
  assert.equal(project().inverters.length, count + 1);
});

test('a string without a clear way is named, and its cable waits', (context) => {
  const shut = [
    { corners: box(0, 0, 10, 2), points: [[2, 1], [6, 1]], inverter: 0 }, { corners: box(-3, 2.1, 16, 2), points: [[0, 3], [6, 3]], inverter: 0 },
    { corners: box(-3, -2.1, 16, 2), points: [[0, -1], [6, -1]], inverter: 0 }, { corners: box(-3, -0.05, 2.9, 2.1), points: [[-2, 1], [-1, 1]], inverter: 0 },
    { corners: box(10.1, -0.05, 2.9, 2.1), points: [[11, 1], [12, 1]], inverter: 0 },
  ];
  const { click, route, toasts } = setup(context, shut, { sites: [box(-8, -8, 40, 24)], inverters: [[20, 1]] });
  click('auto-route');
  assert.equal(toasts.at(-1), `${t('ly.manual.autoRouted', { n: 4 })} · ${t('ly.manual.autoMissing', { strings: 'STR 1' })}`);
  assert.equal(route(0).pending, true);
  assert.ok(!route(4).pending);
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

const free = field.map((entry) => ({ ...entry, inverter: null }));

test('connecting strings draws their cables in the same undo step and lets the selection go', (context) => {
  const { app, controls, select, project, commits } = setup(context, free);
  const before = project();
  select('strings', 0, 1);
  controls.connect(0);
  assert.equal(commits(), 1);
  assert.deepEqual(project().strings.map(({ inverter }) => inverter), [0, 0, null, null]);
  assert.equal(project().routes.length, 4);
  assert.ok(project().routes.every(({ automatic, pending }) => automatic && !pending));
  assert.equal(controls.selected(), null);
  app.undo();
  assert.deepEqual(project(), before);
});

test('strings given to another inverter keep cables, and replaced hand-drawn ones are said', (context) => {
  const said = [];
  const { app, controls, click, select, project, route } = setup(context, field);
  app.toastUndo = (message) => said.push(message);
  click('auto-route');
  controls.drawRoutes(['negative:1']);
  controls.registerPoint(geo([4, 10]));
  controls.finish();
  const other = route(3);
  select('strings', 0);
  controls.connect(1);
  assert.equal(route(0).inverter, 1);
  assert.equal(route(0).automatic, true);
  assert.deepEqual(route(1, 'negative').waypoints, [geo([4, 10])], 'the hand-drawn cable of another string stays');
  assert.deepEqual(route(3), other);
  assert.doesNotMatch(said.at(-1), /·/);
  select('strings', 1);
  controls.connect(1);
  assert.equal(route(1, 'negative').automatic, true);
  assert.ok(said.at(-1).includes(t('ly.manual.handReplaced', { n: 1 })));
  select('strings', 1);
  controls.connect(null);
  assert.equal(route(1), undefined);
  assert.equal(project().strings[1].inverter, null);
});

test('B2: a second new inverter does not take the strings of the first', (context) => {
  const { controls, select, project } = setup(context, free, { inverters: [] });
  select('strings', 0, 1);
  controls.placeInverter();
  controls.registerPoint(geo([11.5, 5]));
  assert.deepEqual(project().strings.map(({ inverter }) => inverter), [0, 0, null, null]);
  controls.placeInverter();
  controls.registerPoint(geo([25, 5]));
  assert.equal(project().inverters.length, 2);
  assert.deepEqual(project().strings.map(({ inverter }) => inverter), [0, 0, null, null]);
  select('strings', 0, 1, 2);
  controls.placeInverter();
  controls.registerPoint(geo([25, 8]));
  assert.deepEqual(project().strings.map(({ inverter }) => inverter), [0, 0, 2, null]);
});

test('B1: Delete takes the selected string with its cables and nothing else', (context) => {
  const { app, controls, click, select, project } = setup(context, field);
  click('auto-route');
  const sites = JSON.stringify(app.state.sites);
  select('strings', 0);
  controls.deleteSelected();
  assert.deepEqual(project().strings.map(({ id }) => id), [1, 2, 3]);
  assert.ok(project().routes.every(({ string }) => string !== 0));
  assert.equal(JSON.stringify(app.state.sites), sites);
  app.undo();
  assert.equal(project().strings.length, 4);
  assert.equal(project().routes.length, 8);
});

test('B5: the automatic cables follow a moved table, the hand-drawn ones stay, in the same undo step', (context) => {
  const { app, controls, click, project, route } = setup(context, field);
  click('auto-route');
  controls.drawRoutes(['negative:1']);
  controls.registerPoint(geo([4, 10]));
  controls.finish();
  const before = project();
  app.pushHistory();
  for (const mod of app.layout.result.tables[0].modules) { const [x, y] = local(mod.center); mod.center = geo([x, y - 2]); }
  app.layout.result.tables[0].corners = box(0, -2, 10, 2);
  app.afterEdit();
  controls.followTables(['table-0']);
  assert.notDeepEqual(route(0).waypoints, before.routes.find(({ kind, string }) => kind === 'positive' && string === 0).waypoints);
  assert.equal(route(0).automatic, true);
  assert.deepEqual(route(1, 'negative').waypoints, [geo([4, 10])]);
  app.undo();
  assert.deepEqual(project(), before);
});

test('a table moved onto the automatic cable of another inverter: that cable goes round it, in the same undo step', (context) => {
  const rects = [
    { corners: box(0, 10, 10, 2), points: [[2, 11.8], [6, 11.8]], inverter: 0 },
    { corners: box(16, 0, 8, 2), points: [[18, 1.8], [21, 1.8]], inverter: 1 },
  ];
  const { app, controls, click, project, route } = setup(context, rects, { inverters: [[11.5, 0], [25, 5]] });
  click('auto-route');
  const before = project(), table = app.layout.result.tables[1];
  app.pushHistory();
  for (const mod of table.modules) { const [x, y] = local(mod.center); mod.center = geo([x - 9, y + 4]); }
  table.corners = box(7, 4, 8, 2);
  app.afterEdit();
  const flagged = () => app.electricalSolution.dc[0].issues.includes('crosses-table');
  assert.ok(flagged(), 'the saved cable is reported, also when a project is opened');
  controls.followTables(['table-1']);
  assert.notDeepEqual(route(0), before.routes.find(({ kind, string }) => kind === 'positive' && string === 0));
  assert.ok(!flagged());
  app.undo();
  assert.deepEqual(project(), before);
});

test('the eraser takes one layer: the inverter, else the cable, else the string', (context) => {
  const { app, controls, click } = setup(context, field);
  click('auto-route');
  const [mod] = app.layout.mods;
  assert.deepEqual(controls.eraseTarget(pointer([11.5, 5])), { inverters: new Set([0]) });
  assert.deepEqual(controls.eraseTarget(pointer([-3.5, 20]), null), null);
  const { points } = app.electricalSolution.dc[2].drawing.find(({ kind }) => kind === 'positive');
  const xy = points.map(local);
  const [a, b] = xy.slice(1).map((p, i) => [xy[i], p]).sort(([p, q], [r, s]) => Math.hypot(s[0] - r[0], s[1] - r[1]) - Math.hypot(q[0] - p[0], q[1] - p[1]))[0];
  assert.equal(controls.eraseTarget(pointer([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])).routes.has('negative:2'), true, 'both conductors');
  app.state.manualElectrical = { ...app.state.manualElectrical, routes: [] };
  app.afterEdit();
  app.layout.manualAssignments = new Map([[mod.key, { string: 0 }]]);
  assert.deepEqual(controls.eraseTarget(pointer(local(mod.center)), mod), { strings: new Set([0]) });
});
