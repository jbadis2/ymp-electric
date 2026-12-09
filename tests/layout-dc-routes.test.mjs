import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDCRoutes } from '../assets/js/tools/layout/dc-routes.js';

const row = (n, toPoint = (x, y) => [x, y], options = {}) => Array.from({ length: n }, (_, i) => {
  const x = i + 1;
  return {
    inverter: 0, string: 0, key: String(x),
    point: toPoint(x, 0), corners: [
      toPoint(x - 0.4, -0.5), toPoint(x + 0.4, -0.5),
      toPoint(x + 0.4, 0.5), toPoint(x - 0.4, 0.5),
    ],
    ...options,
  };
});

test('one row chains adjacent panels and the two DC leads share the approach', () => {
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] },
    modules: row(6), inverters: [{ inverter: 0, point: [0, 0] }], moduleLead: 1.5,
  });
  assert.deepEqual(route.order, ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(route.paths, [
    { kind: 'links', points: row(6).map(({ point }) => point) },
    { kind: 'positive', points: [[6, 0], [1, 0], [0, 0]] },
    { kind: 'negative', points: [[1, 0], [0, 0]] },
  ]);
  assert.deepEqual(route.lengths, { links: 5, positive: 6, negative: 1 });
  assert.equal(route.metres, 12);
  assert.equal(route.longestLink, 1);
  assert.deepEqual(route.issues, []);
});

test('leapfrog uses alternating modules out and back and reports a short declared lead', () => {
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] },
    modules: row(6), inverters: [{ inverter: 0, point: [0, 0] }],
    modes: { '0:0': 'leapfrog' }, moduleLead: 1.5,
  });
  assert.deepEqual(route.order, ['1', '3', '5', '6', '4', '2']);
  assert.deepEqual(route.lengths, { links: 9, positive: 2, negative: 1 });
  assert.equal(route.longestLink, 2);
  assert.deepEqual(route.issues, ['lead-too-short']);
});

test('two rotated rows use side-to-side links and the return retraces their bridge', () => {
  const rotate = (x, y) => [0.6 * x - 0.8 * y, 0.8 * x + 0.6 * y];
  const front = row(3, rotate);
  const back = row(3, (x, y) => rotate(x, y + 3)).map((md) => ({ ...md, key: `b${md.key}` }));
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] },
    modules: [...back, ...front].reverse(), inverters: [{ inverter: 0, point: [0, 0] }], moduleLead: 2.9,
  });
  assert.deepEqual(route.order, ['1', '2', '3', 'b3', 'b2', 'b1']);
  assert.deepEqual(route.paths.find(({ kind }) => kind === 'positive').points, [
    back[0].point, back[2].point, front[2].point, front[0].point, [0, 0],
  ]);
  assert.ok(Math.abs(route.longestLink - 3) < 1e-8);
  assert.ok(Math.abs(route.metres - 16) < 1e-8);
  assert.deepEqual(route.issues, ['lead-too-short']);
});

test('strings keep their wiring groups, and incomplete strings have no drawn route', () => {
  const [complete, incomplete, unplaced] = buildDCRoutes({
    plan: { inverters: [{ strings: [2, 2] }, { strings: [1] }] },
    modules: [
      ...row(2), ...row(1, (x) => [x, 2], { string: 1 }),
      ...row(1, (x) => [x, 4], { inverter: 1 }),
    ],
    inverters: [{ inverter: 0, point: [0, 0] }],
  });
  assert.deepEqual(complete.issues, []);
  assert.deepEqual(complete.order, ['1', '2']);
  assert.equal(incomplete.expected, 2);
  assert.equal(incomplete.placed, 1);
  assert.deepEqual(incomplete.paths, []);
  assert.deepEqual(incomplete.issues, ['incomplete']);
  assert.deepEqual(unplaced.issues, ['no-inverter']);
  assert.deepEqual(unplaced.order, ['1']);
  assert.deepEqual(unplaced.paths, []);
});
