import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createStorageControls } from '../assets/js/tools/layout/storage-controls.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createHitTest } from '../assets/js/tools/layout/hit.js';
import { createSelection } from '../assets/js/tools/layout/selection.js';
import { createPanMode } from '../assets/js/tools/layout/modes/pan.js';
import { createRoadMode } from '../assets/js/tools/layout/modes/road.js';
import { localFrame, lonLatToMerc, mercToLonLat } from '../assets/js/tools/layout/geo.js';
import { grabPoint, onNeighbour, roadUnder, visibleHandles } from '../assets/js/tools/layout/road-edit.js';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const at = (x, y) => frame.toLonLat(x, y);

const bar = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const straight = (axis, half) => {
  const [[ax, ay], [bx, by]] = axis;
  return { axis, half, body: [ay === by ? bar(ax, ay - half, bx, ay + half) : bar(ax - half, ay, ax + half, by)] };
};

test('a click takes the road under it, and at a junction the one that goes on through', () => {
  const main = straight([[0, 0], [200, 0]], 10), side = straight([[100, 0], [100, 100]], 6);
  for (const roads of [[main, side], [side, main]]) {
    const hit = (...p) => roads[roadUnder(p, roads)];
    assert.equal(hit(20, 5), main);
    assert.equal(hit(100, 5), main, 'on the axis of the side road, still on the main one');
    assert.equal(hit(100, 40), side);
    assert.equal(hit(100, 30), side);
    assert.equal(hit(20, 40), undefined);
  }
  const cross = straight([[100, -100], [100, 100]], 6);
  assert.equal(roadUnder([104, 1], [main, cross]), 0, 'where two cross, the nearest axis');
  assert.equal(roadUnder([101, 5], [main, cross]), 1);
  const thin = straight([[0, 0], [200, 0]], 0.5);
  assert.equal(roadUnder([50, 4], [thin], 6), 0);
  assert.equal(roadUnder([50, 8], [thin], 6), -1);
});

test('handles keep apart: the active point, the ends, then what fits', () => {
  const line = [[0, 0], [10, 0], [20, 0], [100, 0], [104, 0]];
  assert.deepEqual(visibleHandles(line), { points: [0, 2, 4], mids: [] });
  assert.deepEqual(visibleHandles(line, 3), { points: [0, 2, 3], mids: [2] });
  assert.deepEqual(visibleHandles([[0, 0], [100, 0]]), { points: [0, 1], mids: [0] });
  assert.deepEqual(visibleHandles([[0, 0], [30, 0]]), { points: [0, 1], mids: [] });
  assert.deepEqual(visibleHandles([[0, 0], [3, 0]]), { points: [0], mids: [] });
  const folded = [[0, 0], [100, 0], [0, 2]];
  const { points, mids } = visibleHandles(folded);
  assert.deepEqual([points, mids], [[0, 1], [0]], 'nor two of different pieces');
});

test('grabbing a handle: the point itself, a new one in a piece, or one out of a point', () => {
  const line = [[0, 0], [10, 0]];
  assert.deepEqual(grabPoint(line, { kind: 'vertex', index: 1 }), { points: line, at: 1 });
  assert.deepEqual(grabPoint(line, { kind: 'mid', index: 0 }), { points: [[0, 0], [5, 0], [10, 0]], at: 1 });
  assert.deepEqual(grabPoint(line, { kind: 'dup', index: 1 }), { points: [[0, 0], [10, 0], [10, 0]], at: 2 });
  assert.deepEqual(grabPoint(line, { kind: 'dup', index: 0 }, false), { points: [[0, 0], [0, 0], [10, 0]], at: 0 });
  assert.equal(line.length, 2);
  assert.equal(onNeighbour(line, 1, [0, 0]), true);
  assert.equal(onNeighbour(line, 1, [10, 0]), false);
});

/** The Select tool on a flat map of 4 px per metre, with the real store, hit test, selection and results. */
function fixture(context) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      nodes.set(selector, { dataset: {}, classList: { toggle() {} }, querySelector: $, focus() {}, addEventListener() {}, value: '' });
    }
    return nodes.get(selector);
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() {}, setItem() {} } });
  globalThis.window = { addEventListener() {} };
  context.after(() => { delete globalThis.localStorage; delete globalThis.window; });
  const [cx, cy] = lonLatToMerc(...origin), k = Math.cos(origin[1] * Math.PI / 180), scale = 4 * k;
  const mercToScreen = (x, y) => [500 + (x - cx) * scale, 500 - (y - cy) * scale];
  const screenToMerc = (x, y) => [cx + (x - 500) / scale, cy - (y - 500) / scale];
  const map = {
    redraw() {}, setBasemap() {}, setClip() {}, setView() {}, fitLonLat() {}, metresPerPixel: () => 0.25, mercToScreen, screenToMerc,
    lonLatToScreen: (lon, lat) => mercToScreen(...lonLatToMerc(lon, lat)), screenToLonLat: (x, y) => mercToLonLat(...screenToMerc(x, y)),
  };
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false });
  let saves = 0;
  const toasts = [];
  const app = {
    $, map, modes: {}, mode: 'pan', changed() {}, toast: (text) => toasts.push(text), root: { querySelector: $ },
    form: { querySelectorAll: () => [] }, F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, syncControls() {}, syncEditUi() {}, renderZones() {}, mapEl: $('#map'),
    drawing: null, dragging: null, roadEdit: -1, stale: false, layout: null, selection: new Set(),
    selectedZone: -1, selectedSite: -1, selectedRoad: -1, selectedVertex: null, setMode(m) { app.mode = m; },
    underlay: { snapCorner: () => null, snapEdge: () => null },
    electricalControls: {
      refresh() {}, setSelection() {}, selected: () => null, equipmentAt: () => null, lineAt: () => null, startDrag: () => false,
      cancelDrag() {}, stationAngle: () => 0, dragging: () => false, snapRoute: () => false, dragTarget: () => null,
    },
  };
  Object.assign(app, createStore(app), { save: () => { saves++; } });
  Object.assign(app, createHitTest(app));
  app.storageControls = createStorageControls(app);
  Object.assign(app, createSelection(app));
  Object.assign(app, createResults(app));
  Object.assign(app, createPanMode(app));
  Object.assign(app, createRoadMode(app));
  const pt = (x, y, e = {}) => { const ll = at(x, y), [sx, sy] = app.scr(...ll); return { lon: ll[0], lat: ll[1], sx, sy, e: { pointerType: 'mouse', ...e } }; };
  const pan = app.modes.pan;
  return {
    app, state: app.state, pan, pt, toasts, saves: () => saves,
    click: (x, y, e) => pan.click(pt(x, y, e)),
    drag(from, to, e, end = 'up') {
      const taken = pan.down(pt(...from, e)) === true;
      if (!taken) return false;
      pan.drag(pt((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, e));
      pan.drag(pt(...to, e));
      if (end === 'up') pan.up(pt(...to, e), true);
      return true;
    },
    road: (points, width = 4, offset = 0) => ({ points: points.map((p) => at(...p)), width, offset }),
    points: (i = 0) => app.state.roads[i].points.map((p) => frame.toLocal(...p).map((v) => Math.round(v * 100) / 100 + 0)),
  };
}

test('select a road on the map, drag a point, add and delete points, each one undo step', (context) => {
  const f = fixture(context), { app, state } = f;
  state.roads = [f.road([[-40, 0], [0, 0], [40, 0]])];
  app.recompute();
  const first = structuredClone(state.roads);

  assert.equal(f.drag([-40, 0], [-40, 20]), false, 'an unselected road leaves the drag to the map');
  f.click(20, 1);
  assert.deepEqual(app.selected(), { kind: 'road', ids: new Set([0]) });
  f.click(20, 30);
  assert.equal(app.selected(), null);
  f.click(20, 1);
  assert.equal(f.drag([20, 1.8], [20, 30], {}), true, 'the handle in the middle of a piece');
  assert.deepEqual(f.points(), [[-40, 0], [0, 0], [20, 30], [40, 0]]);
  assert.equal(app.selected().kind, 'corner');
  f.app.undo();
  assert.deepEqual(state.roads, first);
  assert.equal(app.$('#ly-undo').disabled, true, 'one step');
  app.redo();
  assert.equal(f.points().length, 4);
  app.undo();

  f.click(20, 1);
  f.drag([0, 0], [0, 25]);
  assert.deepEqual(f.points(), [[-40, 0], [0, 25], [40, 0]]);
  assert.equal(app.deleteSelected(), true);
  assert.deepEqual(f.points(), [[-40, 0], [40, 0]]);
  assert.equal(app.selected().kind, 'road', 'the road stays selected');
  f.click(40, 0);
  assert.equal(app.selected().kind, 'corner');
  app.deleteSelected();
  assert.deepEqual([f.points().length, f.toasts.length], [2, 1], 'two points remain');
  app.undo(); app.undo();
  assert.deepEqual(state.roads, first);
  assert.equal(app.$('#ly-undo').disabled, true);

  f.click(20, 1);
  f.drag([40, 0], [60, 10], { ctrlKey: true });
  assert.deepEqual(f.points(), [[-40, 0], [0, 0], [40, 0], [60, 10]], 'Ctrl at an end makes the road longer');
});

test('a drag that is cancelled, or ends where it began, leaves no trace', (context) => {
  const f = fixture(context), { app, state } = f;
  state.roads = [f.road([[-40, 0], [40, 0]])];
  app.recompute();
  f.click(20, 1);
  const before = state.roads[0], saved = f.saves();
  f.drag([40, 0], [40, 30], {}, 'hold');
  assert.equal(app.dragging.points.length, 2);
  assert.equal(state.roads[0], before, 'the project waits for the drop');
  f.pan.key({ key: 'Escape' });
  assert.deepEqual([app.dragging, state.roads[0] === before, app.selected().kind], [null, true, 'road']);
  f.pan.up(f.pt(40, 30), true);
  assert.equal(app.$('#ly-undo').disabled, undefined, 'no history');
  assert.equal(f.saves(), saved);
  f.pan.down(f.pt(40, 0)); f.pan.up(f.pt(40, 0), false);
  assert.equal(state.roads[0], before, 'a click on a point is not an edit');

  app.updateRoad(0, { width: 6 });
  f.click(20, 1);
  f.drag([40, 0], [40, 30], {}, 'hold');
  app.undo();
  f.pan.drag(f.pt(40, 35));
  f.pan.up(f.pt(40, 35), true);
  assert.deepEqual([app.dragging, state.roads[0]], [null, before], 'an undo during the drag drops it');
});

test('a dragged point snaps like a drawn one, to the others but not to its own road', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [[at(-60, -40), at(60, -40), at(60, 40), at(-60, 40)]];
  state.roads = [f.road([[-40, 0], [40, 0]]), f.road([[0, 10], [0, 30]])];
  app.recompute();
  f.click(0, 25);
  f.drag([0, 10], [1, 0.8]);
  assert.deepEqual(f.points(1), [[1, 0], [0, 30]], 'the axis of the other road');
  f.drag([1, 0], [59, 39]);
  assert.deepEqual(state.roads[1].points[0], state.sites[0][2], 'a corner of the plot');
  f.drag([60, 40], [30, 38.5]);
  assert.deepEqual(f.points(1)[0], [30, 40], 'the boundary');
  f.drag([30, 40], [1, 29]);
  assert.deepEqual(f.points(1)[0], [1, 29], 'not the next point of its own road');
  f.click(-20, 1);
  assert.deepEqual([...app.selected().ids], [0]);
});

test('an edited road keeps the panels, out of date, and undo makes them current again', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [[at(-60, -40), at(60, -40), at(60, 40), at(-60, 40)]];
  state.roads = [f.road([[-60, 0], [60, 0]], 4, 1)];
  app.recompute(true);
  const placed = app.layout.result.tables.length;
  assert.ok(placed > 10);
  state.removed.add(app.layout.mods[0].key);

  assert.equal(app.updateRoad(0, { width: 8 }), true);
  assert.deepEqual([app.layout.result.tables.length, app.stale, state.filled, state.removed.size], [placed, true, true, 1]);
  assert.equal(app.updateRoad(0, { width: 8 }), false, 'the same value is not a step');
  assert.equal(app.updateRoad(0, { width: 0 }), false);
  assert.deepEqual(Object.keys(app.snapshot().roads[0]), ['points', 'width', 'offset'], 'the saved format is the same');
  app.undo();
  assert.deepEqual([state.roads[0].width, app.stale, app.layout.result.tables.length], [4, false, placed]);
  app.redo();
  assert.deepEqual([state.roads[0].width, app.stale], [8, true]);
  app.recompute(true);
  assert.equal(app.stale, false);
  assert.ok(app.layout.result.tables.length <= placed);
});

test('panels above a road keep the click', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [[at(-60, -40), at(60, -40), at(60, 40), at(-60, 40)]];
  app.recompute(true);
  const module = app.layout.mods[20], [x, y] = frame.toLocal(...module.center);
  state.roads = [f.road([[x - 30, y], [x + 30, y]])];
  app.recompute();
  f.click(x, y);
  assert.equal(app.selected().kind, 'tables');
  app.select(null);
  f.click(x, y, { pointerType: 'touch' });
  assert.equal(app.selected().kind, 'tables');
});

test('a point of the selected road is taken before the battery on it', (context) => {
  const { app, state, click, drag, points, road } = fixture(context);
  state.roads = [road([[-40, 0], [0, 0], [40, 0]])];
  state.storage = [{ id: 0, type: 'container', name: '', point: at(0, 0), rotation: 0, length: 6.06, width: 2.44, height: 2.9 }];
  app.recompute();
  click(-20, 0);
  click(0, 0);
  assert.equal(app.selected().kind, 'corner');
  drag([0, 0], [0, -20]);
  assert.deepEqual([points()[1], state.storage[0].point], [[0, -20], at(0, 0)]);
});
test('a battery beside or on a road is picked before it; undo of either leaves the other', (context) => {
  const { app, state, click, road, points } = fixture(context);
  state.roads = [road([[-50, 0], [50, 0]], 6)];
  state.storage = [{ id: 0, type: 'container', name: '', point: at(20, 0), rotation: 0, length: 6.06, width: 2.44, height: 2.9 }];
  app.recompute();
  click(20, 0);
  assert.equal(app.selected().kind, 'storage');
  assert.equal(app.pickedRoad(), -1);
  click(-20, 0);
  assert.equal(app.selected().kind, 'road');
  assert.equal(app.selectedStorage, null);
  app.updateRoad(0, { width: 8 });
  assert.equal(state.roads[0].width, 8);
  assert.equal(state.storage.length, 1);
  app.undo();
  assert.equal(state.roads[0].width, 6);
  assert.deepEqual([state.storage.length, points()], [1, [[-50, 0], [50, 0]]]);
});
