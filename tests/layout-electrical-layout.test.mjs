import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseElectrical } from '../assets/js/tools/layout/electrical.js';
import { electricalCsv, electricalLayers, resolveStringEnd, solveElectrical } from '../assets/js/tools/layout/electrical-layout.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';

const origin = [22.5, 39.6];
const frame = localFrame(...origin);
const ll = (x, y = 0) => frame.toLonLat(x, y);
const getModule = (key, x, y = 1) => ({
  key, corners: [[x - 0.4, y - 0.5], [x + 0.4, y - 0.5], [x + 0.4, y + 0.5], [x - 0.4, y + 0.5]],
});
const first = ['a', 'b', 'c'].map((key, index) => getModule(key, index + 3));
const second = [getModule('d', 14)];
const layout = {
  frame,
  allocation: { assignments: new Map([
    ...first.map(({ key }) => [key, { inverter: 0, string: 0 }]),
    ['d', { inverter: 1, string: 0 }],
  ]) },
  result: { tables: [{ id: 'one', modules: first }, { id: 'two', modules: second }] },
};
const plan = { inverters: [{ strings: [3] }, { strings: [1] }] };
const project = parseElectrical({
  axis: [ll(0), ll(20)], spacing: 2, placements: { 0: ll(5), 1: ll(15) },
  trenches: [[ll(0), ll(20)]], acPoint: ll(20),
});
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} vs ${b}`);

test('moving an inverter updates both cable lengths and preserves the imported group membership', () => {
  const before = solveElectrical({ project, plan, layout });
  const after = solveElectrical({ project: { ...project, placements: { ...project.placements, 0: ll(9) } }, plan, layout });
  assert.deepEqual(before.dc.map(({ order }) => [...order].sort()), [['a', 'b', 'c'], ['d']]);
  assert.deepEqual(after.dc.map(({ order }) => [...order].sort()), [['a', 'b', 'c'], ['d']]);
  // Links 2 m under the modules (row centreline, 1 m above the axis), spanned by the module
  // leads: not bought. At the string end one conductor leaves the table straight to the axis
  // (1 m); the other returns under the table on its own line 0.08 m nearer the edge
  // (0.08 + 2 m) and goes down 0.92 m. Both then follow the axis to the inverter.
  near(before.dc[0].lengths.extension, 0);
  near(before.dc[0].lengths.links, 2);
  near(before.dc[0].lengths.return, 0.08 + 2);
  near(before.dc[0].metres, 1 + (0.08 + 2) + 0.92);
  near(after.dc[0].metres, before.dc[0].metres + 2 * 4);
  near(before.ac[0].metres, 15);
  near(after.ac[0].metres, 11);
  near(before.ac[1].metres, after.ac[1].metres);
  const [firstLon, firstLat] = after.dc[0].paths[0].points[0];
  const firstInLayout = frame.toLocal(firstLon, firstLat);
  assert.ok(Math.min(Math.abs(firstInLayout[0] - 3), Math.abs(firstInLayout[0] - 5)) < 1e-5);
  near(firstInLayout[1], 1);
});

test('automatic inverter stations minimize the full DC paths for their imported strings', () => {
  const automatic = solveElectrical({ project: { ...project, placements: {} }, plan, layout });
  const positions = automatic.inverters.map(({ point }) => frame.toLocal(...point)[0]);
  assert.ok(Math.min(Math.abs(positions[0] - 3), Math.abs(positions[0] - 5)) < 1e-4);
  near(positions[1], 14);
  near(automatic.dc[0].metres + automatic.dc[1].metres, 4 + 2);
  assert.deepEqual(automatic.dc.map(({ order }) => [...order].sort()), [['a', 'b', 'c'], ['d']]);
});

test('removed modules leave their original string incomplete and do not steal an adjacent string', () => {
  const solution = solveElectrical({ project, plan, layout, removed: new Set(['b']) });
  assert.equal(solution.dc[0].placed, 2);
  assert.deepEqual(solution.dc[0].issues, ['incomplete']);
  assert.deepEqual(solution.dc[0].paths, []);
  assert.deepEqual(solution.dc[1].order, ['d']);
  assert.deepEqual(solution.dc[1].issues, []);
});

test('stale layout suppresses DC while AC can run on standalone saved points', () => {
  const stale = solveElectrical({ project, plan, layout, stale: true });
  const projectOnly = solveElectrical({ project, plan });
  assert.deepEqual(stale.dc, []);
  assert.deepEqual(projectOnly.dc, []);
  near(stale.ac[0].metres, projectOnly.ac[0].metres);
  const noGeometry = solveElectrical({ project: parseElectrical(), plan });
  assert.deepEqual(noGeometry.inverters.map(({ reason }) => reason), ['axis', 'axis']);
  assert.deepEqual(noGeometry.ac.map(({ issue }) => issue), ['unplaced', 'unplaced']);
});

test('export layers follow visibility while CSV retains the full length inventory and issue codes', () => {
  const solution = solveElectrical({ project, plan, layout, removed: new Set(['b']) });
  const all = electricalLayers(solution);
  assert.equal(all.inverters.length, 2);
  assert.equal(all.outlet, project.acPoint);
  assert.equal(all.ac.length, 2);
  assert.deepEqual(all.dc.map(({ kind }) => kind), ['positive', 'negative']);
  assert.deepEqual(all.bundles.map(({ count }) => count), all.bundles.map(() => 1));
  assert.ok(all.bundles.length > 0);
  assert.equal(Object.hasOwn(all, 'trenches'), false);
  assert.deepEqual(electricalLayers(solution, { inverters: false, ac: false, dc: false }), {
    inverters: [], outlet: null, ac: [], dc: [], terminals: [], bundles: [],
  });
  const lines = electricalCsv(solution).trim().split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /"links_m","extension_m","return_m","positive_m","negative_m","total_m","status"$/);
  assert.equal(lines[1], '"DC","1","1","chain","3","2","","","","","","","incomplete"');
  assert.match(lines[2], /^"DC","2","1","chain","1","1","0.00","0.00","0.00","2.00","2.00","4.00","ok"$/);
  assert.equal(lines[3], '"AC","1","","","","","","","","","","15.00","ok"');
});

test('one visible DC approach still counts both conductors, independently from AC', () => {
  const solution = solveElectrical({ project, plan, layout });
  const { dc, ac } = electricalLayers(solution);
  const first = dc.filter(({ inverter }) => inverter === 0);
  assert.deepEqual(first.map(({ kind }) => kind), ['links', 'positive', 'negative']);
  const route = solution.dc[0];
  const other = route.exit === 'positive' ? 'negative' : 'positive';
  // Each conductor starts at its own terminal (the other one with its return under the
  // table) and both terminate together at the inverter centre.
  const own = first.find(({ kind }) => kind === route.exit), joined = first.find(({ kind }) => kind === other);
  assert.deepEqual(own.centre[0], route.paths.find(({ kind }) => kind === route.exit).points[0]);
  assert.deepEqual(joined.points[0], route.terminals[other].map((v) => joined.points[0][route.terminals[other].indexOf(v)]));
  assert.ok(joined.under >= 2);
  assert.deepEqual(own.points.at(-1), joined.points.at(-1));
  near(Math.hypot(...[0, 1].map((k) => own.points.at(-1)[k] - solution.inverters[0].point[k])), 0, 1e-9);
  const singlePanel = solution.dc[1];
  assert.equal(singlePanel.lengths.links, 0);
  near(singlePanel.metres, 2 * (1 + 1));
  assert.ok(ac.some(({ inverter }) => inverter === 1));
  near(solution.ac[1].metres, 5);
});

test('string ends: saved choices in WGS84, terminals for the drawing and export, resets of unknown strings', () => {
  const ends = { '0:0': { side: 'E' }, '4:0': { side: 'W' } };
  const solution = solveElectrical({ project: parseElectrical({ ...project, dcEnds: ends }), plan, layout });
  const [first] = solution.dc;
  assert.equal(first.endSource, 'user');
  assert.deepEqual(solution.endResets, ['4:0']);
  const local = (point) => frame.toLocal(...point);
  near(local(first.terminals.positive)[0], 5);
  near(local(first.terminals.negative)[0], 3);
  assert.equal(first.ends.length, 2);
  // The preview helper snaps like the routing does.
  near(local(resolveStringEnd(first, { side: 'W' }))[0], 3);
  near(local(resolveStringEnd(first, { at: ll(4.8, 3) }))[0], 5);
  assert.equal(resolveStringEnd(first, { at: ll(400, 3) }), null);
  const { terminals } = electricalLayers(solution);
  assert.deepEqual(terminals.filter(({ inverter }) => inverter === 0).map(({ polarity, point }) => [polarity, point]),
    [['positive', first.terminals.positive], ['negative', first.terminals.negative]]);
  assert.deepEqual(electricalLayers(solution, { dc: false }).terminals, []);
});
