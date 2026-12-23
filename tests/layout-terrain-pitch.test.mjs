import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, autoPitch, fill, summary, tableGeom, validate } from '../assets/js/tools/layout/fill.js';
import { packGround, parseGround, rowSpacing, unpackGround } from '../assets/js/tools/layout/terrain-pitch.js';
import { createTerrain, tableSurface } from '../assets/js/tools/layout/terrain.js';

const LAT = 38, TAN = Math.tan((90 - LAT - 23.5) * Math.PI / 180);
const params = (more = {}) => {
  const p = { ...DEFAULTS, ...more };
  p.pitch = Math.ceil(autoPitch({ ...p, pitch: 1 }, LAT) * 100) / 100;
  return p;
};
const terrain = (height, half = 130, n = 26) => {
  const z = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) z.push(height(-half + 2 * half * i / n, -half + 2 * half * j / n));
  return { terrain: createTerrain([-half, -half, half, half], n, n, z), latitude: LAT };
};
const SITE = [[-95, -80], [80, -100], [100, 60], [20, 95], [-90, 70]];
const ZONE = [[-10, -5], [12, -8], [15, 12], [-8, 10]];
const place = (p, ground, site = SITE, zones = [ZONE]) => fill(site, zones, p, [], [site], true, ground);
const centres = ({ tables }) => tables.map(({ corners }) => [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2, corners[1][0] - corners[0][0]])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const CASES = {
  columns: { align: 'grid' }, full: { align: 'free' }, optimal: { align: 'opt' },
  sizes: { align: 'custom', tableSizes: [28, 14] }, continuous: { tableMode: 'row', align: 'grid' },
};
const hills = (x, y) => 6 * Math.sin(x / 45) * Math.cos(y / 38) + 0.04 * y - 0.02 * x;

/** Independent check: walk from front edges to the noon sun and look for a table above the ray. */
function deepestShade({ tables, geom }, p, ground, step = 1) {
  const planes = tables.map(({ corners }) => ({ corners, z: tableSurface(corners, p.tilt, 0.8, ground.terrain) }));
  const A = p.azimuth * Math.PI / 180, r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
  const uv = ([x, y]) => [x * r[0] + y * r[1], x * b[0] + y * b[1]];
  const boxes = planes.map(({ corners, z }) => { const [u0, v0] = uv(corners[0]), [u1, v1] = uv(corners[2]); return { u0, v0, u1, v1, z }; });
  let deepest = -Infinity;
  for (const { corners, z } of planes) {
    const [p0, p1] = corners, n = Math.max(1, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / step));
    for (let i = 0; i <= n; i++) {
      const at = [p0[0] + (p1[0] - p0[0]) * (i + (i ? -0.001 : 0.001)) / n, p0[1] + (p1[1] - p0[1]) * (i + (i ? -0.001 : 0.001)) / n];
      const h = z(at), [u, v] = uv(at);
      for (const f of boxes) {
        if (f.v1 > v - 1e-6) continue;
        const run = (v - f.v1) / Math.cos(A), sun = [at[0], at[1] - run], su = uv(sun)[0];
        if (su < f.u0 || su > f.u1) continue;
        deepest = Math.max(deepest, f.z(sun) - (h + run * TAN));
      }
    }
  }
  return deepest;
}

test('on level ground the terrain pitch is the automatic pitch, for every alignment', () => {
  const flat = terrain(() => 42);
  for (const [name, options] of Object.entries(CASES)) for (const azimuth of [0, 25, -40]) {
    const p = params({ ...options, azimuth });
    const auto = place(p), own = place({ ...p, terrainPitch: true }, flat);
    const a = centres(auto), b = centres(own);
    assert.equal(b.length, a.length, `${name} ${azimuth}`);
    // turned rows can start elsewhere when two starts hold as many panels
    if (!azimuth) a.forEach((c, i) => c.forEach((x, k) => assert.ok(Math.abs(x - b[i][k]) < 1e-6, `${name} ${azimuth}`)));
    const s = rowSpacing({ ...p, terrainPitch: true }, own.tables);
    assert.ok(Math.abs(s.min - p.pitch) < 1e-6 && Math.abs(s.max - p.pitch) < 1e-6);
  }
});

test('even slopes give the closed-form pitch and straight rows, also in columns', () => {
  for (const slope of [-0.15, -0.05, 0.1]) for (const options of Object.values(CASES)) {
    const p = params({ ...options, terrainPitch: true, minGap: 0 }), g = tableGeom(p);
    const layout = place(p, terrain((x, y) => 100 + slope * y));
    const expected = (g.h + g.a * TAN) / (TAN + slope), s = rowSpacing(p, layout.tables);
    assert.ok(s.min > expected - 1e-6 && s.max < expected + 0.0101, `${slope}: ${s.min}–${s.max} vs ${expected}`);
    const levels = new Map();
    for (const { row, corners } of layout.tables) levels.set(row, [...(levels.get(row) || []), corners[0][1]]);
    for (const ys of levels.values()) assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-6);
  }
});

test('no table shades another on uneven ground at noon on 21 December, and Auto would', () => {
  const ground = terrain(hills);
  for (const [name, options] of Object.entries(CASES)) for (const azimuth of [0, 30]) {
    const p = params({ ...options, azimuth }), own = { ...p, terrainPitch: true };
    const layout = place(own, ground);
    assert.ok(layout.tables.length > 30, name);
    const shade = deepestShade(layout, own, ground);
    assert.ok(shade < 1e-4, `${name} ${azimuth}: ${shade}`);
    if (!azimuth) assert.ok(deepestShade(place(p), p, ground) > 0.2);
  }
});

test('columns get their own spacing, straight rows the one of the worst table', () => {
  // falls 10 % to the north in the west, level in the east
  const ground = terrain((x, y) => 100 - 0.1 * y * Math.max(0, Math.min(1, (20 - x) / 40)));
  const site = [[-100, -90], [100, -90], [100, 90], [-100, 90]];
  const columns = params({ terrainPitch: true }), grid = place(columns, ground, site, []);
  const side = (west) => rowSpacing(columns, grid.tables.filter(({ corners }) => (west ? corners[1][0] < -25 : corners[0][0] > 25)));
  assert.ok(side(true).min > side(false).max + 1);
  const rows = params({ align: 'free', terrainPitch: true }), free = place(rows, ground, site, []);
  assert.ok(rowSpacing(rows, free.tables).min >= side(true).min - 0.011);
  assert.ok(summary(grid, columns).modules > summary(free, rows).modules);
});

test('the clear gap never gets shorter than the least gap', () => {
  const p = params({ terrainPitch: true, minGap: 2.5 }), g = tableGeom(p);
  const s = rowSpacing(p, place(p, terrain((x, y) => 0.3 * y)).tables);
  assert.ok(s.min >= g.a + 2.5 - 1e-9 && s.max < g.a + 2.52);
});

test('the ground of a fill survives saving to the centimetre; a damaged one is refused', () => {
  const { terrain: ground } = terrain(hills);
  const saved = JSON.parse(JSON.stringify({ ...packGround(ground), latitude: LAT })), back = unpackGround(parseGround(saved));
  for (const q of [[0, 0], [33, -71], [-129, 129]]) assert.ok(Math.abs(back.height(q) - ground.height(q)) < 0.0051);
  for (const bad of [null, {}, { ...saved, heights: saved.heights.slice(1) }, { ...saved, columns: 0 }, { ...saved, latitude: null }]) assert.equal(parseGround(bad), null);
  assert.deepEqual(place(params({ terrainPitch: true }), null).tables, []);
  assert.equal(validate(params({ minGap: NaN })).length, 0);
  assert.equal(validate(params({ minGap: NaN, terrainPitch: true }))[0].field, 'minGap');
});
