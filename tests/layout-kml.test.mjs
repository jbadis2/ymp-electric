import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExports } from '../assets/js/tools/layout/exports.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';
import '../assets/js/tools/layout/strings.js';

const origin = [22.42, 39.62];
const frame = localFrame(...origin);
const rect = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]];
const geo = (corners) => corners.map((point) => frame.toLonLat(...point));
const near = (a, b, delta) => assert.ok(Math.abs(a - b) <= delta, `${a} vs ${b}`);
const clearance = 1.15;
const tilt = 20;
const incline = Math.tan(tilt * Math.PI / 180);
const table = {
  corners: rect(0, 0, 4.02, 4.02),
  modules: [
    { key: 'front', corners: rect(0, 0, 2, 2) },
    { key: 'removed', corners: rect(2.02, 0, 4.02, 2) },
    { key: 'back', corners: rect(0, 2.02, 2, 4.02) },
  ],
};

async function downloadKml(context, loadProjectTerrain, more = {}) {
  let kml, filename;
  const document = {
    body: { append() {} },
    createElement() { return { click() { filename = this.download; }, remove() {} }; },
  };
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
  context.after(() => { delete globalThis.document; });
  context.mock.method(URL, 'createObjectURL', (blob) => {
    assert.equal(blob.type, 'application/vnd.google-earth.kml+xml');
    kml = blob.text();
    return 'blob:layout';
  });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const buttons = new Map(), toasts = [];
  const $ = (id) => {
    if (!buttons.has(id)) buttons.set(id, { addEventListener(_type, click) { this.click = click; } });
    return buttons.get(id);
  };
  createExports({
    $, toast: (note) => toasts.push(note), summaryLines: () => ['500 kWp'],
    state: {
      origin, sites: [geo(rect(-8, -8, 8, 8))], zones: [geo(rect(5, 5, 7, 7))],
      roads: [{ points: geo([[-5, -8], [-5, 8]]), width: 2, offset: 1 }],
      mountHeight: clearance, removed: new Set(['removed']),
    },
    layout: { frame, params: { tilt, azimuth: 0 }, result: { tables: [table] } },
    loadProjectTerrain, ...more,
  });
  const clicked = $('#ly-x-kml').click();
  assert.equal($('#ly-x-kml').disabled, true, 'the export waits for terrain');
  await clicked;
  assert.equal($('#ly-x-kml').disabled, false);
  assert.match(filename, /^pv-layout-.*\.kml$/);
  const text = await kml;
  const meshes = [...text.matchAll(/<Polygon><altitudeMode>relativeToGround<\/altitudeMode><outerBoundaryIs><LinearRing><coordinates>([^<]+)/g)]
    .map(([, list]) => list.split(' ').map((coordinate) => coordinate.split(',').map(Number)));
  assert.equal(meshes.length, 2, 'only the live modules receive altitudes');
  assert.match(text, /<LookAt>.*<tilt>53<\/tilt>.*<\/LookAt>/);
  assert.match(text, /<styleUrl>#site<\/styleUrl><Polygon><outerBoundaryIs>/);
  assert.doesNotMatch(text, /zone|roadMargin|clearance|<LineString>/, 'only what stands on the ground, and the boundary');
  assert.match(text, /<styleUrl>#road<\/styleUrl><MultiGeometry><Polygon><outerBoundaryIs>/);
  for (const [i, mesh] of meshes.entries()) {
    assert.equal(mesh.length, 5);
    assert.deepEqual(mesh[0], mesh[4], 'the ring closes at the same height');
    const corners = table.modules[i * 2].corners;
    for (const [j, [lon, lat, height]] of mesh.slice(0, 4).entries()) {
      const [x, y] = frame.toLocal(lon, lat);
      near(x, corners[j][0], 0.0007);
      near(y, corners[j][1], 0.0007);
      assert.ok(height >= clearance);
    }
  }
  return { text, meshes, toasts };
}

test('KML download keeps each live panel at the modeled clearance on uneven ground', async (context) => {
  const groundHeight = ([x, y]) => 200 + 0.18 * x + 0.47 * y;
  const { meshes, toasts } = await downloadKml(context, async (terrainFrame, bounds) => {
    assert.equal(terrainFrame, frame);
    const [w, s, e, n] = bounds;
    return createTerrain(bounds, 1, 1, [groundHeight([w, s]), groundHeight([e, s]), groundHeight([w, n]), groundHeight([e, n])]);
  });
  const base = groundHeight([4.02, 4.02]) + clearance - 4.02 * incline;
  for (const [i, mesh] of meshes.entries()) {
    for (const [j, [, , height]] of mesh.slice(0, 4).entries()) {
      const p = table.modules[i * 2].corners[j];
      // the table follows the 18 % ground along its row up to the 15 % a fixed rack takes
      near(height + groundHeight(p), base + p[1] * incline + 0.15 * (p[0] - 4.02), 0.0006);
    }
  }
  assert.deepEqual(toasts, []);
});

test('KML download keeps tilt and height if the elevation service fails', async (context) => {
  const { text, meshes, toasts } = await downloadKml(context, async () => { throw new Error('elevation unavailable'); });
  near(meshes[0][0][2], clearance, 0.0006);
  near(meshes[0][3][2] - meshes[0][0][2], 2 * incline, 0.001);
  near(meshes[1][0][2] - meshes[0][3][2], 0.02 * incline, 0.001);
  assert.equal(toasts.length, 1);
  assert.ok(text.includes(toasts[0]), 'the KML identifies the flat-terrain assumption');
});

test('KML says in its description that the layout is pending or in conflict, as the DXF and the sheet do', async (context) => {
  const flat = async (_, bounds) => createTerrain(bounds, 1, 1, [0, 0, 0, 0]);
  const { text } = await downloadKml(context, flat, { layoutStatus: () => ['Recalculation pending', 'In conflict: 1'] });
  assert.match(text, /<description>500 kWp\n[^<:]+: Recalculation pending\n[^<:]+: In conflict: 1<\/description>/);
});
