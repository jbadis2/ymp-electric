import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain, tableSurface, heightFromProject } from '../assets/js/tools/layout/terrain.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { terrainScene, TERRAIN_VERTEX_BYTES } from '../assets/js/tools/layout/terrain-scene.js';
import { RACK_MATERIAL } from '../assets/js/tools/layout/scene-tables.js';
import { terrainRenderer } from '../assets/js/tools/layout/terrain-render.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test('2P preview preserves the physical tilt and the common plane of both panels', () => {
  const p = { ...DEFAULTS, cols: 10, stack: 2, azimuth: 36, pitch: 8 };
  const site = [[-18, -18], [18, -18], [18, 18], [-18, 18]];
  const { tables, geom } = fill(site, [], p);
  const table = tables[0];
  assert.equal(table.modules.length, 20);
  const ground = createTerrain([-18, -18, 18, 18], 1, 1, [12, 12, 12, 12]);
  const surface = tableSurface(table.corners, p.tilt, 0.8, ground);
  near(surface(table.corners[0]), 12.8);
  near(surface(table.corners[3]) - surface(table.corners[0]), geom.h);
  near(surface(table.modules[0].corners[1]), surface(table.modules[9].corners[0]));
  assert.ok(surface(table.modules[10].corners[0]) > surface(table.modules[0].corners[3]));
});

test('clearance includes a high point inside the table and uses the same terrain triangles', () => {
  const ground = createTerrain([0, 0, 2, 2], 2, 2, [0, 0, 0, 0, 4, 0, 0, 0, 0]);
  const corners = [[0.25, 0.25], [1.75, 0.25], [1.75, 1.75], [0.25, 1.75]];
  const tilt = 20;
  const surface = tableSurface(corners, tilt, 0.8, ground);
  near(ground.height([0.75, 0.25]), 1);
  near(ground.height([0.25, 0.75]), 1);
  near(surface([1, 1]), 4.8);
  near(surface(corners[3]) - surface(corners[0]), 1.5 * Math.tan(tilt * Math.PI / 180));
});

test('clearance uses the intersection of table and ground at the footprint edges', () => {
  const ground = createTerrain([0, 0, 2, 2], 2, 2, [0, 0, 0, 0, 4, 0, 0, 0, 0]);
  const corners = [[0.10, 0.6], [0.75, 0.6], [0.75, 1.40], [0.10, 1.40]];
  const surface = tableSurface(corners, 0, 0.4, ground);
  near(surface([0.75, 1]), 3.4);   // the clearance holds at the highest ground under the table
});

test('mount height is backward compatible and accepts zero', () => {
  assert.equal(heightFromProject(undefined), 0.8);
  assert.equal(heightFromProject('1.2'), 0.8);
  assert.equal(heightFromProject(-1), 0.8);
  assert.equal(heightFromProject(0), 0);
  assert.equal(heightFromProject(1.2), 1.2);
});

test('packed mesh keeps the panel footprint and lifts rails and post tops together', () => {
  const corners = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const terrain = createTerrain([-1, -1, 3, 3], 1, 1, [5, 5, 5, 5]);
  const scene = terrainScene(terrain, {
    roads: [], sites: [], equipment: [], tilt: 0, removed: new Set(['removed']),
    tables: [{ corners, modules: [{ key: 'preview', corners }, { key: 'removed', corners }] }],
  });
  const { triangles } = scene;
  assert.equal(triangles.length % TERRAIN_VERTEX_BYTES, 0);
  const floats = new Float32Array(triangles.buffer);
  const vertices = Array.from({ length: triangles.length / TERRAIN_VERTEX_BYTES }, (_, i) => {
    const offset = i * TERRAIN_VERTEX_BYTES;
    const [x, y, z] = floats.subarray(offset / 4, offset / 4 + 3);
    return { x, y, z, lifted: triangles[offset + 15], material: triangles[offset + 18] };
  });
  const pane = vertices.filter(({ material }) => material === 2 || material === 3);
  assert.deepEqual(pane.map(({ x, y }) => [x + 1, y + 1]), [0, 1, 2, 0, 2, 3].map((i) => corners[i]));
  assert.ok(pane.every(({ z, lifted }) => z === 0 && lifted === 255));
  const rack = vertices.filter(({ x, y, material }) => material === RACK_MATERIAL.steel && Math.abs(x) < 1 && Math.abs(y) < 1);
  assert.ok(rack.some(({ z, lifted }) => z === 0 && lifted === 0));
  assert.ok(rack.some(({ z, lifted }) => z < 0 && lifted === 255));
});

test('racks: removed modules leave a hole, everything hangs under the glass and stands on the ground', () => {
  const p = { ...DEFAULTS, cols: 10, stack: 2, pitch: 8 };
  const { tables: [table] } = fill([[-18, -18], [18, -18], [18, 18], [-18, 18]], [], p);
  const terrain = createTerrain([-18, -18, 18, 18], 2, 2, [0, 0.6, 1.2, 0, 0.6, 1.2, 0, 0.6, 1.2]);
  const mesh = (removed) => {
    const { triangles } = terrainScene(terrain, { roads: [], sites: [], equipment: [], tilt: p.tilt, removed: new Set(removed), tables: [table] });
    const floats = new Float32Array(triangles.buffer, triangles.byteOffset, triangles.length / 4);
    const origin = terrain.height([0, 0]);
    return Array.from({ length: triangles.length / TERRAIN_VERTEX_BYTES }, (_, i) => ({
      x: floats[i * 5], y: floats[i * 5 + 1], z: floats[i * 5 + 2] + origin,
      lifted: triangles[i * 20 + 15] === 255, material: triangles[i * 20 + 18],
    }));
  };
  const of = (vertices, ...kinds) => vertices.filter(({ material }) => kinds.includes(material));
  const whole = mesh([]), holed = mesh([table.modules[3].key, table.modules[4].key]);
  assert.equal(of(whole, 2, 3).length, 20 * 6);
  assert.equal(of(holed, 2, 3).length, 18 * 6);
  assert.equal(of(whole, RACK_MATERIAL.backing).length, 6);
  assert.equal(of(holed, RACK_MATERIAL.backing).length, 0, 'nothing closes the hole');
  assert.equal(of(holed, RACK_MATERIAL.steel).length, of(whole, RACK_MATERIAL.steel).length, 'the rack stays');
  const top = tableSurface(table.corners, p.tilt, 0, terrain);
  for (const { x, y, z, lifted } of of(whole, RACK_MATERIAL.steel, RACK_MATERIAL.frame, RACK_MATERIAL.backing)) {
    if (lifted) assert.ok(z <= top([x, y]) + 1e-3, 'under the glass');
    else assert.ok(Math.abs(z - terrain.height([x, y])) < 1e-3, 'on the ground');
  }
});

test('the renderer changes clearance without uploading either mesh buffer again', (context) => {
  const events = [];
  const gl = new Proxy({
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_, name) => name,
    isContextLost: () => false,
    bufferData: (...args) => events.push(['buffer', args[1].length]),
    uniform1f: (...args) => events.push(args),
    drawArrays: (...args) => events.push(['vertices', args[2]]),
  }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  globalThis.window = { devicePixelRatio: 1 };
  context.after(() => { delete globalThis.window; });
  const canvas = {
    getContext: () => gl,
    getBoundingClientRect: () => ({ width: 600, height: 400 }),
  };
  const renderer = terrainRenderer(canvas);
  const triangles = new Uint8Array(3 * TERRAIN_VERTEX_BYTES), lines = new Uint8Array(2 * TERRAIN_VERTEX_BYTES);
  renderer.setScene({ triangles, lines, width: 8, height: 6, low: -2, high: 1, raisedHigh: 3 });
  const camera = { azimuth: 0, pitch: 0.6, zoom: 1 };
  renderer.draw(camera, 0.8);
  renderer.draw(camera, 1.4);
  assert.deepEqual(events.filter(([key]) => key === 'buffer'), [['buffer', triangles.length], ['buffer', lines.length]]);
  assert.deepEqual(events.filter(([key]) => key === 'clearance'), [['clearance', 0.8], ['clearance', 1.4]]);
  assert.deepEqual(events.filter(([key]) => key === 'vertices').map(([, count]) => count), [3, 2, 3, 2]);
});
