import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { geographicRoads, roadExclusions, roadNetwork } from '../assets/js/tools/layout/road-junctions.js';
import { MAX_SHIFT, parseRoad, prepareRoad, roadCentreline, roadFootprints } from '../assets/js/tools/layout/roads.js';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b} ± ${eps}`);
const inRing = ([x, y], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};
const toRing = ([x, y], ring) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y));
  }
  return best;
};
const area = (ring) => ring.reduce((sum, a, i) => sum + a[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * a[1], 0) / 2;
/** Points on and just beside a shared side of two pieces can fall between them: ask around the point too. */
const covered = ([x, y], rings) => [[0, 0], [2e-4, 1e-4], [-1e-4, 2e-4]].some(([dx, dy]) => rings.some((ring) => inRing([x + dx, y + dy], ring)));
const winds = (p, rings) => rings.reduce((sum, ring) => sum + (inRing(p, ring) ? Math.sign(area(ring)) : 0), 0) !== 0;

const box = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]];
const rect = box(-40, -25, 40, 25);
const round = (n, a, b) => Array.from({ length: n }, (_, i) => [a * Math.cos(2 * Math.PI * i / n), b * Math.sin(2 * Math.PI * i / n)]);
const loop = (points, width, shift, more = {}) => ({ points, width, shift, offset: 0, closed: true, ...more });
const random = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const SHAPES = {
  rect,
  L: [[-40, -30], [40, -30], [40, 0], [5, 0], [5, 35], [-40, 35]],
  quad: [[-40, -30], [45, -22], [30, 33], [-35, 20]],
  concave: [[-90, -60], [80, -50], [95, 20], [20, 10], [10, 55], [-70, 70], [-60, 0]],
  sharp: [[-50, 0], [50, -9], [50, 9]],
  dense: round(764, 45, 28),
  collinear: [[-40, -25], [-10, -25.004], [0, -25], [15, -24.997], [40, -25], [40, 25], [0, 25.01], [-40, 25]],
  tinySides: [[-40, -25], [-39.99, -25], [40, -25], [40, -24.98], [40, 25], [39.995, 25.001], [-40, 25], [-40, 24.99]],
  chamfer: [[-40, -24], [-39, -25], [39, -25], [40, -24], [40, 25], [-40, 25]],
  repeated: [[-40, -25], [-40, -25], [40, -25], [40, 25], [40, 25], [-40, 25], [-40, -25]],
  field: [[-88.2, -41.7], [-52.1, -55.9], [-20.4, -58.3], [12.9, -51.2], [15.2, -49.9], [61.7, -47.1], [88.8, -12.4],
    [84.1, 5.5], [90.3, 31.8], [41.6, 52.2], [38.9, 44.7], [-3.3, 49.1], [-30.7, 63.6], [-79.4, 38.2], [-81, 12.1]],
};
{
  // plots without a neck: corners on a wavy circle
  const next = random(11);
  for (let i = 0; i < 25; i++) {
    const n = 4 + i % 9;
    SHAPES[`random ${i}`] = Array.from({ length: n }, (_, k) => {
      const t = 2 * Math.PI * (k + 0.5 * next()) / n, r = 45 + 20 * next();
      return [r * Math.cos(t), r * Math.sin(t)];
    });
  }
}

function sound(network) {
  assert.ok(!JSON.stringify(network).includes('null'), 'a number is missing');
  for (const { body, clear } of network.roads) for (const ring of [...body, ...clear]) {
    assert.ok(area(ring) > 0, 'a piece is not counter-clockwise');
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length];
      assert.ok((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > -1e-6, 'a piece is not convex');
    });
  }
}

test('a road round a plot: the edge on the boundary, constant width, a closed ring, sound pieces', () => {
  for (const [name, ring] of Object.entries(SHAPES)) for (const side of [-1, 0, 1]) {
    const width = 5, shift = side * width / 2, network = roadNetwork([loop(ring, width, shift, { offset: 1 })], [ring]);
    sound(network);
    const [{ body, clear, axis }] = network.roads, [surface, ...others] = network.surfaces, at = `${name} ${shift}`;
    assert.ok(body.length && surface.outlined && !others.length, at);
    assert.deepEqual(axis[0], axis.at(-1));
    const middle = roadCentreline({ points: ring, width, shift, closed: true });
    assert.ok(middle.closed && !middle.partial && area(middle.points) < 0, `${at}: clockwise`);
    for (const p of middle.points) near(toRing(p, ring), Math.abs(shift));

    const ccw = area(ring) > 0 ? ring : [...ring].reverse(), signed = (p) => (inRing(p, ring) ? -1 : 1) * toRing(p, ring);
    ccw.forEach((a, i) => {
      const b = ccw[(i + 1) % ccw.length], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) return;
      const out = [(b[1] - a[1]) / length, (a[0] - b[0]) / length], steps = Math.ceil(length / 2);
      for (let k = 0; k <= steps; k++) for (const d of [-width / 2 + 0.012, 0, width / 2 - 0.012, -width / 2 - 0.012, width / 2 + 0.012]) {
        const t = Math.min(length - 1e-3, Math.max(1e-3, length * k / steps)) / length;
        const p = [a[0] + (b[0] - a[0]) * t + out[0] * (shift + d), a[1] + (b[1] - a[1]) * t + out[1] * (shift + d)];
        const from = signed(p) - shift, is = covered(p, body);
        if (Math.abs(from) < width / 2 - 0.0115) assert.ok(is && covered(p, clear) && winds(p, surface.body), `${at}: a gap at ${p}`);
        // on the boundary itself never too much, corners included; the other edge is rounded inside its turns
        if (side && Math.sign(d) === -side && from * -side > width / 2 + 0.0095) assert.ok(!is, `${at}: past the boundary at ${p}`);
      }
      // the corner of the boundary is a corner of the asphalt
      if (side) for (const depth of [0.015, 0.1, 1]) {
        const c = ccw[(i + ccw.length - 1) % ccw.length], u = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (u < 0.5 || length < 0.5) continue;
        const mid = [(b[0] - a[0]) / length + (c[0] - a[0]) / u, (b[1] - a[1]) / length + (c[1] - a[1]) / u], m = Math.hypot(...mid);
        if (m < 0.05) continue;
        for (const s of [1, -1]) {
          const p = [a[0] + mid[0] / m * depth * s, a[1] + mid[1] / m * depth * s], from = signed(p);
          if (Math.abs(from) > 0.004) assert.equal(covered(p, body), from * side > 0, `${at}: corner ${a}`);
        }
      }
    });
  }
});

test('the same loop whatever the drawing direction and the first point', () => {
  for (const ring of [SHAPES.L, SHAPES.concave, SHAPES.field]) for (const shift of [-2, 0, 2, -5]) {
    const size = (points) => roadNetwork([loop(points, 4, shift)], [ring]).roads[0].body.reduce((sum, piece) => sum + area(piece), 0);
    near(size([...ring].reverse()), size(ring), 0.05);
    near(size([...ring.slice(2), ...ring.slice(0, 2)]), size(ring), 0.05);
  }
});

test('corners are rounded on the inner side of a turn only', () => {
  const [{ body }] = roadNetwork([loop(rect, 5, -2.5)], [rect]).surfaces;
  assert.equal(body.length, 2);
  const hole = body.find((ring) => area(ring) < 0), outer = body.find((ring) => area(ring) > 0);
  near(area(outer), 80 * 50, 0.01);
  near(-area(hole), 70 * 40 - (4 - Math.PI) * 25, 0.3);      // radius 5
});

test('a plot too small, a neck, a crossed ring and a bad ring', () => {
  const nothing = (points, width, shift) => {
    assert.deepEqual(roadCentreline({ points, width, shift, closed: true }).points, []);
    const network = roadNetwork([loop(points, width, shift, { offset: 1 })], [points]);
    assert.deepEqual(network, { roads: [{ axis: [], width, body: [], clear: [], margin: [], against: [] }], surfaces: [] });
    assert.deepEqual(roadExclusions([loop(points, width, shift)], [points]), []);
  };
  nothing(box(-2, -2, 2, 2), 5, -2.5);
  nothing(box(-40, -4, 40, 4), 5, -2.5);                       // a line, but nothing inside the road
  nothing(rect, 5, -40);
  nothing([[0, 0], [10, 10], [20, 20]], 5, 0);
  nothing([[0, 0], [NaN, 10], [20, 0]], 5, 0);
  nothing([], 5, 0);

  const neck = [[-40, -20], [-5, -20], [-5, -2], [5, -2], [5, -20], [50, -20], [50, 20], [5, 20], [5, 2], [-5, 2], [-5, 20], [-40, 20]];
  const half = roadCentreline({ points: neck, width: 5, shift: -2.5, closed: true });
  assert.ok(half.partial && half.points.every(([x]) => x > 7));
  const [{ body }] = roadNetwork([loop(neck, 5, -2.5)], [neck]).roads;
  near(Math.min(...body.flat().map(([x]) => x)), 5);
  assert.ok(covered([6, 0], body));

  assert.ok(roadCentreline({ points: [[-40, -20], [40, 20], [40, -20], [-40, 20]], width: 5, closed: true }).partial);
  const crossed = roadNetwork([loop([[-40, -20], [40, 20], [40, -20], [-40, 20]], 5, -2.5)], []);
  sound(crossed);
  assert.ok(crossed.roads[0].body.length);
});

test('a road that comes to a loop joins it with rounded corners, and the loop runs on', () => {
  for (const [ring, x] of [[rect, 0], [SHAPES.dense, 0]]) {
    const south = Math.min(...ring.map(([, y]) => y));
    for (const [points, side] of [[[[x, south - 40], [x, south]], -1], [[[x, 0], [x, south]], 1]]) {
      const network = roadNetwork([loop(ring, 5, -2.5), { points, width: 5, offset: 0 }], [ring]);
      sound(network);
      assert.equal(network.surfaces.length, 1);
      const [{ body, lines }] = network.surfaces, edge = side < 0 ? south : south + 5;
      assert.ok(winds([x + 3.2, edge + side * 0.3], body), 'the mouth is rounded');
      assert.ok(!winds([x + 9, edge + side * 1.5], body));
      assert.equal(lines.length, 2);
      const [whole] = lines.map((line) => line.points).sort((a, b) => b.length - a.length);
      near(Math.hypot(whole[0][0] - whole.at(-1)[0], whole[0][1] - whole.at(-1)[1]), 0, 1e-6);
    }
  }
});

test('two loops, and roads through them, make one surface', () => {
  const network = roadNetwork([loop(box(-40, -25, 0, 25), 5, 0), loop(box(0, -25, 40, 25), 5, 0),
    { points: [[-60, 3], [60, -4]], width: 4, offset: 1 }], [rect]);
  sound(network);
  assert.equal(network.surfaces.length, 1);
  assert.equal(network.surfaces[0].body.filter((ring) => area(ring) < 0).length, 4);
});

test('an open road is moved to the left for a positive shift', () => {
  assert.deepEqual(roadCentreline({ points: [[0, 0], [10, 0]], width: 4, shift: 2 }), { points: [[0, 2], [10, 2]], closed: false });
  const bend = roadCentreline({ points: [[0, 0], [50, 0], [50, 40]], width: 5, shift: -2.5 }).points;
  bend.forEach((p, i) => p.forEach((v, k) => near(v, [[0, -2.5], [52.5, -2.5], [52.5, 40]][i][k], 1e-9)));
  // sides too short for the shift disappear, without a loop in the line
  const arc = Array.from({ length: 40 }, (_, i) => [3 * Math.cos(i * Math.PI / 39), 3 * Math.sin(i * Math.PI / 39)]);
  const inside = roadCentreline({ points: [[3, -30], ...arc, [-3, -30]], width: 5, shift: 2.5 }).points;
  assert.ok(inside.every(([x]) => Math.abs(x) < 0.6));
  for (const shift of [1000, -1000]) sound(roadNetwork([{ points: SHAPES.field.slice(0, 9), width: 5, offset: 1, shift }], []));
});

test('the ends of a moved road stay flush with the plot', () => {
  const plot = [[-40, -30], [45, -10], [30, 33], [-35, 12]], next = random(5);
  const on = (i) => { const t = 0.05 + 0.9 * next(), a = plot[i], b = plot[(i + 1) % 4]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  for (let k = 0; k < 80; k++) {
    const sides = [k % 4, (k + 1 + k % 3) % 4], points = sides.map(on), shift = [-5, -2.5, 2.5, 5][k % 4];
    // almost along a side there is no end to cut
    const along = (i) => { const a = plot[i], b = plot[(i + 1) % 4], [p, q] = points, u = [b[0] - a[0], b[1] - a[1]], v = [q[0] - p[0], q[1] - p[1]];
      return Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.12 * Math.hypot(...u) * Math.hypot(...v); };
    const [p, q] = roadCentreline({ points, width: 5, shift }).points, middle = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (sides.some(along) || !inRing(middle, plot)) continue;        // or it is moved out of the plot
    const road = { points, width: 5, offset: 0, shift }, network = roadNetwork([road], [plot]);
    sound(network);
    for (const p of network.roads[0].body.flat()) assert.ok(inRing(p, plot) || toRing(p, plot) < 0.03, `${JSON.stringify(road)}: ${p}`);
  }
});

test('shift and closed in the saved road', () => {
  const points = [[23, 38], [23.001, 38], [23.001, 38.001]];
  assert.deepEqual(parseRoad({ points, width: 5, offset: 0 }), { points, width: 5, offset: 0 });
  assert.deepEqual(parseRoad({ points, width: 5, shift: 0, closed: false }), { points, width: 5, offset: 0 });
  assert.deepEqual(parseRoad({ points: [...points, points[0]], width: 5, shift: -2.5, closed: true }),
    { points, width: 5, offset: 0, shift: -2.5, closed: true });
  for (const shift of [NaN, Infinity, '2', null, MAX_SHIFT + 1]) assert.equal(parseRoad({ points, width: 5, shift }), null);
  assert.equal(parseRoad({ points: points.slice(0, 2), width: 5, closed: true }), null);
  assert.equal(parseRoad({ points: [[23, 38], [23.001, 38], [23.002, 38]], width: 5, closed: true }), null);
  assert.equal(parseRoad({ points: [points[0], points[1], points[0]], width: 5, closed: true }), null);
});

test('a loop in WGS84, for the map and the exports', () => {
  const frame = localFrame(23, 38), ring = SHAPES.L.map(([x, y]) => frame.toLonLat(x, y));
  const { roads, surfaces } = geographicRoads([{ points: ring, width: 5, offset: 1, shift: -2.5, closed: true }], [ring], [23, 38]);
  const local = surfaces[0].body.map((r) => r.map(([lon, lat]) => frame.toLocal(lon, lat)));
  assert.equal(surfaces.length, 1);
  for (const corner of SHAPES.L) near(Math.min(...local.flat().map((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1]))), 0);
  assert.ok(roads[0].margin.length);
});

test('a road without shift or closed is untouched by them', () => {
  const points = [[0, 0], [30, 5], [50, 40]], plain = { points, width: 5, offset: 1 };
  assert.deepEqual(roadNetwork([{ ...plain, shift: 0, closed: false }], [rect]), roadNetwork([plain], [rect]));
  assert.deepEqual(roadFootprints(prepareRoad(points, 5, [rect], {}), 2.5), roadFootprints(prepareRoad(points, 5, [rect]), 2.5));
});

test('a boundary of 500 points is quick', () => {
  const times = Array.from({ length: 7 }, (_, i) => {
    const ring = round(500, 120 + i, 80), start = performance.now();
    roadNetwork([loop(ring, 5, -2.5, { offset: 1 })], [ring]);
    return performance.now() - start;
  });
  // about 15 ms; the limit is for a computer busy with other tests
  assert.ok(Math.min(...times) < 250, `${Math.min(...times)} ms`);
});
