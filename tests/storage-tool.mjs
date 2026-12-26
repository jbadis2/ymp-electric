/** The storage controls of the PV Layout without their page, for the tests of the batteries and of the site equipment. */
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createProject } from '../assets/js/tools/layout/project.js';
import { createShare } from '../assets/js/tools/layout/share.js';
import { createResults } from '../assets/js/tools/layout/results.js';
import { createSelection } from '../assets/js/tools/layout/selection.js';
import { createEraseMode } from '../assets/js/tools/layout/modes/erase.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { createStorageControls } from '../assets/js/tools/layout/storage-controls.js';
import '../assets/js/tools/layout/strings.js';

export const origin = [23.9, 38.4], frame = localFrame(...origin), SCALE = 10;
export const geo = (x, y) => frame.toLonLat(x, y);
export const near = (a, b, tolerance = 1e-3) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≈ ${b}`);

/** The tool without its page: a filled plot of 100 × 60 m, 10 px a metre. */
export function setup(context) {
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
