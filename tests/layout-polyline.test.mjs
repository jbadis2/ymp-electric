import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polylineGeometry, clearStation } from '../assets/js/tools/layout/polyline.js';
import { parseElectrical, placeInverters, snapInverterToAxis, axisGeometry, packInverterRun } from '../assets/js/tools/layout/electrical.js';
import { optimizeDCPositions } from '../assets/js/tools/layout/inverter-dc-placement.js';
import { shiftAlongAxis } from '../assets/js/tools/layout/electrical-selection.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';

const round = (value) => Math.round(value * 1e4) / 1e4 + 0;
const pt = (point) => point.map(round);
const L = [[0, 0], [10, 0], [10, 10]];
const frame = localFrame(22.5, 39.6);
const ll = (x, y) => frame.toLonLat(x, y);
const local = (point) => pt(frame.toLocal(...point));

test('a polyline measures stations along it, with the nearest point and a signed offset', () => {
  const line = polylineGeometry(L);
  assert.equal(line.length, 20);
  assert.deepEqual(line.stations, [0, 10, 20]);
  assert.deepEqual(pt(line.pointAt(5)), [5, 0]);
  assert.deepEqual(pt(line.pointAt(15)), [10, 5]);
  assert.deepEqual(pt(line.pointAt(-3)), [0, 0]);
  assert.deepEqual(pt(line.pointAt(99)), [10, 10]);
  assert.deepEqual(line.tangentAt(3), [1, 0]);
  assert.deepEqual(line.tangentAt(12), [0, 1]);
  // left of the direction of travel is positive
  assert.deepEqual(line.coordinates([4, 2]).map(round), [4, 2]);
  assert.deepEqual(line.coordinates([12, 6]).map(round), [16, -2]);
  // outside the corner: the corner itself, at its distance
  assert.deepEqual(line.coordinates([13, -4]).map(round), [10, -5]);
  // beyond the ends the end segments continue straight
  assert.deepEqual(line.coordinates([-3, 1]).map(round), [-3, 1]);
  assert.deepEqual(line.coordinates([10, 14]).map(round), [24, 0]);
  // repeated points are dropped; one point or none is not a line
  assert.equal(polylineGeometry([[0, 0], [0, 0], [3, 4]]).vertices.length, 2);
  assert.equal(polylineGeometry([[1, 1], [1, 1]]), null);
  assert.equal(polylineGeometry([[0, 0], [1, NaN]]), null);
});

test('after a sharp corner the next station keeps the spacing in a straight line too', () => {
  const line = polylineGeometry(L);
  assert.equal(clearStation(line, 12, 2, [line.pointAt(10)]), 12);           // straight: as asked
  const after = clearStation(line, 11, 2, [line.pointAt(9)]);                 // across the corner
  assert.ok(after > 11 && round(Math.hypot(...line.pointAt(after).map((v, i) => v - line.pointAt(9)[i]))) >= 2);
  assert.equal(clearStation(line, 19.5, 2, [line.pointAt(19)], 20), null);
  // a run of five, 2 m apart along the line and in a straight line
  const run = packInverterRun(line, 6, 20, 2, 5);
  assert.equal(run.length, 5);
  for (let i = 1; i < run.length; i++) {
    const [a, b] = [line.pointAt(run[i - 1]), line.pointAt(run[i])];
    assert.ok(run[i] - run[i - 1] >= 2 - 1e-9 && Math.hypot(b[0] - a[0], b[1] - a[1]) >= 2 - 1e-5);
  }
  assert.deepEqual(packInverterRun(polylineGeometry([[0, 0], [10, 0]]), 1, 10, 3, 9), [1, 4, 7, 10]);
});

test('the inverter line keeps every point; a two-point line is unchanged', () => {
  const points = [ll(0, 0), ll(10, 0), ll(10, 10)];
  assert.deepEqual(parseElectrical({ axis: points }).axis, points);
  assert.deepEqual(parseElectrical({ axis: points.slice(0, 2) }).axis, points.slice(0, 2));
  assert.deepEqual(parseElectrical({ axis: [points[0], points[0], points[1]] }).axis, points.slice(0, 2));
  assert.equal(parseElectrical({ axis: [points[0]] }).axis, null);
  assert.equal(parseElectrical({ axis: [points[0], [0, 100]] }).axis, null);
  const geometry = axisGeometry(points, frame);
  assert.equal(round(geometry.length), 20);
  assert.deepEqual(local(geometry.pointAt(15)), [10, 5]);
  assert.deepEqual(local(snapInverterToAxis(ll(13, 4), points, frame)), [10, 4]);
  assert.deepEqual(local(snapInverterToAxis(ll(-5, 1), points, frame)), [0, 0]);
});

test('inverters are placed along an L-shaped line, spaced along it and around the corner', () => {
  const axis = [ll(0, 0), ll(10, 0), ll(10, 10)];
  const placed = placeInverters(5, axis, 3, {}, frame).map(({ point }) => local(point));
  // centred: the run of five takes 12 m along the line and more around the corner
  for (let i = 1; i < placed.length; i++) {
    const d = Math.hypot(placed[i][0] - placed[i - 1][0], placed[i][1] - placed[i - 1][1]);
    assert.ok(d >= 3 - 1e-4, `inverters ${i - 1}–${i} are ${d} m apart`);
  }
  assert.ok(placed.some(([, y]) => y > 0.1) && placed.some(([x]) => x < 9.9), 'on both legs');
  // a pinned inverter at the corner: the others keep the spacing from it
  const pinned = placeInverters(3, axis, 3, { 1: ll(10, 0) }, frame).map(({ point }) => local(point));
  for (const i of [0, 2]) assert.ok(Math.hypot(pinned[i][0] - 10, pinned[i][1]) >= 3 - 1e-4);
  // a too short line shrinks the spacing until all fit (tight)
  const tight = placeInverters(12, axis, 3, {}, frame);
  assert.ok(tight.every(({ point, tight: t }) => point && t));
});

test('the DC optimizer and the group drag work on stations of a polyline', () => {
  const axis = [[0, 0], [10, 0], [10, 10]];
  // one string far up the second leg pulls its inverter there
  const entries = [{ inverter: 0, point: [5, 0], locked: false }];
  const routes = [{ inverter: 0, choices: [{ point: [12, 8], cost: 0 }] }];
  const [moved] = optimizeDCPositions(axis, entries, routes, 2);
  assert.ok(Math.abs(moved.point[0] - 10) < 1e-6 && Math.abs(moved.point[1] - 8) < 0.2, `at ${moved.point}`);
  // two inverters dragged 6 m along: around the corner, keeping their stations
  const shifted = shiftAlongAxis({ axis, points: [[6, 0], [8, 0]], spacing: 2, from: [0, 0], to: [6, 0] });
  assert.deepEqual(shifted.map(pt), [[10, 2], [10, 4]]);
});
