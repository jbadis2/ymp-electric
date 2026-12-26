import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { OBJECT_SPECS, OBJECT_TYPES, GATE_POST, gateGaps, gateLines, gateOnBoundary, objectPlan, objectSolids } from '../assets/js/tools/layout/site-objects.js';
import { freeStoragePoint, newStorageItem, parseStorageItem, storageFootprint, storageUnder, tablesOnStorage } from '../assets/js/tools/layout/storage.js';

const ORIGIN = [22.4, 39.6], frame = localFrame(...ORIGIN), at = (x, y) => frame.toLonLat(x, y);
const near = (a, b, d = 0.02, text = '') => assert.ok(Math.abs(a - b) <= d, `${text} ${a} for ${b}`);
const square = [[0, 0], [60, 0], [60, 40], [0, 40]].map((p) => at(...p));

test('each type has its usual size; only what the user may set changes, in its range', () => {
  for (const [i, type] of OBJECT_TYPES.entries()) {
    const item = newStorageItem(i, type, ORIGIN), { size, limits, option } = OBJECT_SPECS[type];
    assert.deepEqual([item.length, item.width, item.height], [size.length, size.width, size.height], type);
    assert.equal(item.option, option?.[2]);
    const big = parseStorageItem({ ...item, length: 999, width: 999, height: 999, option: 99 });
    for (const key of ['length', 'width', 'height']) if (key !== 'width' || type !== 'tank') assert.equal(big[key], limits[key]?.[1] ?? size[key], `${type} ${key}`);
    assert.equal(big.option, option?.[1]);
    assert.deepEqual(parseStorageItem(JSON.parse(JSON.stringify(item))), item);
  }
  const tank = parseStorageItem({ ...newStorageItem(1, 'tank', ORIGIN), length: 7 });
  assert.equal(tank.width, 7);
});

test('a battery keeps its sizes and carries no option', () => {
  const item = newStorageItem(1, 'container', ORIGIN, { length: 12.19, option: 3 });
  assert.deepEqual([item.length, item.width, item.height, item.option], [12.19, 2.44, 2.9, undefined]);
});

test('a round tank stands clear by its radius, not by its square', () => {
  const tank = newStorageItem(1, 'tank', at(0, 0)), other = (x, y, rotation = 0) => newStorageItem(2, 'tank', at(x, y), { rotation });
  assert.equal(storageUnder(tank, [other(3, 3)]).length, 0);           // squares of 4 m would overlap, circles do not
  assert.equal(storageUnder(tank, [other(2.7, 2.7)]).length, 1);
  assert.equal(storageUnder(tank, [other(0, 0)]).length, 1);
  const house = (x, y) => newStorageItem(3, 'control', at(x, y));
  assert.equal(storageUnder(tank, [house(4.6, 2.9)]).length, 0);       // past the corner of the house
  assert.equal(storageUnder(tank, [house(4.6, 1)]).length, 1);
  for (const [item, others] of [[tank, [other(1, 0.5)]], [tank, [house(2, 1)]], [house(0.3, 0), [tank]]]) {
    const point = freeStoragePoint(item, others);
    assert.equal(storageUnder({ ...item, point }, others).length, 0);
  }
  assert.equal(storageFootprint(tank).length, 32);
});

test('panels leave the ground of a tank, not its corners', () => {
  const table = (id, x, y) => ({ id, corners: [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] });
  const out = tablesOnStorage([table('in', 1, 0), table('corner', 1.6, 1.6), table('far', 9, 9)], [newStorageItem(1, 'tank', ORIGIN)], frame);
  assert.deepEqual([...out], ['in']);
});

test('a gate goes to the nearest place of the boundary, along it, looking out of the plot', () => {
  const gate = newStorageItem(1, 'gate', ORIGIN);
  for (const ring of [square, [...square].reverse()]) for (const [point, centre, angle] of [
    [[30, 5], [30, 0], 0], [[70, 20], [60, 20], 90], [[20, 44], [20, 40], 180], [[1, 1.5], [0, 3.2], -90], [[2, 0.1], [3.2, 0], 0],
  ]) {
    const set = gateOnBoundary(gate, at(...point), [ring]), [x, y] = frame.toLocal(...set.point);
    near(x, centre[0]); near(y, centre[1]);
    near(Math.abs(((set.rotation - angle + 540) % 360) - 180), 0, 0.05, 'angle');
  }
  assert.equal(gateOnBoundary(gate, ORIGIN, []), null);
  const small = [[0, 0], [5, 0], [5, 5], [0, 5]].map((p) => at(...p));
  assert.equal(gateOnBoundary(gate, at(2, 0), [small]), null);
});

test('a gate stands across a gentle curve of short sides', () => {
  const round = Array.from({ length: 120 }, (_, i) => { const a = (2 * Math.PI * i) / 120; return at(40 * Math.cos(a), 40 * Math.sin(a)); });
  const set = gateOnBoundary(newStorageItem(1, 'gate', ORIGIN), at(45, 0), [round]), [x, y] = frame.toLocal(...set.point);
  near(x, 40, 0.3); near(y, 0, 0.2);
  near(Math.abs(set.rotation), 90, 1);
});

test('the fence opens where a gate stands, and nowhere else', () => {
  const gate = gateOnBoundary(newStorageItem(1, 'gate', ORIGIN), at(30, 0), [square]), lines = gateLines([gate, newStorageItem(2, 'tank', ORIGIN)], frame.toLocal);
  assert.equal(lines.length, 1);
  const [[from, to]] = gateGaps([0, 0], [60, 0], lines);
  near(from, 30 - 3 - GATE_POST); near(to, 33 + GATE_POST);
  const [[back]] = gateGaps([60, 0], [0, 0], lines);
  near(back, 30 - 3 - GATE_POST);
  assert.deepEqual(gateGaps([60, 0], [60, 40], lines), []);
  assert.deepEqual(gateGaps([60, 40], [0, 40], lines), []);
});

test('symbols and solids stay within the size of the item', () => {
  for (const type of OBJECT_TYPES) for (const option of OBJECT_SPECS[type].option ? [1, 2] : [undefined]) {
    const item = newStorageItem(1, type, ORIGIN, { option }), plan = objectPlan(item), solids = objectSolids(item);
    assert.ok(plan.rings.length + plan.circles.length > 0, type);
    assert.ok([...plan.rings, ...plan.lines].flat(2).every(Number.isFinite) && plan.circles.every(({ r }) => r > 0), type);
    const top = Math.max(...solids.map(({ at: [, , z], size, h }) => z + (size ? size[2] : h)));
    near(top, item.height, 0.2, type);
    assert.ok(solids.every(({ size, r, h }) => (size ? size.every((v) => v > 0) : r > 0 && h > 0)), type);
  }
});

test('a type that is no type is dropped, whatever its name', () => {
  for (const type of ['toString', 'constructor', '__proto__', ['gate'], {}, null]) assert.equal(parseStorageItem({ id: 1, type, point: [23, 38] }), null);
});
