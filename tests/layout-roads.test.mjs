import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { nearestRoadEdge, parseRoad, prepareRoad, roadFootprints } from '../assets/js/tools/layout/roads.js';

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
  const corridor = roadFootprints(prepareRoad(road.points, road.width), radius);
  function hasGap(a, b) {
    return [...a, ...b].some((point, i, points) => {
      const next = points[i === a.length - 1 ? 0 : i === points.length - 1 ? a.length : i + 1];
      const nx = point[1] - next[1], ny = next[0] - point[0];
      if (Math.hypot(nx, ny) < 1e-8) return false;
      const pa = a.map(([x, y]) => x * nx + y * ny), pb = b.map(([x, y]) => x * nx + y * ny);
      return Math.max(...pa) <= Math.min(...pb) + 1e-7 || Math.max(...pb) <= Math.min(...pa) + 1e-7;
    });
  }
  for (const { corners } of result.tables) {
    for (const ring of corridor) {
      assert.ok(hasGap(corners, ring), 'table enters the road corridor');
    }
  }
});

test('road file geometry and exact free-end cuts', () => {
  const points = [[23, 38], [23, 38], [23.0001, 38]];
  assert.deepEqual(parseRoad({ points, width: 4 }), { points: [points[0], points[2]], width: 4, offset: 0 });
  assert.equal(parseRoad({ points, width: 4, offset: -1 }), null);
  assert.equal(parseRoad({ points, width: '4', offset: 0 }), null);
  assert.equal(parseRoad({ points: [points[0], points[0]], width: 4, offset: 0 }), null);
  assert.equal(parseRoad({ points: [[181, 38], points[0]], width: 4, offset: 0 }), null);

  const [ring] = roadFootprints(prepareRoad([[0, 0], [10, 0]], 4), 2);
  const xs = ring.map((point) => point[0]), ys = ring.map((point) => point[1]);
  assert.equal(Math.min(...xs), 0);
  assert.equal(Math.max(...xs), 10);
  assert.equal(Math.min(...ys), -2);
  assert.equal(Math.max(...ys), 2);
});

test('snap projects to the closest point on an edge within the cursor tolerance', () => {
  const boundaries = [rect(40, 30)];
  assert.deepEqual(nearestRoadEdge([1, 17], boundaries, 2).point, [0, 17]);
  assert.deepEqual(nearestRoadEdge([41, 12], boundaries, 2).point, [40, 12]);
  assert.deepEqual(nearestRoadEdge([-1, -1], boundaries, 2).point, [0, 0]);
  assert.equal(nearestRoadEdge([3, 17], boundaries, 2), null);
});

test('an oblique road has smooth bends and both its pavement and offset finish flush', () => {
  const points = [[0, 8], [16, 20], [40, 10]];
  const geometry = prepareRoad(points, 6, [rect(40, 30)]);
  assert.deepEqual(geometry.axis[0], points[0]);
  assert.deepEqual(geometry.axis.at(-1), points[2]);
  assert.ok(geometry.axis.length > points.length);
  assert.ok(Math.max(...geometry.axis.map(([, y]) => y)) < points[1][1]);
  for (const radius of [3, 5]) {
    const footprint = roadFootprints(geometry, radius).flat();
    assert.ok(footprint.every(([x]) => x >= -1e-8 && x <= 40 + 1e-8));
    for (const x of [0, 40]) {
      const cap = footprint.filter(([u]) => Math.abs(x - u) < 1e-8);
      assert.ok(cap.length >= 2);
      const ys = cap.map(([, y]) => y);
      assert.ok(Math.max(...ys) - Math.min(...ys) > radius * 2);
    }
  }
});

test('a road along a parcel edge is cut at the clicks and does not spill over the edge', () => {
  const geometry = prepareRoad([[3, 0], [17, 0]], 4, [rect(20, 12)]);
  const footprint = roadFootprints(geometry, 2).flat();
  assert.ok(footprint.some(([, y]) => y === 2));
  assert.ok(footprint.every(([x, y]) => x >= 3 && x <= 17 && y >= 0));
});

test('a road snapped to a parcel corner respects both adjoining edges', () => {
  const site = rect(20, 12);
  for (const boundary of [site, [...site].reverse()]) {
    const geometry = prepareRoad([[0, 0], [20, 12]], 4, [boundary]);
    const footprint = roadFootprints(geometry, 2).flat();
    assert.ok(footprint.every(([x, y]) => x >= -1e-8 && x <= 20 + 1e-8 && y >= -1e-8 && y <= 12 + 1e-8));
  }
});
