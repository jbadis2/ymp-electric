import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF } from '../assets/js/tools/layout/export.js';
import { DEFAULTS } from '../assets/js/tools/layout/fill.js';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import { t } from '../assets/js/i18n.js?v=__BUILD__';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createManualElectricalControls } from '../assets/js/tools/layout/manual-electrical-controls.js';
import { createPanMode } from '../assets/js/tools/layout/modes/pan.js';
import {
  manualElectricalFromProject, manualElectricalLayers, manualModuleKey, manualRouteAnchors,
  parseManualElectrical, solveManualElectrical,
} from '../assets/js/tools/layout/manual-electrical.js';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (point) => frame.toLonLat(...point);
const ref = (slot, pattern = '2P') => ({ tableId: 'table', slot, pattern });
const makeModule = (slot, point, pattern) => ({ key: `panel-${slot}`, ref: ref(slot, pattern), center: geo(point) });
const makeLayout = (mods) => ({ frame, moduleByRef: new Map(mods.map((mod) => [manualModuleKey(mod.ref), mod])) });
const panels = [makeModule(0, [-6, 2]), makeModule(1, [-4, 2]), makeModule(2, [-2, 2])];
const inverter = { id: 3, name: 'Yard inverter', point: geo([2, -3]) };
const outlet = geo([9, 1]);
const waypoint = geo([-2, 7]);
const dcRoute = { kind: 'positive', inverter: 3, string: 8, waypoints: [waypoint] };
const acRoute = { kind: 'ac', inverter: 3, waypoints: [geo([9, -3])] };
const raw = {
  v: 1, strings: [{ id: 8, inverter: 3, modules: [panels[1].ref, panels[0].ref] }],
  inverters: [inverter], acPoint: outlet, routes: [dcRoute, acRoute],
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} vs ${b}`);

test('fill and old coordinates do not create an electrical design or constrain the layout', () => {
  const layout = makeLayout(panels);
  const defaults = solveManualElectrical({ layout });
  assert.deepEqual(defaults.strings, []);
  assert.deepEqual(defaults.inverters, []);
  assert.deepEqual(defaults.dc, []);
  assert.deepEqual(defaults.ac, []);

  const legacy = manualElectricalFromProject({
    inverterPlan: { ymp: 'pv-inverter-plan', v: 1, moduleWp: 615, inverters: [{ strings: [2] }] },
    electrical: {
      placements: { 3: inverter.point }, axis: [origin, outlet], acPoint: outlet,
      trenches: [[origin, outlet]], dcModes: { '0:0': 'leapfrog' },
    },
  });
  assert.equal(legacy.legacyModuleWp, 615);
  assert.deepEqual(legacy.manual.inverters, [{ id: 3, point: inverter.point }]);
  assert.deepEqual(legacy.archive.electrical.axis, [origin, outlet]);
  assert.deepEqual(legacy.archive.electrical.dcModes, { '0:0': 'leapfrog' });
  assert.deepEqual(legacy.manual.strings, []);
  assert.deepEqual(legacy.manual.routes, []);
  const opened = solveManualElectrical({ project: legacy.manual, layout });
  assert.equal(opened.inverters.length, 1);
  // with no AC route drawn, the AC cable follows the drawn trench to the panel (never a silent 0)
  assert.deepEqual(opened.ac.map(({ inverter, automatic }) => ({ inverter, automatic })), [{ inverter: 3, automatic: true }]);
  assert.deepEqual(opened.ac[0].points.at(-1), outlet);
});

test('manual object IDs, panel order and committed waypoints round-trip independently of fill', () => {
  const entered = parseManualElectrical(raw);
  const saved = parseManualElectrical(JSON.parse(JSON.stringify(entered)));
  assert.deepEqual(saved, entered);
  assert.equal(saved.nextInverter, 4);
  assert.equal(saved.nextString, 0);

  const layout = makeLayout(panels);
  const assigned = solveManualElectrical({ project: parseManualElectrical({ ...raw, routes: [] }), layout });
  assert.deepEqual(assigned.dc[0].drawing.map(({ kind }) => kind), ['links']);
  assert.equal(assigned.dc[0].metres, null);
  assert.deepEqual(assigned.ac, []);

  const solution = solveManualElectrical({ project: saved, layout });
  const drawing = manualElectricalLayers(solution);
  assert.deepEqual(solution.strings[0].points, [panels[1].center, panels[0].center]);
  assert.equal(solution.stringByModule.has(manualModuleKey(panels[2].ref)), false);
  assert.deepEqual(manualRouteAnchors(solution, dcRoute), { start: panels[1].center, end: inverter.point });
  assert.deepEqual(drawing.dc.find(({ kind }) => kind === 'positive').points, [panels[1].center, waypoint, inverter.point]);
  assert.deepEqual(drawing.ac[0].points, [inverter.point, acRoute.waypoints[0], outlet]);
  near(solution.dc[0].lengths.positive, Math.hypot(2, 5) + Math.hypot(4, -10));
  assert.equal(solution.dc[0].lengths.negative, null);
  near(drawing.ac[0].metres, 11);
  assert.deepEqual(manualElectricalLayers(solution, { dc: false }).dc, []);
});

test('dragging an inverter previews both cable endpoints and commits a single move on drop', () => {
  const saved = parseManualElectrical({ ...raw, inverters: [inverter, { id: 4, point: geo([8, 8]) }] });
  const state = { manualElectrical: saved };
  const layout = makeLayout(panels);
  const local = (point) => frame.toLocal(...point);
  const map = {
    lonLatToScreen: (...point) => local(point).map((value) => value * 10),
    screenToLonLat: (x, y) => geo([x / 10, y / 10]),
    redraw() {},
  };
  const el = { open: true, querySelectorAll: () => [], addEventListener() {} };
  const app = {
    $: () => el, map, state, layout, modes: {},
    insideAoi: (lon, lat) => local([lon, lat]).every((value) => Math.abs(value) < 20),
    hitHandle: () => null,
  };
  const commits = [];
  const controls = createManualElectricalControls(app, {
    commit: (next) => {
      commits.push(next);
      state.manualElectrical = parseManualElectrical(next);
    },
  });
  app.electricalControls = controls;
  createPanMode(app);
  const { pan } = app.modes;
  const pointer = (sx, sy) => {
    const [lon, lat] = map.screenToLonLat(sx, sy);
    return { sx, sy, lon, lat };
  };
  const [x, y] = map.lonLatToScreen(...inverter.point);
  const grab = pointer(x + 2, y + 3);
  const point = pointer(x + 42, y + 53);
  assert.equal(pan.cursor(grab), 'move');
  assert.equal(pan.down(grab), true);
  pan.drag(point);
  const preview = controls.dragPreview();
  const moved = preview.inverters[0].point;
  local(moved).forEach((value, i) => near(value, [6, 2][i]));
  const solution = solveManualElectrical({ project: preview, layout });
  assert.deepEqual(manualRouteAnchors(solution, dcRoute), { start: panels[1].center, end: moved });
  assert.deepEqual(solution.ac[0].points, [moved, acRoute.waypoints[0], outlet]);
  assert.equal(state.manualElectrical, saved);

  pan.up(point, true);
  assert.equal(commits.length, 1);
  assert.deepEqual(state.manualElectrical.inverters, [{ ...inverter, point: moved }, saved.inverters[1]]);
  assert.deepEqual(state.manualElectrical.strings, saved.strings);
  assert.deepEqual(state.manualElectrical.routes, saved.routes);
  assert.equal(controls.dragPreview(), null);

  const nextGrab = pointer(x + 40, y + 50);
  assert.equal(pan.down(nextGrab), true);
  pan.drag(pointer(100, 100));
  assert.equal(pan.key({ key: 'Escape' }), true);
  pan.up(pointer(100, 100), true);
  assert.equal(pan.down(nextGrab), true);
  pan.up(pointer(500, 500), true);
  assert.equal(commits.length, 1, 'escape and a drop outside the work area leave the saved position intact');
});

test('collinear DC routes with different vertices share one overview line in the layout frame', () => {
  const [a, b, c, d, e] = [0, 6, 10, 14, 20].map((x) => geo([x, x]));
  const modules = [makeModule(0, [0, 0]), makeModule(1, [14, 14])];
  const project = parseManualElectrical({
    v: 1,
    strings: modules.map(({ ref }, id) => ({ id, inverter: id, modules: [ref] })),
    inverters: [{ id: 0, point: e }, { id: 1, point: b }],
    routes: [
      { kind: 'positive', string: 0, inverter: 0, waypoints: [c] },
      { kind: 'positive', string: 1, inverter: 1, waypoints: [] },
    ],
  });
  const solution = solveManualElectrical({ project, layout: makeLayout(modules) });
  const layers = manualElectricalLayers(solution);
  assert.deepEqual(layers.bundles, [
    { points: [a, b], count: 1 }, { points: [b, d], count: 2 }, { points: [d, e], count: 1 },
  ]);
  assert.deepEqual(layers.dc.map(({ points }) => points), [[a, c, e], [d, b]]);
  near(solution.dc[0].lengths.positive, Math.hypot(20, 20));
  near(solution.dc[1].lengths.positive, Math.hypot(8, 8));
});

test('panel ownership and stable refs prevent automatic replacement after edits', () => {
  const conflicting = parseManualElectrical({ ...raw, strings: [
    raw.strings[0], { id: 9, modules: [panels[0].ref, panels[2].ref] },
  ] });
  assert.deepEqual(conflicting.strings[1].modules, [panels[2].ref]);
  const moved = makeModule(1, [-3, 5]);
  const movedLayout = makeLayout([panels[0], moved, panels[2]]);
  const movedSolution = solveManualElectrical({ project: conflicting, layout: movedLayout });
  assert.deepEqual(movedSolution.dc[0].drawing[1].points, [moved.center, waypoint, inverter.point]);

  const changedLayout = makeLayout([panels[0], makeModule(1, [-4, 2], '4P'), panels[2]]);
  const changed = solveManualElectrical({ project: conflicting, layout: changedLayout });
  assert.equal(changed.strings[0].pending, 1);
  assert.deepEqual(changed.dc[0].drawing, []);
  assert.equal(changed.ac.length, 1, 'a missing panel does not affect the independent AC cable');
  assert.equal(solveManualElectrical({ project: conflicting, layout: movedLayout, removed: new Set([moved.key]) }).strings[0].pending, 1);

  const reversed = parseManualElectrical({ ...conflicting, strings: conflicting.strings.map((item) =>
    item.id === 8 ? { ...item, reversed: true } : item) });
  assert.deepEqual(reversed.routes.map(({ kind }) => kind), ['ac']);
  const removed = parseManualElectrical({ ...conflicting, inverters: [] });
  assert.deepEqual(removed.routes, []);
  assert.equal(removed.strings[0].inverter, null);
});

test('manual DXF emits explicit devices, overview routes and every panel group', () => {
  const localRing = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(geo);
  const solution = solveManualElectrical({ project: parseManualElectrical(raw), layout: makeLayout(panels) });
  const dxf = buildLayoutDXF({
    sites: [localRing(-15, -12, 32, 29)], origin, roads: [],
    moduleGroups: [
      { inverter: 3, modules: [localRing(-7, 1, 2, 2), localRing(-5, 1, 2, 2)] },
      { inverter: null, modules: [localRing(-3, 1, 2, 2)] },
    ],
    electrical: manualElectricalLayers(solution), cableOverview: true,
  });
  for (const layer of ['PV-INVERTERS', 'PV-DC-ROUTES', 'PV-AC-ROUTES', 'PV-MODULES', 'PV-MODULES-INV-4',
    'PV-DC-POS-INV-4', 'PV-AC-INV-4']) {
    assert.ok(dxf.includes(`8\r\n${layer}\r\n`), layer);
  }
  assert.ok(dxf.includes('1\r\nYard inverter\r\n'));
  assert.ok(!dxf.includes('8\r\nPV-DC-NEG-INV-4\r\n'));
  const expected = wgsToEgsa(...waypoint).map((value) => String(Math.round(value * 1e7) / 1e7));
  assert.ok(dxf.includes(`10\r\n${expected[0]}\r\n20\r\n${expected[1]}\r\n`));
});

test('live results fill the field before stringing and retain unassigned panels after assignment', () => {
  const nodes = new Map();
  const query = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, { classList: { toggle() {} }, querySelector: query, addEventListener() {} });
    return nodes.get(selector);
  };
  const format = new Intl.NumberFormat('en');
  const state = {
    ...DEFAULTS, inputs: Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, String(value)])),
    sites: [[[-25, -25], [25, -25], [25, 25], [-25, 25]].map(geo)], roads: [], zones: [], origin,
    removed: new Set(), edits: { del: [], move: {}, add: [], n: 1 }, manualElectrical: parseManualElectrical(),
  };
  const app = {
    $: query, changed() {}, toast() {}, root: { querySelector: query }, form: { querySelectorAll: () => [] },
    F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, state, map: { redraw() {} }, electricalControls: { refresh() {} },
    pushHistory() {}, underlay: {}, save() {}, syncControls() {}, syncEditUi() {}, stale: false,
  };
  Object.assign(app, createResults(app));
  app.recompute(true);
  const panelsBefore = app.layout.mods.length;
  assert.ok(panelsBefore > 3);
  assert.deepEqual(app.electricalSolution.inverters, []);
  assert.deepEqual(app.electricalDrawing.dc, []);

  const picked = app.layout.mods.slice(0, 3).map((pane) => pane.ref);
  state.manualElectrical = parseManualElectrical({
    v: 1, inverters: [inverter], strings: [{ id: 8, inverter: inverter.id, modules: picked }],
  });
  app.refreshElectrical();
  assert.equal(app.layout.mods.length, panelsBefore);
  assert.equal(app.layout.manualAssignments.size, 3);
  assert.equal(app.layout.inverterGroups.get(null).length, panelsBefore - 3);
  assert.deepEqual(app.electricalDrawing.dc.map(({ kind }) => kind), ['links']);
  assert.deepEqual(app.electricalDrawing.bundles, []);
});

/** Two single-line tables of `cols` modules in two rows, as the fill gives them. */
function joinedTables(cols = 4) {
  const ring = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const tables = [['front', 0], ['back', 6]].map(([id, y]) => ({
    id, corners: ring(0, y, cols * 1.12 - 0.02, 2.3),
    modules: Array.from({ length: cols }, (_, i) => ({ key: `${id}-${i}`, corners: ring(i * 1.12, y, 1.1, 2.3) })),
  }));
  const mods = tables.flatMap(({ id, modules }) => modules.map(({ key, corners: [a, , c] }, slot) => ({
    key, ref: { tableId: id, slot }, center: geo([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]),
  })));
  return { ...makeLayout(mods), result: { tables } };
}
const joinedString = { id: 0, modules: [0, 1, 2, 3].map((slot) => ({ tableId: 'front', slot }))
  .concat([3, 2, 1, 0].map((slot) => ({ tableId: 'back', slot }))) };

test('the bridge of a joined string is a measured cable, apart from the module links', () => {
  const layout = joinedTables();
  const alone = solveManualElectrical({ project: parseManualElectrical({ v: 1, strings: [joinedString] }), layout });
  const [run] = alone.dc;
  assert.deepEqual(run.drawing.map(({ kind, points }) => [kind, points.length]), [['links', 4], ['links', 4], ['bridge', 2]]);
  near(run.lengths.extension, 6);
  near(run.metres, 6);
  assert.equal(alone.bundles.length, 1, 'visible in the overview');

  const routed = solveManualElectrical({ layout, project: parseManualElectrical({
    v: 1, strings: [{ ...joinedString, inverter: 3 }], inverters: [{ id: 3, point: geo([-5, 1.15]) }],
    routes: ['positive', 'negative'].map((kind) => ({ kind, string: 0, inverter: 3, waypoints: [] })),
  }) }).dc[0];
  near(routed.metres, routed.lengths.extension + routed.lengths.positive + routed.lengths.negative);

  const single = solveManualElectrical({ layout, project: parseManualElectrical({
    v: 1, strings: [{ id: 0, modules: joinedString.modules.slice(0, 4) }],
  }) }).dc[0];
  assert.equal(single.lengths.extension, null);
  assert.equal(single.metres, null);
});

test('the Excel report counts the bridge once, in the extensions and in the total', () => {
  const solution = solveManualElectrical({ project: parseManualElectrical({ v: 1, strings: [joinedString] }), layout: joinedTables() });
  const [summary, dc, list] = cableReportWorkbook(solution, {}).sheets;
  // DC strings: inverter, string, modules, wiring, jumpers, jumper m, extensions, +, −, total
  const values = dc.rows[2].map(({ v }) => v);
  const bridge = solution.schedule.strings[0].extension;
  assert.ok(bridge > 0);
  near(values[6], bridge);
  assert.deepEqual([values[7], values[8]], [null, null]);
  near(values[9], bridge + (values[5] || 0));
  // one extension cable in the cable list, and once in the purchase list
  const extensions = list.rows.slice(2).filter((row) => (row.cells || row)[1]?.v === t('ly.el.xlsx.kind.extension'));
  assert.equal(extensions.length, 1);
  const purchase = summary.rows.map((row) => row.cells || row).find((row) => row[0]?.v === t('ly.el.xlsx.item.extension'));
  near(purchase[4].v, bridge);
});

test('the DXF has the bridge once on the DC routes and once on its own layer', () => {
  const layout = joinedTables();
  const solution = solveManualElectrical({ project: parseManualElectrical({ v: 1, strings: [joinedString] }), layout });
  const dxf = buildLayoutDXF({
    sites: [[[-15, -12], [17, -12], [17, 17], [-15, 17]].map(geo)], origin, roads: [],
    modules: layout.result.tables.flatMap(({ modules }) => modules.map(({ corners }) => corners.map(geo))),
    electrical: manualElectricalLayers(solution), cableOverview: true,
  });
  const entities = dxf.slice(dxf.indexOf('2\r\nENTITIES'));
  const lines = (layer) => entities.split(`\r\n8\r\n${layer}\r\n100\r\nAcDbPolyline\r\n`).length - 1;
  assert.equal(lines('PV-DC-ROUTES'), 1);
  assert.equal(lines('PV-DC-BRIDGE'), 1);
  assert.equal(lines('PV-DC-STRING'), 2, 'the links of each table, not across the aisle');
  const colour = (layer) => Number(dxf.split(`2\r\n${layer}\r\n70\r\n0\r\n62\r\n`)[1].split('\r\n')[0]);
  assert.ok(colour('PV-DC-BRIDGE') < 0, 'off beside the shared route');
  assert.ok(colour('PV-DC-STRING') > 0, 'without home runs the wiring stays in view');
});
