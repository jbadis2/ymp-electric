import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import {
  CABLE_DEFAULTS, acLength, bridgeLength, homeRunLength, jumperLength, parseCableSettings, purchaseOf, tableFrames,
} from '../assets/js/tools/layout/cable-quantities.js';
import { manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';

// The plant of spec (e): 2P portrait 14 columns, module 2.278 × 1.134, gap 0.02, tilt 20°, H0 0.8.
const COS = Math.cos(20 * Math.PI / 180);
const MP = 2.278 * COS, A = 2 * MP + 0.02, W = 14 * 1.134 + 13 * 0.02;
const L0 = MP / 2, L1 = MP + 0.02 + MP / 2;           // line centres
const C13 = 13 * 1.154 + 0.567;                        // column 13 centre
const GEOMETRY = { tilt: 20, mountHeight: 0.8, modLen: 2.278, modWid: 1.134, orient: 'P', gapMod: 0.02 };
const S = { ...CABLE_DEFAULTS };
const near = (actual, expected, tol = 0.01, what = '') => assert.ok(Math.abs(actual - expected) <= tol, `${what} ${actual} vs ${expected}`);
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const T1 = { id: 'T1', corners: box(0, 0, W, A) }, T3 = { id: 'T3', corners: box(0, 9, W, A) };
const frames = tableFrames([T1, T3], GEOMETRY);
const all = () => frames;

test('E1: the jumper rule', () => {
  const cases = [
    [1.154, 0, 1.2, 0], [1.154, 0, 0.3, 0], [2.308, 0, 1.2, 0], [2.308, 0, 0.3, 1.5],
    [0, 2.298, 1.2, 1.0], [0, 2.298, 1.4, 0], [0, 2.298, 1.2, 1.0], [0, 2.298, 1.4, 0],
    [1.634, 0, 1.2, 0], [2.134, 0, 0.3, 1.0],
  ];
  for (const [dShort, dLong, lead, expected] of cases) assert.equal(jumperLength(dShort, dLong, 1.134, lead), expected, `${dShort} ${dLong} ${lead}`);
});

test('E3–E6, E9: home runs, by the table end and by the long edge', () => {
  const e3 = homeRunLength([[C13, L0], [17, L0], [17, 6], [20, 6]], all, S);
  near(e3.table3D, 0.567); near(e3.ground, 8.794); near(e3.slack, 0.187); near(e3.vertical, 3.590); near(e3.total, 13.64);
  const e4 = homeRunLength([[0.567, L0], [0.567, 4.45], [17, 4.45], [17, 6], [20, 6]], all, S);
  near(e4.table3D, 3.438); near(e4.ground, 21.132); near(e4.vertical, 4.766); near(e4.total, 30.33);
  const e5 = homeRunLength([[0.567, L0], [W, L0], [17, L0], [17, 6], [20, 6]], all, S);
  near(e5.table3D, 15.569); near(e5.vertical, 3.590); near(e5.total, 28.94);
  assert.ok(e5.total < e4.total);
  const e6 = homeRunLength([[0.567, L1], [W, L1], [17, L1], [17, 6], [20, 6]], all, S);
  near(e6.vertical, 4.376); near(e6.total, 27.52);
  const e9 = homeRunLength([[C13, L0], [17, L0], [17, 6], [20, 6]], all, { ...S, trench: 0 });
  near(e9.vertical, 2.190); near(e9.total, 12.24);
});

test('E5: the router leaves a west-end terminal along its line to the table end nearest the inverter', () => {
  const tables = [T1];
  const inverter = [20, 6];
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'T1', point: [0.567, L0] }, negative: { tableId: 'T1', point: [0.567, L1] } }];
  const run = routeStringCables({ tables, strings, inverters: new Map([[0, inverter]]), ...GEOMETRY, trench: 0.7 }).get('s');
  for (const [kind, start] of [['positive', [0.567, L0]], ['negative', [0.567, L1]]]) {
    const first = run[kind][0];
    assert.ok(first[0] > W && Math.abs(first[1] - start[1]) < 1e-6, `${kind} leaves by the east end along its line: ${first}`);
    const len = homeRunLength([start, ...run[kind], inverter], all, S).total;
    const e4 = homeRunLength([start, [0.567, 4.45], [17, 4.45], [17, 6], inverter], all, S).total;
    assert.ok(len < e4, `${kind}: ${len.toFixed(2)} < ${e4.toFixed(2)}`);
  }
  // a terminal in the middle of a 2-row field: never out by the long edge into the aisle
  const field = [T1, T3, { id: 'T2', corners: box(W + 0.5, 0, W, A) }];
  const mid = routeStringCables({
    tables: field, inverters: new Map([[0, [2 * W + 3, 6]]]), ...GEOMETRY,
    strings: [{ key: 'm', inverter: 0, positive: { tableId: 'T1', point: [0.567, L1] }, negative: { tableId: 'T1', point: [0.567, L0] } }],
  }).get('m');
  assert.ok(mid.positive[0][0] > 2 * W, 'across the 0.5 m gap on the structure, to the end of the row');
});

test('E7: the bridge across the aisle', () => {
  const b = bridgeLength([[0.567, L1], [0.567, 9 + L0]], all, S);
  near(b.route, 4.699); near(b.vertical, 4.566); near(b.total, 9.56);
});

test('E8: AC with its slack, verticals and terminations', () => {
  const ac = acLength([[20, 6], [60, 6]], S);
  near(ac.route, 40); near(ac.slack, 0.8); near(ac.vertical, 2.9); near(ac.term, 1.5); near(ac.total, 45.2);
  assert.deepEqual(purchaseOf(ac.total, 5).order, 48);
});

test('old projects load with the default cable inputs; bad values fall back', () => {
  assert.deepEqual(parseManualElectrical({ v: 1 }).cable, CABLE_DEFAULTS);
  assert.deepEqual(parseManualElectrical({}).cable, CABLE_DEFAULTS);
  assert.deepEqual(parseCableSettings({ lead: 9, trench: -1, reserve: 'x', dcType: 7 }), CABLE_DEFAULTS);
  assert.deepEqual(parseCableSettings({ lead: 1.4, trench: 0, reserve: 10, dcType: ' PV1-F 1×4 ', acType: 'NYY 5G16' }),
    { lead: 1.4, trench: 0, reserve: 10, dcType: 'PV1-F 1×4', acType: 'NYY 5G16' });
});

/* ── the worked example (d.3, E10, E2, E8, E11) through solveManualElectrical ── */

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (p) => frame.toLonLat(...p);
function plant() {
  const table = (id, y0) => {
    const modules = [];
    for (let line = 0; line < 2; line++) for (let c = 0; c < 14; c++) {
      modules.push({ key: `${id}-${line}-${c}`, corners: box(c * 1.154, y0 + line * (MP + 0.02), 1.134, MP) });
    }
    return { id, corners: box(0, y0, W, A), modules };
  };
  const tables = [table('T1', 0), table('T3', 9)];
  const mods = tables.flatMap((t) => t.modules.map((m, slot) => ({
    key: m.key, ref: { tableId: t.id, slot }, center: geo([(m.corners[0][0] + m.corners[2][0]) / 2, (m.corners[0][1] + m.corners[2][1]) / 2]),
  })));
  return { frame, moduleByRef: new Map(mods.map((m) => [manualModuleKey(m.ref), m])), result: { tables }, params: GEOMETRY };
}
// U-string: + at line 0 column 13, west along line 0, back east on line 1, − at line 1 column 13
const uString = (id, tableId) => ({
  id, inverter: 0,
  modules: [...Array(14).keys()].reverse().map((c) => ({ tableId, slot: c })).concat([...Array(14).keys()].map((c) => ({ tableId, slot: 14 + c }))),
});
const homeRoute = (string, kind, v) => ({ kind, string, inverter: 0, waypoints: [geo([17, v]), geo([17, 6])] });
function example({ acRoute = true, trenches = [], substations = null, lead } = {}) {
  return solveManualElectrical({
    layout: plant(),
    project: parseManualElectrical({
      v: 1, strings: [uString(0, 'T1'), uString(1, 'T3')], inverters: [{ id: 0, point: geo([20, 6]) }],
      acPoint: geo([60, 6]), trenches: trenches.map((line) => line.map(geo)), ...(substations && { substations }),
      ...(lead && { cable: { lead } }),
      routes: [
        homeRoute(0, 'positive', L0), homeRoute(0, 'negative', L1), homeRoute(1, 'positive', 9 + L0), homeRoute(1, 'negative', 9 + L1),
        ...(acRoute ? [{ kind: 'ac', inverter: 0, waypoints: [] }] : []),
      ],
    }),
  });
}

test('E10: the worked example: cable list and purchase list', () => {
  const { schedule } = example();
  const byTag = new Map(schedule.cables.map((cable) => [cable.tag, cable]));
  assert.deepEqual([...byTag.keys()], ['INV1-S01+', 'INV1-S01−', 'INV1-S01-J1', 'INV1-S02+', 'INV1-S02−', 'INV1-S02-J1', 'INV1-AC']);
  near(byTag.get('INV1-S01+').total, 13.637);
  near(byTag.get('INV1-S01−').total, 12.220);
  near(byTag.get('INV1-S02+').total, 12.761);
  near(byTag.get('INV1-S02−').total, 15.751);
  near(byTag.get('INV1-AC').total, 45.2);
  const s1plus = byTag.get('INV1-S01+');
  near(s1plus.route, 9.4, 0.05); near(s1plus.vertical, 3.6, 0.05); near(s1plus.term, 0.5); near(s1plus.slack, 0.2, 0.05);
  for (const tag of ['INV1-S01-J1', 'INV1-S02-J1']) assert.equal(byTag.get(tag).total, 1.0);
  const line = (item) => schedule.purchase.find((entry) => entry.item === item);
  near(line('dcPos').installed, 26.398); near(line('dcPos').reserve, 1.320); assert.equal(line('dcPos').order, 28);
  near(line('dcNeg').installed, 27.971); near(line('dcNeg').reserve, 1.399); assert.equal(line('dcNeg').order, 30);
  assert.equal(line('jumper').pieces, 2); near(line('jumper').installed, 2.0); assert.equal(line('jumper').order, 3);
  assert.equal(line('ac').pieces, 1); assert.equal(line('ac').order, 48);
  assert.equal(line('extension').installed, 0);
});

test('E2: a 2P U-string needs one jumper at the turn with 1.2 m leads, none with 1.4 m', () => {
  const [s1] = example().schedule.strings;
  assert.equal(s1.jumpers, 1);
  assert.equal(s1.jumperMetres, 1.0);
  assert.equal(s1.wiring, 'u');
  assert.equal(example({ lead: 1.4 }).schedule.strings[0].jumpers, 0);
});

test('E8: AC along a trench, or flagged as missing; each inverter to its own station', () => {
  const trench = [[[20, 6], [60, 6]]];
  const viaTrench = example({ acRoute: false, trenches: trench }).schedule;
  near(viaTrench.ac[0].total, 45.2);
  assert.equal(viaTrench.ac[0].source, 'trench');
  const missing = example({ acRoute: false });
  assert.equal(missing.schedule.ac[0].status, 'ac-missing');
  assert.equal(missing.schedule.ac[0].total, null);
  assert.equal(missing.acMissing.length, 1, 'drawn dashed, not counted');
  assert.equal(missing.schedule.purchase.find(({ item }) => item === 'ac').installed, 0);
});

test('E11: trenches are counted once, with the cables in them', () => {
  const { schedule } = example({ trenches: [[[17, 0.5], [17, 12.8]], [[17, 6], [60, 6]]] });
  const [a, b] = schedule.trenches;
  near(a.length, 12.3); near(b.length, 43.0); near(schedule.trenchTotal, 55.3);
  assert.equal(a.dc, 2);
  assert.equal(b.dc, 4);
  assert.equal(b.ac, 1);
  assert.equal(a.ac, 0);
  const trenchLine = schedule.purchase.find(({ item }) => item === 'trench');
  assert.equal(trenchLine.pieces, 2);
  near(trenchLine.order, 55.3);
  // the cable routes lie in the trenches; only the four stubs from the table end to trench A (0.864 m) do not
  near(schedule.groundWithoutTrench, 4 * (17 - W));
});

test('the + and − of a string are drawn 0.10 m apart, strings 0.25 m apart', () => {
  const { dc } = example();
  const lane = (string, kind) => dc[string].drawing.find((route) => route.kind === kind).lane;
  near(lane(0, 'positive') - lane(0, 'negative'), 0.10, 1e-9);
  near(lane(1, 'positive') - lane(0, 'positive'), 0.25, 1e-9);
});

test('a hand-drawn cable over another table is flagged', () => {
  const solution = solveManualElectrical({
    layout: plant(),
    project: parseManualElectrical({
      v: 1, strings: [uString(0, 'T1')], inverters: [{ id: 0, point: geo([5, 15]) }],
      routes: [{ kind: 'positive', string: 0, inverter: 0, waypoints: [] }],
    }),
  });
  assert.ok(solution.dc[0].issues.includes('crosses-table'));
});
