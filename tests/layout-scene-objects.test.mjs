import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import { terrainDesign, terrainScene, TERRAIN_VERTEX_BYTES } from '../assets/js/tools/layout/terrain-scene.js';
import { fenceSpans, gatedFence } from '../assets/js/tools/layout/scene-roads.js';
import { GATE_POST, gateLines, gateOnBoundary, OBJECT_SPECS, OBJECT_TYPES } from '../assets/js/tools/layout/site-objects.js';
import { newStorageItem } from '../assets/js/tools/layout/storage.js';

const origin = [22.42, 39.62], frame = localFrame(...origin), geo = (p) => frame.toLonLat(...p);
const near = (a, b, tolerance, note = '') => assert.ok(Math.abs(a - b) <= tolerance, `${note} ${a} vs ${b}`);
const plot = [[-60, -40], [60, -40], [60, 40], [-60, 40]];
const designOf = (state = {}) => terrainDesign({ sites: [plot.map(geo)], roads: [], origin, removed: new Set(), ...state }, null, { inverters: [] }, frame);
const terrainOver = ([w, s, e, n], height = () => 7, steps = 40) => {
  const heights = [];
  for (let j = 0; j <= steps; j++) for (let i = 0; i <= steps; i++) heights.push(height([w + (e - w) * i / steps, s + (n - s) * j / steps]));
  return createTerrain([w, s, e, n], steps, steps, heights);
};
const vertices = (bytes) => {
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  return Array.from({ length: bytes.length / TERRAIN_VERTEX_BYTES }, (_, i) => ({ p: [...floats.subarray(i * 5, i * 5 + 3)], material: bytes[i * 20 + 18] }));
};
/** The points an item adds to its scene, on the plane and in elevation. */
function meshOf(item, height, state = {}) {
  const design = { ...designOf({ storage: [item], ...state }), sites: [], gates: [] }, terrain = terrainOver(design.bounds, height);
  const plain = terrainScene(terrain, { ...design, objects: [] }), scene = terrainScene(terrain, design), count = plain.triangles.length;
  // the ground, roads and tables come first and are the same
  assert.deepEqual(scene.triangles.subarray(0, count), plain.triangles, item.type);
  return { terrain, scene, points: vertices(scene.triangles.subarray(count)).map(({ p, material }) => ({ p: p.map((value, k) => value + scene.origin[k]), material })) };
}
const itemOf = (type, size = {}, at = [0, 0]) => {
  const item = newStorageItem(1, type, geo(at), size);
  return type === 'gate' ? gateOnBoundary(item, geo([10, -40]), [plot.map(geo)]) : { ...item, rotation: 25 };
};
const sizesOf = (type) => {
  const { limits, option } = OBJECT_SPECS[type], end = (k) => Object.fromEntries(Object.entries(limits).map(([key, range]) => [key, range[k]]));
  return [{ ...end(0), ...(option && { option: option[0] }) }, {}, { ...end(1), ...(option && { option: option[1] }) }];
};
// how far parts reach past the ground of the item: gravel, step, cage, arms; and over its height: the aerial, the lamp of the gate
const REACH = { camera: 0.35, light: 0.8, rod: 0.05, weather: 0.1, control: 1.3, fire: 0.05, tank: 1.1, gate: 0.45 };
const OVER = { control: 0.8, gate: 0.4 };

test('3D: every object at its smallest, usual and largest size keeps to its ground and its height', () => {
  for (const type of OBJECT_TYPES) for (const size of sizesOf(type)) {
    const item = itemOf(type, size), { points } = meshOf(item), a = item.rotation * Math.PI / 180, [x, y] = frame.toLocal(...item.point), name = `${type} ${JSON.stringify(size)}`;
    assert.ok(points.length > 100, name);
    assert.ok(points.every(({ p }) => p.every(Number.isFinite)), name);
    const run = type === 'gate' && item.option === 1 ? item.length : 0;       // the rail it slides away on
    let top = -Infinity;
    for (const { p } of points) {
      const u = (p[0] - x) * Math.cos(a) + (p[1] - y) * Math.sin(a), v = (p[1] - y) * Math.cos(a) - (p[0] - x) * Math.sin(a);
      assert.ok(u > -item.length / 2 - REACH[type] && u < item.length / 2 + run + REACH[type], `${name} u ${u}`);
      assert.ok(Math.abs(v) < item.width / 2 + REACH[type], `${name} v ${v}`);
      top = Math.max(top, p[2] - 7);
    }
    assert.ok(top > item.height - 0.05 && top < item.height + (OVER[type] ?? 0.05), `${name}: ${top} m tall`);
  }
});

test('3D: objects stand upright on slopes and bumps: the foot reaches the lowest ground, the floor is over the highest', () => {
  for (const height of [([x, y]) => 0.12 * x - 0.08 * y, ([x, y]) => Math.sin(x * 0.4) * Math.cos(y * 0.35)]) for (const type of OBJECT_TYPES) {
    const item = itemOf(type), { points, terrain } = meshOf(item, height);
    assert.ok(points.every(({ p }) => p.every(Number.isFinite)), type);
    const over = points.map(({ p }) => p[2] - terrain.height(p));
    assert.ok(Math.min(...over) < 0, `${type} floats`);
    // of those without pipes and conductors into the earth, nothing but the concrete base goes under the ground
    if (['camera', 'light', 'weather', 'fire'].includes(type)) assert.ok(points.every(({ material }, i) => over[i] > -0.03 || material === 13 || material === 18), type);
  }
});

test('3D: a camera cannot walk into a house or a tank, and passes beside a mast', () => {
  const items = [itemOf('control'), { ...itemOf('camera', {}, [20, 0]), id: 2 }, { ...itemOf('tank', {}, [-20, 0]), id: 3 }];
  const design = designOf({ storage: items }), { things } = terrainScene(terrainOver(design.bounds), design), width = ({ corners }) => Math.max(...corners.map(([x]) => x)) - Math.min(...corners.map(([x]) => x));
  assert.equal(things.length, 3);
  assert.ok(width(things[0]) > 5 && width(things[1]) < 0.4);
  near(width(things[2]), 4, 0.1);
});

test('3D: batteries stay batteries, and a park without objects is drawn as if there were none to draw', () => {
  const battery = newStorageItem(7, 'container', geo([0, 0])), design = designOf({ storage: [battery, { ...itemOf('tank', {}, [20, 0]), id: 8 }] });
  assert.deepEqual([design.storage.map(({ type }) => type), design.objects.map(({ type }) => type)], [['container'], ['tank']]);
  const only = designOf({ storage: [battery] }), { objects, gates, ...old } = only, terrain = terrainOver(only.bounds);
  assert.deepEqual([objects, gates], [[], []]);
  assert.deepEqual(terrainScene(terrain, only).triangles, terrainScene(terrain, old).triangles);
});

test('3D: hundreds of masts stay light', () => {
  const many = Array.from({ length: 400 }, (_, i) => newStorageItem(i, ['camera', 'light', 'rod', 'weather'][i % 4], geo([(i % 20) * 5 - 50, Math.floor(i / 20) * 3.5 - 35])));
  const design = designOf({ storage: many }), terrain = terrainOver(design.bounds);
  const bytes = terrainScene(terrain, design).triangles.length - terrainScene(terrain, { ...design, objects: [] }).triangles.length;
  assert.ok(bytes < 14e6, `${bytes}`);
});

/* ── the fence and the gate ── */
const across = (y0, y1, x0, x1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const gateAt = (at, size = {}, ring = plot) => gateOnBoundary(newStorageItem(1, 'gate', geo(at), size), geo(at), [ring.map(geo)]);
const fenceOf = (ring, roads, ...items) => gatedFence(ring, roads, gateLines(items, frame.toLocal));
const total = (spans) => spans.reduce((sum, { length }) => sum + length, 0);

test('fence: it ends at the posts of a gate and goes on everywhere else', () => {
  const half = 3 + GATE_POST, spans = fenceOf(plot, [], gateAt([10, -40]));
  near(total(spans), 400 - 2 * half, 1e-6);
  const front = spans.filter(({ a, b }) => Math.abs(a[1] + 40) < 1e-6 && Math.abs(b[1] + 40) < 1e-6);
  assert.deepEqual(front.map(({ ends }) => ends), [[null, 'gate'], ['gate', null]]);
  near(front[0].b[0], 10 - half, 1e-3);
  near(front[1].a[0], 10 + half, 1e-3);
  // the other way around, and with the gate right beside the first corner
  near(total(fenceOf([...plot].reverse(), [], gateAt([10, -40]))), 400 - 2 * half, 1e-6);
  const corner = fenceOf(plot, [], gateAt([-60, -39.9]));
  near(total(corner), 400 - 2 * half, 1e-3);
  assert.ok(corner.every(({ length }) => length > 0.02));
});

test('fence: a gate on a road closes its opening, whichever of them is the wider', () => {
  for (const [length, wide] of [[4, 7], [8, 5], [6, 5.4]]) {
    const road = across(-60, -20, 10 - wide / 2, 10 + wide / 2), spans = fenceOf(plot, [road], gateAt([10, -40], { length }));
    near(total(spans), 400 - length - 2 * GATE_POST, 1e-6, `gate ${length} on a road of ${wide}`);
    assert.ok(spans.every(({ ends }) => !ends.includes('open')));
  }
  // off the middle of the road too, and in two pieces of asphalt
  near(total(fenceOf(plot, [across(-60, -20, 6, 9), across(-60, -20, 9, 12)], gateAt([11, -40]))), 400 - 6.4, 1e-6);
});

test('fence: another road keeps its own opening, and a road along the edge gets no fence on it', () => {
  const road = across(-60, -20, -32, -27), spans = fenceOf(plot, [road], gateAt([10, -40]));
  near(total(spans), 400 - 6.4 - 5.5, 1e-6);
  assert.equal(spans.filter(({ ends }) => ends.includes('open')).length, 2);
  // the same places as without the gate
  const [, second] = fenceSpans(plot[0], plot[1], [road]);
  assert.ok(spans.some(({ a }) => Math.abs(a[0] + 60 - second[0]) < 1e-6));
  const along = fenceOf(plot, [across(-42.5, -37.5, -80, 80)], gateAt([10, -40]));
  assert.ok(along.every(({ a, b }) => Math.abs(a[1] - b[1]) > 1 || Math.abs(a[1] + 40) > 1));
});

test('fence: a gate across a gentle curve leaves no hole beside it', () => {
  const ring = Array.from({ length: 120 }, (_, i) => { const a = 2 * Math.PI * i / 120; return [40 * Math.cos(a), 40 * Math.sin(a)]; }), gate = gateAt([41, 0.6], {}, ring);
  const spans = fenceOf(ring, [], gate), [{ a, b }] = gateLines([gate], frame.toLocal), ends = spans.flatMap((s) => [s.ends[0] === 'gate' && s.a, s.ends[1] === 'gate' && s.b].filter(Boolean));
  assert.equal(ends.length, 2);
  for (const post of [a, b]) assert.ok(Math.min(...ends.map((p) => Math.hypot(p[0] - post[0], p[1] - post[1]))) < 0.05);
  // the rest is one unbroken line
  const chain = spans.flatMap((s) => [s.a, s.b]);
  assert.equal(chain.filter((p) => chain.filter((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.03).length < 2).length, 2);
});
