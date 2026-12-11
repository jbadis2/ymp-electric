import test from 'node:test';
import assert from 'node:assert/strict';
import { mercToLonLat } from '../assets/js/tools/layout/geo.js';
import { sharedManualSegments } from '../assets/js/tools/layout/manual-route-overview.js';

test('the manual overview draws a shared stretch once despite reversed travel and extra waypoints', () => {
  for (const slope of [0.5, 1, -1]) {
    const [a, b, c, d, e] = [0, 3, 5, 7, 10].map((x) => mercToLonLat(2500000 + x, 4800000 + slope * x));
    assert.deepEqual(sharedManualSegments([
      { string: 0, points: [a, c, e] },
      { string: 1, points: [d, b] },
      { string: 0, points: [e, b] },
    ]), [
      { points: [a, b], count: 1 },
      { points: [b, d], count: 2 },
      { points: [d, e], count: 1 },
    ]);
  }
});

test('the manual overview keeps intersecting and nearby parallel routes distinct', () => {
  const point = (x, y) => mercToLonLat(2500000 + x, 4800000 + y);
  const lines = [[point(-2, 0), point(2, 0)], [point(0, -2), point(0, 2)], [point(-2, 0.01), point(2, 0.01)]];
  assert.deepEqual(sharedManualSegments(lines.map((points, inverter) => ({ points, inverter }))),
    lines.map((points) => ({ points, count: 1 })));
});
