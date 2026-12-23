import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js?v=__BUILD__';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF } from '../assets/js/tools/layout/export.js';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import {
  manualModuleKey, manualRouteAnchors, parseManualElectrical, solveManualElectrical, manualElectricalLayers,
} from '../assets/js/tools/layout/manual-electrical.js';
import {
  blockedTables, fillKeepouts, keepoutOf, newSubstation, parseSubstation, sizeForKva, substationGeometry,
  substationLoads, substationOwners, withKva,
} from '../assets/js/tools/layout/substation.js';

setLang('en');
const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (x, y) => frame.toLonLat(x, y);
const local = (p) => frame.toLocal(...p).map((v) => Math.round(v * 1000) / 1000);
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
const layout = { frame, moduleByRef: new Map() };

const west = { ...newSubstation(0, geo(-50, 0)) };
const east = { ...newSubstation(1, geo(50, 0)), name: 'Main SS' };
const inverters = [
  { id: 0, point: geo(-40, 5) }, { id: 1, point: geo(-10, 0) }, { id: 2, point: geo(45, 0), kw: 250 },
  { id: 3, point: geo(-45, 0), substation: 1, kw: 300 },
];

test('a new station has the catalogue size of its rating; the size follows the rating until changed', () => {
  assert.deepEqual(sizeForKva(630), { length: 3.3, width: 2.3, height: 2.6 });
  assert.deepEqual(sizeForKva(1000), { length: 4.5, width: 2.5, height: 2.8 });
  assert.deepEqual(sizeForKva(1600), { length: 6.1, width: 2.5, height: 2.9 });
  assert.equal(west.kva, 1600);
  assert.equal(west.length, 6.1);
  assert.equal(west.clearance, 2);
  const small = withKva(west, 800);
  assert.equal(small.kva, 800);
  assert.equal(small.length, 4.5, 'the standard size follows the rating');
  const custom = withKva({ ...west, length: 7 }, 800);
  assert.equal(custom.length, 7, 'a size the user typed stays');
  assert.equal(parseSubstation({ ...west, kva: 99999999 }).kva, 20000, 'clamped');
  assert.equal(parseSubstation({ ...west, rotation: 270 }).rotation, -90);
  assert.equal(parseSubstation({ id: 1 }), null, 'no point, no station');
});

test('the LV panel sits in the LV compartment, at the +u end, turning with the station', () => {
  const { panel, corners, walls } = substationGeometry(newSubstation(0, origin));
  const [x, y] = local(panel);
  near(x, 6.1 / 2 - (0.32 * 6.1) / 2);
  near(y, 0);
  assert.equal(corners.length, 4);
  assert.equal(walls.length, 2);
  const turned = substationGeometry({ ...newSubstation(0, origin), rotation: 90 });
  const [tx, ty] = local(turned.panel);
  near(tx, 0);
  near(ty, 6.1 / 2 - (0.32 * 6.1) / 2);
});

test('each inverter belongs to the nearest station unless one is chosen for it', () => {
  const owners = substationOwners(inverters, [west, east]);
  assert.equal(owners.get(0), 0);
  assert.equal(owners.get(1), 0, 'the panel at the LV end of the west station is nearer');
  assert.equal(owners.get(2), 1);
  assert.equal(owners.get(3), 1, 'chosen, though the west station is nearer');
  assert.equal(substationOwners(inverters, []).size, 0);
  const loads = substationLoads([west, east], inverters, owners, (id) => [100, 120, 260, 310][id]);
  assert.deepEqual(loads.map(({ inverters: ids }) => ids), [[0, 1], [2, 3]]);
  assert.equal(loads[0].estimated, true, 'no inverter kW: AC taken from DC');
  near(loads[0].ac, 220);
  near(loads[1].ac, 550);
  near(loads[1].dc, 570);
  assert.equal(loads[1].over, false);
  const tight = substationLoads([withKva(west, 250), withKva(east, 400)], inverters, owners, () => 120);
  assert.deepEqual(tight.map(({ over }) => over), [false, true]);
});

test('AC routes end at the panel of the inverter\'s own station; save and load keep it all', () => {
  const raw = {
    v: 1, inverters, substations: [west, east], acPoint: geo(0, 30),
    routes: [{ kind: 'ac', inverter: 0, waypoints: [] }, { kind: 'ac', inverter: 3, waypoints: [geo(0, -10)] }],
  };
  const project = parseManualElectrical(raw);
  assert.equal(project.substations.length, 2);
  assert.equal(project.nextSubstation, 2);
  assert.equal(project.inverters[3].substation, 1);
  assert.equal(project.inverters[2].kw, 250);
  const again = parseManualElectrical(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(again, project, 'round trip');

  const solution = solveManualElectrical({ project, layout });
  const panels = [west, east].map((s) => substationGeometry(s).panel);
  assert.deepEqual(manualRouteAnchors(solution, { kind: 'ac', inverter: 0 }).end, panels[0]);
  assert.deepEqual(manualRouteAnchors(solution, { kind: 'ac', inverter: 3 }).end, panels[1]);
  assert.equal(solution.ac.length, 2);
  assert.deepEqual(solution.substations.map(({ inverters: ids }) => ids), [[0, 1], [2, 3]]);
  const layers = manualElectricalLayers(solution, { ac: false, dc: false, equipment: false });
  assert.equal(layers.substations.length, 2, 'stations show whatever the cable layers');

  const unknown = parseManualElectrical({ ...raw, inverters: [{ ...inverters[0], substation: 9 }] });
  assert.equal(unknown.inverters[0].substation, undefined, 'a station that is gone is no choice');
});

test('an old project with only the AC panel loads and routes as before', () => {
  const acPoint = geo(0, 30);
  const project = parseManualElectrical({ v: 1, inverters: [inverters[0]], acPoint, routes: [{ kind: 'ac', inverter: 0, waypoints: [] }] });
  assert.deepEqual(project.substations, []);
  assert.equal(project.nextSubstation, 0);
  assert.equal(project.routes.length, 1);
  const solution = solveManualElectrical({ project, layout });
  assert.deepEqual(manualRouteAnchors(solution, { kind: 'ac', inverter: 0 }).end, acPoint);
  assert.equal(solution.ac.length, 1);
  assert.deepEqual(solution.substations, []);
  const none = parseManualElectrical({ v: 1, inverters: [inverters[0]], routes: [{ kind: 'ac', inverter: 0, waypoints: [] }] });
  assert.equal(none.routes.length, 0, 'no panel, no AC cable');
});

test('no table stands on a station or within its keep-out', () => {
  const station = newSubstation(0, origin);   // 6.1 x 2.5, 2 m all round
  const table = (id, x, y, w = 4, h = 2) => ({ id, corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const tables = [
    table('on', -1, -1), table('near', 4.5, -1), table('clear', 6, -1),
    table('north', -2, 1.25 + 1.9), table('north-clear', -2, 1.25 + 2.1), table('far', 40, 40),
  ];
  const blocked = blockedTables(tables, [station], frame);
  assert.deepEqual([...blocked].sort(), ['near', 'north', 'on']);
  assert.equal(keepoutOf(station, 3), 3, 'the zone keep-out when it is larger');
  assert.ok(blockedTables(tables, [station], frame, 3).has('north-clear'));
  assert.equal(blockedTables(tables, [], frame).size, 0);

  const [ring] = fillKeepouts([station], 1);
  const xs = ring.map((p) => local(p)[0]), ys = ring.map((p) => local(p)[1]);
  near(Math.max(...xs), 3.05 + 1, 1e-2);   // the fill adds its own 1 m: 2 m in all
  near(Math.max(...ys), 1.25 + 1, 1e-2);
  const [wide] = fillKeepouts([station], 3);
  near(Math.max(...wide.map((p) => local(p)[0])), 3.05, 1e-2, 'the zone distance alone covers it');
});

test('DXF has the substation layers; the cable report a Substations sheet', () => {
  const project = parseManualElectrical({ v: 1, inverters, substations: [west, east] });
  const solution = solveManualElectrical({ project, layout });
  const electrical = manualElectricalLayers(solution, {});
  const dxf = buildLayoutDXF({
    sites: [[geo(-80, -20), geo(80, -20), geo(80, 20), geo(-80, 20)]], zones: [], tables: [], equipment: [],
    electrical, keepout: 1, labels: { substation: ({ name, kva }) => `${name || 'SS'} ${kva} kVA` },
  });
  assert.match(dxf, /PV-SUBSTATION\r?\n/);
  assert.match(dxf, /PV-SUBSTATION-KEEPOUT/);
  assert.match(dxf, /Main SS 1600 kVA/);

  const book = cableReportWorkbook({ dc: [], ac: [], strings: [], inverters: [] }, {
    substations: [{ name: 'SS-1', kva: 800, length: 4.5, width: 2.5, height: 2.8, inverters: ['INV-1', 'INV-2'], ac: 900, dc: 950, estimated: false, over: true }],
  });
  const sheet = book.sheets[4];
  assert.equal(sheet.name, 'Substations');
  const text = JSON.stringify(sheet.rows);
  assert.match(text, /INV-1, INV-2/);
  assert.match(text, /IF\(B3>0,H3\/B3,0\)/);
  // length, width and height are numbers of their own, not one "4.5 × 2.5" text
  assert.deepEqual(sheet.rows[2].slice(2, 5).map(({ v }) => v), [4.5, 2.5, 2.8]);
  assert.equal(cableReportWorkbook({ dc: [], ac: [], strings: [], inverters: [] }, {}).sheets.length, 6, 'no stations, no sheet');
});
