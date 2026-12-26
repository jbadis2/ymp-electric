import { test } from 'node:test';
import assert from 'node:assert/strict';
import { electricalObstacles, followGates, gateBeside, ground, nearestGate, onRoad, placeGate, placeItem, roadThrough } from '../assets/js/tools/layout/object-placement.js';
import { newStorageItem, storageUnder } from '../assets/js/tools/layout/storage.js';
import { GATE_POST } from '../assets/js/tools/layout/site-objects.js';
import { newSubstation } from '../assets/js/tools/layout/substation.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';

const frame = localFrame(23.9, 38.4), geo = (x, y) => frame.toLonLat(x, y), xy = (item) => frame.toLocal(...item.point);
const near = (a, b, tolerance = 2e-3) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≈ ${b}`);
const at = (item, x, y) => { const p = xy(item); near(p[0], x); near(p[1], y); };
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => geo(...p));
const make = (type, x, y, size = {}, id = 0) => newStorageItem(id, type, geo(x, y), size);
/** A straight road between two points of the plane. */
const road = (a, b, width) => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(-(b[1] - a[1]) / d) * width / 2, ((b[0] - a[0]) / d) * width / 2];
  return { width, axis: [a, b].map((p) => geo(...p)), body: [[[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]].map((p) => geo(...p))] };
};
const plot = box(-50, -30, 50, 30), sites = [plot];

test('equipment is pushed beside what stands there; on a road it is refused', () => {
  const station = newSubstation(3, geo(0, 0), { kva: 1600 }), obstacles = electricalObstacles({ substations: [station], inverters: [{ id: 1, point: geo(20, 0) }, { id: 2 }], acPoint: geo(30, 0) }, () => 90);
  assert.deepEqual(obstacles.map(({ id, kind, rotation }) => [id, kind, rotation]), [['substation:3', 'substation', station.rotation], ['inverter:1', 'inverter', 90], ['outlet', 'outlet', 90]]);
  for (const type of ['camera', 'weather', 'control', 'light', 'rod', 'fire', 'tank']) for (const x of [0, 20, 30]) {
    const { item } = placeItem(make(type, 0, 0), geo(x + 0.2, 0.1), { obstacles });
    assert.deepEqual(storageUnder(item, obstacles), [], `${type} at ${x}`);
  }
  // a battery too stands clear of the substation
  assert.deepEqual(storageUnder(placeItem(make('container', 0, 0), geo(0, 0), { obstacles }).item, obstacles), []);
  const beside = placeItem(make('container', 0, 0), geo(0, 0), { others: [make('tank', 0, 0, {}, 7)] }).item;
  assert.ok(Math.hypot(...xy(beside)) > 2);

  const roads = [road([-50, 0], [50, 0], 4)];
  assert.deepEqual(placeItem(make('camera', 0, 0), geo(5, 1.9), { roads }), { why: 'road' });
  assert.ok(placeItem(make('camera', 0, 0), geo(5, 2.31), { roads }).item, 'right beside the asphalt');
  assert.ok(placeItem(make('container', 0, 0), geo(5, 0), { roads }).item, 'the batteries know no roads');
  assert.equal(onRoad(make('tank', 0, 3.9), roads), true);
  assert.equal(onRoad(make('tank', 0, 4.01), roads), false);
});

test('a road through the boundary: its axis and the opening it needs', () => {
  const find = (...list) => roadThrough(geo(3, -29), sites, list, 3);
  let found = find(road([0, -60], [0, 0], 5));
  at(found, 0, -30); assert.equal(found.opening, 5);
  assert.equal(find(road([0, -60], [0, 0], 5.2)).opening, 5.5, 'rounded up to half a metre');
  assert.equal(find(road([0, -60], [0, 0], 2)).opening, 3, 'never under the least');
  assert.equal(find(road([0, -30], [0, 0], 5)).opening, 5, 'it may end on the boundary');
  found = find(road([-30, -60], [30, 0], 4));
  at(found, 0, -30); assert.equal(found.opening, 6, 'at 45° the asphalt is wider there');
  assert.equal(find(road([-40, -30], [40, -30], 4)), null, 'along the boundary');
  assert.equal(find(road([20, -60], [20, 0], 4)), null, 'too far');
  assert.equal(find(road([0, -20], [0, 0], 4)), null, 'inside the plot');
});

test('a gate stands on the boundary, takes the opening of a road, and is refused where something is', () => {
  const gate = make('gate', 0, 0), roads = [road([0, -60], [0, 0], 7)];
  assert.deepEqual(placeGate(gate, geo(0, 0), {}), { why: 'site' });
  let { item } = placeGate(gate, geo(10, -20), { sites });
  at(item, 10, -30); near(item.rotation, 0);
  ({ item } = placeGate(gate, geo(49, 29), { sites }));
  assert.ok(Math.min(50 - Math.abs(xy(item)[0]), 30 - Math.abs(xy(item)[1])) < 1e-3, 'beside a corner still on the boundary');
  ({ item } = placeGate(gate, geo(4, -28), { sites, roads, reach: 3, fit: true }));
  at(item, 0, -30); assert.equal(item.length, 7);
  ({ item } = placeGate(gate, geo(4, -28), { sites, roads, reach: 3 }));
  at(item, 0, -30); assert.equal(item.length, 6, 'its own opening is kept');
  assert.deepEqual(placeGate({ ...gate, length: 14 }, geo(0, 0), { sites: [box(0, 0, 10, 10)] }), { why: 'noFit' });
  const others = [make('tank', 10, -28.5, {}, 5)];
  assert.equal(placeGate(gate, geo(12, -30), { sites, others }).why.id, 5);
  // the posts count: 3 + 0.2 m from the middle
  const mast = [make('camera', 20 + 3 + GATE_POST + 0.25, -30, {}, 6)];
  assert.equal(placeGate(gate, geo(20, -30), { sites, others: mast }).why?.id, 6);
  assert.equal(ground(gate).length, 6 + 2 * GATE_POST);
  assert.equal(ground(others[0]), others[0]);
});

test('the nearest free place of the boundary, and a copy a metre beside', () => {
  const gate = placeGate(make('gate', 0, 0), geo(0, -30), { sites }).item;
  const free = nearestGate(make('gate', 0, 0, {}, 1), geo(0, -30), { sites, others: [gate] });
  near(xy(free)[1], -30);
  assert.deepEqual(storageUnder(ground(free), [ground(gate)]), []);
  const copy = gateBeside(gate, { sites, others: [gate] }), gap = Math.abs(xy(copy)[0]) - 6 - 2 * GATE_POST;
  near(xy(copy)[1], -30);
  assert.ok(gap > 0.9 && gap < 2.1, `gap ${gap}`);
  assert.equal(nearestGate(gate, geo(0, 0), { sites: [] }), null);
  assert.equal(nearestGate({ ...gate, length: 14 }, geo(0, 0), { sites: [box(0, 0, 8, 8)] }), null);
});

test('the gates follow the boundary and leave with it; nothing else moves', () => {
  const mast = make('camera', 5, 5, {}, 1), items = [placeGate(make('gate', 0, 0), geo(10, -30), { sites }).item, mast];
  assert.equal(followGates(items, sites), items, 'nothing moved: the same list');
  const moved = [[[-50, -30], [50, -36], [50, 30], [-50, 30]].map((p) => geo(...p))], out = followGates(items, moved);
  assert.equal(out[1], mast);
  near(out[0].rotation, (Math.atan2(-6, 100) * 180) / Math.PI);
  assert.equal(followGates(out, moved), out);
  assert.deepEqual(followGates(items, []), [mast]);
  assert.deepEqual(followGates(items, [box(0, 0, 4, 4)]), [mast], 'no side wide enough');
  // another side of the plot dragged: the gate stays exactly where it was
  assert.equal(followGates(items, [box(-50, -30, 70, 44)]), items);
  // across a gentle curve of short sides it stands still too
  const ring = Array.from({ length: 90 }, (_, i) => geo(60 * Math.cos((i * Math.PI) / 45), 60 * Math.sin((i * Math.PI) / 45)));
  for (let a = 0; a < 6.2; a += 0.37) {
    const curve = [placeGate(make('gate', 0, 0), geo(60 * Math.cos(a), 60 * Math.sin(a)), { sites: [ring] }).item];
    assert.ok(curve[0]);
    assert.equal(followGates(curve, [ring]), curve, `at ${a}`);
  }
});

test('a gate on an edge that two plots share stays as it is, and stays when one of them goes', () => {
  const two = [box(-50, -30, 0, 30), box(0, -30, 50, 30)];
  for (let y = -20; y <= 20; y += 2.7) {
    const items = [placeGate(make('gate', 0, 0), geo(0, y), { sites: two }).item];
    assert.equal(followGates(items, two, [], two), items);
    for (const left of two) { const [gate] = followGates(items, [left], [], two); at(gate, 0, y); }
  }
});
