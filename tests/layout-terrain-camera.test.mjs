import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraFrame, fitted, panned, pointOnCanvas, pointOnGround, shadowFrame, zoomed, MAX_ZOOM } from '../assets/js/tools/layout/terrain-camera.js';

const scene = { width: 200, height: 160, low: -6, high: 4, raisedHigh: 5, sun: [-0.5, -0.5, Math.SQRT1_2] };
const view = { azimuth: 0.54, pitch: 0.62, zoom: 3, target: [12, -7] };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const project = (f, p) => {
  const q = p.map((value, i) => value - f.target[i]), w = 1 - dot(q, f.eye) / f.distance;
  return [(dot(q, f.right) * f.sx / w + 1) * f.width / 2, (1 - dot(q, f.up) * f.sy / w) * f.height / 2];
};

test('the target is in the middle and the whole scene lies between the near and far planes', () => {
  const f = cameraFrame(view, scene, 0.8, 1280, 800);
  const [x, y] = project(f, f.target);
  near(x, 640); near(y, 400);
  assert.ok(f.near > 0 && f.far > f.near);
  for (const cx of [-100, 100]) for (const cy of [-80, 80]) for (const cz of [-6, 5.8]) {
    const ahead = f.distance - dot([cx, cy, cz].map((value, i) => value - f.target[i]), f.eye);
    assert.ok(ahead < f.far, `${ahead} beyond ${f.far}`);
  }
});

test('a point of the canvas and the ground under it agree', () => {
  const f = cameraFrame(view, scene, 0.8, 1280, 800);
  const ground = pointOnGround(f, [900, 520]);
  const [x, y] = project(f, [...ground, f.target[2]]);
  near(x, 900, 1e-4); near(y, 520, 1e-4);
  assert.equal(pointOnGround(cameraFrame({ ...view, pitch: 0.08 }, scene, 0.8, 1280, 800), [640, 0]), null);
});

test('zoom keeps the ground under the pointer and stays within its limits', () => {
  const close = { ...view, zoom: 6 };
  const f = cameraFrame(close, scene, 0.8, 1280, 800), at = [760, 460];
  const point = pointOnGround(f, at);
  const after = cameraFrame(zoomed(close, f, 1.5, at), scene, 0.8, 1280, 800);
  const [x, y] = project(after, [...point, after.target[2]]);
  near(x, at[0], 1e-3); near(y, at[1], 1e-3);
  assert.equal(zoomed(close, f, 100, at).zoom, MAX_ZOOM);
  assert.deepEqual(zoomed(close, f, 1e-3, at).target.map(Math.abs), [0, 0]);   // the whole block is in the middle again
});

test('dragging moves the ground with the hand and never leaves the block', () => {
  const f = cameraFrame(view, scene, 0.8, 1280, 800);
  const moved = cameraFrame(panned(view, f, 50, 0), scene, 0.8, 1280, 800);
  near(project(moved, f.target)[0], 690, 1e-3);
  const [x, y] = panned(view, f, -1e6, 1e6).target;
  assert.ok(Math.abs(x) <= 100 && Math.abs(y) <= 80);
});

test('a camera close to a hill stays above it', () => {
  const hill = { ...scene, high: 30, groundAt: (x, y) => (y < -10 ? 25 : 0) };
  const f = cameraFrame({ azimuth: 0, pitch: 0.08, zoom: 12, target: [0, 0] }, hill, 0.8, 1280, 800);
  const inside = Math.abs(f.camera[1]) < 80;
  assert.ok(!inside || f.camera[2] >= hill.groundAt(0, f.camera[1]) + 3.3);
});

test('the shadow map covers the scene at any mounting height', () => {
  for (const clearance of [0, 20]) {
    const { matrix: m, texel } = shadowFrame(scene, clearance, 2048);
    assert.ok(texel > 0 && texel < 0.2);
    for (const x of [-100, 100]) for (const y of [-80, 80]) for (const z of [-6, 5 + clearance]) {
      for (let row = 0; row < 3; row++) {
        const value = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
        assert.ok(value > 0 && value < 1, `${value}`);
      }
    }
  }
});

test('the opening view frames the plot in wide, tall and narrow windows', () => {
  const plot = [[-60, -40, -2], [70, -45, 1], [75, 30, 3], [-55, 42, 0]];
  for (const [width, height] of [[1218, 520], [900, 900], [351, 447], [500, 1100]]) {
    const opening = fitted({ azimuth: 0.54, pitch: 0.6, zoom: 1.3, target: [0, 0] }, scene, 0.8, width, height, plot);
    const seen = plot.map((point) => pointOnCanvas(cameraFrame(opening, scene, 0.8, width, height), point));
    const [xs, ys] = [0, 1].map((i) => seen.map((point) => point[i]));
    const [across, down] = [(Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / height];
    near(Math.max(across, down), 0.85, 0.01);
    assert.ok(Math.min(...xs) > 0 && Math.max(...xs) < width && Math.min(...ys) > 0 && Math.max(...ys) < height);
  }
});
