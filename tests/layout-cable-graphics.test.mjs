import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acCableShape, trenchCableLanes } from '../assets/js/tools/layout/cable-graphics.js';

test('two AC cables remain distinct through a shared bend and at the cabinet', () => {
  const shared = [[10, 10], [50, 10], [50, 40]];
  const routes = [{ inverter: 0, points: [[0, 0], ...shared] }, { inverter: 1, points: [[0, 20], ...shared] }];
  const [a, b] = trenchCableLanes(routes);
  assert.deepEqual(a.lanes.map(({ offset }) => offset), [0, -0.5, -0.5]);
  assert.deepEqual(b.lanes.map(({ offset }) => offset), [0, 0.5, 0.5]);
  const first = acCableShape(a.points, a.lanes, 4, 15), second = acCableShape(b.points, b.lanes, 4, 15);
  assert.deepEqual(first[0], [0, 0]);
  assert.deepEqual(second[0], [0, 20]);
  assert.deepEqual(first.at(-1), [52, 40]);
  assert.deepEqual(second.at(-1), [48, 40]);
  assert.deepEqual(routes[0].points.at(-1), [50, 40]);
});
