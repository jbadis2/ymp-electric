import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acCableShape, bundleLanes, offsetCable, trenchCableLanes } from '../assets/js/tools/layout/cable-graphics.js';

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

test('bundled cables keep one lane along a straight corridor, joiners on the side they come from', () => {
  const trunk = [[10, 0], [20, 0], [40, 0]];
  const routes = [
    { points: [[5, 5], [5, 0], ...trunk] },          // joins first, from the left of travel
    { points: [[10, -5], ...trunk] },                // joins from the right
    { points: [[20, 5], [20, 0], [40, 0]] },         // joins last, from the left
  ];
  const [a, b, c] = bundleLanes(routes).map(({ lanes }) => lanes);
  assert.deepEqual(a, [{ offset: 0, count: 1 }, { offset: 0, count: 3 }, { offset: 0, count: 3 }, { offset: 0, count: 3 }]);
  assert.deepEqual(b, [{ offset: 0, count: 1 }, { offset: -1, count: 3 }, { offset: -1, count: 3 }]);
  assert.deepEqual(c, [{ offset: 0, count: 1 }, { offset: 1, count: 3 }]);
  // Drawn side by side on the shared span, the centreline itself unchanged.
  const drawn = [a, b, c].map((lanes, i) => offsetCable(routes[i].points, lanes.map(({ offset }) => offset), 0.5));
  const atEnd = drawn.map((shape) => shape.at(-1)[1]);
  assert.deepEqual(atEnd, [0, -1, 1]);
  assert.deepEqual(routes[0].points.at(-1), [40, 0]);
});

test('cables that run together in opposite directions keep the same sides of the corridor', () => {
  const lanes = bundleLanes([
    { points: [[0, 5], [0, 0], [30, 0], [30, -5]] },
    { points: [[30, 5], [30, 0], [0, 0], [0, -5]], group: 1 },
  ]).map((route) => route.lanes[1]);
  // Seen along +x the first parts to the right (−y) ahead and the second to the left: no crossing.
  assert.deepEqual(lanes.map(({ count }) => count), [2, 2]);
  assert.equal(lanes[0].offset, -0.5);
  assert.equal(lanes[1].offset, -0.5);
});
