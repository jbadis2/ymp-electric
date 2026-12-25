import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUnderlay } from '../assets/js/tools/layout/underlay.js';
import { importDxf } from '../assets/js/tools/layout/dxf-import.js';
import { lonLatToMerc, egsaToWgs, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { t } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js?v=__BUILD__';

const E0 = 397100, N0 = 4335100;
const doc = (ents) => ['0', 'SECTION', '2', 'ENTITIES', ...ents, '0', 'ENDSEC', '0', 'EOF'].join('\n') + '\n';
const lw = (v, layer, closed = 1) => [0, 'LWPOLYLINE', 8, layer, 90, v.length, 70, closed, ...v.flatMap(([x, y]) => [10, E0 + x, 20, N0 + y])];
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const sides = (r, layer) => r.flatMap((a, i) => { const b = r[(i + 1) % r.length]; return [0, 'LINE', 8, layer, 10, E0 + a[0], 20, N0 + a[1], 11, E0 + b[0], 21, N0 + b[1]]; });

/** Just enough of an element for the panel and the chooser. */
function element(tag = '') {
  const on = new Map();
  let own = '';
  const el = {
    tag, children: [], dataset: {}, style: {}, attributes: {}, hidden: false, value: '', clientWidth: 1000, clientHeight: 800,
    classList: { names: new Set(), add(n) { this.names.add(n); }, toggle(n, yes) { if (yes) this.names.add(n); else this.names.delete(n); } },
    get textContent() { return own + el.children.map((c) => c.textContent).join('|'); }, set textContent(s) { own = String(s); el.children = []; },
    append(...list) { for (const c of list) el.children.push(...(c.tag === '#fragment' ? c.children : [c])); }, add(c) { el.append(c); },
    replaceChildren(...list) { own = ''; el.children = []; el.append(...list); },
    setAttribute(k, v) { el.attributes[k] = v; }, focus() {}, closest: () => el,
    addEventListener(event, fn) { on.set(event, fn); },
    fire(event, arg = {}) { return on.get(event)?.({ target: el, preventDefault() {}, stopPropagation() {}, ...arg }); },
  };
  return el;
}

/** A browser store that only holds one map; the app opens it once, so the map of the running test is swapped in. */
let kept = new Map();
function store() {
  const later = (make) => { const r = {}; queueMicrotask(() => { try { r.result = make(); r.onsuccess?.(); } catch (error) { r.error = error; r.onerror?.(); } }); return r; };
  const objects = {
    get: (k) => later(() => kept.get(k)), getAllKeys: () => later(() => [...kept.keys()].sort()),
    put: (v, k) => later(() => { kept.set(k, structuredClone(v)); }), delete: (k) => later(() => { kept.delete(k); }),
  };
  const db = {
    objectStoreNames: { contains: () => true }, createObjectStore() {}, close() {},
    transaction() { const tx = { objectStore: () => objects }; setTimeout(() => tx.oncomplete?.(), 1); return tx; },
  };
  return { open: () => later(() => db) };
}

function fixture(context, { stored = new Map(), meta = null } = {}) {
  kept = stored;
  const nodes = new Map(), $ = (s) => { if (!nodes.has(s)) nodes.set(s, element(s)); return nodes.get(s); };
  Object.assign(globalThis, {
    window: globalThis, indexedDB: store(), Option: class { constructor(text, value) { Object.assign(this, { textContent: text, value, children: [], tag: 'option' }); } },
    document: { createElement: element, createDocumentFragment: () => element('#fragment') },
  });
  context.after(() => { for (const k of ['window', 'indexedDB', 'Option', 'document']) delete globalThis[k]; });
  const mapEl = element('map'), calls = { picked: [], toasts: [], moves: [], meta };
  const [X, Y] = lonLatToMerc(...egsaToWgs(E0, N0));
  const map = {
    width: 1000, height: 800, redraw() {}, fitLonLat() {},
    screenToMerc: (sx, sy) => [X + sx, Y - sy], mercToScreen: (x, y) => [x - X, Y - y],
  };
  const underlay = createUnderlay({
    root: { querySelector: $ }, map, mapEl, getMeta: () => calls.meta, setMeta: (m) => { calls.meta = m; }, begin() {}, status: (s) => { calls.status = s; },
    toast: (s) => calls.toasts.push(s), fmtArea: (a) => a.toFixed(2), onPick: (ring, kind) => calls.picked.push([kind, ring]), onMove: (m) => { calls.moves.push(m); return false; },
  });
  const chooser = mapEl.children[0], [what, actions] = chooser.children;
  return {
    underlay, calls, $, chooser, what,
    click: (x, y) => { const [lon, lat] = egsaToWgs(E0 + x, N0 + y), [mx, my] = lonLatToMerc(lon, lat); return underlay.click({ sx: mx - X, sy: Y - my }); },
    press: (kind) => chooser.fire('click', { target: { closest: () => ({ dataset: { kind } }) } }),
    which: () => actions.children[1].textContent,
  };
}
const wait = (ms = 30) => new Promise((done) => { setTimeout(done, ms); });
const open = (f, ents) => f.underlay.adopt(importDxf(doc(ents), 'plan.dxf').underlay);

test('the chooser goes through every closed shape under the point, with its layer, corners and area', (context) => {
  const f = fixture(context);
  open(f, [...lw(box(0, 0, 300, 200), 'ALL'), ...lw(box(50, 50, 100, 80), 'PLOT'), ...lw(box(50, 50, 100, 80), 'COPY'), ...sides(box(60, 60, 50, 40), 'LINES')]);
  f.underlay.setPicking(true);
  assert.equal(f.click(80, 80), true);
  const seen = [f.what.textContent];
  f.press('next'); seen.push(f.what.textContent);
  f.press('next'); seen.push(f.what.textContent);
  assert.equal(f.which(), '3 / 3');
  const row = (layer, area, ...more) => [layer, `${t('ly.ul.corners', { n: 4 })} · ${area}`, ...more].join('|');
  assert.deepEqual(seen, [row('LINES', '2000.00', t('ly.ul.joined', { n: 4 })), row(seen[1].split('|')[0], '8000.00'), row('ALL', '60000.00')]);
  f.press('next');
  f.press('site');
  const [[kind, ring]] = f.calls.picked;
  assert.equal(kind, 'site');
  assert.deepEqual(ring.map((p) => wgsToEgsa(...p).map((v, i) => Math.round((v - [E0, N0][i]) * 1e4) / 1e4)).sort(), box(60, 60, 50, 40).sort());
  assert.equal(f.chooser.hidden, true);
});

test('an open polyline with a gap, and one that crosses itself, are offered with what is wrong', (context) => {
  const f = fixture(context);
  open(f, [...lw([...box(0, 0, 100, 80), [0, 0.3]], 'OPEN', 0), ...lw([[200, 0], [300, 80], [300, 0], [200, 80]], 'BOW')]);
  f.underlay.setPicking(true);
  f.click(50, 40);
  assert.ok(/0[.,]30 m/.test(f.what.textContent), f.what.textContent);
  f.click(215, 40);
  assert.ok(f.what.textContent.includes(t('ly.ul.crosses')) && !f.what.textContent.includes('m²'), f.what.textContent);
});

test('a stored drawing that is gone is said when the project opens, and is not dropped from it', async (context) => {
  const f = fixture(context, { meta: { id: 'u1', name: 'old.dxf' } });
  await f.underlay.sync();
  assert.equal(f.$('#ly-ul').hidden, false);
  assert.deepEqual([f.$('#ly-ul-name').textContent, f.$('#ly-ul-src').textContent], ['old.dxf', t('ly.ul.gone')]);
  assert.deepEqual(f.calls.meta, { id: 'u1', name: 'old.dxf' });
  f.$('#ly-ul-del').fire('click');
  assert.deepEqual([f.$('#ly-ul').hidden, f.calls.meta], [true, null]);
});

test('thirty other drawings do not push out the first one', async (context) => {
  const stored = new Map(Array.from({ length: 30 }, (_, i) => [`u${i + 10}`, { v: 1 }]));
  const f = fixture(context, { stored });
  open(f, lw(box(0, 0, 10, 10), 'A'));
  await wait(100);
  assert.equal(kept.size, 31);
  assert.ok(kept.has('u10') && kept.has(f.calls.meta.id));
});

test('the panel keeps the system and what is missing until it is dismissed, also after a reload', async (context) => {
  const f = fixture(context);
  open(f, [...lw(box(0, 0, 10, 10), 'A'), 0, 'REGION', 8, 'A', 0, 'REGION', 8, 'A']);
  const text = () => f.$('#ly-ul-src').textContent, missing = t('ly.src.missing', { list: '2 REGION' });
  assert.ok(text().includes(t('ly.sys.egsa')) && text().includes(t('ly.sys.guess')) && text().includes(missing), text());
  const [row, notes] = f.$('#ly-ul-src').children;
  notes.children[1].fire('click');
  assert.ok(!text().includes(missing));
  row.children[1].value = 'utm34';
  row.children[1].fire('change');
  assert.deepEqual([f.calls.moves[0].from, f.calls.moves[0].to], ['egsa', 'utm34']);
  assert.ok(!text().includes(t('ly.sys.guess')));
  await wait(700);
  const { crs, by, seen } = kept.get(f.calls.meta.id);
  assert.deepEqual({ crs, by, seen }, { crs: 'utm34', by: 'user', seen: true });
});

test('what was taken from the drawing is known from what was not', (context) => {
  const f = fixture(context), plot = box(0, 0, 100, 80);
  open(f, lw(plot, 'A'));
  f.$('#ly-ul-src').children[0].children[1].value = 'utm35';
  f.$('#ly-ul-src').children[0].children[1].fire('change');
  const at = (r) => r.map(([x, y]) => egsaToWgs(E0 + x, N0 + y)), { lies } = f.calls.moves[0];
  assert.equal(lies(at(plot)), true);
  assert.equal(lies(at([...plot.slice(0, 3), [20, 60]])), true, 'one corner moved by hand');
  assert.equal(lies(at(box(10, 10, 30, 30))), false);
});
