import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { createShare } from '../assets/js/tools/layout/share.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createSelection } from '../assets/js/tools/layout/selection.js';
import { createEraseMode } from '../assets/js/tools/layout/modes/erase.js';
import { createStorageControls, storageValue } from '../assets/js/tools/layout/storage-controls.js';
import { drawStorage, drawStorageLabels } from '../assets/js/tools/layout/storage-overlay.js';
import { freeStoragePoint, newStorageItem, nextStorageId, storageUnder, STORAGE_SIZES } from '../assets/js/tools/layout/storage.js';
import { countDeleted } from '../assets/js/tools/layout/selection-rules.js';
import { newSubstation, parseSubstation, withKva } from '../assets/js/tools/layout/substation.js';
import { parseManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { terrainDesign } from '../assets/js/tools/layout/terrain-scene.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import '../assets/js/tools/layout/strings.js';

const origin = [23.9, 38.4], frame = localFrame(...origin), SCALE = 10;
const geo = (x, y) => frame.toLonLat(x, y);
const near = (a, b, tolerance = 1e-3) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≈ ${b}`);

/** The tool without its page: a filled plot of 100 × 60 m, 10 px a metre. */
function setup(context) {
  const nodes = new Map();
  const $ = (selector) => {
    if (!nodes.has(selector)) {
      const events = {};
      nodes.set(selector, {
        dataset: {}, attributes: {}, value: '', classList: { toggle() {} }, querySelector: $, focus() {}, blur() {}, events,
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(type, run) { events[type] = run; },
      });
    }
    return nodes.get(selector);
  };
  const globals = { localStorage: { getItem() {}, setItem() {} }, window: { addEventListener() {} }, document: { activeElement: null } };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    context.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 4, useGrouping: false }), toasts = [], deleted = [], erased = [];
  const app = {
    $, changed() {}, toast: (text) => toasts.push(text), root: { querySelector: $ }, form: { querySelectorAll: () => [] }, modes: {}, mode: 'pan',
    F: { plain: format, m0: format, m2: format, kwp: format, int: format, pct: format },
    fmtLen: String, fmtArea: String, syncControls() {}, syncEditUi() {}, stale: false, selection: new Set(), selectedStorage: null, selectedRoad: -1, pickedRoad: () => app.selectedRoad, roadAt: () => -1,
    map: {
      redraw() {}, setBasemap() {}, setClip() {}, setView() {}, fitLonLat() {},
      lonLatToScreen: (...p) => { const [x, y] = frame.toLocal(...p); return [x * SCALE, -y * SCALE]; }, screenToLonLat: (x, y) => geo(x / SCALE, -y / SCALE),
    },
    electricalControls: {
      refresh() {}, setSelection() {}, selected: () => null, equipmentAt: () => null, lineAt: () => null, stationAngle: () => 0, followBlocked() {},
      eraseTarget: () => null, eraseBoxTarget: () => null, erase: (target, also) => erased.push([target, also]),
    },
    underlay: { discard() {}, sync() {} }, mapEl: $('#map'), cursorEl: $('#cursor'), aoiMercator: () => null, allPoints: () => app.state.sites.flat(),
    insideAoi: () => true, renderZones() {}, closePreview() {}, closeTerrain() {}, countOf: (kind, n) => `${n} ${kind}`,
    toastDeleted: (counts) => deleted.push(counts), hitHandle: () => null, moduleAt: () => null, tableAt: () => null, zoneAt: () => -1, siteAt: () => -1,
    scr: (...p) => app.map.lonLatToScreen(...p),
  };
  app.setMode = (mode) => { if (mode !== 'storage') app.storageControls.reset(); app.mode = mode; };
  Object.assign(app, createStore(app), { save() {} });
  app.storageControls = createStorageControls(app);
  Object.assign(app, createSelection(app), createResults(app), createProject(app), createShare(app));
  Object.assign(app, createEraseMode(app));
  Object.assign(app.state, { origin, sites: [[[-50, -30], [50, -30], [50, 30], [-50, 30]].map((p) => geo(...p))] });
  app.recompute(true);
  const at = (x, y, e = {}) => { const [lon, lat] = geo(x, y); return { lon, lat, sx: x * SCALE, sy: -y * SCALE, e }; };
  const press = (id) => $(`#ly-st-${id}`).events.click();
  const type = (id, value) => { const field = $(`#ly-st-${id}`); field.value = value; field.events.change(); return field.value; };
  const local = (id) => frame.toLocal(...app.state.storage.find((item) => item.id === id).point);
  let steps = 0;
  const push = app.pushHistory;
  app.pushHistory = (...args) => { steps++; push(...args); };
  return { app, state: app.state, $, at, press, type, local, toasts, deleted, erased, steps: () => steps, click: (x, y) => app.modes.storage.click(at(x, y)) };
}

test('a press of the button places one after another, until it is pressed again', (context) => {
  const { app, state, press, click, $, steps } = setup(context);
  press('container');
  assert.equal(app.mode, 'storage');
  assert.equal($('#ly-st-container').attributes['aria-pressed'], 'true');
  click(0, 0); click(0, 5); click(0, 10);
  assert.deepEqual(state.storage.map(({ id, type }) => [id, type]), [[0, 'container'], [1, 'container'], [2, 'container']]);
  assert.equal(steps(), 3);
  click(0.5, 0.2);
  assert.equal(state.storage.length, 3, 'a second one never lands on the first');
  assert.equal(app.selected().kind, 'storage');
  assert.deepEqual([...app.selected().ids], [0]);
  press('container');
  assert.equal(app.mode, 'pan');
  assert.equal($('#ly-st-container').attributes['aria-pressed'], 'false');
});

test('a new item takes the dimensions used last for its type, and lines up with the rows', (context) => {
  const { app, state, press, click, type } = setup(context);
  app.electricalControls.stationAngle = () => 12;
  press('container');
  click(0, 0);
  assert.equal(type('length', '12,2'), 12.2);
  type('width', '2.5'); type('height', '3.2');
  click(0, 8);
  press('pcs');
  click(20, 0);
  const size = ({ length, width, height }) => [length, width, height];
  assert.deepEqual(size(state.storage[1]), [12.2, 2.5, 3.2]);
  assert.deepEqual(size(state.storage[2]), Object.values(STORAGE_SIZES.pcs));
  assert.deepEqual(state.storage.map(({ rotation }) => rotation), [12, 12, 12]);
  press('rotate');
  click(24, 0);
  assert.equal(state.storage[3].rotation, 102, 'turned while placing: the next follow');
  // the first is edited later: its size is the one used last
  app.setMode('pan');
  app.select({ kind: 'storage', ids: new Set([0]) });
  type('height', '4');
  press('container');
  click(0, 16);
  assert.equal(state.storage[4].height, 4);
});

test('typed values: a comma or a point, brought into range, nonsense changes nothing', (context) => {
  const { state, press, click, type, steps } = setup(context);
  assert.deepEqual(['2,5', ' 3.1 ', '', 'abc', undefined, '-4'].map(storageValue), [2.5, 3.1, null, null, null, -4]);
  press('cabinet');
  click(0, 0);
  const before = steps();
  assert.equal(type('height', ''), STORAGE_SIZES.cabinet.height);
  assert.equal(type('length', 'x'), STORAGE_SIZES.cabinet.length);
  assert.equal(steps(), before);
  assert.equal(type('height', '99'), 12);
  assert.equal(type('height', '99'), 12);
  assert.equal(steps(), before + 1, 'the same value again is no step');
  assert.equal(type('rotation', '270'), -90);
  type('name', '  BESS A ');
  assert.equal(state.storage[0].name, 'BESS A');
  type('name', '');
  assert.equal('name' in state.storage[0], false);
});

test('tables give way to the footprint and come back with undo, one step an edit', (context) => {
  const { app, state, press, click, toasts, local, at, steps } = setup(context);
  const all = app.layout.result.tables.length, table = app.layout.result.tables[0];
  const centre = table.corners.reduce(([x, y], [a, b]) => [x + a / 4, y + b / 4], [0, 0]);
  const [x, y] = frame.toLocal(...app.layout.frame.toLonLat(...centre));
  press('container');
  click(x, y);
  const left = app.layout.result.tables.length;
  assert.ok(left < all);
  assert.match(toasts.at(-1), new RegExp(`${all - left} table`));
  app.setMode('pan');
  assert.ok(app.storageControls.startDrag(at(x + 1, y)));
  app.storageControls.dragTo(at(x + 101, y));
  near(frame.toLocal(...app.storageControls.view().items[0].point)[0], x + 100);
  near(local(0)[0], x);
  app.storageControls.finishDrag(at(x + 101, y), true);
  near(local(0)[0], x + 100);
  assert.equal(app.layout.result.tables.length, all);
  assert.equal(steps(), 2);
  app.undo();
  near(local(0)[0], x);
  assert.equal(app.layout.result.tables.length, left);
  app.undo();
  assert.deepEqual(state.storage, []);
  assert.equal(app.layout.result.tables.length, all);
  assert.equal(app.selected(), null);
  app.redo(); app.redo();
  near(local(0)[0], x + 100);
  assert.equal(app.layout.result.tables.length, all);
});

test('duplicates line up in free places; arrows nudge; delete is one step', (context) => {
  const { app, state, press, click, local, deleted, steps } = setup(context);
  press('container');
  click(0, 0);
  press('copy'); press('copy');
  const { width } = STORAGE_SIZES.container;
  near(local(1)[1], -(width + 1)); near(local(2)[1], -2 * (width + 1));
  app.select({ kind: 'storage', ids: new Set([0]) });
  press('copy');
  near(local(3)[1], -3 * (width + 1));
  assert.equal(app.storageControls.key({ key: 'ArrowRight', shiftKey: true }), true);
  near(local(3)[0], 1);
  assert.equal(app.storageControls.key({ key: 'ArrowUp' }), true);
  near(local(3)[1], -3 * (width + 1) + 0.1);
  const before = steps();
  assert.equal(app.deleteSelected(), true);
  assert.deepEqual(state.storage.map(({ id }) => id), [0, 1, 2]);
  assert.equal(steps(), before + 1);
  assert.deepEqual(deleted, [{ containers: 1, cabinets: 0, pcs: 0 }]);
  assert.equal(app.storageControls.key({ key: 'ArrowUp' }), false, 'nothing selected: the arrows move the map');
});

/** Pairs of items that stand on each other. */
const onEachOther = (items) => items.flatMap((item) => storageUnder(item, items).map(({ id }) => [item.id, id]));

test('a battery never lands on another: a click beside one, Move and a drag put it next to it', (context) => {
  const { app, state, press, click, local, at, steps } = setup(context), { width } = STORAGE_SIZES.container;
  press('container');
  click(0, 0); click(0, 1.5);
  near(local(1)[1], width, 0.011); near(local(1)[0], 0);
  click(30, 0); click(40, 0);
  app.setMode('pan');
  app.select({ kind: 'storage', ids: new Set([2]) });
  press('move');
  near(frame.toLocal(...(app.hoverPt = at(0, -1), app.storageControls.view().ghost.point))[1], -width, 0.011);
  click(0, -1);
  near(local(2)[1], -width, 0.011);
  app.setMode('pan');
  assert.ok(app.storageControls.startDrag(at(40, 0)));
  for (let x = 39; x >= 0; x--) {
    app.storageControls.dragTo(at(x, 0.4));
    assert.deepEqual(onEachOther(app.storageControls.view().items), [], `on the way, at ${x} m`);
  }
  const before = steps();
  app.storageControls.finishDrag(at(0, 0.4), true);
  assert.deepEqual(onEachOther(state.storage), []);
  assert.equal(steps(), before + 1);
});

test('arrows, size and angle stop at the next battery, with its name, and are no step', (context) => {
  const { app, state, press, click, type, toasts, steps } = setup(context), { length, width } = STORAGE_SIZES.container;
  press('container');
  click(0, 0); click(0, 3);
  app.setMode('pan');
  app.select({ kind: 'storage', ids: new Set([0]) });
  const before = steps(), item = structuredClone(state.storage[0]);
  toasts.length = 0;
  app.storageControls.key({ key: 'ArrowUp', shiftKey: true });
  assert.equal(type('width', '4'), width);
  press('rotate');
  assert.deepEqual(state.storage[0], item);
  assert.equal(steps(), before);
  assert.equal(toasts.length, 3);
  assert.ok(toasts.every((text) => text.includes('2')), toasts.join());
  assert.equal(type('length', '7'), 7, 'what fits is taken');
  assert.notEqual(length, 7);
});

test('a saved project with two on one spot opens as it was, and they can be taken apart', (context) => {
  const { app, state, type, at, local } = setup(context);
  state.storage = [0, 1].map((id) => newStorageItem(id, 'container', geo(0, 0)));
  app.loadState(JSON.parse(JSON.stringify(app.snapshot())));
  assert.equal(onEachOther(state.storage).length, 2);
  app.select({ kind: 'storage', ids: new Set([1]) });
  type('name', 'B'); type('height', '3'); type('length', '5');
  assert.deepEqual([state.storage[1].name, state.storage[1].height, state.storage[1].length], ['B', 3, 5]);
  app.storageControls.key({ key: 'ArrowUp' });
  near(local(1)[1], 0.1);
  app.storageControls.key({ key: 'ArrowDown' });
  near(local(1)[1], 0.1);
  app.storageControls.startDrag(at(0, 0.1));
  app.storageControls.finishDrag(at(0, 1), true);
  assert.deepEqual(onEachOther(state.storage), []);
});

test('the free place is beside, at any angle and between types; none in a gap too small', () => {
  const box = (id, type, x, y, rotation = 0) => newStorageItem(id, type, geo(x, y), { rotation });
  for (let angle = 0; angle < 180; angle += 15) for (const type of ['container', 'cabinet', 'pcs']) {
    const others = [box(0, 'container', 0, 0, 20)], item = box(1, type, 0.7, 0.9, angle);
    assert.equal(storageUnder(item, others).length, 1);
    const point = freeStoragePoint(item, others);
    assert.deepEqual(storageUnder({ ...item, point }, others), []);
    assert.ok(Math.hypot(...frame.toLocal(...point)) < 6);
  }
  const free = box(1, 'pcs', 0, 2);
  assert.equal(freeStoragePoint(free, [box(0, 'container', 0, 0)]), free.point, 'free already: it stays');
  assert.equal(freeStoragePoint(box(2, 'container', 0, 0), [box(0, 'container', 0, 1.7), box(1, 'container', 0, -1.7)]), null);
});

test('Move puts the selected item where the click is', (context) => {
  const { app, press, click, local, steps } = setup(context);
  press('cabinet');
  click(0, 0);
  app.setMode('pan');
  press('move');
  assert.equal(app.mode, 'storage');
  assert.ok(app.storageControls.moving());
  click(7, 3);
  assert.equal(app.mode, 'pan');
  near(local(0)[0], 7); near(local(0)[1], 3);
  assert.equal(steps(), 2);
});

test('a click takes the item before the panel and the cable, equipment before it', (context) => {
  const { app, press, click, at } = setup(context);
  press('container');
  click(0, 0);
  app.setMode('pan');
  app.electricalControls.lineAt = () => ({ kind: 'cable', ids: new Set(['ac:0']) });
  assert.equal(app.objectAt(at(1, 0.5)).kind, 'storage');
  assert.equal(app.objectAt(at(20, 0.5)).kind, 'cable');
  app.electricalControls.equipmentAt = () => ({ kind: 'inverter', ids: new Set([0]) });
  assert.equal(app.objectAt(at(1, 0.5)).kind, 'inverter');
});

test('the eraser takes items by click and by box, with the rest of the box in the same step', (context) => {
  const { app, state, press, click, at, erased, steps } = setup(context);
  press('container');
  click(0, 0); click(0, 10); click(30, 0);
  const before = steps();
  app.modes.erase.click(at(1, 0));
  assert.deepEqual(state.storage.map(({ id }) => id), [1, 2]);
  assert.deepEqual(erased.at(-1)[1], { containers: 1, cabinets: 0, pcs: 0 });
  app.electricalControls.eraseBoxTarget = () => ({ strings: new Set([4]) });
  app.modes.erase.down(at(-5, 15)); app.modes.erase.drag(at(35, -5)); app.modes.erase.up(at(35, -5), true);
  assert.deepEqual(state.storage, []);
  assert.equal(steps(), before + 2);
  assert.deepEqual([...erased.at(-1)[0].strings], [4]);
  assert.deepEqual(countDeleted(erased.at(-1)[1]), [['container', 2]]);
});

test('a saved project and a link carry the items; the section opens only for a project that has them', (context) => {
  const { app, state, press, click, type, $ } = setup(context);
  app.afterLoad();
  assert.equal($('#ly-storage').open, false);
  press('container'); click(0, 0); type('height', '3.3'); type('rotation', '15'); type('name', 'A');
  press('pcs'); click(8, 0);
  const saved = JSON.parse(JSON.stringify(app.snapshot())), items = structuredClone(state.storage), link = app.hashParams().toString();
  app.clearProjectSession();
  Object.assign(state, app.projectDefaults());
  app.afterLoad();
  assert.deepEqual(state.storage, [], 'a new project has none');
  assert.equal($('#ly-storage').open, false);
  assert.equal(app.hashParams().has('st'), false);
  press('container'); click(0, 0);
  assert.equal(state.storage[0].height, STORAGE_SIZES.container.height, 'nor the sizes of the last project');
  app.setMode('pan');
  app.loadState(saved); app.afterLoad();
  assert.deepEqual(state.storage, items);
  assert.equal($('#ly-storage').open, true);

  Object.assign(state, app.projectDefaults());
  app.applyHash(new URLSearchParams(link));
  assert.equal(state.storage.length, 2);
  state.storage.forEach((item, i) => {
    const { point, ...rest } = items[i], { point: there, ...shared } = item;
    assert.deepEqual(shared, rest);
    near(there[0], point[0], 1e-9); near(there[1], point[1], 1e-9);
  });
  const broken = new URLSearchParams(link);
  broken.set('st', 'container,,38.4,6,2,3,0|x,23.9,38.4,6,2,3,0|pcs,23.9,38.4');
  Object.assign(state, app.projectDefaults());
  app.applyHash(broken);
  assert.deepEqual(state.storage.map(({ type, height }) => [type, height]), [['pcs', STORAGE_SIZES.pcs.height]]);
});

test('a link keeps the names, also with its own separators in them, and opens without a plot', (context) => {
  const { app, state } = setup(context), names = ['Κύριο, 50% | Α', 'α;β~γ', '%zz'];
  state.sites = [];
  state.storage = names.map((name, i) => newStorageItem(i, 'pcs', geo(i * 10, 0), { name }));
  const link = app.hashParams().toString();
  Object.assign(state, app.projectDefaults());
  app.applyHash(new URLSearchParams(link));
  assert.deepEqual(state.storage.map(({ name }) => name), names);
  app.applyHash(new URLSearchParams('st=container,23.9,38.4,6,2,3,0'));
  assert.equal(state.storage.length, 3, 'saved work stays');
});

test('no free place for a copy is said; the ids never run out; cables hear of the tables that give way', (context) => {
  const { app, state, press, click, toasts } = setup(context), heard = [];
  app.electricalControls.followBlocked = (before) => heard.push([before.size, app.layout.blocked.size]);
  press('container'); click(0, 0);
  assert.equal(heard.length, 1);
  assert.ok(heard[0][0] === 0 && heard[0][1] > 0);
  app.insideAoi = () => false;
  toasts.length = 0;
  press('copy');
  assert.equal(state.storage.length, 1);
  assert.equal(toasts.length, 1);
  assert.equal(nextStorageId([{ id: 0 }, { id: 999999999 }]), 1);
});

test('the footprint of a substation follows the kVA also with a height of its own', () => {
  const station = withKva({ ...newSubstation(0, origin, { kva: 1600 }), height: 3.2 }, 3150), usual = newSubstation(0, origin, { kva: 3150 });
  assert.deepEqual([station.length, station.width, station.height], [usual.length, usual.width, 3.2]);
});

test('drawn to scale; the name only where it fits', () => {
  const texts = [], points = [];
  const ctx = new Proxy({ measureText: (text) => ({ width: text.length * 7 }), fillText: (text) => texts.push(text), moveTo: (...p) => points.push(p), lineTo: (...p) => points.push(p) },
    { get: (target, key) => target[key] ?? (() => {}), set: () => true });
  const map = (scale) => ({ width: 800, height: 600, lonLatToScreen: (...p) => { const [x, y] = frame.toLocal(...p); return [400 + x * scale, 300 - y * scale]; } });
  const view = { items: [newStorageItem(0, 'container', origin, { length: 6, width: 2.4 })], names: new Map([[0, { name: 'Battery 1', short: '1' }]]), selected: null, ghost: null };
  drawStorage(ctx, map(20), view);
  near(points[1][0] - points[0][0], 120, 0.01);
  near(points[1][1] - points[2][1], 48, 0.01);
  for (const scale of [20, 8, 2]) drawStorageLabels(ctx, map(scale), view);
  assert.deepEqual(texts, ['Battery 1', '1']);
});

test('the height of a substation is kept by the project and reaches the 3D view', (context) => {
  const { app, state } = setup(context);
  const station = { ...newSubstation(0, geo(60, 0)), height: 3.75 };
  state.manualElectrical = parseManualElectrical({ v: 1, substations: [station] });
  app.refreshElectrical();
  app.loadState(JSON.parse(JSON.stringify(app.snapshot())));
  assert.equal(state.manualElectrical.substations[0].height, 3.75);
  assert.equal(terrainDesign(state, app.layout, app.electricalSolution, app.layout.frame).substations[0].height, 3.75);
  assert.deepEqual([0, 99].map((height) => parseSubstation({ ...station, height }).height), [1.5, 6]);
});
