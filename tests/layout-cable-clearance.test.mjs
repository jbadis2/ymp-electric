import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aroundTables, conductorShape, foreignMetres, laneRoom, tableIndex } from '../assets/js/tools/layout/cable-clearance.js';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';

const box = (id, x, y, w, h) => ({ id, corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
// rows of three tables, 0.5 m between them; the aisle is 3 m
const tables = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => box(`${row}${col}`, col * 10.5, row * 7, 10, 4)));
const index = tableIndex(tables);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test('a DC cable runs only under the tables of its own string', () => {
  const own = new Set(['00']);
  near(foreignMetres([[2, 1], [32, 1], [32, 12]], index, own), 20);                // on along the row: under the two next tables
  near(foreignMetres([[2, 1], [32, 1], [32, 12]], index, new Set(['00', '01', '02'])), 0);   // all three are its own
  near(foreignMetres([[2, 1], [32, 1], [32, 12]], index, new Set(), { along: true }), 0);    // AC on the structures of the row
  near(foreignMetres([[2, 1], [2, 5.5], [32, 5.5]], index, own), 0);                // off its own table into the aisle
  near(foreignMetres([[2, 1], [2, 13]], index, own), 4);                            // straight on under the row behind
  near(foreignMetres([[2, 1], [10.2, 1], [10.2, 5], [10.2, 20]], index, own), 0);  // through the gap between tables
  near(foreignMetres([[2, 1], [2, 5], [12, 5], [12, 2], [15, 2], [15, -1]], index, own), 7);  // back under a neighbour from the aisle
});

test('the table that carries the inverter counts as its own', () => {
  const own = new Set(['00']);
  near(foreignMetres([[2, 1], [2, 5.5], [15, 5.5], [15, 8]], index, own), 0);
  near(foreignMetres([[2, 1], [2, 5.5], [15, 5.5], [15, 8]], tableIndex(tables.filter(({ id }) => id !== '11')), own), 0);
});

test('modules side by side in a continuous row are one table', () => {
  const modules = Array.from({ length: 20 }, (_, i) => box(`m${i}`, i * 1.02, 0, 1, 4)).concat(box('next', 21.4, 0, 1, 4), box('back', 5, 7, 1, 4));
  const line = [[0.5, 1], [21, 1], [21, 5.5], [5.5, 5.5], [5.5, 8]], own = new Set(['m0', 'm1']);
  near(foreignMetres(line, tableIndex(modules, { continuous: true }), own), 0);                   // its own row, and the table of the inverter
  assert.ok(foreignMetres(line, tableIndex(modules), own) > 17);
  near(foreignMetres([[0.5, 1], [23, 1]], tableIndex(modules, { continuous: true }), own), 1);  // the row after a gap is another one
});

test('lanes are drawn in the free width: off the table edge, in order, never folded', () => {
  const route = [[-1, 4.15], [31, 4.15]], room = laneRoom(route, index);
  near(room[0][0], 2.85); near(room[0][1], 0.15);
  const spread = 0.675, ys = [];
  for (let lane = -spread; lane <= spread + 1e-9; lane += 0.1) {
    const shape = conductorShape(route, { lane: lane || 1e-9, spread, room });
    for (const [, y] of shape) assert.ok(y > 4 && y < 7, `y ${y}`);
    ys.push(shape.at(-1)[1]);
  }
  assert.ok(ys.every((y, i) => !i || y > ys[i - 1]));
  // a gap narrower than the bundle closes it up
  const tight = [[10.25, -1], [10.25, 5]], tightRoom = laneRoom(tight, index);
  for (const lane of [-spread, spread]) for (const [x] of conductorShape(tight, { lane, spread, room: tightRoom })) assert.ok(x > 10 && x < 10.5, `x ${x}`);
});

test('legs that are parallel but for rounding never send a corner far away', () => {
  const route = [[0, 0], [0, 10], [2e-8, 20], [5, 20]];
  for (const wide of [1, 1.5, 7.5]) {
    const shape = conductorShape(route, { lane: 0.3, spread: 0.7, room: [[6, 0.5], [6, 1], [6, 6]] }, 1, { wide });
    assert.ok(shape.every(([x, y]) => x > -12 && x < 12 && y > -12 && y < 32), JSON.stringify(shape));
  }
});

test('drawn wide, a lane keeps the short legs of its route', () => {
  const route = [[0, 0], [30, 0], [30, 1], [32, 1]];
  const shape = conductorShape(route, { lane: -0.6, spread: 0.6, room: [[6, 6], [6, 6], [6, 6]] }, 1, { wide: 7.5 });
  assert.ok(shape.length >= 4);
});

test('AC goes to its trench round the tables', () => {
  const route = { inverter: 0, points: [[15, 5.5], [15, 19.5], [40, 19.5]], metres: 39, issue: null };
  assert.ok(foreignMetres(route.points, index) > 7);
  const [fixed] = aroundTables([route], { tables, index, sites: [], trenches: [[[-5, 19.5], [40, 19.5]]] });
  near(foreignMetres(fixed.points, index), 0);
  assert.deepEqual([fixed.points[0], fixed.points.at(-1)], [[15, 5.5], [40, 19.5]]);
  near(fixed.metres, fixed.points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - fixed.points[i][0], y - fixed.points[i][1]), 0));
});

test('no cable changes row through a 5 cm gap', () => {
  const rows = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => box(`${row}${col}`, col * 10.05, row * 7, 10, 4)));
  const runs = routeStringCables({
    tables: rows, inverters: new Map([[0, [15, 19.5]]]),
    strings: [{ key: 's', inverter: 0, positive: { tableId: '01', point: [11, 1] }, negative: { tableId: '01', point: [19, 1] } }],
  });
  for (const side of ['positive', 'negative']) {
    const points = runs.get('s')[side];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      if (Math.max(a[1], b[1]) > 7.5 && Math.abs(b[1] - a[1]) > 4) assert.ok(a[0] < 0 || a[0] > 30.1, `${side} crosses at x ${a[0]}`);
    }
  }
});

test('+ and − of a U string each go back along their own line of modules and meet at the end of the table', () => {
  const run = routeStringCables({
    tables: [tables[0]], inverters: new Map([[0, [20, 6]]]),
    strings: [{ key: 's', inverter: 0, positive: { tableId: '00', point: [1, 1] }, negative: { tableId: '00', point: [1, 3] } }],
  }).get('s');
  // beside the wires of the string itself: no loop is left open under the table
  for (const [kind, y] of [['positive', 1], ['negative', 3]]) assert.ok(run[kind][0][0] > 10 && Math.abs(run[kind][0][1] - y) < 1e-6);
  assert.deepEqual(run.positive.at(-1), run.negative.at(-1));
  assert.ok(run.positive[0][0] <= 12 + 1e-6, 'they meet within 2 m of the end');
});

test('a continuous row stays one structure at every azimuth', () => {
  for (const azimuth of [0, 1, 22, 37, 89]) {
    const modules = fill([[0, 0], [80, 0], [80, 60], [0, 60]], [], { ...DEFAULTS, autoPitch: false, tableMode: 'row', align: 'grid', azimuth }, [], []).tables.map((table, i) => ({ ...table, id: `T${i}` }));
   
    const { structure } = tableIndex(modules, { continuous: true }), [a, b] = modules[0].corners, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const across = ([x, y]) => (y * (b[0] - a[0]) - x * (b[1] - a[1])) / l;
    const rows = new Set(modules.map(({ corners }) => Math.round(across(corners[0]))));
    assert.equal(new Set(modules.map(({ id }) => structure(id))).size, rows.size, `azimuth ${azimuth}`);
  }
});
