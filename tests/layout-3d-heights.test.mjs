import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besidePoint, comparison, contourStep, heightMarks, thinned } from '../assets/js/tools/layout/terrain-heights.js';
import { groundHit, inSight } from '../assets/js/tools/layout/terrain-ray.js';
import { cameraFrame, pointOnCanvas, rayThrough } from '../assets/js/tools/layout/terrain-camera.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import { terrainScene } from '../assets/js/tools/layout/terrain-scene.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
// A round hill in the middle of a plane that rises to the east.
const groundAt = (x, y) => 20 * Math.exp(-(x * x + y * y) / 900) + x * 0.05;
const scene = { width: 200, height: 160, low: -8, high: 21, raisedHigh: 21, groundAt };
const view = { azimuth: 0.54, pitch: 0.5, zoom: 1.4, target: [0, 0] };

test('the probe finds the ground that is seen under a pixel', () => {
  const frame = cameraFrame(view, scene, 0.8, 1200, 700);
  for (const at of [[600, 350], [420, 400], [760, 300], [600, 250]]) {
    const point = groundHit(scene, frame.camera, rayThrough(frame, at));
    assert.ok(point, `nothing at ${at}`);
    near(point[2], groundAt(point[0], point[1]));
    const [x, y] = pointOnCanvas(frame, point);
    near(x, at[0], 0.01); near(y, at[1], 0.01);
    assert.ok(inSight(scene, point, frame.camera), 'the ground that was hit is in sight');
  }
});

test('the probe gives nothing off the block and on its cut side', () => {
  const frame = cameraFrame(view, scene, 0.8, 1200, 700);
  assert.equal(groundHit(scene, frame.camera, rayThrough(frame, [4, 4])), null);
  assert.equal(groundHit(scene, [0, -300, -6], [0, 1, 0]), null);
  assert.equal(groundHit(scene, [0, 0, 60], [0, 0, 1]), null);
  assert.deepEqual(groundHit(scene, [0, 0, 60], [0, 0, -1]).map((value) => +value.toFixed(6)), [0, 0, 20]);
});

test('a hill hides what is behind it', () => {
  const camera = [0, -150, 12];
  assert.equal(inSight(scene, [0, 60, groundAt(0, 60)], camera), false);
  assert.equal(inSight(scene, [0, -40, groundAt(0, -40)], camera), true);
  assert.equal(inSight(scene, [0, 60, groundAt(0, 60)], [0, -40, 200]), true);
});

test('contour lines have a round step and are neither too few nor too many', () => {
  assert.deepEqual([3, 9, 12, 25, 60, 130, 240].map(contourStep), [0.25, 1, 1, 2, 5, 10, 20]);
  for (let relief = 2; relief < 5000; relief *= 1.07) {
    const lines = relief / contourStep(relief);
    assert.ok(lines >= 5.5 && lines <= 14, `${lines} lines for ${relief} m`);
  }
  assert.equal(contourStep(0), 0.25);
});

test('the marks are the top, the bottom and points spread over the plots', () => {
  const plots = [[[-60, -50], [60, -50], [60, 50], [-60, 50]], [[70, -40], [95, -40], [95, 40], [70, 40]]];
  const marks = heightMarks(plots, groundAt);
  assert.deepEqual(marks.map(({ kind }) => kind).slice(0, 3), ['high', 'low', 'spot']);
  near(marks[0].point[2], 20, 0.05);
  const lowest = Math.min(...Array.from({ length: 121 }, (_, i) => [[i - 60, -50], [i - 60, 50], [-60, i / 1.2 - 50]]).flat().map(([x, y]) => groundAt(x, y)));
  near(marks[1].point[2], lowest, 0.05);
  const inPlot = ([x, y]) => (Math.abs(x) <= 60 && Math.abs(y) <= 50) || (x >= 70 && x <= 95 && Math.abs(y) <= 40);
  for (const { point } of marks) { assert.ok(inPlot(point), `${point}`); near(point[2], groundAt(point[0], point[1])); }
  assert.ok(marks.slice(0, 8).some(({ point }) => point[0] >= 70), 'both plots have marks');
  for (const [i, a] of marks.entries()) for (const b of marks.slice(i + 1)) assert.ok(Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]) > 5);
  assert.deepEqual(heightMarks([], groundAt), []);
});

test('labels never touch each other or the controls', () => {
  const boxes = [[0, 0, 50, 20], [40, 10, 90, 30], [60, 0, 110, 20], [200, 0, 250, 20], [400, 0, 450, 20]];
  assert.deepEqual(thinned(boxes), [0, 2, 3, 4]);
  assert.deepEqual(thinned(boxes, { gap: 20 }), [0, 3, 4]);
  assert.deepEqual(thinned(boxes, { taken: [[210, 0, 300, 40]] }), [0, 2, 4]);
  assert.deepEqual(thinned(boxes, { most: 2 }), [0, 2]);
});

test('the label of the probe stays on the canvas and off the pin', () => {
  const size = [80, 40], canvas = [600, 400];
  assert.deepEqual(besidePoint([300, 200], size, canvas), [316, 144]);
  for (const at of [[2, 2], [598, 2], [2, 398], [598, 398], [300, 5]]) {
    const [x, y] = besidePoint(at, size, canvas);
    assert.ok(x >= 6 && y >= 6 && x + 80 <= 594 && y + 40 <= 394, `${at}: ${x}, ${y}`);
  }
  assert.deepEqual(besidePoint([300, 200], size, canvas, [[310, 100, 420, 190]]), [204, 144]);
});

test('a comparison agrees with the elevations on show', () => {
  const { rise, across, slope } = comparison([0, 0, 1.04], [30, 40, 4.26], 200);
  assert.equal(rise, 3.3);             // 204,3 − 201,0
  near(across, 50); near(slope, 6.44);
  assert.equal(comparison([0, 0, 1], [0, 0, 1]).slope, 0);
});

test('the scene tells the elevation of its zero', () => {
  const terrain = createTerrain([0, 0, 40, 20], 2, 2, [100, 102, 104, 100, 102, 104, 100, 102, 104]);
  const { origin, groundAt: at } = terrainScene(terrain, { roads: [], sites: [], equipment: [], tables: [], tilt: 0, removed: new Set() });
  assert.deepEqual(origin, [20, 10, 102]);
  near(origin[2] + at(10, 0), 103);
});
