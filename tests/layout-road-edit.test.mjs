import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createStorageControls } from '../assets/js/tools/layout/storage-controls.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createHitTest } from '../assets/js/tools/layout/hit.js';
import { createSelection } from '../assets/js/tools/layout/selection.js';
import { createPanMode } from '../assets/js/tools/layout/modes/pan.js';
import { createRoadMode } from '../assets/js/tools/layout/modes/road.js';
import { localFrame, lonLatToMerc, mercToLonLat, planFrame } from '../assets/js/tools/layout/geo.js';
import { boundaryAt, grabPoint, neighbours, onNeighbour, parseShift, roadUnder, shiftFor, sideOf, visibleHandles, withJoinedEnds } from '../assets/js/tools/layout/road-edit.js';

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

test('a road around a boundary has no ends: its handles, its neighbours and the click at its first point', () => {
  const ring = [[0, 0], [100, 0], [100, 100], [0, 100]];
  assert.deepEqual(visibleHandles(ring, -1, true), { points: [0, 1, 2, 3], mids: [0, 1, 2, 3] });
  assert.deepEqual(grabPoint(ring, { kind: 'mid', index: 3 }), { points: [...ring, [0, 50]], at: 4 });
  assert.deepEqual([neighbours(ring, 0, true), neighbours(ring, 3, true)], [[[0, 100], [100, 0]], [[100, 100], [0, 0]]]);
  assert.deepEqual(neighbours(ring, 0), [undefined, [100, 0]]);
  assert.deepEqual([onNeighbour(ring, 3, [0, 0], true), onNeighbour(ring, 3, [0, 0])], [true, false]);
  const loop = { axis: [...ring, ring[0]], half: 5, closed: true, body: [bar(-5, -5, 105, 5), bar(-5, -5, 5, 105)] };
  const side = straight([[0, 0], [0, -60]], 5);
  assert.equal(roadUnder([0, -2], [side, loop]), 1, 'at its first point the loop goes on, the other road ends');
  assert.equal(roadUnder([50, 50], [loop]), -1, 'not inside it');
});

test('the offset: what it puts on the line, the width it follows, and how it is typed', () => {
  assert.deepEqual([{ width: 5 }, { width: 5, shift: -2.5 }, { width: 5, shift: 2.5 }, { width: 5, shift: -2 }].map(sideOf), [0, -1, 1, null]);
  assert.deepEqual([{ width: 5 }, { width: 5, shift: -2.5 }, { width: 5, shift: 2.5 }, { width: 5, shift: -2 }].map((r) => shiftFor(r, 8)), [0, -4, 4, -2]);
  for (const text of ['-2,5', '-2.5', '−2,5', '–2.5', ' - 2,5 ']) assert.equal(parseShift(text), -2.5, text);
  assert.deepEqual(['+1', '0', '1000'].map(parseShift), [1, 0, 1000]);
  for (const text of ['', '-', 'x', '--1', '1-', null]) assert.ok(Number.isNaN(parseShift(text)), String(text));
});

test('the boundary at a point: the nearest line, else the smallest one around it', () => {
  const site = bar(0, 0, 100, 100), zone = bar(40, 40, 60, 60);
  assert.equal(boundaryAt([2, 50], [site, zone], 5), 0);
  assert.equal(boundaryAt([-4, 50], [site, zone], 5), 0, 'from outside too');
  assert.equal(boundaryAt([50, 50], [site, zone], 5), 1);
  assert.equal(boundaryAt([20, 50], [site, zone], 5), 0);
  assert.equal(boundaryAt([20, 50], [site, zone], 5, true), -1);
  assert.equal(boundaryAt([41, 50], [site, zone], 5, true), 1);
  assert.equal(boundaryAt([200, 50], [site, zone], 5), -1);
});

/** The Select tool on a flat map of 4 px per metre, with the real store, hit test, selection and results. */
function fixture(context) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        dataset: {}, classList: { toggle() {} }, querySelector: $, focus() {}, value: '', on: {}, offsetTop: 0, offsetLeft: 0, offsetWidth: 0, offsetHeight: 0,
        addEventListener(type, run) { (this.on[type] ||= []).push(run); }, setAttribute(name, value) { this[name] = value; },
      });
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
    width: 1000, height: 1000, zoom: 19, redraw() {}, setBasemap() {}, setClip() {}, setView() {}, fitLonLat() {}, metresPerPixel: () => 0.25, mercToScreen, screenToMerc,
    lonLatToScreen: (lon, lat) => mercToScreen(...lonLatToMerc(lon, lat)), screenToLonLat: (x, y) => mercToLonLat(...screenToMerc(x, y)),
  };
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false });
  let saves = 0;
  const toasts = [], undos = [];
  const app = {
    $, map, modes: {}, mode: 'pan', changed() {}, toast: (text) => toasts.push(text), toastUndo: (text) => undos.push(text), countOf: (kind, n) => `${n} ${kind}`, root: { querySelector: $ },
    form: { querySelectorAll: () => [] }, F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, syncControls() {}, syncEditUi() {}, renderZones() {}, mapEl: $('#map'), statusMsg: $('#status'),
    drawing: null, dragging: null, roadEdit: -1, stale: false, layout: null, selection: new Set(),
    selectedZone: -1, selectedSite: -1, selectedRoad: -1, selectedVertex: null, 
    setMode(m) {
      if (app.mode !== m) app.drawing = null;
      if (m !== 'road') { app.roadEdit = -1; app.roadAround = null; }
      app.mode = m;
      if (m === 'road') app.syncRoadPanel();
    },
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
    app, state: app.state, pan, pt, toasts, undos, saves: () => saves,
    click: (x, y, e) => pan.click(pt(x, y, e)),
    press: (id) => $(id).on.click.forEach((run) => run({ detail: 1 })),
    type(id, value) { $(id).value = value; $(id).on.input.forEach((run) => run()); },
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
  app.undo();
  f.click(20, 1);
  f.drag([40, 0], [39, 30], { ctrlKey: true });
  assert.deepEqual(f.points(), [[-40, 0], [0, 0], [40, 0], [40, 30]], 'square to it too, held by the guide');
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
  // straight on as the rows of the first fill will run: on the grid, 0.06° from true north here
  const north = planFrame(...origin), [x0, y0] = north.toLocal(...at(0, 0)), [x1, y1] = north.toLocal(...at(0, 30));
  assert.deepEqual(f.points(1), [[Math.round((x1 - x0) * 100) / 100, 0], [0, 30]], 'the axis of the other road, straight on to it');
  assert.ok(Math.abs(f.points(1)[0][0]) < 0.05 && y1 > y0);
  f.drag([0, 0], [4, 0.8]);
  assert.deepEqual(f.points(1), [[4, 0], [0, 30]], 'away from its line, the nearest point of the axis');
  f.drag([4, 0], [59, 39]);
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

const PLOT = [[-60, -40], [60, -40], [60, 40], [-60, 40]];

test('a road around the selected plot: placed inside it as one undo step, and selected', (context) => {
  const f = fixture(context), { app, state } = f, $ = app.$;
  state.origin = origin;
  state.sites = [PLOT.map((p) => at(...p))];
  app.recompute();
  app.beginAround(state.sites[0], { kind: 'site', ids: new Set([0]) });
  assert.deepEqual([app.mode, app.drawing, $('#ly-road-finish').disabled, $('#ly-road-side-1')['aria-pressed']], ['road', state.sites[0], false, 'true']);
  f.press('#ly-road-side-0');
  assert.equal($('#ly-road-shift').value, '-2');
  f.type('#ly-road-width', '6');
  assert.deepEqual([$('#ly-road-shift').value, $('#ly-road-side-0')['aria-pressed']], ['-3', 'true'], 'the edge stays on the boundary');
  app.modes.road.dblclick();
  app.modes.road.context(f.pt(0, 0));
  app.modes.road.key({ key: 'Backspace' });
  assert.deepEqual([app.mode, app.drawing.length], ['road', 4], 'only Finish places it, and no corner is lost');
  app.modes.road.key({ key: 'Enter' });
  assert.deepEqual(state.roads, [{ points: state.sites[0], width: 6, offset: 0, shift: -3, closed: true }]);
  assert.notEqual(state.roads[0].points[0], state.sites[0][0], 'a copy of the boundary');
  assert.deepEqual([app.mode, app.selected()], ['pan', { kind: 'road', ids: new Set([0]) }]);
  app.undo();
  assert.deepEqual([state.roads, $('#ly-undo').disabled], [[], true]);
  app.redo();
  assert.equal(state.roads[0].closed, true);

  app.select({ kind: 'site', ids: new Set([0]) });
  app.beginAround(state.sites[0], app.selected());
  app.modes.road.key({ key: 'Escape' });
  assert.deepEqual([app.mode, state.roads.length, app.selected().kind], ['pan', 1, 'site'], 'Esc goes back to the plot');
});

test('from the road tool: the points already drawn wait, a click takes a boundary, a click on another changes it', (context) => {
  const f = fixture(context), { app, state } = f, road = app.modes.road;
  state.origin = origin;
  state.sites = [PLOT.map((p) => at(...p)), [[70, -40], [110, -40], [110, 40], [70, 40]].map((p) => at(...p))];
  state.zones = [bar(-10, -10, 10, 10).map((p) => at(...p))];
  app.recompute();
  app.beginRoad();
  road.click(f.pt(-30, 20)); road.click(f.pt(30, 20));
  assert.equal(app.drawing.length, 2);
  f.press('#ly-road-way-around');
  assert.deepEqual([app.drawing, app.$('#ly-road-finish').disabled], [[], true]);
  assert.equal(app.boundaryUnder(f.pt(30, 30)), state.sites[0]);
  assert.equal(app.boundaryUnder(f.pt(0, 0)), state.zones[0]);
  assert.equal(app.boundaryUnder(f.pt(0, 60)), null);
  road.click(f.pt(90, 0));
  assert.deepEqual(app.drawing, state.sites[1]);
  road.click(f.pt(30, 30));
  assert.deepEqual(app.drawing, state.sites[1], 'inside another one: nothing');
  road.click(f.pt(10, 0));
  assert.deepEqual(app.drawing, state.zones[0]);
  f.press('#ly-road-way-points');
  assert.equal(app.drawing.length, 2, 'the points come back');
  road.key({ key: 'Enter' });
  assert.deepEqual([state.roads.length, Object.keys(state.roads[0])], [1, ['points', 'width', 'offset']], 'a plain road, as before');
});

test('deleting the plot closes the road that was to go around it; another plot leaves it open', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [PLOT.map((p) => at(...p)), [[70, -40], [110, -40], [110, 40], [70, 40]].map((p) => at(...p))];
  app.recompute();
  app.beginAround(state.sites[1], { kind: 'site', ids: new Set([1]) });
  app.boundaryDeleted(...state.sites.splice(0, 1));
  assert.deepEqual([app.mode, app.drawing.length, app.roadAround.from], ['road', 4, null]);
  app.boundaryDeleted(...state.sites.splice(0, 1));
  assert.deepEqual([app.mode, app.drawing, app.roadAround], ['pan', null, null]);
});

test('values that give no road keep Finish off, and the map keeps the last good offset', (context) => {
  const f = fixture(context), { app, state } = f, finish = app.$('#ly-road-finish'), error = app.$('#ly-road-err');
  state.origin = origin;
  state.sites = [PLOT.map((p) => at(...p))];
  app.recompute();
  app.beginRoad();
  f.press('#ly-road-way-around');
  assert.equal(finish.disabled, false, 'the only plot is taken at once');
  f.type('#ly-road-shift', '−2,5');
  assert.deepEqual([finish.disabled, app.roadDraft(app.drawing).shift], [false, -2.5]);
  for (const [text, shows] of [['-', false], ['', true], ['x', true], ['1001', true], ['-45', true]]) {
    f.type('#ly-road-shift', text);
    assert.deepEqual([finish.disabled, !error.hidden], [true, shows], text);
  }
  f.type('#ly-road-shift', '');
  assert.ok(Number.isFinite(app.roadDraft(app.drawing).shift));
  f.type('#ly-road-shift', '-2');
  f.type('#ly-road-width', '');
  assert.deepEqual([finish.disabled, app.roadDraft(app.drawing).width], [true, 0]);
  f.type('#ly-road-width', '8');
  assert.deepEqual([finish.disabled, app.$('#ly-road-shift').value], [false, '-4']);
  app.modes.road.key({ key: 'Escape' });
  assert.deepEqual([app.mode, state.roads], ['pan', []]);
});

test('a road that does not fit behind a neck can be placed, and the status line says so', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [[[-60, -40], [0, -40], [0, -3], [20, -3], [20, -20], [60, -20], [60, 20], [20, 20], [20, 3], [0, 3], [0, 40], [-60, 40]].map((p) => at(...p))];
  app.recompute();
  app.beginAround(state.sites[0], null);
  const before = app.statusMsg.textContent;
  f.press('#ly-road-side-0');
  f.type('#ly-road-width', '10');            // the neck is 6 m
  assert.notEqual(app.statusMsg.textContent, before);
  assert.equal(app.$('#ly-road-finish').disabled, false);
});

test('the corners of a loop: a new one in its last side, down to three, and its offset in the panel', (context) => {
  const f = fixture(context), { app, state } = f;
  state.roads = [{ ...f.road([[-40, -30], [40, -30], [40, 30], [-40, 30]]), shift: -2, closed: true }];
  app.recompute();
  const first = structuredClone(state.roads);
  f.click(0, -28);
  assert.equal(app.selected().kind, 'road');
  f.drag([-40, 0], [-60, 0]);
  assert.deepEqual(f.points(), [[-40, -30], [40, -30], [40, 30], [-40, 30], [-60, 0]]);
  app.deleteSelected();
  f.click(-40, -30);
  app.deleteSelected();
  assert.deepEqual(f.points(), [[40, -30], [40, 30], [-40, 30]]);
  f.click(40, 30);
  app.deleteSelected();
  assert.deepEqual([f.points().length, f.toasts.length], [3, 1], 'three corners stay');
  for (let i = 0; i < 3; i++) app.undo();
  assert.deepEqual([state.roads, app.$('#ly-undo').disabled], [first, true]);

  app.beginRoad(0);
  assert.deepEqual([app.$('#ly-road-shift').value, app.$('#ly-road-side-0')['aria-pressed'], app.$('#ly-road-way').hidden], ['-2', 'true', true]);
  f.press('#ly-road-side-1');
  app.modes.road.key({ key: 'Enter' });
  assert.deepEqual([state.roads[0].closed, 'shift' in state.roads[0]], [true, false]);
  app.undo();
  assert.deepEqual(state.roads, first);
  assert.equal(app.updateRoad(0, { shift: -200 }), false);
  assert.deepEqual([state.roads, f.toasts.length], [first, 2], 'no room for the road: nothing changes');
});

test('a new road keeps the panels, out of date, and undo makes them current again', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [PLOT.map((p) => at(...p))];
  app.recompute(true);
  const placed = app.layout.result.tables.length;
  assert.ok(placed > 10);
  app.beginRoad();
  for (const p of [[-50, 5], [50, 5]]) app.modes.road.click(f.pt(...p));
  app.modes.road.key({ key: 'Enter' });
  assert.equal(state.roads.length, 1);
  assert.deepEqual([app.layout?.result.tables.length, state.filled, app.stale], [placed, true, true]);
  app.undo();
  assert.deepEqual([state.roads.length, app.layout.result.tables.length, app.stale], [0, placed, false]);
});

test('undo while a road is drawn takes back its last point, not the work before it', (context) => {
  const f = fixture(context), { app, state } = f;
  state.roads = [f.road([[-40, -20], [40, -20]])];
  app.recompute();
  app.updateRoad(0, { width: 6 });
  app.beginRoad();
  for (const p of [[-40, 10], [0, 10], [30, 25]]) app.modes.road.click(f.pt(...p));
  app.undo();
  assert.deepEqual([app.mode, app.drawing?.length, state.roads[0].width], ['road', 2, 6]);
  app.redo();
  assert.deepEqual([app.mode, app.drawing.length], ['road', 2], 'redo has nothing to add');
  app.modes.road.key({ key: 'Enter' });
  assert.equal(f.points(1).length, 2);
  app.undo(); app.undo();
  assert.deepEqual([state.roads.length, state.roads[0].width], [1, 4]);
});

test('roads that end on a road stay joined to it when it is reshaped, in one undo step', (context) => {
  const f = fixture(context), { app, state } = f;
  // two that end on the first one, one that only starts where it ends, one that crosses it
  state.roads = [f.road([[-60, 0], [60, 0]], 5), f.road([[0, 0], [0, 40]]), f.road([[-40, -40], [-40, 0]]), f.road([[60, 0], [60, 40]]), f.road([[30, -30], [30, 30]])];
  app.recompute();
  const first = structuredClone(state.roads);
  const meets = (i, k) => {
    const { surfaces } = app.roadShapes, [x, y] = frame.toLocal(...app.roadShapes.roads[i].axis.at(k));
    assert.ok(surfaces.length === 1, `one surface with road ${i}`);
    return [x, y].map((v) => Math.round(v * 10) / 10 + 0);
  };
  f.click(-20, 0);
  f.drag([-60, 0], [-60, 24]);
  assert.deepEqual(f.points(0), [[-60, 24], [60, 0]]);
  assert.deepEqual([f.points(1), f.points(2)], [[[0, 12], [0, 40]], [[-40, -40], [-40, 20]]], 'shorter and longer, along their own line');
  assert.deepEqual([meets(1, 0), meets(2, -1)], [[0, 12], [-40, 20]]);
  assert.deepEqual(state.roads.slice(3), first.slice(3));
  app.undo();
  assert.deepEqual(state.roads, first);
  assert.equal(app.$('#ly-undo').disabled, true, 'one step');

  // its end taken off the road that starts there; pulled back past a junction, that one stays where it was
  f.click(-20, 0);
  f.drag([60, 0], [-20, 0]);
  assert.deepEqual([f.points(1), f.points(3)], [[[0, 0], [0, 40]], [[60, 0], [60, 40]]]);
});

test('while a road is dragged the map already shows the joined ends; far from them nothing changes', () => {
  const road = (points, more = {}) => ({ points: points.map((p) => at(...p)), width: 4, offset: 0, ...more });
  const local = ({ points }) => points.map((p) => frame.toLocal(...p).map((v) => Math.round(v * 10) / 10 + 0));
  const ring = [[-60, -40], [60, -40], [60, 40], [-60, 40]], loop = road(ring, { shift: -2, closed: true });
  const roads = [loop, road([[0, 38], [0, 0]]), road([[-58, -20], [-20, -20]])];
  const next = { ...loop, points: [...ring.slice(0, 3), [0, 60], ring[3]].map((p) => at(...p)) };
  const out = withJoinedEnds(roads, 0, next);
  assert.equal(out[0], next);
  assert.equal(out[2], roads[2], 'on a side that did not move');
  const [end, start] = local(out[1]);
  assert.deepEqual([end[0], start], [0, [0, 0]]);
  assert.ok(end[1] > 55 && end[1] < 60, `carried to the loop, at ${end[1]}`);
  // one moved sideways ends with its asphalt on the other road
  const shifted = withJoinedEnds([road([[-60, 0], [60, 0]]), road([[0, 0], [0, 40]], { shift: 2 })], 0, road([[-60, 10], [60, 10]]));
  assert.deepEqual(local(shifted[1]), [[0, 10], [0, 40]]);
});

/* ── the corners of a site or a zone ─────────────────────────────── */
const plot = [[-40, -20], [40, -20], [40, 20], [-40, 20]];
const cornersOf = (ring) => ring.map((p) => frame.toLocal(...p).map((v) => Math.round(v * 100) / 100 + 0));

test('a corner that is dragged catches on what the drawing tools do, not on its own boundary; with Alt on nothing', (context) => {
  const f = fixture(context), { app, state } = f, start = plot.map((p) => at(...p));
  state.origin = origin;
  state.sites = [start.map((p) => [...p]), [[60, -20], [90, -20], [90, 20], [60, 20]].map((p) => at(...p))];
  state.zones = [[[-10, -5], [0, -5], [0, 5]].map((p) => at(...p))];
  app.recompute();
  const corner = (i) => cornersOf(state.sites[0])[i];
  f.drag([40, 20], [58.5, 18.8]);                      // 6 px and 5 px from the corner of the next plot
  assert.deepEqual(state.sites[0][2], state.sites[1][3], 'on that very point');
  app.undo();
  f.drag([40, 20], [58.75, 0]);                        // 5 px from its side
  assert.deepEqual(corner(2), [60, 0]);
  app.undo();
  f.drag([40, 20], [58.5, 18.8], { altKey: true });
  assert.deepEqual(corner(2), [58.5, 18.8]);
  app.undo();
  f.drag([40, 20], [39, -18.5]);                       // beside its own neighbour
  assert.deepEqual(corner(2), [39, -18.5]);
  app.undo();
  app.underlay.snapCorner = () => ({ lon: at(50, 30)[0], lat: at(50, 30)[1], d: 5 });      // a survey point
  f.drag([40, 20], [49, 29.5]);
  assert.deepEqual(corner(2), [50, 30]);
  app.underlay.snapCorner = () => null;
  app.undo();
  f.drag([0, -20], [1, -6]);                           // the handle in the middle of a side: a new corner, on the zone
  assert.deepEqual(cornersOf(state.sites[0]), [[-40, -20], [0, -5], [40, -20], [40, 20], [-40, 20]]);
  app.undo();
  f.drag([-10, -5], [-39, -19]);                       // a zone on the corner of the plot
  assert.deepEqual(state.zones[0][0], state.sites[0][0]);
  app.undo();
  assert.deepEqual(state.sites[0], start);
});

test('a small shake of a click on a corner moves nothing and selects it', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [plot.map((p) => at(...p))];
  state.roads = [f.road([[-20, 0], [20, 0]])];
  app.recompute();
  const before = structuredClone([state.sites, state.roads]), saves = f.saves();
  f.drag([40, 20], [41.5, 20.75]);                     // 6.7 px
  assert.deepEqual([state.sites, state.roads], before);
  assert.deepEqual(app.selectedVertex, { ring: 's0', index: 2 });
  f.click(10, 0);
  f.drag([20, 0], [21, 1]);
  assert.deepEqual([state.sites, state.roads], before);
  assert.deepEqual(app.selectedVertex, { ring: 'r0', index: 1 });
  assert.equal(app.dragging, null);
  assert.notEqual(app.$('#ly-undo').disabled, false, 'nothing to undo');
  assert.equal(f.saves(), saves);
});

test('a double or a right click deletes a corner only on its handle, and offers to undo it', (context) => {
  const f = fixture(context), { app, state, pan } = f;
  state.origin = origin;
  state.sites = [plot.map((p) => at(...p))];
  app.recompute();
  assert.equal(pan.dblclick(f.pt(41.25, 21)), false, '6.4 px beside the corner the map zooms in');
  pan.context(f.pt(41.25, 21));
  assert.equal(state.sites[0].length, 4);
  assert.deepEqual(f.undos, []);
  assert.equal(pan.dblclick(f.pt(40.75, 20.5)), true);
  assert.equal(state.sites[0].length, 3);
  assert.equal(f.undos.length, 1);
  assert.match(f.undos[0], /ly.deleted.one|1 corner/);
  app.undo();
  assert.equal(state.sites[0].length, 4);
  pan.context(f.pt(-40, 20));
  assert.deepEqual([state.sites[0].length, f.undos.length], [3, 2]);
  pan.context(f.pt(-40, -20));
  assert.deepEqual([state.sites[0].length, f.undos.length, f.toasts.length], [3, 2, 1], 'three corners remain');
});

test('undo while a plot is drawn takes back its last point; a corner drag given up leaves the plot as it was', (context) => {
  const f = fixture(context), { app, state } = f;
  state.origin = origin;
  state.sites = [[at(-60, -40), at(60, -40), at(60, 40), at(-60, 40)]];
  for (const mode of ['draw', 'zone']) {
    app.mode = mode;
    app.drawing = [at(0, 0), at(10, 0), at(10, 10)];
    app.redo();
    app.undo();
    assert.deepEqual([app.drawing.length, state.sites.length], [2, 1], mode);
  }
  app.mode = 'pan';
  app.drawing = null;
  const before = structuredClone(state.sites);
  for (const giveUp of [() => app.undo(), () => f.pan.cancel()]) {
    app.pushHistory();
    app.selectedSite = 0;
    app.dragging = { ring: 's0', kind: 'vertex', index: 2, from: f.pt(60, 40), sx: f.pt(60, 40).sx, sy: f.pt(60, 40).sy };
    f.pan.drag(f.pt(80, 55));
    assert.notDeepEqual(state.sites, before);
    giveUp();
    f.pan.up(f.pt(80, 55), true);
    assert.deepEqual([app.dragging, state.sites], [null, before]);
    app.undo();
    assert.deepEqual(state.sites, before, 'the step before it, not the drag');
    assert.equal(app.$('#ly-undo').disabled, true);
  }
});
