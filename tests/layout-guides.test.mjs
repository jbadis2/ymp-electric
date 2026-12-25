// PV Layout: the alignment guides of moved tables and of road points.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boxOf, boxesOf, draggedPointLines, fromRows, layoutAxes, nextPointLines, toRows, trackPoint, trackTable,
} from '../assets/js/tools/layout/guides.js';
import { createHitTest } from '../assets/js/tools/layout/hit.js';
import { createSelectMode } from '../assets/js/tools/layout/modes/select.js';
import { createRoadMode } from '../assets/js/tools/layout/modes/road.js';
import { emptyEdits, applyEdits } from '../assets/js/tools/layout/edit.js';
import { localFrame, lonLatToMerc, mercToLonLat, planFrame } from '../assets/js/tools/layout/geo.js';

const near = (a, b, tol = 1e-9, message = '') => assert.ok(Math.abs(a - b) <= tol, `${message} ${a} vs ${b}`);
const MPP = 0.1;                       // metres per pixel: a guide holds within 0.75 m
const D = 4.5;                         // depth of a table
function table(axes, u, v, width = 20, depth = D, id = `${u}:${v}`) {
  const corners = [[u, v], [u + width, v], [u + width, v + depth], [u, v + depth]].map((p) => fromRows(axes, p));
  return { id, corners, modules: [{ key: id, corners }] };
}
/** A grabbed table at the origin and the others around it, in the rows of an azimuth. */
function scene(others, { azimuth = 0, own = [0, 0, 20, D], points = [] } = {}) {
  const axes = layoutAxes(azimuth), track = {
    axes, own: boxOf(table(axes, ...own).corners, axes), others: boxesOf(others.map((o) => table(axes, ...o)), axes), points,
  };
  return (raw, opt) => trackTable(track, raw, MPP, opt);
}

test('a table keeps to its own row or column, exactly, for any azimuth', () => {
  for (const azimuth of [0, 20, -37.5, 90]) {
    const move = scene([], { azimuth }), axes = layoutAxes(azimuth);
    const along = move([31.234, 0.6]);
    assert.deepEqual(along.move, [31.234, 0]);
    near(toRows(axes, along.d)[1], 0, 1e-12);
    near(toRows(axes, along.d)[0], 31.234, 1e-12);
    assert.equal(along.lines.length, 1);
    assert.deepEqual(move([-0.5, 40]).move, [0, 40]);
    assert.deepEqual(move([31, 0.9]).move, [31, 0.9], 'a little further and it leaves');
    assert.equal(move([31, 0.9]).lines.length, 0);
    assert.deepEqual(move([0.4, 0.5]).move, [0.4, 0.5], 'nothing holds it where it starts');
  }
});

test('a table lines up with a neighbour by its middle or by the same edge', () => {
  // another size: 12 m wide, 6 m deep, in the next row
  const move = scene([[30, 20, 12, 6]]);
  const middle = move([26.3, 14]);
  near(middle.move[0], 26); near(middle.move[1], 14);
  assert.equal(middle.lines.length, 1);
  assert.deepEqual(middle.lines[0].marks, [[36, 23]]);
  near(middle.lines[0].a[0], 36); near(middle.lines[0].b[0], 36);
  near(move([30.4, 10]).move[0], 30, 1e-9, 'left edges');
  near(move([21.6, 10]).move[0], 22, 1e-9, 'right edges');
  const cross = move([50.2, 20.75]);
  near(cross.move[1], 20.75, 1e-9, 'the middles along the row');
  assert.equal(cross.move[0], 50.2);
  near(move([50, 20.2]).move[1], 20, 1e-9, 'the front edges');
  const free = move([34, 13]);
  assert.deepEqual([free.move, free.lines], [[34, 13], []]);
});

test('two guides lock the crossing; one leaves the other axis free', () => {
  const move = scene([[30, 20], [60, 40]]);
  const both = move([60.3, 20.4], { corners: false });
  assert.deepEqual([both.move.map((v) => Math.round(v * 1e9) / 1e9), both.lines.length], [[60, 20], 2]);
  const own = move([29.8, 0.3]);
  assert.deepEqual([own.move[1], own.lines.length], [0, 2]);
  near(own.move[0], 30);
});

test('a table far away holds only with nothing between them; on a small scale the guides leave more room than they take', () => {
  const far = scene([[40, 70]])([40.2, 1.1]);
  near(far.move[0], 40);
  assert.equal(far.lines.length, 1);
  assert.equal(scene([[40, 70], [33, 40]])([40.2, 1.1]).lines.length, 0, 'the next table there is another one');
  assert.equal(scene([[40, 130]])([40.2, 1.1]).lines.length, 0, 'off the screen');
  const axes = layoutAxes(0), rows = Array.from({ length: 12 }, (_, i) => table(axes, 30, i * 8 + 20));
  const track = { axes, own: boxOf(table(axes, 0, 0).corners, axes), others: boxesOf(rows, axes) };
  let held = 0;
  for (let i = 0; i < 400; i++) if (trackTable(track, [55, 30 + i * 0.1], 0.8, { corners: false }).lines.length) held++;
  assert.ok(held < 200, `${held} of 400`);
});

test('an exact corner wins over the guides, then an edge; the edge leaves the other axis to them', () => {
  const move = scene([[30, 0.5]]);
  const corner = move([9.4, 0.2]);
  near(corner.move[0], 10); near(corner.move[1], 0.5);
  assert.deepEqual([corner.lines, corner.snap], [[], [30, 0.5]]);
  const point = scene([], { points: [[40, 30]] })([20.6, 25.1]);
  near(point.move[0], 20); near(point.move[1], 25.5);
  assert.deepEqual(point.snap, [40, 30]);
  // on the back edge of a wider table: the middles settle where along it
  const edge = scene([[30, 10, 30, D]])([35.4, 15.1]);
  near(edge.move[1], 14.5);
  near(edge.move[0], 35);
  assert.deepEqual([Boolean(edge.snap), edge.lines.length], [true, 1]);
});

test('the snap of a table is the nearest corner or edge, as testing them one by one', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const axes = layoutAxes(0), CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
  let snapped = 0;
  for (let n = 0; n < 400; n++) {
    const boxes = Array.from({ length: 4 }, () => [random() * 40, random() * 30, 6 + random() * 10, 3 + random() * 4]);
    const move = scene(boxes, { own: [0, 0, 9, 4] }), raw = [random() * 40, random() * 30];
    const own = CORNERS.map(([a, b]) => [raw[0] + a * 9, raw[1] + b * 4]);
    let corner = 1, edge = 0.7;
    for (const [u, v, w, h] of boxes) {
      const q = CORNERS.map(([a, b]) => [u + a * w, v + b * h]);
      for (const [x, y] of own) q.forEach(([ax, ay], i) => {
        const [bx, by] = q[(i + 1) % 4], ux = bx - ax, uy = by - ay, k = ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy);
        corner = Math.min(corner, Math.hypot(ax - x, ay - y));
        if (k >= 0 && k <= 1) edge = Math.min(edge, Math.hypot(ax + k * ux - x, ay + k * uy - y));
      });
    }
    const got = move(raw), jump = Math.hypot(got.move[0] - raw[0], got.move[1] - raw[1]);
    assert.equal(Boolean(got.snap), corner < 1 || edge < 0.7);
    if (corner < 1) near(jump, corner);
    if (got.snap) snapped++;
  }
  assert.ok(snapped > 50);
  assert.equal(axes.length, 2);
});

test('Shift keeps a table on its row or column however far, level with a corner it passes', () => {
  const move = scene([[30, 6]]);
  const strict = { strict: true };
  assert.deepEqual(move([22, 3.4], strict).move, [22, 0]);
  assert.deepEqual(move([3.4, -22], strict).move, [0, -22]);
  const level = move([30.3, 9], strict);
  assert.equal(level.move[1], 0);
  near(level.move[0], 30);
  assert.equal(level.snap, null);
});

test('thousands of tables: well under 4 ms for each move', (context) => {
  const axes = layoutAxes(12), list = Array.from({ length: 10000 }, (_, i) => table(axes, (i % 100) * 21, Math.floor(i / 100) * 9));
  const others = boxesOf(list, axes), track = { axes, own: boxOf(table(axes, 1000, 450).corners, axes), others };
  const start = performance.now();
  for (let i = 0; i < 200; i++) trackTable(track, [30 + i * 0.37, 12 + i * 0.21], MPP);
  const each = (performance.now() - start) / 200;
  context.diagnostic(`${each.toFixed(3)} ms`);
  assert.ok(each < 4, `${each} ms`);
});

/* ── road points ──────────────────────────────────────────────────────── */
const MAP = [[1, 0], [0, 1]];

test('the next point of a road: straight on, or square to the last piece', () => {
  const dir = [Math.cos(0.3), Math.sin(0.3)], points = [[0, 0], [dir[0] * 50, dir[1] * 50]], last = points[1];
  const lines = nextPointLines(points, MAP), at = (s, off) => [last[0] + dir[0] * s - dir[1] * off, last[1] + dir[1] * s + dir[0] * off];
  const on = trackPoint(at(40, 0.6), lines, MPP);
  near((on.point[0] - last[0]) * dir[1] - (on.point[1] - last[1]) * dir[0], 0, 1e-12);
  near(Math.hypot(on.point[0], on.point[1]), 90, 1e-9);
  assert.deepEqual([on.lines.length, on.lines[0].corner], [1, undefined]);
  const side = trackPoint(at(-0.5, -30), lines, MPP);
  near((side.point[0] - last[0]) * dir[0] + (side.point[1] - last[1]) * dir[1], 0, 1e-12);
  assert.ok(side.lines[0].corner, 'the right angle is marked');
  assert.equal(trackPoint(at(40, 0.9), lines, MPP), null, 'a little further and it leaves');
  assert.equal(trackPoint(at(-30, 0.2), lines, MPP), null, 'not back over the road');
  assert.equal(trackPoint(at(3, 0.7), lines, MPP), null, 'close by, only what heads along it');
  const strict = trackPoint(at(40, 9), lines, MPP, { strict: true });
  near((strict.point[0] - last[0]) * dir[1] - (strict.point[1] - last[1]) * dir[0], 0, 1e-12);
});

test('the second point: level or upright on the map, or along the rows of the panels', () => {
  const rows = layoutAxes(20), lines = nextPointLines([[5, 5]], [...rows, ...MAP]);
  assert.equal(lines.length, 4);
  near(trackPoint([60, 5.5], lines, MPP).point[1], 5);
  near(trackPoint([4.6, 60], lines, MPP).point[0], 5);
  const [u, v] = toRows(rows, trackPoint([5 + rows[0][0] * 40, 5.5 + rows[0][1] * 40], lines, MPP).point), [, start] = toRows(rows, [5, 5]);
  near(v, start); assert.ok(u > 30);
  assert.equal(nextPointLines([[0, 0]], [...layoutAxes(1), ...MAP]).length, 2, 'rows nearly level: one guide, not two');
  assert.equal(nextPointLines([], MAP).length, 0);
});

test('the fourth point of a square road closes the rectangle', () => {
  const points = [[0, 0], [50, 0], [50, 30]], lines = nextPointLines(points, MAP);
  const got = trackPoint([0.4, 30.5], lines, MPP, { others: points.slice(0, -1) });
  near(got.point[0], 0); near(got.point[1], 30);
  assert.equal(got.lines.length, 2);
});

test('a dragged point: the bend out, on from its neighbours, and along where it was', () => {
  const road = [[-80, 20], [-40, 0], [0, 12], [40, 0], [80, 20]];
  const drag = (at, q, opt) => trackPoint(q, draggedPointLines(road, at, { was: road[at], axes: MAP }), MPP, { start: road[at], ...opt });
  const flat = drag(2, [5, 0.5]);
  near(flat.point[1], 0);
  assert.deepEqual([flat.lines[0].a, flat.lines[0].b], [[-40, 0], [40, 0]]);
  const onward = drag(2, [-10, -14.6]);
  near(onward.point[1], -15, 0.35);
  near((onward.point[0] + 40) * -20 - onward.point[1] * 40, 0, 1e-9, 'on from the neighbour');
  assert.equal(drag(2, [0.5, 12.5]), null, 'free where it stood');
  const straight = [[0, 0], [40, 0], [80, 0]];
  const end = trackPoint([120, 0.7], draggedPointLines(straight, 2, { was: [80, 0], axes: MAP }), MPP, { start: [80, 0] });
  assert.deepEqual(end.point, [120, 0]);
  const pulled = trackPoint([80.5, -30], draggedPointLines([...straight, [80, 0]], 3, { axes: MAP }), MPP, { start: [80, 0] });
  assert.deepEqual(pulled.point, [80, -30]);
  const loop = draggedPointLines([[0, 0], [100, 0], [100, 60], [0, 60]], 0, { closed: true, was: [0, 0] });
  near(trackPoint([30, 0.4], loop, MPP).point[1], 0);
});

test('on an exact edge the guide settles where along it, and only on the edge itself', () => {
  const lines = nextPointLines([[0, 0], [50, 5]], MAP), edge = [[90, -40], [90, 60]];
  const got = trackPoint([90, 9.6], lines, MPP, { edge });
  assert.equal(got.onEdge, true);
  near(got.point[0], 90); near(got.point[1], 9);
  assert.equal(trackPoint([90, 12], lines, MPP, { edge }), null);
  assert.equal(trackPoint([90, 9.6], lines, MPP, { edge: [[90, 9.3], [90, 60]] }), null);
});

/* ── through the tools, with the map ─────────────────────────────────── */
const ORIGIN = [21.86, 40.12];
/** The tables of the Tables tool, or the Road tool, on a map of `mpp` metres per pixel. */
function tool(context, { tables = [], azimuth = 0, roads = [], sites = [], mpp = 0.1 } = {}) {
  const nodes = new Map(), $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, { value: '', dataset: {}, focus() {}, setAttribute() {}, addEventListener() {}, offsetTop: 0, offsetLeft: 0, offsetWidth: 0, offsetHeight: 0 });
    return nodes.get(id);
  };
  globalThis.matchMedia = () => ({ matches: false });
  context.after(() => { delete globalThis.matchMedia; });
  const [cx, cy] = lonLatToMerc(...ORIGIN), scale = Math.cos((ORIGIN[1] * Math.PI) / 180) / mpp;
  const mercToScreen = (x, y) => [500 + (x - cx) * scale, 500 - (y - cy) * scale], screenToMerc = (x, y) => [cx + (x - 500) / scale, cy - (y - 500) / scale];
  const frame = planFrame(...ORIGIN), axes = layoutAxes(azimuth), steps = [];
  const state = { sites, zones: [], roads, edits: emptyEdits(), removed: new Set(), aoi: null };
  const app = {
    $, state, modes: {}, mode: 'select', selection: new Set(), layout: null, roadEdit: -1, roadSnapSites: sites.map((ring) => ring.map((p) => lonLatToMerc(...p))), roadSnapRoads: [],
    F: { plain: { format: String }, int: { format: String } }, mapEl: $('map'), statusMsg: $('status'), pushHistory: () => steps.push(1), afterEdit() {}, toast() {},
    underlay: { snapCorner: () => null, snapEdge: () => null }, electricalControls: { followTables() {} },
    select: (next) => { app.selection = new Set(next?.ids); },
    map: {
      width: 1000, height: 1000, redraw() {}, metresPerPixel: () => mpp, mercToScreen, screenToMerc, fitLonLat() {},
      lonLatToScreen: (lon, lat) => mercToScreen(...lonLatToMerc(lon, lat)), screenToLonLat: (x, y) => mercToLonLat(...screenToMerc(x, y)),
    },
    setMode(m) { app.mode = m; },
    rebuildLayout() {
      const placed = applyEdits(tables.map((box) => table(axes, ...box)), state.edits).tables;
      const tq = placed.map(({ id, corners }) => {
        const q = corners.flatMap((p) => lonLatToMerc(...frame.toLonLat(...p))), xs = [0, 2, 4, 6].map((i) => q[i]), ys = [1, 3, 5, 7].map((i) => q[i]);
        return { id, q, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
      });
      app.layout = { placed, result: { tables: placed, geom: { mw: 0.1, ml: 0.1 } }, tq, tabs: tq.map(({ q }) => q), mods: [], frame, params: { azimuth }, blocked: new Set(), conflicts: new Set() };
    },
  };
  if (tables.length) app.rebuildLayout();
  Object.assign(app, createHitTest(app));
  Object.assign(app, createSelectMode(app), createRoadMode(app));
  const point = (ll, e) => { const [sx, sy] = app.scr(...ll); return { sx, sy, lon: ll[0], lat: ll[1], e: { pointerType: 'mouse', ...e } }; };
  return {
    app, state, steps, frame, axes, at: (u, v, e) => point(frame.toLonLat(...fromRows(axes, [u, v])), e), point,
    middle: (id) => boxOf(app.layout.result.tables.find((tb) => tb.id === id).corners, axes).c,
  };
}

test('a dragged table keeps its row to well under a millimetre; Shift, the preview and one undo step', (context) => {
  const f = tool(context, { tables: [[0, 0], [40, 30]], azimuth: 20 }), mode = f.app.modes.select;
  mode.down(f.at(3, 2));
  mode.drag(f.at(20, 9));
  assert.equal(f.app.editPreview().lines.length, 0);
  mode.drag(f.at(-27.3, 2.55));
  const { lines, length } = f.app.editPreview();
  assert.deepEqual([lines.length, Math.round(length * 1e4) / 1e4], [1, 30.3]);
  mode.up(f.at(-27.3, 2.55), true);
  near(f.middle('0:0')[1], D / 2, 1e-9);
  near(f.middle('0:0')[0], 10 - 30.3, 1e-6);
  assert.equal(f.steps.length, 1);
  mode.down(f.at(-27, 2));
  mode.drag(f.at(-24, -28, { shiftKey: true }));
  mode.up(f.at(-24, -28, { shiftKey: true }), true);
  near(f.middle('0:0')[0], 10 - 30.3, 1e-6);
  near(f.middle('0:0')[1], D / 2 - 30, 1e-6);
});

test('Shift held from the press adds the table to the selection and does not constrain it', (context) => {
  const f = tool(context, { tables: [[0, 0], [40, 30]] }), mode = f.app.modes.select, shift = { shiftKey: true };
  f.app.selection = new Set(['40:30']);
  mode.down(f.at(3, 2, shift));
  mode.drag(f.at(-20, -12, shift));
  assert.deepEqual([...f.app.selection].sort(), ['0:0', '40:30']);
  mode.up(f.at(-20, -12, shift), true);
  near(f.middle('0:0')[0], 10 - 23, 1e-6); near(f.middle('0:0')[1], D / 2 - 14, 1e-6);
  near(f.middle('40:30')[0], 50 - 23, 1e-6, 'the selection moves as one');
});

test('Move and Copy hold to the row of the base point and to the tables near the destination', (context) => {
  const f = tool(context, { tables: [[0, 0], [40, 30, 12, 6]], azimuth: -15 }), mode = f.app.modes.select;
  f.app.selection = new Set(['0:0']);
  mode.key({ key: 'm' });
  mode.click(f.at(5, 2.2));
  mode.click(f.at(65, 2.6));
  near(f.middle('0:0')[1], D / 2, 1e-9);
  near(f.middle('0:0')[0], 70, 1e-6);
  mode.key({ key: 'c' });
  mode.click(f.at(65, 2.2));
  mode.click(f.at(40.7, 17));
  near(f.middle('c1')[0], 46, 1e-6, 'the middle of the wider one');
  mode.click(f.at(97, 2.5));
  near(f.middle('c2')[1], D / 2, 1e-9);
  assert.equal(f.steps.length, 3);
});

test('a road is continued straight, square, and up to the edge of the plot', (context) => {
  const frame = localFrame(...ORIGIN), geo = (...p) => frame.toLonLat(...p);
  const f = tool(context, { sites: [[geo(-200, -200), geo(45, -200), geo(45, 200), geo(-200, 200)]] }), { app } = f;
  app.beginRoad();
  const click = (x, y, e) => app.modes.road.click(f.point(geo(x, y), e)), local = () => app.drawing.map((p) => frame.toLocal(...p));
  click(-40, -10); click(-10, -4); click(14, 0.4);
  let [a, b, c] = local();
  near(((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]), 0, 1e-4);
  click(44.6, 7.4);
  const edge = local()[3];
  near(edge[0], 45, 1e-4, 'on the boundary');
  near(((b[0] - a[0]) * (edge[1] - a[1]) - (b[1] - a[1]) * (edge[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]), 0, 1e-4, 'and straight');
  app.popPoint();
  click(20, -28.9);
  const d = local()[3];
  near((c[0] - b[0]) * (d[0] - c[0]) + (c[1] - b[1]) * (d[1] - c[1]), 0, 1e-4);
});

test('a new road from the end of another goes on straight; a dragged end stays on its line', (context) => {
  const frame = localFrame(...ORIGIN), geo = (...p) => frame.toLonLat(...p);
  const f = tool(context, { roads: [{ points: [geo(-40, -20), geo(0, 0)], width: 4, offset: 0 }] }), { app } = f;
  app.beginRoad();
  app.modes.road.click(f.point(geo(0.3, 0.2)));
  app.modes.road.click(f.point(geo(30, 15.5)));
  const [x, y] = frame.toLocal(...app.drawing[1]);
  near(y, x / 2, 1e-4);
  const { mode } = app;
  assert.equal(mode, 'road');
  app.setMode('pan');
  app.drawing = null;
  app.roadSnapsWithout = () => [];
  app.selected = () => null;
  app.dragging = { kind: 'vertex', ring: 'r0', index: 1 };
  app.dragRoadPoint(f.point(geo(24, 12.4)));
  const end = frame.toLocal(...app.dragging.points[1]);
  near(end[1], end[0] / 2, 1e-4);
  assert.equal(app.dragging.aim.lines.length, 1);
  app.dragRoadPoint(f.point(geo(24, 14)));
  near(frame.toLocal(...app.dragging.points[1])[1], 14, 1e-4);
});
