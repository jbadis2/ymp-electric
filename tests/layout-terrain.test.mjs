import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain, tableSurface, heightFromProject } from '../assets/js/tools/layout/terrain.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';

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
  near(surface(corners[0]), 3.4);
});

test('mount height is backward compatible and accepts zero', () => {
  assert.equal(heightFromProject(undefined), 0.8);
  assert.equal(heightFromProject('1.2'), 0.8);
  assert.equal(heightFromProject(-1), 0.8);
  assert.equal(heightFromProject(0), 0);
  assert.equal(heightFromProject(1.2), 1.2);
});
