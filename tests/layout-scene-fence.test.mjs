import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addFence, fencePosts } from '../assets/js/tools/layout/scene-fence.js';
import { sceneKit, TERRAIN_VERTEX_BYTES } from '../assets/js/tools/layout/scene-kit.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';

const near = (a, b, tolerance, note = '') => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} vs ${b}`);
const sides = (ring) => ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return { a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]), ends: [null, null] }; });
const square = [[0, 0], [40, 0], [40, 30], [0, 30]];

test('fence: one post at each corner, leaning out between its two sides; the rest at even bays', () => {
  for (const [ring, inside] of [[square, 1], [[...square].reverse(), -1]]) {
    const { posts, bays } = fencePosts(sides(ring), inside, 2.5), corners = posts.filter(({ corner }) => corner);
    assert.equal(corners.length, 4);
    assert.equal(posts.length, bays.length);
    assert.equal(posts.length, 140 / 2.5);
    for (const { p, out, runs } of corners) {
      assert.equal(runs.length, 2);
      near(out[0], p[0] ? 1 : -1, 1e-9, 'out across'); near(out[1], p[1] ? 1 : -1, 1e-9, 'out along');
    }
    for (const [a, b, length] of bays) near(Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]), length, 1e-9);
  }
});

test('fence: open ends are braced end posts, a gate holds the mesh with its own post, a curve keeps its bays', () => {
  const open = fencePosts([{ a: [0, 0], b: [10, 0], length: 10, ends: [null, 'open'] }, { a: [15, 0], b: [30, 0], length: 15, ends: ['open', 'gate'] }], 1, 2.5).posts;
  assert.deepEqual(open.filter(({ end, stands }) => end && stands).map(({ p }) => p[0]), [0, 10, 15]);
  assert.deepEqual(open.filter(({ held }) => held).map(({ stands }) => stands), [false]);
  const round = Array.from({ length: 200 }, (_, i) => [20 * Math.cos(i * Math.PI / 100), 20 * Math.sin(i * Math.PI / 100)]);
  const { posts } = fencePosts(sides(round), 1, 2.5), stand = posts.filter(({ stands }) => stands);
  assert.equal(posts.filter(({ corner }) => corner).length, 0);
  assert.ok(stand.length > 40 && stand.length < 95, `${stand.length} posts`);
});

test('fence: follows the ground, stays by its line, and a very large park stays light', () => {
  const build = (size) => {
    const kit = sceneKit([0, 0, 0]), terrain = createTerrain([-20, -20, size + 20, size + 20], 4, 4, Array.from({ length: 25 }, (_, i) => (i % 5) * 2));
    addFence(kit, terrain, { sites: [[[0, 0], [size, 0], [size, size], [0, size]]], roads: [] });
    return { bytes: kit.triangles.data(), terrain };
  };
  const { bytes, terrain } = build(60), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < bytes.length; i += TERRAIN_VERTEX_BYTES) {
    const [x, y, z] = [0, 4, 8].map((k) => view.getFloat32(i + k, true)), over = z - terrain.height([x, y]);
    assert.ok(over > -0.6 && over < 2.45, `${over} m over the ground`);
    assert.ok(Math.min(Math.abs(x), Math.abs(x - 60), Math.abs(y), Math.abs(y - 60)) < 0.35 && !Number.isNaN(x + y));
  }
  assert.ok(build(4000).bytes.length < 16e6, `${build(4000).bytes.length} bytes`);
});
