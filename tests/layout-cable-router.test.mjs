import test from 'node:test';
import assert from 'node:assert/strict';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';

// A table w × h metres at (x0, y0); rows along x.
const table = (id, x0, y0, w = 10, h = 4) => ({ id, corners: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]] });
const length = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const overTable = (tables, [x, y]) => tables.some(({ corners: c }) => x > c[0][0] + 0.05 && x < c[1][0] - 0.05 && y > c[0][1] + 0.05 && y < c[2][1] - 0.05);
const orthogonal = (points) => points.slice(1).every((p, i) => Math.abs(p[0] - points[i][0]) < 1e-6 || Math.abs(p[1] - points[i][1]) < 1e-6);

// three rows of two tables, 6 m pitch (2 m aisles), a 1 m gap between the two tables of a row
const field = () => [0, 6, 12].flatMap((y, r) => [table(`a${r}`, 0, y), table(`b${r}`, 11, y)]);

test('the shortest way: through the gap between tables, not around the field', () => {
  const tables = field();
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'b0', point: [11.5, 3.5] }, negative: { tableId: 'b0', point: [12.5, 3.5] } }];
  const inverter = [10.5, 20];                     // above the field, in line with the gap
  const runs = routeStringCables({ tables, strings, inverters: new Map([[0, inverter]]) }).get('s');
  const plus = [[11.5, 3.5], ...runs.positive, inverter];
  assert.ok(orthogonal(plus), 'square corners only');
  assert.ok(length(plus) < 20, `goes through the gap (${length(plus).toFixed(1)} m)`);
  for (let k = 1; k < plus.length; k++) {
    const a = plus[k - 1], b = plus[k];
    for (let t = 0.1; t < 1; t += 0.1) {
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (k > 1) assert.ok(!overTable(tables, p), `segment ${k} runs over a table at ${p}`);
    }
  }
});

test('+ and − share the route once both reach the aisle', () => {
  const tables = field();
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'a1', point: [0.5, 9.5] }, negative: { tableId: 'a1', point: [1.5, 9.5] } }];
  const runs = routeStringCables({ tables, strings, inverters: new Map([[0, [-3, 20]]]) }).get('s');
  assert.deepEqual(runs.positive.at(-1), runs.negative.at(-1));
  assert.ok(runs.negative.length <= runs.positive.length, 'the − runs on the line of the +');
  assert.equal(runs.positive[0][1], runs.negative[0][1], 'both stubs to the same aisle');
});

test('the cable stays inside the site when it can', () => {
  const tables = field();
  // the site leaves no room to the left of the field
  const site = [[-0.2, -3], [30, -3], [30, 25], [-0.2, 25]];
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'a0', point: [0.5, 0.5] }, negative: { tableId: 'a0', point: [1.5, 0.5] } }];
  const inverter = [25, 20];
  const runs = routeStringCables({ tables, sites: [site], strings, inverters: new Map([[0, inverter]]) }).get('s');
  assert.ok(runs.positive.every(([x]) => x > -0.2), 'never left of the site edge');
});

test('every route is about as short as the straight-corner distance', () => {
  const tables = field();
  const strings = ['a0', 'a1', 'a2'].map((id, r) => ({
    key: id, inverter: 0, positive: { tableId: id, point: [8.5, r * 6 + 3.5] }, negative: { tableId: id, point: [9.5, r * 6 + 3.5] },
  }));
  const result = routeStringCables({ tables, strings, inverters: new Map([[0, [10.5, 22]]]) });
  strings.forEach(({ key, positive: { point } }) => {
    const line = [point, ...result.get(key).positive, [10.5, 22]];
    const manhattan = Math.abs(10.5 - point[0]) + Math.abs(22 - point[1]);
    assert.ok(length(line) <= manhattan + 1.5, `${key}: ${length(line).toFixed(1)} m against ${manhattan} m`);
  });
});
