import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setLang, t } from '../assets/js/i18n.js?v=__BUILD__';
import { OBJECT_ICONS } from '../assets/js/tools/layout/object-icons.js';
import { MARK, isMarker, onObject } from '../assets/js/tools/layout/object-overlay.js';
import { drawObjectMarkers, drawStorage, drawStorageLabels } from '../assets/js/tools/layout/storage-overlay.js';
import { OBJECT_SPECS, OBJECT_TYPES } from '../assets/js/tools/layout/site-objects.js';
import { newStorageItem, storageUnder } from '../assets/js/tools/layout/storage.js';
import { countDeleted } from '../assets/js/tools/layout/selection-rules.js';
import { newSubstation } from '../assets/js/tools/layout/substation.js';
import { electricalObstacles } from '../assets/js/tools/layout/object-placement.js';
import { SCALE, frame, geo, near, origin, setup } from './storage-tool.mjs';

const xy = (item) => frame.toLocal(...item.point);
const at = (item, x, y, tolerance = 0.012) => { const p = xy(item); near(p[0], x, tolerance); near(p[1], y, tolerance); };
/** A field of the site equipment in the bar: what stands in it after the user typed. */
const enter = ({ $ }, id, value) => { const field = $(`#ly-ob-${id}`); field.value = value; field.events.change(); return field.value; };
const pick = ({ app }, id) => { app.setMode('pan'); app.select({ kind: 'storage', ids: new Set([id]) }); app.storageControls.syncBar(); };

test('each kind is placed by its button, several in a row, and stands clear of the rest', (context) => {
  const { app, state, press, click, toasts } = setup(context);
  const spots = { camera: [-40, 0], weather: [-30, 0], control: [-20, 0], light: [0, 0], rod: [10, 0], fire: [20, 0], tank: [32, 0], gate: [0, -29] };
  for (const type of OBJECT_TYPES) { press(type); click(...spots[type]); }
  assert.deepEqual(state.storage.map(({ type }) => type), OBJECT_TYPES);
  for (const { id, type, ...rest } of state.storage) for (const [key, value] of Object.entries(OBJECT_SPECS[type].size)) assert.equal(rest[key], value, `${type} ${key}`);
  assert.ok(toasts.some((text) => text.includes('table')), 'the panels give way');
  press('camera');
  click(-10, 10); click(-10, 14);
  assert.equal(state.storage.length, 10);
  assert.ok(app.modes.storage.key({ key: 'Escape' }));
  assert.equal(app.mode, 'pan');
  press('control'); click(33, 0);
  assert.equal(state.storage.length, 10);
  assert.deepEqual([...app.selected().ids], [OBJECT_TYPES.indexOf('tank')], 'a click on a thing selects it');
  click(35, 0);
  assert.equal(state.storage.length, 11, 'too near: beside it');
  assert.ok(Math.hypot(xy(state.storage[10])[0] - 35, xy(state.storage[10])[1]) > 0.5);
  for (const item of state.storage) assert.deepEqual(storageUnder(item, state.storage), []);
});

test('the bar shows only the sizes the user sets, each in its range', (context) => {
  const tool = setup(context), { app, state, $, press, click } = tool;
  const shown = () => ['#ly-st-size', '#ly-ob-span-field', '#ly-ob-height-field', '#ly-ob-heads-field', '#ly-ob-kind', '#ly-st-rotation-field'].map((id) => Number(!$(id).hidden)).join('');
  const want = { camera: '001101', weather: '001001', control: '100001', gate: '011010', light: '001101', rod: '001000', fire: '000001', tank: '011000' };
  state.storage = OBJECT_TYPES.map((type, i) => newStorageItem(i, type, geo(-40 + i * 11, type === 'gate' ? -30 : 0)));
  OBJECT_TYPES.forEach((type, i) => { pick(tool, i); assert.equal(shown(), want[type], type); });
  const id = OBJECT_TYPES.indexOf('tank'), tank = () => state.storage[id];
  pick(tool, id);
  assert.equal($('#ly-ob-span').value, 2, 'a radius, not a diameter');
  assert.deepEqual([$('#ly-ob-span').min, $('#ly-ob-span').max, $('#ly-ob-span-name').textContent], [0.5, 12, t('ly.ob.radius')]);
  assert.equal(enter(tool, 'span', '3,5'), 3.5);
  assert.deepEqual([tank().length, tank().width], [7, 7]);
  assert.equal(enter(tool, 'height', '50'), 12);
  assert.equal(enter(tool, 'height', 'abc'), 12);
  // the battery after it has its own fields and range again
  press('container'); click(0, 20); pick(tool, 8);
  assert.equal(shown(), '100001');
  assert.equal($('#ly-st-length').max, 40);
  // heads and leaves
  pick(tool, 0); assert.equal($('#ly-ob-heads').value, '2'); enter(tool, 'heads', '4');
  assert.equal(state.storage[0].option, 4);
  pick(tool, 3); enter(tool, 'kind', '2');
  assert.equal(state.storage[3].option, 2);
  app.undo(); assert.equal(state.storage[3].option, 1);
  app.redo(); assert.equal(state.storage[3].option, 2);
});

test('a gate stands on the boundary however it is placed, dragged, nudged or copied', (context) => {
  const tool = setup(context), { app, state, press, click, toasts, steps } = tool, move = (x, y) => tool.at(x, y);
  press('gate'); click(10, -20);
  at(state.storage[0], 10, -30); near(state.storage[0].rotation, 0);
  app.setMode('pan');
  assert.ok(app.storageControls.startDrag(move(10, -30)));
  app.storageControls.dragTo(move(46, 4));
  at(app.storageControls.view().items[0], 50, 4);
  app.storageControls.finishDrag(move(46, 4), true);
  at(state.storage[0], 50, 4); near(state.storage[0].rotation, 90);
  const before = steps();
  app.storageControls.key({ key: 'ArrowUp', shiftKey: true });
  at(state.storage[0], 50, 5);
  app.storageControls.key({ key: 'ArrowRight', shiftKey: true });
  at(state.storage[0], 50, 5);
  assert.equal(steps(), before + 1, 'across the boundary there is nowhere to go');
  press('copy');
  assert.equal(state.storage.length, 2);
  near(xy(state.storage[1])[0], 50, 0.02);
  assert.deepEqual(storageUnder(state.storage[1], state.storage), []);
  // no room: said, and it stays as it was
  pick(tool, 0);
  const { length } = state.storage[0];
  toasts.length = 0;
  assert.equal(enter(tool, 'span', '14'), length);
  assert.match(toasts[0], /2/, 'the name of the gate in the way');
  state.sites = []; toasts.length = 0;
  press('gate'); click(0, 0);
  assert.deepEqual(toasts, [t('ly.ob.gate.site')]);
});

test('a new gate takes the opening of the road, until the user gives one', (context) => {
  const tool = setup(context), { app, state, press, click, toasts } = tool;
  state.roads = [[-20, 7], [20, 4]].map(([x, width]) => ({ points: [geo(x, -60), geo(x, 0)], width, offset: 0 }));
  app.recompute(true);
  press('gate');
  click(-18, -29); at(state.storage[0], -20, -30); assert.equal(state.storage[0].length, 7);
  click(0, -29); assert.equal(state.storage[1].length, 6, 'away from a road the usual one');
  assert.equal(enter(tool, 'span', '8'), 8);
  click(19, -29); at(state.storage[2], 20, -30); assert.equal(state.storage[2].length, 8);
  assert.equal(state.storage.length, 3);
  // everything else stays off the asphalt
  press('camera'); toasts.length = 0; click(20.5, -12);
  assert.equal(state.storage.length, 3);
  assert.deepEqual(toasts, [t('ly.ob.road')]);
});

test('a gate goes along with its plot and leaves with it, in the same undo step', (context) => {
  const { app, state, press, click, steps } = setup(context);
  press('gate'); click(10, -30);
  press('camera'); click(0, 0);
  app.setMode('pan');
  const before = structuredClone(state.storage), count = steps();
  app.pushHistory();
  state.sites[0][1] = geo(50, -40);
  assert.equal(app.siteChanged(), 0);
  near(state.storage[0].rotation, (Math.atan2(-10, 100) * 180) / Math.PI);
  assert.deepEqual(state.storage[1], before[1]);
  const moved = structuredClone(state.storage);
  app.undo();
  assert.deepEqual(state.storage, before, 'exactly as it was');
  app.redo();
  assert.deepEqual(state.storage, moved);
  app.undo();
  app.pushHistory();
  state.sites = [];
  assert.equal(app.siteChanged(), 1);
  assert.deepEqual(state.storage.map(({ type }) => type), ['camera']);
  app.undo();
  assert.deepEqual(state.storage, before);
  assert.equal(steps(), count + 2);
});

test('electrical equipment is not put on the site equipment, nor the other way round', (context) => {
  const tool = setup(context), { app, state, press, click, toasts } = tool, { refuses } = app.storageControls;
  app.electricalControls.names = { substation: () => 'SUB 1', inverter: () => 'INV 1' };
  state.manualElectrical = { ...state.manualElectrical, substations: [newSubstation(0, geo(-30, 0), { kva: 1600 })], inverters: [{ id: 0, point: geo(30, 0) }] };
  press('tank'); click(0, 0);
  toasts.length = 0;
  for (const [kind, id] of [['inverter', undefined], ['inverter', 0], ['outlet', undefined], ['substation', undefined], ['substation', 0]]) {
    assert.equal(refuses(kind, id, geo(0.5, 0)), true, kind);
    assert.equal(refuses(kind, id, geo(0, 15)), false, kind);
  }
  assert.equal(refuses('trench', undefined, geo(0, 0)), false);
  assert.equal(toasts.length, 5);
  assert.ok(toasts.every((text) => text === t('ly.st.taken', { name: t('ly.st.n', { type: t('ly.st.tank'), n: 1 }) })));
  press('rod'); click(30, 0.3);
  assert.ok(Math.hypot(xy(state.storage[1])[0] - 30, xy(state.storage[1])[1]) > 0.9, 'beside the inverter');
  pick(tool, 0); toasts.length = 0;
  app.storageControls.update(0, { point: geo(-30, 0) });
  assert.match(toasts[0], /SUB 1/);
  at(state.storage[0], 0, 0);
  state.storage = [newStorageItem(0, 'container', geo(0, 0))];
  assert.equal(refuses('inverter', undefined, geo(0, 0)), true, 'nor on a battery');
  assert.equal(refuses('inverter', undefined, geo(0, 5)), false);
  press('container'); click(-30, 0);
  const placed = state.storage.at(-1), [station] = electricalObstacles(state.manualElectrical);
  assert.equal(storageUnder(station, [placed]).length, 0, 'a battery stands beside the substation');
});

test('a substation is not turned or widened onto an item; where it stands on one already it can still be set', (context) => {
  const tool = setup(context), { app, state, press, click } = tool, { refuses } = app.storageControls;
  app.electricalControls.names = { substation: () => 'SUB 1', inverter: () => 'INV 1' };
  const station = newSubstation(0, geo(0, 0), { kva: 1600 });
  state.manualElectrical = { ...state.manualElectrical, substations: [station] };
  press('tank'); click(0, station.width / 2 + 2.05);
  assert.equal(refuses('substation', 0, station.point, { rotation: 0 }), false);
  assert.equal(refuses('substation', 0, station.point, { rotation: 90 }), true);
  assert.equal(refuses('substation', 0, station.point, { width: station.width + 1 }), true);
  state.storage = [newStorageItem(0, 'tank', geo(0, 0))];
  assert.equal(refuses('substation', 0, station.point, { rotation: 90 }), false);
});

test('a gate leaves with its own plot, though another plot is near, and undo brings it back', (context) => {
  const { app, state, press, click } = setup(context), rect = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n]].map((p) => geo(...p));
  state.sites = [rect(-50, -30, 0, 30), rect(6, -30, 60, 30)];
  app.recompute(true);
  press('gate'); click(-0.5, 0);
  app.pushHistory();
  state.sites[0][1] = geo(-12, -30); state.sites[0][2] = geo(-12, 30);
  assert.equal(app.siteChanged(), 0);
  at(state.storage[0], -12, 0);
  app.pushHistory(); state.sites.splice(0, 1);
  assert.equal(app.siteChanged(), 1);
  assert.equal(state.storage.length, 0);
  app.undo();
  at(state.storage[0], -12, 0);
});

test('a project and a link carry the equipment with its options and names; each section opens for its own', (context) => {
  const { app, state, $ } = setup(context), names = ['Κύρια, 1', 'α|β;γ', '50% ~ x'];
  state.storage = OBJECT_TYPES.map((type, i) => newStorageItem(i, type, geo(-40 + i * 11, type === 'gate' ? -30 : 0), {
    ...(OBJECT_SPECS[type].option && { option: 2 }), ...(names[i] && { name: names[i] }), height: 3.5, length: 5,
  }));
  const items = structuredClone(state.storage), saved = JSON.parse(JSON.stringify(app.snapshot())), link = app.hashParams().toString();
  const fresh = () => { app.clearProjectSession(); Object.assign(state, app.projectDefaults()); };
  fresh(); app.loadState(saved); app.afterLoad();
  assert.deepEqual(state.storage, items);
  assert.deepEqual([$('#ly-storage').open, $('#ly-objects').open], [false, true]);
  fresh(); app.applyHash(new URLSearchParams(link)); app.afterLoad();
  assert.deepEqual(state.storage.map(({ point, ...rest }) => rest), items.map(({ point, ...rest }) => rest));
  state.storage.forEach(({ point }, i) => point.forEach((v, k) => near(v, items[i].point[k], 1e-6)));
  fresh(); state.storage = [newStorageItem(0, 'pcs', origin)]; app.storageControls.projectOpened();
  assert.deepEqual([$('#ly-storage').open, $('#ly-objects').open], [true, false]);
});

test('the eraser takes a marker, and the message counts by kind in both languages', (context) => {
  const { app, state, press, click, at: point, erased } = setup(context);
  press('camera'); click(0, 0); click(5, 0);
  press('tank'); click(20, 0);
  app.modes.erase.click(point(0.4, 0.4));
  assert.deepEqual(erased.at(-1)[1].objects, { camera: 1 });
  app.modes.erase.down(point(-5, 5)); app.modes.erase.drag(point(30, -5)); app.modes.erase.up(point(30, -5), true);
  assert.deepEqual(state.storage, []);
  assert.deepEqual(countDeleted(erased.at(-1)[1]), [['camera', 1], ['tank', 1]]);
  context.after(() => setLang('el'));
  for (const lang of ['el', 'en']) {
    setLang(lang);
    for (const type of OBJECT_TYPES) for (const key of [`ly.st.${type}`, `ly.n.${type}`, `ly.n.${type}.one`]) assert.notEqual(t(key, { n: 1 }), key, `${lang} ${key}`);
  }
});

test('the buttons of the page carry the icons of the map', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const type of OBJECT_TYPES) {
    const button = page.match(new RegExp(`<button[^>]*id="ly-st-${type}".*?</button>`, 's'))?.[0] || '';
    assert.ok(button.includes(`d="${OBJECT_ICONS[type]}"`), type);
    assert.ok(button.includes(`data-i18n="ly.st.${type}"`), type);
  }
});

test('drawn to scale from near, as a marker of one size from far', () => {
  const map = (scale) => ({ width: 800, height: 600, lonLatToScreen: (...p) => { const [x, y] = frame.toLocal(...p); return [400 + x * scale, 300 - y * scale]; } });
  context2d();
  for (const type of OBJECT_TYPES) {
    const item = newStorageItem(0, type, origin), radii = [], texts = [], ctx = pen(radii, texts);
    const view = { items: [item], names: new Map([[0, { name: 'Name', short: '1' }]]), selected: 0, ghost: null };
    assert.equal(isMarker(map(1), item), true, type);
    drawStorage(ctx, map(1), view);
    assert.deepEqual(radii, [], 'the markers come after the cables');
    drawObjectMarkers(ctx, map(1), view); drawStorageLabels(ctx, map(1), view);
    assert.ok(radii.includes(MARK));
    assert.deepEqual(texts, [], 'no name from far');
    assert.equal(onObject(map(1), item, [400 + MARK, 300]), true);
    assert.equal(onObject(map(1), item, [400 + MARK, 300], 6), false);
    assert.equal(isMarker(map(60), item), false, type);
    radii.length = 0;
    drawStorage(ctx, map(60), view); drawStorage(ctx, map(60), { ...view, items: [], ghost: item }); drawStorageLabels(ctx, map(60), view);
    if (type === 'tank') assert.ok(radii.some((r) => Math.abs(r - 120) < 0.01), 'its true radius');
    assert.deepEqual(texts, ['Name'], type);
  }
  function context2d() { globalThis.Path2D ||= class { constructor(d) { this.d = d; } }; }
  function pen(radii, texts) {
    return new Proxy({ measureText: (text) => ({ width: text.length * 7 }), fillText: (text) => texts.push(text), arc: (x, y, r) => radii.push(r) },
      { get: (target, key) => target[key] ?? (() => {}), set: () => true });
  }
});
