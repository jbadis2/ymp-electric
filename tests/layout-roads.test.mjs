import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { nearestRoadEdge, parseRoad, prepareRoad, roadCentreline, roadFootprints } from '../assets/js/tools/layout/roads.js';
import { roadNetwork } from '../assets/js/tools/layout/road-junctions.js';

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

const inRing = ([x, y], ring) => ring.reduce((inside, [x1, y1], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return (y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !inside : inside;
}, false);
const inAny = (p, rings) => rings.some((ring) => inRing(p, ring));
/** A road of 60 m to (0, 0) and a last leg that turns by some degrees there; a site edge through its end. */
function turned(leg, degrees, ends) {
  const at = (t, d) => [d * Math.cos((t * Math.PI) / 180), d * Math.sin((t * Math.PI) / 180)];
  const end = at(degrees, leg), along = at(degrees + 115, 90), inwards = at(degrees + 205, 120);
  const site = [[end[0] - along[0], end[1] - along[1]], [end[0] + along[0], end[1] + along[1]]];
  site.push(...[...site].reverse().map((p) => [p[0] + inwards[0], p[1] + inwards[1]]));
  return { points: [[-60, 0], [0, 0], end], boundaries: ends === 'edge' ? [site] : [] };
}

test('a short last leg that turns back never takes the road away, nor its clearance', () => {
  for (const ends of ['free', 'edge']) for (const leg of [0.3, 1.6, 2.6, 3.4, 5, 8, 14]) for (let degrees = 0; degrees <= 180; degrees += 20) {
    for (const width of [3, 5, 8]) for (const offset of [0, 1, 3]) for (const first of [false, true]) {
      const { points, boundaries } = turned(leg, degrees, ends), side = width / 2 + offset;
      const { body, clear } = roadNetwork([{ points: first ? [...points].reverse() : points, width, offset }], boundaries).roads[0];
      const name = `${ends} end, leg ${leg} m, turn ${degrees}, width ${width}, clearance ${offset}, ${first ? 'first' : 'last'}`;
      for (let x = -59; x < -offset - 1.1 * width; x += 2) for (const k of [-1, 0, 1]) {
        assert.ok(inAny([x, k * (width / 2 - 0.02)], body), `no asphalt at ${x}: ${name}`);
        assert.ok(inAny([x, k * (side - 0.02)], clear), `no clearance at ${x}: ${name}`);
      }
      for (const ring of body) for (const p of ring) {
        const middle = ring.reduce(([x, y], q) => [x + q[0] / ring.length, y + q[1] / ring.length], [0, 0]);
        assert.ok(inAny([0, 1].map((k) => p[k] + (middle[k] - p[k]) * 0.01), clear), `asphalt outside the area kept free: ${name}`);
      }
    }
  }
});

test('no panel stands on the asphalt of a road that starts with a hairpin', () => {
  const site = [[-20, -10], [120, -10], [120, 80], [-20, 80]], overlap = (corners, ring) => [corners, ring].every((shape) => shape.every((a, i) => {
    const b = shape[(i + 1) % shape.length], n = [a[1] - b[1], b[0] - a[0]], span = (r) => r.map((p) => p[0] * n[0] + p[1] * n[1]);
    if (Math.hypot(...n) < 1e-9) return true;
    const one = span(corners), two = span(ring), room = 0.01 * Math.hypot(...n);
    return Math.max(...one) > Math.min(...two) + room && Math.max(...two) > Math.min(...one) + room;
  }));
  for (const leg of [2, 3, 3.4, 5]) {
    const road = { points: [[50, 30], [50 + leg, 30], [10, 38]], width: 5, offset: 1 };
    const { body } = roadNetwork([road], [site]).roads[0], { tables } = fill(site, [], params, [road]);
    assert.ok(tables.length > 300);
    assert.ok(!tables.some(({ corners }) => body.some((ring) => overlap(corners, ring))), `first leg of ${leg} m`);
  }
});

test('a last click that falls back on the road leaves no stump', () => {
  const plain = { points: [[0, 0], [100, 0]], width: 5, offset: 1 };
  for (const stray of [[99.7, 0], [98.4, 0.3], [97, -2], [95.2, 1]]) {
    const points = [...plain.points, stray];
    assert.deepEqual(roadNetwork([{ ...plain, points }]).roads[0].body, roadNetwork([plain]).roads[0].body, String(stray));
    assert.deepEqual(roadCentreline({ ...plain, points }).points, plain.points);
    assert.deepEqual(roadCentreline({ ...plain, points: [...points].reverse() }).points, [...plain.points].reverse());
  }
  // aside from its own asphalt it is a leg like any other, also where it comes back beside the road
  for (const end of [[99, 4], [86, 3.2], [70, 1.5]]) {
    const { body } = roadNetwork([{ ...plain, points: [...plain.points, end] }]).roads[0];
    for (let x = 2; x < 98; x += 1) for (const y of [-2.4, 0, 2.4]) assert.ok(inAny([x, y], body), `no asphalt at ${x}, ${y}`);
    assert.ok(inAny([end[0] + 0.3, end[1]], body));
  }
  // one put on the edge of the site is meant
  assert.equal(prepareRoad([[0, 6], [97, 6], [96, 8]], 5, [rect(110, 8)]).line.length, 3);
});

test('a road outside the site that comes to its edge almost along it stays whole', () => {
  const [ring] = roadFootprints(prepareRoad([[0, 34], [90, 30]], 5, [rect(100, 30)]), 2.5);
  assert.ok(inRing([10, 33.5], ring) && inRing([40, 34], ring));
});
