import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossesItself, gapOf, joinedRing, joinLines } from '../assets/js/tools/layout/shapes.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0)) / 2;
/** Every shape as { ring, gap, n, area }, the smallest first. */
function shapes(paths) {
  const lines = paths.map((p, id) => ({ id, p: p.flat() })), at = (id) => lines[id].p;
  const vertex = (id, i) => { const p = at(id), k = Math.min(Math.floor(i), p.length / 2 - 1) * 2, t = i - k / 2; return t ? [p[k] + t * (p[k + 2] - p[k]), p[k + 1] + t * (p[k + 3] - p[k + 1])] : [p[k], p[k + 1]]; };
  return joinLines(lines).map(({ parts, n }) => { const { ring, gap } = joinedRing(parts, at, vertex); return { ring, gap, n, area: area(ring) }; }).sort((a, b) => a.area - b.area);
}
const square = [[[0, 0], [200, 0]], [[200, 0], [200, 150]], [[200, 150], [0, 150]], [[0, 150], [0, 0]]];

test('four lines in any order and direction make one shape with their own corners', () => {
  const mixed = [square[2], [...square[0]].reverse(), square[3], [...square[1]].reverse()];
  const [s, ...rest] = shapes(mixed);
  assert.equal(rest.length, 0);
  assert.equal(s.n, 4);
  assert.equal(s.gap, 0);
  assert.equal(s.area, 30000);
  assert.deepEqual([...s.ring].sort(), [[0, 0], [200, 0], [200, 150], [0, 150]].sort());
});

test('ends within 1 cm are joined and the gap is stated; wider ones are not', () => {
  const [s] = shapes([[[0, 0], [200, 0]], [[200.006, 0], [200, 150], [0, 150]], [[0, 150.004], [0, 0]]]);
  near(s.gap, 0.006, 1e-9);
  assert.equal(s.n, 3);
  assert.equal(s.ring.length, 4, 'where two ends meet one corner is kept');
  assert.deepEqual(shapes([[[0, 0], [200, 0]], [[200.02, 0], [200, 150], [0, 150]], [[0, 150], [0, 0]]]), []);
});

test('branches, loose ends, doubled and overlapping lines do not change the shape', () => {
  const extra = [[[200, 150], [260, 190]], [[260, 190], [280, 190]], [[200, 0], [0, 0]], [[0, 0], [120, 0]], [[80, 0], [200, 0]], [[0, 150], [0, 0]]];
  const found = shapes([...square, ...extra]);
  assert.deepEqual(found.map((s) => s.area), [30000]);
  assert.equal(found[0].ring.length >= 4, true);
});

test('a line across a plot whose ends lie on its sides gives both parts and the whole', () => {
  const found = shapes([...square, [[80, 0], [80, 150]]]);
  assert.deepEqual(found.map((s) => Math.round(s.area)), [12000, 18000, 30000]);
  assert.equal(found[2].ring.length, 4, 'the whole has no corner where the line touches it');
  assert.equal(found[0].ring.length, 4);
});

test('two plots that touch at a corner, and a corner made by crossing lines', () => {
  const other = square.map((l) => l.map(([x, y]) => [x + 200, y + 150]));
  assert.deepEqual(shapes([...square, ...other]).map((s) => s.area), [30000, 30000]);
  // two long lines cross at (0, 0); a third one ends there
  const crossing = shapes([[[-50, 0], [100, 0]], [[0, -50], [0, 100]], [[0, 0], [-20, -20]], [[100, 0], [0, 100]]]);
  assert.deepEqual(crossing.map((s) => Math.round(s.area)), [5000]);
  near(crossing[0].area, 5000, 1e-6);
});

test('random plots from pieces: the area and every corner come back', () => {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 200; k++) {
    const n = 4 + Math.floor(rnd() * 20), ring = Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n, r = 60 + rnd() * 40; return [r * Math.cos(a), r * Math.sin(a)]; });
    const pieces = [];
    for (let i = 0; i < n;) { const m = Math.min(n - i, 1 + Math.floor(rnd() * 4)); const p = Array.from({ length: m + 1 }, (_, j) => ring[(i + j) % n]); pieces.push(rnd() < 0.5 ? p : [...p].reverse()); i += m; }
    if (pieces.length < 2) continue;
    pieces.sort(() => rnd() - 0.5);
    const found = shapes([...pieces, pieces[0]]);
    assert.equal(found.length, 1);
    near(found[0].area, area(ring), 1e-6);
    assert.equal(found[0].ring.length, n);
  }
});

test('the gap of a single polyline, and a boundary that crosses itself', () => {
  near(gapOf([0, 0, 200, 0, 200, 150, 0, 150, 0, 0.005]), 0.005, 1e-12);
  near(gapOf([0, 0, 200, 0, 200, 150, 0, 150, 0, 0.4]), 0.4, 1e-12);
  assert.equal(gapOf([0, 0, 200, 0, 200, 150, 0, 150, 0, 3]), null);
  assert.equal(gapOf([0, 0, 2, 0, 2, 1, 0, 1, 0, 0.4]), null, 'large for so small a line');
  assert.equal(crossesItself([0, 0, 100, 100, 100, 0, 0, 100]), true);
  assert.equal(crossesItself([0, 0, 100, 0, 100, 100, 0, 100]), false);
});

test('a drawing of many lines is searched fast', () => {
  const lines = [];
  for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) lines.push([[i * 5, j * 5], [i * 5 + 5, j * 5]], [[i * 5, j * 5], [i * 5, j * 5 + 5]]);
  const t0 = performance.now(), found = joinLines(lines.map((p, id) => ({ id, p: p.flat() })));
  assert.equal(found.filter((s) => !s.outside).length, 99 * 99);
  assert.ok(performance.now() - t0 < 3000);
});
