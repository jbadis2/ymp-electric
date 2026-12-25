/** What the map states in metres: the scale bars, the ruler, the lengths of the selection bar. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame, planFrame } from '../assets/js/tools/layout/geo.js';
import { createMap } from '../assets/js/tools/layout/map.js';
import { createOverlay } from '../assets/js/tools/layout/overlay.js';
import { createSelectionBar } from '../assets/js/tools/layout/selection-bar.js';
import '../assets/js/tools/layout/strings.js';

const PLACES = { Larissa: [22.42, 39.62], Crete: [25.1, 35.2], Corfu: [19.85, 39.6], Evros: [26.4, 41.3] };
const F = { plain: new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false }), m2: new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
const fmtLen = (m) => `${m.toFixed(m >= 100 ? 1 : 2)} m`;

/** An element that takes everything, as far as these modules ask. */
const element = () => ({
  style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, value: '', textContent: '', hidden: false, clientWidth: 1200, clientHeight: 800,
  addEventListener() {}, prepend() {}, setAttribute() {}, getAttribute: () => '', querySelectorAll: () => [], replaceChildren() {}, focus() {}, blur() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
  getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }),
});
function page(context) {
  const nodes = new Map(), $ = (id) => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  Object.assign(globalThis, {
    window: { devicePixelRatio: 1 },
    document: { createElement: element, documentElement: { lang: 'en' }, activeElement: null },
    ResizeObserver: class { observe() {} }, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  });
  context.after(() => { for (const name of ['window', 'document', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame']) delete globalThis[name]; });
  return $;
}
function overlayApp($, map, more = {}) {
  const app = {
    $, F, fmtLen, map, ringRef: () => null, scr: map.lonLatToScreen, liveTable: () => true, snapPt: (pt) => pt, insideAoi: () => true,
    state: { sites: [], zones: [], roads: [], storage: [], removed: new Set(), inputs: {}, manualElectrical: { inverters: [], substations: [], strings: [], trenches: [], routes: [] } },
    roadHandles: () => null, roadShapes: { roads: [], surfaces: [] }, underlay: { draw() {} }, pickedRoad: () => -1, drawSelection() {},
    electricalControls: { cablePreview: () => [], loads: () => [], leftTables: () => null, focus: () => null, dragPreview: () => null, drawing: () => false },
    storageControls: { view: () => ({ items: [] }) }, electricalDrawing: { inverters: [], dc: [], ac: [] },
    ...more,
  };
  return Object.assign(app, createOverlay(app));
}

test('the scale bar of the map is as long as it says, in the plane of the layout', (context) => {
  const $ = page(context);
  for (const [name, origin] of Object.entries(PLACES)) {
    const map = createMap(element(), {}), frame = planFrame(...origin);
    map.setView(...origin, 18);
    overlayApp($, map).updateScale();
    const px = parseFloat($('#ly-scale-bar').style.width), metres = parseFloat($('#ly-scale-txt').textContent);
    const [a, b] = [600 - px / 2, 600 + px / 2].map((x) => frame.toLocal(...map.screenToLonLat(x, 400)));
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    assert.ok(Math.abs(long / metres - 1) < 0.0006, `${name}: ${long} m under a bar of ${metres} m`);      // the width has one decimal of a pixel
  }
});

test('metresPerPixel is right to 0.2% both ways, and its mean exactly', (context) => {
  page(context);
  for (const origin of Object.values(PLACES)) {
    const map = createMap(element(), {}), frame = planFrame(...origin);
    map.setView(...origin, 19);
    const span = (a, b) => { const [p, q] = [a, b].map((s) => frame.toLocal(...map.screenToLonLat(...s))); return Math.hypot(q[0] - p[0], q[1] - p[1]) / 200; };
    const x = span([500, 400], [700, 400]), y = span([600, 300], [600, 500]);
    assert.ok(Math.abs(map.metresPerPixel() / Math.sqrt(x * y) - 1) < 1e-6);
    assert.ok(Math.abs(map.metresPerPixelAcross() / x - 1) < 1e-6);
  }
});

const sides = [[0, 0], [245.37, 0], [245.37, 180.04]], total = 425.41;
const onGrid = (origin) => { const frame = planFrame(...origin); return sides.map((p) => frame.toLonLat(...p)); };

test('the ruler measures in the plane of the DXF, to the centimetre', (context) => {
  const $ = page(context);
  for (const [name, origin] of Object.entries(PLACES)) {
    const map = createMap(element(), {}), written = [], pts = onGrid(origin);
    assert.ok(Math.abs(Math.hypot(...localFrame(...pts[0]).toLocal(...pts[1])) - 245.37) > 0.01, 'the ground is not the grid here');
    map.setView(...pts[1], 18);
    const app = overlayApp($, map, { mode: 'measure', measure: { pts, done: true } });
    const ctx = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 10 }) : key === 'fillText' ? (text) => written.push(text) : () => {}), set: () => true });
    app.drawOverlay(ctx, map, false);
    assert.deepEqual(written, ['245.37 m', '180.04 m', `Σ ${total} m`], name);
  }
});

test('the selection bar gives a road and a trench the length the ruler and the DXF give', (context) => {
  const $ = page(context), points = onGrid(PLACES.Larissa);
  const selected = { value: null }, app = {
    $, F, fmtLen, mapEl: element(), mode: 'pan', selected: () => selected.value, storageControls: { draft: () => null }, electricalSolution: {}, countOf: String,
    state: { roads: [{ points: sides.slice(0, 2).map((_, i) => points[i]), width: 5, offset: 1 }], sites: [], zones: [], manualElectrical: { trenches: [points], inverters: [] } },
    electricalControls: { drawing: () => false },
  };
  const { syncBar } = createSelectionBar(app), title = () => { syncBar(); return $('#ly-bar-title').textContent; };
  selected.value = { kind: 'road', ids: new Set([0]) };
  assert.match(title(), /· 245\.37 m$/);
  selected.value = { kind: 'trench', ids: new Set([0]) };
  assert.match(title(), /· 425\.41 m$/);
});
