import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aciRgb, lighterAci, moduleGrid, nearestAci, parseColor, simplifyPath, triangulate, unionOutline,
} from '../assets/js/tools/layout/dxf-geometry.js';

const area = (pts) => Math.abs(pts.reduce((s, [x, y], i) => {
  const [x2, y2] = pts[(i + 1) % pts.length];
  return s + x * y2 - x2 * y;
}, 0)) / 2;
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

test('ACI palette and nearest colour match', () => {
  assert.deepEqual(aciRgb(1), [255, 0, 0]);
  assert.deepEqual(aciRgb(10), [255, 0, 0]);
  assert.deepEqual(aciRgb(11), [255, 127, 127]);
  assert.deepEqual(aciRgb(150), [0, 127, 255]);
  assert.deepEqual(aciRgb(250), [51, 51, 51]);
  assert.equal(nearestAci('#ff0000'), 10);
  assert.equal(nearestAci('#0000ff'), 170);
  assert.equal(nearestAci('#ffff00'), 50);
  assert.equal(nearestAci('not a colour', 7), 7);
  assert.deepEqual(parseColor('hsl(120 100% 50%)'), [0, 255, 0]);
  assert.deepEqual(parseColor('#0f0'), [0, 255, 0]);
  // lighter shade, same hue
  assert.equal(lighterAci(150), 151);
  assert.equal(lighterAci(165), 163);
  assert.equal(Math.floor(lighterAci(167) / 10), 16);
});

test('ear clipping triangulates concave rings in either orientation', () => {
  const rings = [
    [[0, 0], [6, 0], [6, 6], [4, 6], [4, 2], [2, 2], [2, 6], [0, 6]],     // U shape
    [[0, 0], [5, 0], [5, 1], [1, 1], [1, 5], [0, 5]],                     // L shape
    [[0, 0], [3, 0], [3, 0], [6, 0], [6, 2], [0, 2]],                     // duplicate and collinear points
  ];
  for (const ring of [...rings, ...rings.map((r) => [...r].reverse())]) {
    const tris = triangulate(ring);
    const total = tris.reduce((s, t) => s + area(t), 0);
    assert.ok(Math.abs(total - area(ring)) < 1e-9, `${total} vs ${area(ring)}`);
    for (const t of tris) assert.ok(cross(...t) > 0, 'counter-clockwise, not degenerate');
  }
  assert.deepEqual(triangulate([[0, 0], [1, 1], [2, 2]]), []);
});

test('union outline merges overlapping road pieces into one ring', () => {
  const out = unionOutline([
    [[0, 0], [10, 0], [10, 4], [0, 4]],
    [[8, 0], [14, 0], [14, 4], [8, 4]],
    [[10, 2], [14, 2], [14, 10], [10, 10]],
  ]);
  assert.equal(out.length, 1);
  assert.ok(out[0].closed);
  assert.ok(Math.abs(area(out[0].points) - (14 * 4 + 4 * 6)) < 1e-6);
  assert.equal(out[0].points.length, 6, 'collinear points merged');
  // two separate rings stay two
  assert.equal(unionOutline([[[0, 0], [1, 0], [1, 1], [0, 1]], [[3, 0], [4, 0], [4, 1], [3, 1]]]).length, 2);
});

test('module grid shares the edges of neighbouring modules and keeps real gaps', () => {
  const mod = (x, y, group = 0) => ({ corners: [[x, y], [x + 1.1, y], [x + 1.1, y + 2.2], [x, y + 2.2]], group });
  // two modules 2 cm apart: one shared line on the middle of the gap
  let grid = moduleGrid([mod(0, 0), mod(1.12, 0)]);
  const vertical = grid.edges.filter(({ a, b }) => Math.abs(a[0] - b[0]) < 1e-9);
  assert.deepEqual(vertical.map(({ a }) => Number(a[0].toFixed(6))).sort((p, q) => p - q), [0, 1.11, 2.22]);
  assert.equal(grid.edges.length - vertical.length, 2, 'top and bottom are single lines');
  assert.equal(grid.splits.length, 1, 'one half-cut line across both modules');
  // 30 cm apart: two separate outlines
  grid = moduleGrid([mod(0, 0), mod(1.4, 0)]);
  assert.equal(grid.edges.length, 8);
  // a shared edge between two inverters is drawn once, by the first
  grid = moduleGrid([mod(0, 0, 1), mod(1.12, 0, 0)]);
  const shared = grid.edges.filter(({ a, b }) => Math.abs(a[0] - 1.11) < 1e-6 && Math.abs(b[0] - 1.11) < 1e-6);
  assert.deepEqual(shared.map(({ group }) => group), [0]);
  // rotated modules snap the same way
  const turn = (p) => [p[0] * Math.cos(0.3) - p[1] * Math.sin(0.3), p[0] * Math.sin(0.3) + p[1] * Math.cos(0.3)];
  grid = moduleGrid([mod(0, 0), mod(1.12, 0), mod(0, 2.22), mod(1.12, 2.22)].map((m) => ({ ...m, corners: m.corners.map(turn) })));
  assert.equal(grid.edges.length, 6, '3 lines each way');
  // directions a hair apart, on both sides of 0 / π, still share one grid
  const tilt = (a) => (p) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
  grid = moduleGrid([
    { ...mod(0, 0), corners: mod(0, 0).corners.map(tilt(-2e-5)) },
    { ...mod(1.12, 0), corners: mod(1.12, 0).corners.map(tilt(2e-5)) },
  ]);
  assert.equal(grid.edges.length, 5);
});

test('paths lose repeated and collinear vertices, but keep turns and turn-backs', () => {
  assert.deepEqual(simplifyPath([[0, 0], [1, 0], [1, 0], [2, 0.000001], [3, 0], [3, 2]]), [[0, 0], [3, 0], [3, 2]]);
  // out and back along the same line is not a straight run
  assert.deepEqual(simplifyPath([[0, 0], [5, 0], [2, 0]]), [[0, 0], [5, 0], [2, 0]]);
  // closed: the seam on a straight side and a closing duplicate go
  assert.deepEqual(simplifyPath([[1, 0], [2, 0], [2, 2], [0, 2], [0, 0], [1, 0]], true), [[2, 0], [2, 2], [0, 2], [0, 0]]);
});

test('module grid: a table turned against its neighbours keeps straight edges, without steps', () => {
  const mod = (x, y, angle) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = ([u, v]) => [100 + u * c - v * s, 50 + u * s + v * c];
    return { corners: [[x, y], [x + 1.1, y], [x + 1.1, y + 2.2], [x, y + 2.2]].map(at), group: 0 };
  };
  // two tables of 20 modules: one straight, one turned by 0.3° (0.005 rad)
  const mods = [];
  for (let i = 0; i < 20; i++) mods.push(mod(i * 1.12, 0, 0), mod(i * 1.12, 10, 0.005));
  const { edges } = moduleGrid(mods);
  const long = edges.filter(({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 20);
  assert.equal(long.length, 4, 'top and bottom of each table are one line');
  for (const { a, b } of long) {
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    assert.ok(Math.abs(angle) < 1e-9 || Math.abs(angle - 0.005) < 1e-9, `${angle}`);
  }
});
