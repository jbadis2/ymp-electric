import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createTerrain, restingPlane, restingRoof } from '../assets/js/tools/layout/terrain.js';
import { terrainDesign, terrainScene, TERRAIN_VERTEX_BYTES } from '../assets/js/tools/layout/terrain-scene.js';
import { fenceSpans } from '../assets/js/tools/layout/scene-roads.js';
import { MAX_STORAGE, newStorageItem } from '../assets/js/tools/layout/storage.js';

const origin = [22.42, 39.62], frame = localFrame(...origin);
const geo = (p) => frame.toLonLat(...p);
const near = (a, b, tolerance, note = '') => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} vs ${b}`);
const plot = [[-60, -40], [60, -40], [60, 40], [-60, 40]];
const designOf = (state = {}) => terrainDesign({ sites: [plot.map(geo)], roads: [], origin, removed: new Set(), ...state }, null, { inverters: [] }, frame);
const slope = ([x, y]) => 0.08 * x - 0.05 * y;
const terrainOver = ([w, s, e, n], height = slope) => createTerrain([w, s, e, n], 1, 1, [[w, s], [e, s], [w, n], [e, n]].map(height));
const vertices = (bytes) => {
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  return Array.from({ length: bytes.length / TERRAIN_VERTEX_BYTES }, (_, i) => ({ p: [...floats.subarray(i * 5, i * 5 + 3)], material: bytes[i * 20 + 18] }));
};
const road = (points, width = 5) => ({ points: points.map(geo), width, offset: 0 });

test('fence: closed without roads, open where one crosses, standing where one only touches it', () => {
  const a = [-60, -40], b = [60, -40], across = (y0, y1, x0 = -2, x1 = 3) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  assert.deepEqual(fenceSpans(a, b, []), [[0, 120]]);
  const gate = fenceSpans(a, b, [across(-50, -30)]);
  assert.equal(gate.length, 2);
  near(gate[0][1], 57.75, 1e-9);
  near(gate[1][0], 63.25, 1e-9);
  // two pieces of one road next to each other leave no post between them
  assert.equal(fenceSpans(a, b, [across(-50, -30, -2, 0.5), across(-50, -30, 0.5, 3)]).length, 2);
  // inside or outside the plot with its edge on the boundary: the fence stands along it
  for (const [low, high] of [[-40, -35], [-45, -40]]) assert.deepEqual(fenceSpans(a, b, [across(low, high, -80, 80)]), [[0, 120]]);
  // along a road inside the plot, with the mouth of a road from outside: open where asphalt is on both sides
  const mouth = fenceSpans(a, b, [across(-40, -35, -80, 80), [[-6, -40], [-3, -44], [3, -44], [6, -40]]]);
  near(mouth[0][1], 54 - 0.25 + 0.075, 1e-6);
  near(mouth[1][0], 66 + 0.25 - 0.075, 1e-6);
  // centred on the boundary: covered all along
  assert.deepEqual(fenceSpans(a, b, [across(-42.5, -37.5, -80, 80)]), []);
  assert.deepEqual(fenceSpans(a, a, []), []);
});

test('3D: asphalt, shoulders and paint lie on the ground, the paint on top and inside the asphalt', () => {
  const design = designOf({ roads: [road([[-60, 0], [60, 0]]), road([[0, -40], [0, 0]], 4)] }), terrain = terrainOver(design.bounds);
  const [w, s, e, n] = design.bounds, mid = [(w + e) / 2, (s + n) / 2];
  const all = vertices(terrainScene(terrain, design).triangles);
  const over = (kind) => all.filter(({ material }) => material === kind).map(({ p: [x, y, z] }) => ({ x: x + mid[0], y: y + mid[1], h: z + slope(mid) - slope([x + mid[0], y + mid[1]]) }));
  const asphalt = over(20), shoulder = over(22), paint = over(23);
  assert.ok(asphalt.length && shoulder.length && paint.length);
  const top = Math.max(...asphalt.map(({ h }) => h));
  assert.ok(top > 0.05 && top < 0.2);
  for (const { h } of shoulder) assert.ok(h > 0 && h < top);
  for (const { x, y, h } of paint) {
    assert.ok(h > top && h < top + 0.02);
    assert.ok(Math.abs(y) < 2.5 || Math.abs(x) < 6, `paint at ${x}, ${y}`);
  }
  // a dashed centre line on the 5 m road, none on the 4 m one
  assert.ok(paint.some(({ x, y }) => Math.abs(y) < 0.07 && Math.abs(x) > 20));
  assert.ok(!paint.some(({ x, y }) => Math.abs(x) < 0.07 && y < -12));
});

test('3D: every size of storage item gives finite geometry; a thousand of them stay light', () => {
  const sizes = [[0.3, 0.3, 0.3], [40, 15, 12], [0.3, 15, 0.3], [40, 0.3, 12], [6.06, 2.44, 2.9]];
  for (const type of ['container', 'cabinet', 'pcs']) for (const [length, width, height] of sizes) {
    const design = designOf({ storage: [newStorageItem(0, type, geo([0, 0]), { length, width, height })] });
    const { triangles, high } = terrainScene(terrainOver(design.bounds, () => 7), design);
    assert.ok(vertices(triangles).every(({ p }) => p.every(Number.isFinite)));
    if (height > 2.2) near(high, height, 1e-4, `${type} ${length}`);
  }
  const many = Array.from({ length: MAX_STORAGE }, (_, i) => newStorageItem(i, ['container', 'cabinet', 'pcs'][i % 3], geo([(i % 40) * 8, Math.floor(i / 40) * 5])));
  const design = designOf({ storage: many });
  const bytes = (d) => terrainScene(terrainOver(d.bounds), d).triangles.length;
  assert.ok(bytes(design) - bytes({ ...design, storage: [] }) < 8e6);
});

test('3D: equipment rests on the ground: none of it comes through, on slopes, ridges and hollows', () => {
  const shapes = {
    flat: () => 7, slope: ([x, y]) => 0.3 * x - 0.2 * y, ridge: ([x, y]) => -0.4 * Math.abs(x) + 0.05 * y,
    hollow: ([x, y]) => 0.03 * (x * x + y * y), bumps: ([x, y]) => Math.sin(x * 1.3) * Math.cos(y * 1.1),
  };
  for (const [name, height] of Object.entries(shapes)) {
    const steps = 20, ground = [];
    for (let j = 0; j <= steps; j++) for (let i = 0; i <= steps; i++) ground.push(height([i - 10, j - 10]));
    const terrain = createTerrain([-10, -10, 10, 10], steps, steps, ground);
    for (const angle of [0, 0.7, 2.4]) {
      const at = (u, v) => [u * Math.cos(angle) - v * Math.sin(angle), u * Math.sin(angle) + v * Math.cos(angle)];
      const { middle, axes: [e, w, n], gap } = restingPlane([at(-3, -1.2), at(3, -1.2), at(3, 1.2), at(-3, 1.2)], terrain);
      for (const [a, b, value] of [[e, e, 1], [w, w, 1], [n, n, 1], [e, w, 0], [w, n, 0], [n, e, 0]]) near(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], value, 1e-9, name);
      assert.ok(n[2] > 0);
      let touch = Infinity;
      for (let u = -3; u <= 3; u += 0.1) for (let v = -1.2; v <= 1.2; v += 0.1) {
        const [x, y] = at(u, v), plane = middle[2] - ((x - middle[0]) * n[0] + (y - middle[1]) * n[1]) / n[2];
        const air = plane - terrain.height([x, y]);
        assert.ok(air > -1e-6 && air < gap + 1e-6, `${name} ${air} of ${gap}`);
        touch = Math.min(touch, air);
      }
      assert.ok(touch < 0.06, `${name} hangs ${touch} over the ground`);
      if (name === 'flat' || name === 'slope') near(gap, 0, 1e-9, name);
      // its roof, the way the KML asks for it: every point of the top face, 2.9 m along the up axis
      const top = restingRoof([at(-3, -1.2), at(3, -1.2), at(3, 1.2), at(-3, 1.2)], 2.9, terrain);
      const corner = [0, 1, 2].map((k) => middle[k] + e[k] * 3 - w[k] * 1.2 + n[k] * 2.9);
      near(top(corner), corner[2], 1e-9, name);
    }
  }
});

test('3D: the panels are blue until the colours of the inverters are asked for', () => {
  const design = designOf(), corners = [[-10, -2], [10, -2], [10, 2], [-10, 2]];
  design.tables = [{ corners, modules: [0, 1].map((i) => ({ key: `m${i}`, corners: [[-10 + i * 10, -2], [i * 10, -2], [i * 10, 2], [-10 + i * 10, 2]] })) }];
  design.assignments = new Map([['m0', { inverter: 0 }], ['m1', { inverter: 1 }]]);
  // the colours are read off a canvas: here one that knows #rrggbb
  const context = { fillRect() {}, clearRect() {}, getImageData: () => ({ data: [1, 3, 5].map((k) => parseInt(context.fillStyle.slice(k, k + 2), 16)).concat(255) }) };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  const glass = (inverterColors) => {
    const bytes = terrainScene(terrainOver(design.bounds), { ...design, inverterColors }).triangles, seen = new Set();
    for (let i = 0; i < bytes.length; i += TERRAIN_VERTEX_BYTES) if ([2, 3].includes(bytes[i + 18])) seen.add([...bytes.subarray(i + 12, i + 14)].join());
    return seen;
  };
  try {
    assert.equal(glass(false).size, 1);
    assert.equal(glass(true).size, 2);
  } finally { delete globalThis.document; }
});
