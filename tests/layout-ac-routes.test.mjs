import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildACRoutes } from '../assets/js/tools/layout/ac-routes.js';

const inverter = (point, id = 0) => ({ inverter: id, point });
const totalLength = (points) => points.slice(1).reduce((sum, point, index) =>
  sum + Math.hypot(point[0] - points[index][0], point[1] - points[index][1]), 0);

test('AC measures the two end attachments and the bent trench rather than a diagonal', () => {
  const [route] = buildACRoutes({
    trenches: [[[0, 0], [6, 0], [6, 8]]],
    inverters: [inverter([1, 0.2], 7)],
    acPoint: [6.1, 7],
  });
  assert.equal(route.inverter, 7);
  assert.equal(route.issue, null);
  assert.deepEqual(route.points, [[1, 0.2], [1, 0], [6, 0], [6, 7], [6.1, 7]]);
  assert.ok(Math.abs(route.metres - 12.3) < 1e-8);
  assert.ok(Math.abs(route.metres - totalLength(route.points)) < 1e-8);
});

test('AC uses shortest installed length even when a longer alternative has fewer vertices', () => {
  const [route] = buildACRoutes({
    trenches: [
      [[0, 0], [0, 20], [10, 20], [10, 0]],
      [[0, 0], [2, 0], [5, 0], [8, 0], [10, 0]],
    ],
    inverters: [inverter([0, 0])],
    acPoint: [10, 0],
  });
  assert.equal(route.issue, null);
  assert.equal(route.metres, 10);
  assert.ok(route.points.every(([, y]) => y === 0));
});

test('AC connects a drawn T-junction within the snap tolerance', () => {
  const [route] = buildACRoutes({
    trenches: [[[0, 0], [10, 0]], [[5, 0.1], [5, 6]]],
    inverters: [inverter([5, 4])],
    acPoint: [10, 0],
  });
  assert.equal(route.issue, null);
  assert.deepEqual(route.points, [[5, 4], [5, 0.1], [5, 0], [10, 0]]);
  assert.equal(route.metres, 9);
});

test('an AC crossing needs a drawn vertex, even if a terminal lies at the intersection', () => {
  const horizontal = [[0, 0], [10, 0]], vertical = [[5, -5], [5, 5]];
  const params = { acPoint: [10, 0], inverters: [inverter([5, -5]), inverter([5, 0], 1)] };
  const [disconnected, attached] = buildACRoutes({ ...params, trenches: [horizontal, vertical] });
  assert.equal(disconnected.issue, 'disconnected');
  assert.equal(disconnected.metres, null);
  assert.deepEqual(disconnected.points, []);
  assert.equal(attached.metres, 5);
  const [connected] = buildACRoutes({
    ...params, trenches: [horizontal, [vertical[0], [5, 0], vertical[1]]],
  });
  assert.equal(connected.issue, null);
  assert.deepEqual(connected.points, [[5, -5], [5, 0], [10, 0]]);
  assert.equal(connected.metres, 10);
});

test('AC picks a connected attachment over a slightly closer disconnected trench', () => {
  const trenches = [[[0, 0.3], [6, 0.3]], [[0, 0], [10, 0]]];
  const [route] = buildACRoutes({ trenches, inverters: [inverter([3, 0.18])], acPoint: [10, 0] });
  assert.deepEqual(route.points, [[3, 0.18], [3, 0], [10, 0]]);
  assert.equal(route.metres, 7.18);
});

test('AC reports absent collectors, absent trenches, unplaced inverters and terminals off the network', () => {
  const params = { trenches: [[[0, 0], [10, 0]]], inverters: [inverter([2, 0.3]), inverter(null, 1)] };
  assert.deepEqual(buildACRoutes(params).map(({ issue }) => issue), ['no-outlet', 'unplaced']);
  assert.equal(buildACRoutes({ ...params, acPoint: [10, 0], trenches: [[[0, 0], [0, 0]]] })[0].issue, 'no-trench');
  assert.equal(buildACRoutes({ ...params, acPoint: [10, 0] })[0].issue, 'off-network');
  assert.equal(buildACRoutes({ ...params, acPoint: [10, 0.26], inverters: [inverter([0, 0])] })[0].issue, 'off-network');
  assert.equal(buildACRoutes({ ...params, acPoint: [10, 0], tolerance: 0.35 })[0].issue, null);
});

test('independent AC approaches connect two off-trench inverters to the user-drawn route', () => {
  const inverters = [inverter([3, 5], 0), inverter([7, -2], 1)];
  const acPoint = [10, 2];
  const [a, b] = buildACRoutes({ trenches: [[[0, 0], [10, 0]]], inverters, acPoint, approaches: true });
  assert.deepEqual(a.points, [[3, 5], [3, 0], [7, 0], [10, 0], [10, 2]]);
  assert.deepEqual(b.points, [[7, -2], [7, 0], [10, 0], [10, 2]]);
  assert.equal(a.metres, 14);
  assert.equal(b.metres, 7);
});

test('a selected entrance trench is used for the entire approach or reported disconnected', () => {
  const trenches = [[[0, 0], [12, 0]], [[6, 0], [6, 10]], [[0, 2], [3, 2]]];
  const p = { trenches, inverters: [inverter([2, 3])], acPoint: [12, 0], approaches: true };
  assert.deepEqual(buildACRoutes(p)[0].points[1], [2, 0]);
  assert.deepEqual(buildACRoutes({ ...p, acTrenches: { 0: 1 } })[0].points[1], [6, 3]);
  assert.equal(buildACRoutes({ ...p, acTrenches: { 0: 2 } })[0].issue, 'disconnected');
});
