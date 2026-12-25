import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraFrame, pointOnCanvas } from '../assets/js/tools/layout/terrain-camera.js';
import { approached, dragged, EYE_HEIGHT, gripped, landed, overHill, pointUnder, settled, shifted, turned, walked } from '../assets/js/tools/layout/terrain-moves.js';

const scene = { width: 200, height: 160, low: -8, high: 6, raisedHigh: 6, groundAt: (x, y) => 3 * Math.sin(x / 30) + 2 * Math.cos(y / 25) };
const box = { corners: [[4, -12], [10, -12], [10, -8], [4, -8]], low: 0, high: 5 };
const view = { azimuth: 0.54, pitch: 0.62, zoom: 3, target: [12, -7] };
const frameOf = (v) => cameraFrame(v, scene, 0.8, 1280, 800);
const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const over = ([x, y, z]) => z - (Math.abs(x) <= 100 && Math.abs(y) <= 80 ? scene.groundAt(x, y) : scene.low);

test('dragging keeps the same ground under the hand', () => {
  const hold = gripped(scene, frameOf(view), [700, 500]);
  const after = frameOf(dragged(scene, view, hold, [880, 560]));
  const [x, y] = pointOnCanvas(after, hold.point);
  near(x, 880, 1e-3); near(y, 560, 1e-3);
  near(after.camera[2], hold.frame.camera[2], 1e-9);
});

test('turning keeps the point it turns around in its place', () => {
  const frame = frameOf(view), point = pointUnder(scene, frame, [420, 300]);
  const after = frameOf(turned(scene, view, frame, point, 0.7, -0.1));
  const [x, y] = pointOnCanvas(after, point);
  near(x, 420, 1e-3); near(y, 300, 1e-3);
});

test('without a point the camera looks around from where it stands, also upwards', () => {
  const frame = frameOf(view), next = turned(scene, view, frame, null, 1, -0.9), after = frameOf(next);
  after.camera.forEach((value, i) => near(value, frame.camera[i], 1e-6));
  assert.ok(next.pitch < 0);
});

test('the pressed wheel moves the picture up and down without turning it', () => {
  const hold = gripped(scene, frameOf(view), [640, 400]);
  const next = shifted(scene, view, hold, [640, 460]), after = frameOf(next);
  assert.ok(after.camera[2] > hold.frame.camera[2] + 1);
  near(after.camera[0], hold.frame.camera[0], 1e-6); near(after.camera[1], hold.frame.camera[1], 1e-6);
  assert.deepEqual([next.azimuth, next.pitch], [view.azimuth, view.pitch]);
});

test('zooming goes to what is under the pointer, down to the height of a person, and on over the ground', () => {
  let next = view, at = [760, 460];
  const point = pointUnder(scene, frameOf(view), at);
  next = approached(scene, next, frameOf(next), 1.5, at);
  const [x, y] = pointOnCanvas(frameOf(next), point);
  near(x, 760, 1e-3); near(y, 460, 1e-3);
  for (let i = 0; i < 60; i++) next = approached(scene, next, frameOf(next), 1.3, at);
  const close = frameOf(next).camera;
  near(over(close), EYE_HEIGHT, 0.3);
  for (let i = 0; i < 20; i++) next = approached(scene, next, frameOf(next), 1.3, at);
  const on = frameOf(next).camera;
  assert.ok(Math.hypot(on[0] - close[0], on[1] - close[1]) > 1);
});

test('no way leads under the ground or out of sight of the block', () => {
  let next = view, seed = 7;
  const luck = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < 600; i++) {
    const frame = frameOf(next), at = [640 + 600 * luck(), 400 + 380 * luck()], to = [640 + 600 * luck(), 400 + 380 * luck()], hold = gripped(scene, frame, at);
    next = [
      () => dragged(scene, next, hold, to), () => shifted(scene, next, hold, to), () => turned(scene, next, frame, hold.point, luck(), luck()),
      () => approached(scene, next, frame, Math.exp(luck()), at), () => walked(scene, next, frame, [luck(), luck(), luck()]),
    ][i % 5]();
    const { camera, span, near: n, far } = frameOf(next);
    assert.ok([...next.target, next.zoom, next.pitch, n, far].every(Number.isFinite));
    assert.ok(over(camera) >= EYE_HEIGHT - 1e-6, `${over(camera)}`);
    assert.ok(Math.hypot(...camera) < span * 4.5 + EYE_HEIGHT && n > 0 && far > n);
  }
});

test('a double click lands before the point; other ground lifts the camera', () => {
  const frame = frameOf({ ...view, zoom: 1 }), point = pointUnder(scene, frame, [500, 450]);
  const after = frameOf(landed(scene, view, frame, point)), [x, y] = pointOnCanvas(after, point);
  near(x, 640, 1); near(y, 400, 1);
  assert.ok(after.distance < frame.distance / 2);
  const low = { ...view, pitch: 0.1, zoom: 12, target: [0, 0, 3] }, hill = { ...scene, groundAt: () => 40, high: 40 };
  assert.ok(cameraFrame(settled(hill, low, frameOf(low)), hill, 0.8, 1280, 800).camera[2] >= 40 + EYE_HEIGHT - 1e-6);
  assert.equal(settled(hill, view, frame), view);
});

test('on the way from one view to another a hill lifts the camera, flat ground does not', () => {
  const hill = { ...scene, groundAt: () => 40, high: 40 }, low = { ...view, pitch: 0.1, zoom: 12, target: [0, 0, 3] };
  const of = (v, over) => cameraFrame(v, over, 0.8, 1280, 800);
  near(of(overHill(hill, low, of(low, hill)), hill).camera[2], 40 + EYE_HEIGHT, 1e-6);
  const high = { ...view, target: [0, 0, 60] };
  assert.deepEqual(overHill(scene, high, of(high, scene)), high);
});

test('the camera stops before the equipment and turns around what it is on', () => {
  const site = { ...scene, things: [box] }, at = [640, 400];
  let next = { ...view, azimuth: 0, target: [7, -10, 2.5] };
  const hit = pointUnder(site, frameOf(next), at);
  near(hit[2], 5, 2.6);
  assert.ok(hit[0] >= 4 && hit[0] <= 10 && hit[1] >= -12 - 1e-6 && hit[1] <= -8);
  for (let i = 0; i < 60; i++) {
    next = approached(site, next, frameOf(next), 1.3, at);
    const [x, y, z] = frameOf(next).camera;
    assert.ok(x < 3.31 || x > 10.69 || y < -12.69 || y > -7.31 || z > 5.69, `${[x, y, z]}`);
  }
});
