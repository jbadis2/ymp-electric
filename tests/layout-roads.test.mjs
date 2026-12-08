import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { parseRoad, roadFootprints } from '../assets/js/tools/layout/roads.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const params = {
  ...DEFAULTS, modLen: 2, modWid: 1, cols: 1, stack: 1, pitch: 2,
  tilt: 0, gapMod: 0, gapTable: 0, setback: 1, keepout: 9, align: 'free',
};

test('a road uses its width and the specified clearance on each side', () => {
  const site = rect(30, 20);
  const road = { points: [[15, -10], [15, 30]], width: 4, offset: 0 };
  assert.equal(fill(site, [], params, [road]).tables.length, 216);
  const widened = fill(site, [], params, [{ ...road, offset: 2 }]);
  assert.equal(widened.tables.length, 180);
  for (const { corners } of widened.tables) {
    const xs = corners.map((corner) => corner[0]);
    assert.ok(Math.max(...xs) <= 11 + 1e-6 || Math.min(...xs) >= 19 - 1e-6);
  }
});

test('tables respect the exclusion around a bent road with rotated rows', () => {
  const road = { points: [[6, 11], [22, 23], [17, 35]], width: 3, offset: 1.5 };
  const radius = road.width / 2 + road.offset;
  const result = fill(rect(40, 45), [], { ...params, azimuth: 31, align: 'grid' }, [road]);
  assert.ok(result.tables.length > 100);
  const samples = [];
  for (let i = 1; i < road.points.length; i++) {
    const [a, b] = [road.points[i - 1], road.points[i]];
    for (let j = 0; j <= 200; j++) {
      samples.push(result.frame.toUV([a[0] + (b[0] - a[0]) * j / 200, a[1] + (b[1] - a[1]) * j / 200]));
    }
  }
  for (const { corners } of result.tables) {
    const [u0, v0] = result.frame.toUV(corners[0]), [u1, v1] = result.frame.toUV(corners[2]);
    for (const [u, v] of samples) {
      const distance = Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1));
      assert.ok(distance >= radius - 1e-6, 'table enters the road corridor');
    }
  }
});

test('road file geometry and rounded export footprints', () => {
  const points = [[23, 38], [23, 38], [23.0001, 38]];
  assert.deepEqual(parseRoad({ points, width: 4 }), { points: [points[0], points[2]], width: 4, offset: 0 });
  assert.equal(parseRoad({ points, width: 4, offset: -1 }), null);
  assert.equal(parseRoad({ points, width: '4', offset: 0 }), null);
  assert.equal(parseRoad({ points: [points[0], points[0]], width: 4, offset: 0 }), null);
  assert.equal(parseRoad({ points: [[181, 38], points[0]], width: 4, offset: 0 }), null);

  const [ring] = roadFootprints([[0, 0], [10, 0]], 2);
  const xs = ring.map((point) => point[0]), ys = ring.map((point) => point[1]);
  assert.equal(Math.min(...xs), -2);
  assert.equal(Math.max(...xs), 12);
  assert.equal(Math.min(...ys), -2);
  assert.equal(Math.max(...ys), 2);
});
