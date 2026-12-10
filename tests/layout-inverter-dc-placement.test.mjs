import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeDCPositions } from '../assets/js/tools/layout/inverter-dc-placement.js';

const axis = [[0, 0], [20, 0]];
const inv = (inverter, x, locked = false) => ({ inverter, point: [x, 0], locked });
const terminal = (inverter, point) => ({ inverter, choices: [{ point, cost: 0 }] });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} vs ${b}`);

test('an unlocked inverter projects to its cable entry on the given line or the closest end', () => {
  near(optimizeDCPositions(axis, [inv(0, 10)], [terminal(0, [3.123, 5])], 2)[0].point[0], 3.123);
  near(optimizeDCPositions(axis, [inv(0, 10)], [terminal(0, [28, 5])], 2)[0].point[0], 20);
});

test('joint DC minimum balances conflicting preferred stations at minimum spacing', () => {
  const points = optimizeDCPositions(axis, [inv(0, 2), inv(1, 18)],
    [terminal(0, [10, 1]), terminal(1, [10, 1])], 4).map(({ point }) => point[0]).sort((a, b) => a - b);
  near(points[0], 8);
  near(points[1], 12);
});

test('a locked inverter keeps its position and spacing in the optimization', () => {
  const points = optimizeDCPositions(axis, [inv(0, 5, true), inv(1, 12)],
    [terminal(0, [15, 4]), terminal(1, [6, 4])], 3).map(({ point }) => point[0]);
  near(points[0], 5);
  near(points[1], 8);
});

test('a corridor choice is measured along the axis from where its route reaches it', () => {
  near(optimizeDCPositions(axis, [inv(0, 2)],
    [{ inverter: 0, choices: [{ point: [3, 9], cost: 0, axis: { station: 12, gap: 4 } }] }], 2)[0].point[0], 12);
  // Of two exits, the station takes the cheaper reach: 2 + 2 × 1 beats 2 × 10.
  near(optimizeDCPositions(axis, [inv(0, 2)], [{ inverter: 0, choices: [
    { point: [4, 0], cost: 0, axis: { station: 4, gap: 10 } },
    { point: [15, 0], cost: 2, axis: { station: 15, gap: 1 } },
  ] }], 2)[0].point[0], 15);
});

test('on a line too short for the spacing all inverters are still placed, at the spacing the placement uses', () => {
  const short = [[0, 0], [3, 0]];
  // Three inverters want the same spot; 3 m only holds them 1.5 m apart (the placement's spread).
  const points = optimizeDCPositions(short, [inv(0, 1), inv(1, 1), inv(2, 1)],
    [terminal(0, [1, 2]), terminal(1, [1, 2]), terminal(2, [1, 2])], 4).map(({ point }) => point[0]).sort((a, b) => a - b);
  near(points[0], 0);
  near(points[1], 1.5);
  near(points[2], 3);
  // A locked inverter keeps its place; the other gets what remains of the line.
  const [locked, free] = optimizeDCPositions(short, [inv(0, 3, true), inv(1, 0)], [terminal(0, [3, 1]), terminal(1, [3, 1])], 4)
    .map(({ point }) => point[0]);
  near(locked, 3);
  assert.ok(free < 3 - 1e-6 && free >= 0, `free at ${free}`);
});
