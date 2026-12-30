import { SYMBOLS, DRAW_ITEMS, LIBRARY_GROUPS, symGeom, symParams, pvDesc, MAX_MPPT, MAX_TAPS, MAX_WP, MAX_BRAND, POLES, hasPoles } from './symbols.js?v=__BUILD__';
import { renderDrawing, renderSheet, ghostSVG, gridSVG, exportSVG, symbolInnerSVG, esc } from './render.js?v=__BUILD__';
import { routeAvoid } from './router.js?v=__BUILD__';
import { buildDXF } from './dxf.js?v=__BUILD__';
import { snap, portWorld, drawingBBox, routingObstacles, bboxWorld, wireGeom, rotPt, setMoving } from './geom.js?v=__BUILD__';
import { TITLE_FIELDS, tbCaption, FRAME_STYLES, frameStyle, SIZES } from './sheet.js?v=__BUILD__';
import { exampleDoc, emptyDoc, localTexts } from './example.js?v=__BUILD__';
import { symName, symLabel, symIec, fieldText, optionText, newText } from './strings.js?v=__BUILD__';
import { TEMPLATES } from './templates.js?v=__BUILD__';
import { checkDoc } from './checks.js?v=__BUILD__';
import { equipmentCSV, cableCSV } from './lists.js?v=__BUILD__';
import { readDoc, dropLooseWires, KINDS } from './validate.js?v=__BUILD__';
import { t as tr, getLang } from '../../i18n.js?v=__BUILD__';
import { letterOf } from '../../keys.js?v=__BUILD__';

const STORE_KEY = 'ymp:sld:v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = (p) => p + Math.random().toString(36).slice(2, 8);
const autoDesc = (type, params) => pvDesc(params);
const plain = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ');
const OPEN_GROUPS = ['pv', 'prot'];
const GROUPS_KEY = 'ymp:sld:groups';

export function createSldTool({ root, toast, changed: shellChanged = () => {} }) {
const $ = (s) => root.querySelector(s);

const state = {
  doc: null,
  sel: null,
  view: { tx: 40, ty: 40, s: 2.5 },
  tool: null,
  cursor: { x: 0, y: 0 },
  drag: null,
  clip: null,
  checks: null,
};
const hist = { past: [], future: [], key: null, t: 0 };

const softBreaks = (s) => s.replace(/(βελτιστο|μικρο|ηλεκτρο|ασφαλειο|αυτο|μετασχη|χρονο|μετεωρο|στοιχειο)(?=[α-ωά-ώ]{4})/gi, '$1\u00ad');

function readProject(raw) {
  const d = readDoc(raw);
  if (!d) return null;
  const ready = dropLooseWires(migrateDoc(d));
  drawingBBox(ready);
  return ready;
}

function migrateDoc(d) {
  const v = d.version || 1;
  if (v < 2) migrateV2(d);
  if (v < 3) migrateV3(d);
  d.version = 3;
  return localTexts(d);
}

function migrateV2(d) {
  const portMap = new Map();
  for (const e of d.elements) {
    if (e.type === 'inverter2') { e.type = 'inverter'; e.params = { mppt: 2 }; }
    else if (e.type === 'inverter' && !e.params) { e.params = { mppt: 1 }; portMap.set(e.id, { dc: 'dc1' }); }
    else if (e.type === 'hybrid' && !e.params) { e.params = { mppt: 1 }; portMap.set(e.id, { pv: 'pv1' }); }
    if (typeof e.tag === 'string') e.tag = e.tag.replace(/^-(?=[A-Z])/, '');
  }
  for (const w of d.wires) {
    for (const end of [w.a, w.b]) {
      const m = portMap.get(end.el);
      if (m && m[end.port]) end.port = m[end.port];
    }
  }
}

function migrateV3(d) {
  for (const e of d.elements) {
    if (e.type !== 'pv_string') continue;
    let wp = 0;
    const keep = [];
    for (const raw of String(e.desc || '').split('\n')) {
      const s = raw.trim();
      const m = s.match(/(\d+(?:[.,]\d+)?)\s*Wp\b/);
      if (m && !wp) wp = Math.round(parseFloat(m[1].replace(',', '.')));
      if (!s || /^(Φ\/Β|PV)\s+string\b/i.test(s)) continue;
      const rest = s.replace(/k?Wp/gi, '').replace(/[\d\s.,×*=…]/g, '').replace(/^x+$/i, '');
      if (rest) keep.push(s);
    }
    e.params = symParams('pv_string', { ...e.params, wp, brand: keep.join(' · ').slice(0, MAX_BRAND) });
    e.desc = autoDesc(e.type, e.params);
  }
}

function loadInitial() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    const ready = d && readProject(d);
    if (ready) return ready;
  } catch { }
  return exampleDoc();
}

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.doc));
    setStatus(tr('sld.st.saved'), 'ok');
  } catch {
    setStatus(tr('sld.st.nosave'), 'warn');
  }
}
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
window.addEventListener('beforeprint', () => { if (document.documentElement.dataset.tool === 'sld') openPreview(); });

function commit(fn, key = null) {
  const now = Date.now();
  if (!(key && key === hist.key && now - hist.t < 1500)) {
    hist.past.push(clone(state.doc));
    if (hist.past.length > 200) hist.past.shift();
    hist.future = [];
  }
  hist.key = key; hist.t = now;
  fn(state.doc);
  changed();
}

function changed(refreshInspector = false) {
  if (state.checks) { state.checks = null; if (!state.sel) refreshInspector = true; }
  scheduleRender();
  autosave();
  if (refreshInspector) renderInspector();
}

function undo() {
  if (!hist.past.length) return;
  hist.future.push(clone(state.doc));
  state.doc = localTexts(hist.past.pop());
  hist.key = null;
  fixSelection();
  changed(true);
}
function redo() {
  if (!hist.future.length) return;
  hist.past.push(clone(state.doc));
  state.doc = localTexts(hist.future.pop());
  hist.key = null;
  fixSelection();
  changed(true);
}

const selEls = (s = state.sel) => (!s ? [] : s.kind === 'el' ? [s.id] : s.kind === 'multi' ? s.els : []);
const selWires = (s = state.sel) => (!s ? [] : s.kind === 'wire' ? [s.id] : s.kind === 'multi' ? s.wires : []);
function makeSel(els, wires) {
  if (els.length + wires.length === 0) return null;
  if (els.length === 1 && !wires.length) return { kind: 'el', id: els[0] };
  if (wires.length === 1 && !els.length) return { kind: 'wire', id: wires[0] };
  return { kind: 'multi', els, wires };
}
function toggleSel(kind, id) {
  const els = selEls(), wires = selWires();
  const list = kind === 'el' ? els : wires;
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  select(kind === 'el' ? makeSel(next, wires) : makeSel(els, next));
}

function fixSelection() {
  if (!state.sel) return;
  const els = selEls().filter((id) => getEl(id));
  const wires = selWires().filter((id) => getWire(id));
  state.sel = makeSel(els, wires);
}

const getEl = (id) => state.doc.elements.find((e) => e.id === id);
const getWire = (id) => state.doc.wires.find((w) => w.id === id);

function select(sel) {
  if (root.contains(document.activeElement)) document.activeElement.blur();
  const same = JSON.stringify(sel) === JSON.stringify(state.sel);
  state.sel = sel;
  if (!same) renderInspector();
  scheduleRender();
}

function nextTag(prefix) {
  if (!prefix) return '';
  let max = 0;
  for (const e of state.doc.elements) {
    const m = (e.tag || '').match(new RegExp('^-?' + prefix + '(\\d+)$'));
    if (m) max = Math.max(max, +m[1]);
  }
  return prefix + (max + 1);
}

function newElement(type, x, y, rot = 0) {
  if (type === 'box') return { id: uid('b'), type, x: snap(x), y: snap(y), w: 80, h: 60, text: newText('box'), rot: 0 };
  if (type === 'text') return { id: uid('t'), type, x: snap(x, 2.5), y: snap(y, 2.5), text: newText('text'), h: 2.5, rot: 0 };
  const sym = SYMBOLS[type];
  const what = symLabel(type);
  let desc = sym.noLabel ? '' : [what, sym.desc].filter(Boolean).join('\n');
  if (sym.autoDesc) desc = autoDesc(type, sym.params);
  const el = { id: uid('e'), type, x: snap(x), y: snap(y), rot, tag: nextTag(sym.prefix), desc, labelOffset: null };
  if (sym.params) el.params = { ...sym.params };
  return el;
}

function wireAt(p, tol = 2.5, skip = null) {
  let best = null, bd = tol + 1e-6;
  for (const w of state.doc.wires) {
    if (skip && skip(w)) continue;
    const g = wireGeom(state.doc, w);
    if (!g) continue;
    for (let i = 0; i < g.pts.length - 1; i++) {
      const [[x1, y1], [x2, y2]] = [g.pts[i], g.pts[i + 1]];
      const horiz = Math.abs(y1 - y2) < 1e-6;
      const x = Math.min(Math.max(x1, x2), Math.max(Math.min(x1, x2), p.x));
      const y = Math.min(Math.max(y1, y2), Math.max(Math.min(y1, y2), p.y));
      const dd = Math.hypot(x - p.x, y - p.y);
      if (dd < bd) { bd = dd; best = { wire: w, x, y, horiz, dir: horiz ? Math.sign(x2 - x1) : Math.sign(y2 - y1), length: Math.abs(x2 - x1) + Math.abs(y2 - y1) }; }
    }
  }
  return best;
}

const onLine = (hit) => (hit.horiz ? { x: snap(hit.x, 2.5), y: hit.y } : { x: hit.x, y: snap(hit.y, 2.5) });

function splitWire(d, w, el, inPort, outPort) {
  const at = d.wires.findIndex((q) => q.id === w.id);
  const blank = { label: '', cores: '', size: '', cable: '', length: '', tag: '' };
  const [pa, pb, pc] = [portWorld(getEl(w.a.el), w.a.port), portWorld(getEl(w.b.el), w.b.port), getEl(el)];
  const secondLonger = Math.hypot(pb.x - pc.x, pb.y - pc.y) > Math.hypot(pa.x - pc.x, pa.y - pc.y);
  const second = { ...clone(w), id: uid('w'), a: { el, port: outPort }, b: { ...w.b }, labelOffset: null };
  Object.assign(d.wires[at], { b: { el, port: inPort }, labelOffset: null });
  Object.assign(secondLonger ? d.wires[at] : second, blank);
  d.wires.splice(at + 1, 0, second);
}

function inlineSpot(type, p) {
  const sym = SYMBOLS[type];
  if (!sym) return null;
  const { ports } = symGeom(type, sym.params);
  const pa = ports.find((q) => q.id === 'a'), pb = ports.find((q) => q.id === 'b');
  const node = type === 'node';
  if (!node && !(pa && pb && pa.x === 0 && pb.x === 0 && pa.y < 0 && pb.y > 0)) return null;
  const hit = wireAt(p);
  if (!hit || (!node && hit.length < pb.y - pa.y)) return null;
  return { ...hit, ...onLine(hit), rot: node ? 0 : hit.horiz ? (hit.dir > 0 ? 270 : 90) : (hit.dir > 0 ? 0 : 180), ports: node ? ['n', 'n'] : ['a', 'b'] };
}

function placeElement(type, x, y, rot = 0) {
  const spot = inlineSpot(type, { x, y });
  const el = newElement(type, x, y, spot ? spot.rot : rot);
  if (spot) { el.x = spot.x; el.y = spot.y; }
  commit((d) => {
    d.elements.push(el);
    if (spot) splitWire(d, getWire(spot.wire.id), el.id, ...spot.ports);
  });
  select({ kind: 'el', id: el.id });
  setStatus(tr('sld.st.added', { name: itemName(type) }));
}

function deleteSelection() {
  if (!state.sel) return;
  const els = new Set(selEls()), wires = new Set(selWires());
  commit((d) => {
    d.elements = d.elements.filter((e) => !els.has(e.id));
    d.wires = d.wires.filter((w) => !wires.has(w.id) && !els.has(w.a.el) && !els.has(w.b.el));
  });
  state.sel = null;
  renderInspector();
}

function rotateSelection(delta = 90) {
  if (state.tool && state.tool.type === 'place') { state.tool.rot = (state.tool.rot + delta + 360) % 360; scheduleRender(); return; }
  const els = selEls().map(getEl).filter(Boolean);
  if (!els.some((el) => SYMBOLS[el.type])) return;
  if (els.length === 1) { commit(() => { els[0].rot = ((els[0].rot || 0) + delta + 360) % 360; }); return; }
  const boxes = els.map(bboxWorld);
  const cx = snap((Math.min(...boxes.map((b) => b[0])) + Math.max(...boxes.map((b) => b[2]))) / 2);
  const cy = snap((Math.min(...boxes.map((b) => b[1])) + Math.max(...boxes.map((b) => b[3]))) / 2);
  const turn = (delta + 360) % 360;
  commit(() => {
    for (const el of els) {
      if (el.type === 'box') {
        const [x, y] = rotPt(el.x + el.w / 2 - cx, el.y + el.h / 2 - cy, turn);
        [el.w, el.h] = [el.h, el.w];
        el.x = cx + x - el.w / 2; el.y = cy + y - el.h / 2;
        continue;
      }
      const [x, y] = rotPt(el.x - cx, el.y - cy, turn);
      el.x = cx + x; el.y = cy + y;
      if (SYMBOLS[el.type]) el.rot = ((el.rot || 0) + turn) % 360;
    }
  });
}

function flipSelection() {
  const els = selEls().map(getEl).filter((el) => el && SYMBOLS[el.type]);
  if (!els.length) return;
  commit(() => { for (const el of els) { if (el.flip) delete el.flip; else el.flip = true; } });
}

function alignSelection(mode) {
  const els = selEls().map(getEl).filter((el) => el && el.type !== 'box' && el.type !== 'text');
  if (els.length < 2) return;
  const axis = mode === 'col' || mode === 'spreadx' ? 'x' : 'y';
  if (mode === 'col' || mode === 'row') {
    const sorted = els.map((el) => el[axis]).sort((a, b) => a - b);
    const target = sorted[Math.floor((sorted.length - 1) / 2)];
    commit(() => { for (const el of els) el[axis] = target; });
    return;
  }
  if (els.length < 3) return;
  const line = [...els].sort((a, b) => a[axis] - b[axis]);
  const from = line[0][axis], step = (line[line.length - 1][axis] - from) / (line.length - 1);
  commit(() => { line.forEach((el, i) => { if (i && i < line.length - 1) el[axis] = snap(from + step * i); }); });
}

function selectAll() {
  select(makeSel(state.doc.elements.map((el) => el.id), state.doc.wires.map((w) => w.id)));
}

function copySelection() {
  const ids = new Set(selEls());
  if (!ids.size) return false;
  state.clip = clone({
    elements: state.doc.elements.filter((el) => ids.has(el.id)),
    wires: state.doc.wires.filter((w) => ids.has(w.a.el) && ids.has(w.b.el)),
    lang: getLang(),
  });
  setStatus(tr('sld.st.copied', { n: ids.size }), 'ok');
  return true;
}

function pasteClip() {
  if (!state.clip) return;
  const src = localTexts({ ...clone(state.clip), sheet: {} });
  const xs = src.elements.map((el) => el.x), ys = src.elements.map((el) => el.y);
  const r = svg.getBoundingClientRect(), v = state.view;
  const to = state.cursor.inside ? state.cursor : { x: (r.width / 2 - v.tx) / v.s, y: (r.height / 2 - v.ty) / v.s };
  const dx = snap(to.x - (Math.min(...xs) + Math.max(...xs)) / 2), dy = snap(to.y - (Math.min(...ys) + Math.max(...ys)) / 2);
  const map = new Map();
  commit((d) => {
    for (const el of src.elements) {
      const id = uid('e');
      map.set(el.id, id);
      const tag = el.tag && SYMBOLS[el.type]?.prefix && d.elements.some((q) => q.tag === el.tag) ? nextTag(SYMBOLS[el.type].prefix) : el.tag;
      d.elements.push({ ...el, id, x: el.x + dx, y: el.y + dy, ...(tag !== undefined && { tag }) });
    }
    for (const w of src.wires) d.wires.push({ ...w, id: uid('w'), a: { ...w.a, el: map.get(w.a.el) }, b: { ...w.b, el: map.get(w.b.el) } });
  });
  select(makeSel([...map.values()], []));
}

function renumberTags() {
  const els = state.doc.elements.filter((el) => SYMBOLS[el.type]?.prefix && /^-?[A-ZΑ-Ω]+\d+$/.test(el.tag || ''));
  if (!els.length) return;
  const count = new Map();
  commit(() => {
    for (const el of [...els].sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x)) {
      const prefix = el.tag.replace(/\d+$/, '');
      count.set(prefix, (count.get(prefix) || 0) + 1);
      el.tag = prefix + count.get(prefix);
    }
  });
  setStatus(tr('sld.st.renumbered', { n: els.length }), 'ok');
}

function duplicateSelection() {
  const srcEls = selEls().map(getEl).filter(Boolean);
  if (!srcEls.length) return;
  const map = new Map();
  const newEls = [];
  commit((d) => {
    for (const src of srcEls) {
      const el = { ...clone(src), id: uid('e'), x: src.x + 10, y: src.y + 10 };
      map.set(src.id, el.id);
      d.elements.push(el);
      if (el.tag && SYMBOLS[el.type]?.prefix) el.tag = nextTag(SYMBOLS[el.type].prefix);
      newEls.push(el.id);
    }
    for (const w of [...d.wires]) {
      if (map.has(w.a.el) && map.has(w.b.el)) {
        d.wires.push({ ...clone(w), id: uid('w'), a: { ...w.a, el: map.get(w.a.el) }, b: { ...w.b, el: map.get(w.b.el) }, labelOffset: null });
      }
    }
  });
  select(makeSel(newEls, []));
}

function boxSelect(a, b) {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const crossing = b.x < a.x;
  const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const touches = (ax, ay, bx, by) => ax <= x1 && bx >= x0 && ay <= y1 && by >= y0;
  const els = state.doc.elements.filter((el) => {
    const [ax, ay, bx, by] = bboxWorld(el);
    if (!crossing) return inside(ax, ay) && inside(bx, by);
    if (!touches(ax, ay, bx, by)) return false;
    return el.type !== 'box' || !(x0 > ax && x1 < bx && y0 > ay && y1 < by);
  }).map((el) => el.id);
  const wires = state.doc.wires.filter((w) => {
    const g = wireGeom(state.doc, w);
    if (!g) return false;
    if (!crossing) return g.pts.every(([x, y]) => inside(x, y));
    for (let i = 0; i < g.pts.length - 1; i++) {
      const [p, q] = [g.pts[i], g.pts[i + 1]];
      if (touches(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]))) return true;
    }
    return false;
  }).map((w) => w.id);
  select(makeSel(els, wires));
}

const svg = $('#sld-canvas');
const world = $('#sld-world');
let rafPending = false;
function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; render(); });
}

function visibleWorld() {
  const r = svg.getBoundingClientRect();
  const v = state.view;
  return [-v.tx / v.s, -v.ty / v.s, (r.width - v.tx) / v.s, (r.height - v.ty) / v.s];
}

function nearestPort(p, exclude) {
  const tol = Math.max(2.5, 14 / state.view.s);
  let best = null, bd = tol;
  for (const el of state.doc.elements) {
    const g = symGeom(el.type, el.params);
    if (!g) continue;
    for (const port of g.ports) {
      if (exclude && exclude.el === el.id && exclude.port === port.id) continue;
      const w = portWorld(el, port.id);
      const dd = Math.hypot(w.x - p.x, w.y - p.y);
      if (dd < bd) { bd = dd; best = { el: el.id, port: port.id, x: w.x, y: w.y, d: w.d }; }
    }
  }
  return best;
}

function wirePreviewSVG() {
  const t = state.tool;
  const el = getEl(t.from.el);
  const a = el && portWorld(el, t.from.port);
  if (!a) return '';
  const sp = state.snapPort || state.snapWire;
  const target = sp || { x: snap(state.cursor.x, 2.5), y: snap(state.cursor.y, 2.5), d: null };
  const { sig, obstacles } = routingObstacles(state.doc);
  const pts = routeAvoid(a, target, obstacles, sig);
  let s = `<polyline class="rubber" points="${pts.map((q) => q[0] + ',' + q[1]).join(' ')}"/>`;
  s += `<circle class="snapring from" cx="${a.x}" cy="${a.y}" r="1.8"/>`;
  if (sp) s += `<circle class="snapring" cx="${sp.x}" cy="${sp.y}" r="2.2"/>`;
  return s;
}

function render() {
  const [x0, y0, x1, y1] = visibleWorld();
  let s = state.view.s > 1.2 ? gridSVG(x0, y0, x1, y1) : '';
  s += renderDrawing(state.doc, { cad: false, ui: true, selection: state.sel }).svg;
  const t = state.tool;
  if (t && t.type === 'place' && state.cursor.inside && SYMBOLS[t.sym]) {
    const spot = inlineSpot(t.sym, state.cursor);
    s += spot ? ghostSVG(t.sym, SYMBOLS[t.sym].params, spot.x, spot.y, spot.rot)
      : ghostSVG(t.sym, SYMBOLS[t.sym].params, snap(state.cursor.x), snap(state.cursor.y), t.rot);
  }
  if (t && t.type === 'wire') s += wirePreviewSVG();
  const d = state.drag;
  if (d && d.type === 'box' && d.moved) {
    const crossing = d.b.x < d.a.x;
    s += `<rect class="sld-selbox ${crossing ? 'crossing' : 'window'}" x="${Math.min(d.a.x, d.b.x)}" y="${Math.min(d.a.y, d.b.y)}" width="${Math.abs(d.b.x - d.a.x)}" height="${Math.abs(d.b.y - d.a.y)}"/>`;
  }
  world.innerHTML = s;
  const v = state.view;
  world.setAttribute('transform', `matrix(${v.s} 0 0 ${v.s} ${v.tx} ${v.ty})`);
  svg.classList.toggle('wiring', !!(t && t.type === 'wire'));
  svg.classList.toggle('placing', !!(t && t.type === 'place'));
  $('#sld-btn-undo').disabled = !hist.past.length;
  $('#sld-btn-redo').disabled = !hist.future.length;
  $('#sld-zoom-level').textContent = Math.round((v.s / 3.78) * 100) + '%';
}

function fitView() {
  const r = svg.getBoundingClientRect();
  const b = drawingBBox(state.doc) || [-120, -80, 120, 80];
  const pad = 15;
  const W = b[2] - b[0] + pad * 2, H = b[3] - b[1] + pad * 2;
  const s = Math.max(0.3, Math.min(8, r.width / W, r.height / H));
  state.view = { s, tx: r.width / 2 - ((b[0] + b[2]) / 2) * s, ty: r.height / 2 - ((b[1] + b[3]) / 2) * s };
  scheduleRender();
}

function toWorld(e) {
  const r = svg.getBoundingClientRect();
  const v = state.view;
  return { x: (e.clientX - r.left - v.tx) / v.s, y: (e.clientY - r.top - v.ty) / v.s };
}

let spaceDown = false;

function wireTarget(p, from) {
  const hit = wireAt(p, Math.max(1.5, 8 / state.view.s), (w) => (w.a.el === from.el && w.a.port === from.port) || (w.b.el === from.el && w.b.port === from.port));
  return hit ? { ...onLine(hit), d: null, wire: hit.wire } : null;
}

function joinWire(from, hit) {
  const id = uid('e');
  const kind = hit.wire.kind;
  const w = { id: uid('w'), a: from, b: { el: id, port: 'n' }, kind, label: '', cores: '', size: '', cable: '', length: '', labelOffset: null };
  state.tool = null; state.snapPort = null; state.snapWire = null;
  commit((d) => {
    d.elements.push({ id, type: 'node', x: hit.x, y: hit.y, rot: 0, tag: '', desc: '', labelOffset: null });
    splitWire(d, getWire(hit.wire.id), id, 'n', 'n');
    d.wires.push(w);
  });
  select({ kind: 'wire', id: w.id });
  setStatus(tr('sld.st.wired'));
}

function createWire(from, to) {
  if (from.el === to.el && from.port === to.port) return;
  const kind = guessKind(from, to);
  const w = { id: uid('w'), a: from, b: { el: to.el, port: to.port }, kind, label: '', cores: '', size: '', cable: '', length: '', labelOffset: null };
  state.tool = null; state.snapPort = null; state.snapWire = null;
  commit((d) => d.wires.push(w));
  select({ kind: 'wire', id: w.id });
  setStatus(tr('sld.st.wired'));
}

function cancelWire() {
  state.tool = null; state.snapPort = null; state.snapWire = null;
  setStatus('');
  scheduleRender();
}

svg.addEventListener('pointerdown', (e) => {
  if (root.contains(document.activeElement)) document.activeElement.blur();
  const p = toWorld(e);
  try { svg.setPointerCapture(e.pointerId); } catch { }

  if (e.button === 1 || e.button === 2 || spaceDown) {
    state.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, tx: state.view.tx, ty: state.view.ty };
    return;
  }

  const t = state.tool;
  if (t && t.type === 'place') {
    state.tool = null;
    placeElement(t.sym, p.x, p.y, t.rot);
    return;
  }

  if (t && t.type === 'wire') {
    const sp = nearestPort(p, t.from), on = sp ? null : wireTarget(p, t.from);
    if (sp) createWire(t.from, sp); else if (on) joinWire(t.from, on); else cancelWire();
    return;
  }

  const target = e.target.closest('[data-port],[data-resize],[data-label],[data-wire],[data-el]');
  const ds = target ? target.dataset : {};

  if (ds.port) {
    const [elId, port] = ds.port.split(':');
    state.tool = { type: 'wire', from: { el: elId, port } };
    state.snapPort = null; state.snapWire = null;
    state.cursor = { ...p, inside: true };
    state.drag = { type: 'wire', sx: e.clientX, sy: e.clientY, moved: false };
    setStatus(tr('sld.st.wiring'));
    scheduleRender();
    return;
  }

  const snapshot = clone(state.doc);
  if (ds.resize) {
    const el = getEl(ds.resize);
    state.drag = { type: 'resize', el, p0: p, w0: el.w, h0: el.h, snapshot };
  } else if (ds.label) {
    const [kind, id] = ds.label.split(':');
    const obj = kind === 'el' ? getEl(id) : getWire(id);
    select({ kind: kind === 'el' ? 'el' : 'wire', id });
    const o = obj.labelOffset || { dx: 0, dy: 0 };
    state.drag = { type: 'label', obj, p0: p, o0: { ...o }, snapshot };
  } else if (ds.wire) {
    if (e.shiftKey) toggleSel('wire', ds.wire); else select({ kind: 'wire', id: ds.wire });
  } else if (ds.el) {
    if (e.shiftKey) { toggleSel('el', ds.el); return; }
    if (!selEls().includes(ds.el) || state.sel.kind !== 'multi') select({ kind: 'el', id: ds.el });
    const group = selEls().map(getEl).filter(Boolean).map((el) => ({ el, x0: el.x, y0: el.y }));
    state.drag = { type: 'move', group, p0: p, snapshot };
  } else {
    state.drag = { type: 'box', a: p, b: p, sx: e.clientX, sy: e.clientY, moved: false };
  }
});

svg.addEventListener('pointermove', (e) => {
  const p = toWorld(e);
  state.cursor = { ...p, inside: true };
  updateCoords(p);
  const t = state.tool;
  if (t && t.type === 'wire') { state.snapPort = nearestPort(p, t.from); state.snapWire = state.snapPort ? null : wireTarget(p, t.from); }
  const d = state.drag;
  if (!d) { if (state.tool) scheduleRender(); return; }
  if (d.type === 'move') setMoving(d.group.map((it) => it.el.id));
  if (d.type === 'pan') {
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.click = false;
    state.view.tx = d.tx + dx; state.view.ty = d.ty + dy;
  } else if (d.type === 'wire') {
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true;
  } else if (d.type === 'move') {
    const g = d.group.length === 1 && d.group[0].el.type === 'text' ? 2.5 : 5;
    const dx = snap(p.x - d.p0.x, g), dy = snap(p.y - d.p0.y, g);
    for (const it of d.group) {
      if (it.el.x !== it.x0 + dx || it.el.y !== it.y0 + dy) { it.el.x = it.x0 + dx; it.el.y = it.y0 + dy; d.moved = true; }
    }
  } else if (d.type === 'box') {
    d.b = p;
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true;
  } else if (d.type === 'resize') {
    d.el.w = Math.max(10, snap(d.w0 + p.x - d.p0.x)); d.el.h = Math.max(10, snap(d.h0 + p.y - d.p0.y)); d.moved = true;
  } else if (d.type === 'label') {
    d.obj.labelOffset = { dx: snap(d.o0.dx + p.x - d.p0.x, 0.5), dy: snap(d.o0.dy + p.y - d.p0.y, 0.5) };
    d.moved = true;
  }
  scheduleRender();
});

function endDrag() {
  const d = state.drag;
  state.drag = null;
  setMoving(null);
  if (!d) return;
  if (d.type === 'wire') {
    const t = state.tool;
    if (!t || t.type !== 'wire') return;
    if (state.snapPort) createWire(t.from, state.snapPort);
    else if (d.moved && state.snapWire) joinWire(t.from, state.snapWire);
    else if (d.moved) cancelWire();
    return;
  }
  if (d.type === 'box') { if (d.moved) boxSelect(d.a, d.b); else select(null); scheduleRender(); return; }
  if (d.moved && d.snapshot) {
    hist.past.push(d.snapshot); hist.future = []; hist.key = null;
    changed();
    if (d.type === 'resize') renderInspector();
  }
}
svg.addEventListener('pointerup', endDrag);
svg.addEventListener('pointercancel', endDrag);
svg.addEventListener('pointerleave', () => { state.cursor.inside = false; if (state.tool) scheduleRender(); });

svg.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = svg.getBoundingClientRect();
  const cx = e.clientX - r.left, cy = e.clientY - r.top;
  const v = state.view;
  const s2 = Math.min(40, Math.max(0.3, v.s * Math.exp(-e.deltaY * 0.0015)));
  v.tx = cx - ((cx - v.tx) * s2) / v.s;
  v.ty = cy - ((cy - v.ty) * s2) / v.s;
  v.s = s2;
  scheduleRender();
}, { passive: false });

svg.addEventListener('contextmenu', (e) => { e.preventDefault(); if (state.tool) { state.tool = null; state.snapPort = null; setStatus(''); scheduleRender(); } });

svg.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
svg.addEventListener('drop', (e) => {
  e.preventDefault();
  const type = e.dataTransfer.getData('text/plain');
  if (!SYMBOLS[type] && !DRAW_ITEMS[type]) return;
  const p = toWorld(e);
  state.tool = null;
  placeElement(type, p.x, p.y, 0);
});

function guessKind(a, b) {
  const kinds = [a, b].map(({ el, port }) => {
    const e = getEl(el);
    if (!e) return null;
    const own = symGeom(e.type, e.params)?.ports.find((q) => q.id === port)?.k;
    if (own) return own;
    if (['earth', 'pe', 'pe_bar', 'bonding'].includes(e.type)) return 'pe';
    if (e.type === 'pv_string' || e.type === 'battery') return 'dc';
    if (port === 'com' || port === 's') return 'sig';
    if ((e.type === 'inverter' && port.startsWith('dc')) || (e.type === 'hybrid' && (port.startsWith('pv') || port === 'bat'))) return 'dc';
    if (e.type === 'inverter' || e.type === 'hybrid' || e.type === 'meter' || e.type === 'grid') return 'ac';
    const other = state.doc.wires.find((w) => (w.a.el === el || w.b.el === el));
    return other ? other.kind : null;
  });
  return kinds.find((k) => k === 'pe') || kinds.find((k) => k === 'sig') || kinds.find(Boolean) || 'ac';
}

window.addEventListener('keydown', (e) => {
  if (root.hidden) return;
  if (e.target.closest?.('input, textarea, select')) return;
  const k = letterOf(e);
  const mod = e.ctrlKey || e.metaKey;
  if (!preview.hidden) {
    if (k === 'escape') closePreview();
    return;
  }
  if (k === ' ') { spaceDown = true; svg.classList.add('panning'); e.preventDefault(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if (mod && k === 'a') { e.preventDefault(); selectAll(); return; }
  if (mod && k === 'c') { if (copySelection()) e.preventDefault(); return; }
  if (mod && k === 'x') { if (copySelection()) { e.preventDefault(); deleteSelection(); } return; }
  if (mod && k === 'v') { if (state.clip) { e.preventDefault(); pasteClip(); } return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateSelection(); return; }
  if (mod && k === 's') { e.preventDefault(); saveJSON(); return; }
  if (mod) return;
  if (k === 'escape' && !menu.hidden) { toggleMenu(false); return; }
  if (k === 'escape') { if (!preview.hidden) { closePreview(); return; } state.tool = null; state.snapPort = null; select(null); setStatus(''); scheduleRender(); }
  else if (k === 'r') rotateSelection(e.shiftKey ? -90 : 90);
  else if (k === 'm') flipSelection();
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelection(); }
  else if (k === 'f') fitView();
  else if (k === 'p') openPreview();
  else if (k.startsWith('arrow') && selEls().length) {
    e.preventDefault();
    const els = selEls().map(getEl).filter(Boolean);
    const step = els.length === 1 && els[0].type === 'text' ? 2.5 : 5;
    const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k];
    commit(() => { for (const el of els) { el.x += dx; el.y += dy; } }, 'nudge' + els.map((el) => el.id).join());
  }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; svg.classList.remove('panning'); } });

function libraryIcon(type) {
  const sym = SYMBOLS[type];
  if (!sym) {
    return type === 'box'
      ? '<svg class="cat-misc" viewBox="-12 -12 24 24"><g class="geo"><rect x="-9" y="-7" width="18" height="14" class="dash"/></g></svg>'
      : '<svg class="cat-misc" viewBox="-12 -12 24 24"><g class="geo"><text class="fill" x="0" y="4" font-size="12" text-anchor="middle">Aa</text></g></svg>';
  }
  const icoParams = sym.params ? { ...sym.params, modules: 3, strings: 1 } : null;
  const [x0, y0, x1, y1] = symGeom(type, icoParams).bbox;
  const pad = 3;
  const size = Math.max(x1 - x0, y1 - y0) + pad * 2;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return `<svg class="cat-${sym.cat}" viewBox="${cx - size / 2} ${cy - size / 2} ${size} ${size}"><g class="geo">${symbolInnerSVG(type, icoParams)}</g></svg>`;
}

const itemName = (type) => (SYMBOLS[type] ? symName(type) : tr('sld.item.' + type));

function renderLibrary(filter = $('#sld-lib-search').value || '') {
  $('#sld-lib-search').placeholder = tr('sld.search');
  const words = plain(filter).split(/\s+/).filter(Boolean);
  const open = openGroups();
  const html = LIBRARY_GROUPS.map((g) => {
    const items = g.items.filter((ty) => {
      const it = SYMBOLS[ty] || DRAW_ITEMS[ty];
      if (!words.length) return true;
      const text = plain([itemName(ty), it.name, it.nameEn || '', it.keywords, it.iec || ''].join(' '));
      return words.every((word) => text.includes(word));
    });
    if (!items.length) return '';
    return `<details class="sld-lib-group" data-group="${g.id}"${words.length || open.includes(g.id) ? ' open' : ''}><summary class="sld-lib-title"><span>${esc(tr(g.key))}</span><i>${items.length}</i></summary><div class="sld-lib-items">` + items.map((ty) => {
      const it = SYMBOLS[ty] || DRAW_ITEMS[ty];
      const name = itemName(ty);
      return `<button type="button" class="sld-lib-item" draggable="true" data-sym="${ty}" title="${esc(name)}${it.iec ? ' · EN 60617: ' + esc(symIec(ty)) : ''} — ${esc(tr('sld.lib.tip'))}">${libraryIcon(ty)}<span>${softBreaks(esc(name))}</span></button>`;
    }).join('') + '</div></details>';
  }).join('');
  $('#sld-lib-list').innerHTML = html || `<p class="sld-muted">${esc(tr('sld.lib.none'))}</p>`;
}

function openGroups() {
  try {
    const list = JSON.parse(localStorage.getItem(GROUPS_KEY) || 'null');
    if (Array.isArray(list)) return list;
  } catch { }
  return OPEN_GROUPS;
}

$('#sld-lib-list').addEventListener('click', (e) => {
  const title = e.target.closest('summary');
  if (title && !$('#sld-lib-search').value.trim()) {
    const id = title.parentElement.dataset.group, list = openGroups().filter((g) => g !== id);
    if (!title.parentElement.open) list.push(id);
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(list)); } catch { }
  }
  const b = e.target.closest('[data-sym]');
  if (!b) return;
  state.tool = { type: 'place', sym: b.dataset.sym, rot: 0 };
  if (!SYMBOLS[b.dataset.sym]) {
    const r = svg.getBoundingClientRect();
    const v = state.view;
    state.tool = null;
    placeElement(b.dataset.sym, (r.width / 2 - v.tx) / v.s, (r.height / 2 - v.ty) / v.s);
    return;
  }
  setStatus(tr('sld.st.place'));
  scheduleRender();
});
$('#sld-lib-list').addEventListener('dragstart', (e) => {
  const b = e.target.closest('[data-sym]');
  if (b) e.dataTransfer.setData('text/plain', b.dataset.sym);
});
$('#sld-lib-search').addEventListener('input', (e) => renderLibrary(e.target.value));

function symbolField(f, value) {
  const label = esc(fieldText(f));
  if (f.type === 'bool') return `<label class="sld-check"><input type="checkbox" data-p="${f.key}"${value ? ' checked' : ''}> ${label}</label>`;
  if (f.type === 'select') return field(label, `<select data-p="${f.key}">${f.options.map((o) => opt(o[0], optionText(o), o[0] === value)).join('')}</select>`);
  if (f.type === 'int') return field(label, `<input type="number" min="${f.min}" max="${f.max}" step="1" data-p="${f.key}" value="${value}">`);
  return field(label, `<input type="text" maxlength="${f.maxLen || 14}" data-p="${f.key}" value="${esc(value)}">`);
}

function checksHTML() {
  const list = state.checks;
  let h = head('sld.checks');
  if (!list.length) return h + `<p class="sld-chk ok">${esc(tr('sld.checks.ok'))}</p>`;
  h += list.map((c, i) => `<button type="button" class="sld-chk ${c.level}" data-chk="${i}">${esc(tr(c.key, c.vars))}</button>`).join('');
  return h;
}

function runChecks() {
  select(null);
  state.checks = checkDoc(state.doc);
  renderInspector();
}

function showFinding({ kind, id }) {
  const obj = kind === 'wire' ? getWire(id) : getEl(id);
  if (!obj) return;
  const pts = kind === 'wire' ? wireGeom(state.doc, obj)?.pts : null;
  const b = pts ? [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]
    : kind === 'wire' ? null : bboxWorld(obj);
  if (b) {
    const r = svg.getBoundingClientRect(), v = state.view;
    v.s = Math.max(v.s, 3);
    v.tx = r.width / 2 - ((b[0] + b[2]) / 2) * v.s;
    v.ty = r.height / 2 - ((b[1] + b[3]) / 2) * v.s;
  }
  state.sel = { kind, id };
  scheduleRender();
}

function field(label, inner) { return `<label class="field"><span class="lbl">${label}</span>${inner}</label>`; }
const head = (key) => `<p class="sld-insp-head">${esc(tr(key))}</p>`;
const opt = (value, label, on) => `<option value="${value}"${on ? ' selected' : ''}>${esc(label)}</option>`;

function renderInspector() {
  const box = $('#sld-inspector');
  const s = state.sel;
  let h = '';
  if (state.checks) {
    h += checksHTML() + `<div class="sld-btnrow"><button type="button" class="btn" data-act="closechecks">${esc(tr('sld.checks.close'))}</button></div>`;
  } else if (!s) {
    const sh = state.doc.sheet;
    const tb = sh.titleBlock || {};
    h += head('sld.sheet');
    h += '<div class="row-2">' +
      field(tr('sld.size'), `<select data-sheet="size">${Object.keys(SIZES).map((v) => opt(v, v, (sh.size || 'A3') === v)).join('')}</select>`) +
      field(tr('sld.orient'), `<select data-sheet="orient">${opt('landscape', tr('sld.landscape'), sh.orient !== 'portrait')}${opt('portrait', tr('sld.portrait'), sh.orient === 'portrait')}</select>`) +
      '</div>';
    h += field(tr('sld.frame'), `<select data-sheet="frame">${FRAME_STYLES.map((v) => opt(v, tr('sld.frame.' + v), frameStyle(sh) === v)).join('')}</select>`);
    h += head('sld.titleblock');
    for (const key of TITLE_FIELDS) h += field(esc(tbCaption(key)), `<input type="text" data-tb="${key}" value="${esc(tb[key] || '')}">`);
    h += `<div class="sld-help">${tr('sld.help')}</div>`;
  } else if (s.kind === 'multi') {
    h += head('sld.multi');
    h += `<p class="sld-insp-title">${esc(tr('sld.multi.count', { e: s.els.length, w: s.wires.length }))}</p>`;
    h += `<div class="sld-btnrow">${s.els.length ? `<button type="button" class="btn" data-act="rotl" title="Shift+R">⟲ 90°</button><button type="button" class="btn" data-act="rotr" title="R">⟳ 90°</button><button type="button" class="btn" data-act="flip" title="M">${esc(tr('sld.flip'))}</button>` : ''}</div>`;
    if (s.els.length > 1) {
      h += head('sld.align') + '<div class="sld-btnrow">' + ['row', 'col', 'spreadx', 'spready'].map((m) => `<button type="button" class="btn" data-act="align" data-mode="${m}">${esc(tr('sld.align.' + m))}</button>`).join('') + '</div>';
    }
    h += `<div class="sld-btnrow">${s.els.length ? `<button type="button" class="btn" data-act="dup">${esc(tr('sld.dup'))}</button>` : ''}<button type="button" class="btn sld-danger" data-act="del">${esc(tr('sld.del'))}</button></div>`;
    h += `<p class="sld-muted">${esc(tr('sld.multi.hint'))}</p>`;
  } else if (s.kind === 'el') {
    const el = getEl(s.id);
    if (el.type === 'box') {
      h += head('sld.box.title');
      h += field(tr('sld.box.name'), `<input type="text" data-f="text" value="${esc(el.text || '')}">`);
      h += '<div class="row-2">' + field(tr('sld.width'), `<input type="number" step="5" min="10" data-f="w" value="${el.w}">`) +
        field(tr('sld.height'), `<input type="number" step="5" min="10" data-f="h" value="${el.h}">`) + '</div>';
    } else if (el.type === 'text') {
      h += head('sld.text.title');
      h += field(tr('sld.text.title'), `<textarea rows="4" data-f="text">${esc(el.text || '')}</textarea>`);
      h += field(tr('sld.text.h'), `<select data-f="h">${[1.8, 2.5, 3.5, 5, 7].map((v) => opt(v, v, el.h === v)).join('')}</select>`);
    } else {
      const sym = SYMBOLS[el.type];
      h += `<p class="sld-insp-title">${esc(symName(el.type))}</p>`;
      if (sym.iec) h += `<p class="sld-muted">EN/IEC 60617: ${esc(symIec(el.type))}</p>`;
      if (!sym.noLabel) {
        h += field(tr('sld.tag'), `<input type="text" data-f="tag" value="${esc(el.tag || '')}" placeholder="${esc(tr('sld.tag.ph'))}">`);
        if (!sym.autoDesc) h += field(tr('sld.desc'), `<textarea rows="4" data-f="desc" placeholder="${esc(tr('sld.desc.ph'))}">${esc(el.desc || '')}</textarea>`);
      }
      if (hasPoles(el.type)) h += field(tr('sld.poles'), `<select data-p="poles">${POLES.map((v) => opt(v, v || '–', (el.params?.poles || '') === v)).join('')}</select>`);
      if (sym.fields) {
        const p = symParams(el.type, el.params);
        h += sym.fields.map((f) => symbolField(f, p[f.key])).join('');
      } else if (sym.params && 'text' in sym.params) {
        const p = symParams(el.type, el.params);
        h += field(tr('sld.devtext'), `<input type="text" data-p="text" maxlength="14" value="${esc(p.text)}" placeholder="${esc(tr('sld.devtext.ph'))}">`);
      } else if (sym.params && 'mppt' in sym.params) {
        const p = symParams(el.type, el.params);
        h += field(tr('sld.mppt'), `<input type="number" min="1" max="${MAX_MPPT}" step="1" data-p="mppt" value="${p.mppt}">`);
      } else if (sym.params && 'taps' in sym.params) {
        const p = symParams(el.type, el.params);
        h += field(tr('sld.taps'), `<input type="number" min="2" max="${MAX_TAPS}" step="1" data-p="taps" value="${p.taps}">`);
      } else if (sym.params) {
        const p = symParams(el.type, el.params);
        h += field(tr('sld.brand'), `<input type="text" maxlength="${MAX_BRAND}" data-p="brand" value="${esc(p.brand)}" placeholder="${esc(tr('sld.brand.ph'))}">`);
        h += '<div class="row-2">' +
          field(tr('sld.modules'), `<input type="number" min="1" max="999" step="1" data-p="modules" value="${p.modules}">`) +
          field(tr('sld.wp'), `<input type="number" min="0" max="${MAX_WP}" step="5" data-p="wp" value="${p.wp || ''}" placeholder="${esc(tr('sld.eg', { v: 450 }))}">`) + '</div>';
        h += '<div class="row-2">' +
          field(tr('sld.strings'), `<input type="number" min="1" max="99" step="1" data-p="strings" value="${p.strings}">`) +
          field(tr('sld.outputs'), `<select data-p="outputs"${p.strings > 1 ? '' : ' disabled'}>${opt('common', tr('sld.out.common'), p.outputs === 'common')}${opt('each', tr('sld.out.each'), p.outputs === 'each')}</select>`) + '</div>';
        h += `<p class="sld-muted">${esc(tr('sld.pvlabel'))} <b class="pv-label">${esc((el.desc || '').replace(/\n/g, ' · '))}</b></p>`;
        h += head('sld.string');
        h += field(tr('sld.show'), `<select data-p="show">${[1, 2, 3].map((v) => opt(v, v, p.show === v)).join('')}</select>`);
        h += `<p class="sld-muted pv-note">${esc(tr('sld.pvnote', { s: p.strings, m: p.modules, n: p.strings * p.modules, k: p.show }))}</p>`;
      }
      h += `<div class="sld-btnrow"><button type="button" class="btn" data-act="rotl" title="Shift+R">⟲ 90°</button><button type="button" class="btn" data-act="rotr" title="R">⟳ 90°</button><button type="button" class="btn" data-act="flip" title="M">${esc(tr('sld.flip'))}</button><span class="sld-muted">${esc(tr('sld.angle', { a: el.rot || 0 }))}</span></div>`;
      if (el.labelOffset) h += `<button type="button" class="link-btn" data-act="resetlabel">${esc(tr('sld.resetlabel'))}</button>`;
      const conns = state.doc.wires.filter((w) => w.a.el === el.id || w.b.el === el.id).length;
      h += `<p class="sld-muted">${esc(tr('sld.conns', { n: conns }))}</p>`;
    }
    h += `<div class="sld-btnrow"><button type="button" class="btn" data-act="dup">${esc(tr('sld.dup'))}</button><button type="button" class="btn sld-danger" data-act="del">${esc(tr('sld.del'))}</button></div>`;
  } else {
    const w = getWire(s.id);
    const ea = getEl(w.a.el), eb = getEl(w.b.el);
    const nm = (e, p) => (e ? (e.tag || symName(e.type)) : '?') + ` · ${p}`;
    h += head('sld.wire');
    h += `<p class="sld-muted">${esc(tr('sld.from'))} ${esc(nm(ea, w.a.port))}<br>${esc(tr('sld.to'))} ${esc(nm(eb, w.b.port))}</p>`;
    h += field(tr('sld.kind'), `<select data-w="kind">${KINDS.map((k) => opt(k, tr('sld.kind.' + k), w.kind === k)).join('')}</select>`);
    h += head('sld.cable');
    h += field(tr('sld.wtag'), `<input type="text" data-w="tag" value="${esc(w.tag || '')}" placeholder="${esc(tr('sld.eg', { v: 'W1' }))}">`);
    h += '<div class="row-2">' +
      field(tr('sld.cores'), `<input type="number" min="1" max="99" step="1" data-w="cores" value="${esc(w.cores || '')}" placeholder="${esc(tr('sld.eg', { v: 5 }))}">`) +
      field(tr('sld.csa'), `<input type="text" data-w="size" inputmode="decimal" value="${esc(w.size || '')}" placeholder="${esc(tr('sld.eg', { v: 16 }))}">`) + '</div>';
    h += '<div class="row-2">' +
      field(tr('sld.ctype'), `<input type="text" data-w="cable" value="${esc(w.cable || '')}" placeholder="${esc(tr('sld.ctype.ph'))}">`) +
      field(tr('sld.length'), `<input type="text" data-w="length" inputmode="decimal" value="${esc(w.length || '')}" placeholder="${esc(tr('sld.eg', { v: 24 }))}">`) + '</div>';
    h += field(tr('sld.extra'), `<input type="text" data-w="label" value="${esc(w.label || '')}" placeholder="${esc(tr('sld.extra.ph'))}">`);
    h += `<label class="sld-check"><input type="checkbox" data-w="ticks" ${w.ticks === false ? '' : 'checked'}> ${esc(tr('sld.ticks'))}</label>`;
    h += '<div class="sld-btnrow">';
    if (w.labelOffset) h += `<button type="button" class="btn" data-act="resetlabel">${esc(tr('sld.labelpos'))}</button>`;
    h += `<button type="button" class="btn sld-danger" data-act="del">${esc(tr('sld.del'))}</button></div>`;
    h += `<p class="sld-muted">${esc(tr('sld.route.note'))}</p>`;
  }
  box.innerHTML = h;
}

const waitsForEnd = (t) => t.type === 'number' && t.dataset.p && t.dataset.p !== 'wp';
$('#sld-inspector').addEventListener('input', (e) => { if (!waitsForEnd(e.target)) applyField(e.target); });
$('#sld-inspector').addEventListener('change', (e) => { if (waitsForEnd(e.target)) applyField(e.target); });

function applyField(t) {
  const s = state.sel;
  if (t.dataset.tb) {
    commit((d) => { d.sheet.titleBlock = d.sheet.titleBlock || {}; d.sheet.titleBlock[t.dataset.tb] = t.value; }, 'tb' + t.dataset.tb);
  } else if (t.dataset.sheet) {
    commit((d) => { d.sheet[t.dataset.sheet] = t.value; }, null);
    fitView();
  } else if (t.dataset.f && s) {
    const el = getEl(s.id);
    let v = t.value;
    if (t.dataset.f === 'w' || t.dataset.f === 'h') { v = parseFloat(v); if (!(v > 0)) return; }
    if (t.dataset.f === 'desc') v = v.split('\n').slice(0, 4).join('\n');
    commit(() => { el[t.dataset.f] = v; }, el.id + t.dataset.f);
  } else if (t.dataset.w && s) {
    const w = getWire(s.id);
    const v = t.type === 'checkbox' ? t.checked : t.value;
    commit(() => { w[t.dataset.w] = v; }, w.id + t.dataset.w);
  } else if (t.dataset.p && s) {
    const el = getEl(s.id);
    const key = t.dataset.p;
    let v = t.type === 'checkbox' ? t.checked : t.value;
    const own = SYMBOLS[el.type].fields?.find((f) => f.key === key);
    if (own) { if (own.type === 'int') { v = parseInt(v, 10); if (!(v >= own.min)) return; } }
    else if (key === 'wp') { v = v.trim() === '' ? 0 : parseInt(v, 10); if (!(v >= 0)) return; }
    else if (key !== 'outputs' && key !== 'poles' && key !== 'text' && key !== 'brand') { v = parseInt(v, 10); if (!(v > 0)) return; }
    const sym = SYMBOLS[el.type];
    const first = portWorld(el, 'p1');
    commit((d) => {
      el.params = symParams(el.type, { ...el.params, [key]: v });
      const now = first && portWorld(el, 'p1');
      if (now) { el.x += first.x - now.x; el.y += first.y - now.y; }
      if (sym.autoDesc) el.desc = autoDesc(el.type, el.params);
      const ids = new Set(symGeom(el.type, el.params).ports.map((p) => p.id));
      for (const w of d.wires) for (const end of [w.a, w.b]) {
        if (end.el !== el.id || ids.has(end.port)) continue;
        if (end.port === 'out' && ids.has('s1')) end.port = 's1';
        else if (end.port === 's1' && ids.has('out')) end.port = 'out';
      }
      d.wires = d.wires.filter((w) => !((w.a.el === el.id && !ids.has(w.a.port)) || (w.b.el === el.id && !ids.has(w.b.port))));
    }, el.id + 'p' + key);
    if (own || key === 'poles') { }
    else if (key === 'show' || key === 'outputs') renderInspector();
    else if (key === 'text' || key === 'mppt' || key === 'taps') { }
    else {
      const p = symParams(el.type, el.params);
      const note = $('#sld-inspector .pv-note');
      if (note) note.textContent = tr('sld.pvnote', { s: p.strings, m: p.modules, n: p.strings * p.modules, k: p.show });
      const lab = $('#sld-inspector .pv-label');
      if (lab) lab.textContent = (el.desc || '').replace(/\n/g, ' · ');
      const outs = $('#sld-inspector [data-p="outputs"]');
      if (outs) outs.disabled = !(p.strings > 1);
    }
    if (waitsForEnd(t)) t.value = el.params[key];
  }
}

$('#sld-inspector').addEventListener('click', (e) => {
  const finding = e.target.closest('[data-chk]');
  if (finding) { showFinding(state.checks[+finding.dataset.chk]); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const s = state.sel;
  const act = b.dataset.act;
  if (act === 'del') deleteSelection();
  else if (act === 'dup') duplicateSelection();
  else if (act === 'rotl') { rotateSelection(-90); renderInspector(); }
  else if (act === 'rotr') { rotateSelection(90); renderInspector(); }
  else if (act === 'flip') { flipSelection(); renderInspector(); }
  else if (act === 'align') alignSelection(b.dataset.mode);
  else if (act === 'closechecks') { state.checks = null; state.sel = null; renderInspector(); scheduleRender(); }
  else if (act === 'resetlabel') {
    const obj = s.kind === 'el' ? getEl(s.id) : getWire(s.id);
    commit(() => { obj.labelOffset = null; }); renderInspector();
  }
});

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function baseName() {
  const tb = state.doc.sheet.titleBlock || {};
  const raw = (tb.drawingNo || tb.title || 'sld').trim() || 'sld';
  return raw.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
}

function saveJSON() {
  download(baseName() + '.sld.json', JSON.stringify(state.doc, null, 2), 'application/json');
  setStatus(tr('sld.st.json'), 'ok');
}

function exportDXF() {
  download(baseName() + '.dxf', buildDXF(state.doc), 'application/dxf');
  setStatus(tr('sld.st.dxf'), 'ok');
}

function exportSvgFile() {
  download(baseName() + '.svg', exportSVG(state.doc), 'image/svg+xml');
  setStatus(tr('sld.st.svg'), 'ok');
}

function openJSON(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = readProject(JSON.parse(r.result));
      if (!d) throw new Error('bad');
      hist.past.push(clone(state.doc)); hist.future = [];
      state.doc = d; state.sel = null; state.tool = null; state.checks = null;
      changed(true); fitView();
      setStatus(tr('sld.st.opened', { name: file.name }), 'ok');
    } catch {
      setStatus(tr('sld.st.badfile'), 'warn');
    }
  };
  r.readAsText(file);
}

function exportList(kind) {
  const csv = kind === 'cables' ? cableCSV(state.doc) : equipmentCSV(state.doc);
  download(`${baseName()}_${tr('sld.file.' + kind)}.csv`, csv, 'text/csv;charset=utf-8');
  setStatus(tr('sld.st.list'), 'ok');
}

function templateDoc(id) {
  if (id === 'example') return exampleDoc();
  return TEMPLATES.find((item) => item.id === id).build(getLang());
}

const menu = $('#sld-tpl-menu');
function toggleMenu(open = menu.hidden) {
  if (open) {
    menu.innerHTML = [['example', tr('sld.example')], ...TEMPLATES.map((item) => [item.id, getLang() === 'en' ? item.en : item.el])]
      .map(([id, name]) => `<button type="button" role="menuitem" data-tpl="${id}">${esc(name)}</button>`).join('');
  }
  menu.hidden = !open;
  $('#sld-btn-example').setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tpl]');
  if (!b) return;
  toggleMenu(false);
  newDoc(b.dataset.tpl);
});
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest('.sld-tpl')) toggleMenu(false); });

function newDoc(example) {
  const hasContent = state.doc.elements.length > 0;
  if (hasContent && !confirm(tr(example ? 'sld.confirm.example' : 'sld.confirm.new'))) return;
  hist.past.push(clone(state.doc)); hist.future = [];
  state.doc = example ? templateDoc(example) : emptyDoc();
  state.sel = null; state.tool = null; state.checks = null;
  changed(true); fitView();
}

const preview = $('#sld-preview');
function renderPreview() {
  const { svg: body, W, H, k } = renderSheet(state.doc);
  const sheet = $('#sld-preview-sheet');
  sheet.setAttribute('viewBox', `0 0 ${W} ${H}`);
  sheet.setAttribute('width', `${W}mm`);
  sheet.setAttribute('height', `${H}mm`);
  sheet.innerHTML = body;
  const sh = state.doc.sheet;
  sheet.dataset.page = (sh.size || 'A3').toLowerCase() + (sh.orient === 'portrait' ? 'p' : 'l');
  $('#sld-pv-size').value = sh.size || 'A3';
  $('#sld-pv-orient').value = sh.orient === 'portrait' ? 'portrait' : 'landscape';
  $('#sld-pv-frame').value = frameStyle(sh);
  $('#sld-pv-scale').textContent = state.doc.elements.length
    ? (k >= 0.995 ? tr('sld.pv.scale1') : tr('sld.pv.scaled', { p: Math.round(k * 100) }))
    : tr('sld.pv.empty');
  if (state.doc.elements.length && k * 2.5 < 1.75) $('#sld-pv-scale').textContent += ' · ' + tr('sld.pv.small');
}
function openPreview() {
  state.tool = null;
  renderPreview();
  const wasHidden = preview.hidden;
  preview.hidden = false;
  if (wasHidden) shellChanged();
  $('#sld-pv-print').focus();
}
function closePreview() { preview.hidden = true; shellChanged(); }
$('#sld-btn-preview').onclick = openPreview;
$('#sld-pv-close').onclick = closePreview;
$('#sld-pv-print').onclick = () => { renderPreview(); window.print(); };
$('#sld-pv-dxf').onclick = exportDXF;
$('#sld-pv-svg').onclick = exportSvgFile;
$('#sld-pv-equip').onclick = () => exportList('equipment');
$('#sld-pv-cables').onclick = () => exportList('cables');
for (const key of ['size', 'orient', 'frame']) {
  $('#sld-pv-' + key).addEventListener('change', (e) => {
    commit((d) => { d.sheet[key] = e.target.value; });
    renderPreview();
    if (!state.sel) renderInspector();
  });
}

$('#sld-btn-new').onclick = () => newDoc(false);
$('#sld-btn-example').onclick = () => toggleMenu();
$('#sld-btn-check').onclick = runChecks;
$('#sld-btn-renumber').onclick = renumberTags;
$('#sld-btn-open').onclick = () => $('#sld-file-input').click();
$('#sld-file-input').onchange = (e) => { if (e.target.files[0]) openJSON(e.target.files[0]); e.target.value = ''; };
$('#sld-btn-save').onclick = saveJSON;
$('#sld-btn-undo').onclick = undo;
$('#sld-btn-redo').onclick = redo;
$('#sld-btn-fit').onclick = fitView;

let statusTimer = null;
function setStatus(msg, tone = '') {
  const el = $('#sld-status-msg');
  el.textContent = msg;
  el.className = tone;
  clearTimeout(statusTimer);
  if (msg && tone) statusTimer = setTimeout(() => { el.textContent = ''; el.className = ''; }, 4000);
}
function updateCoords(p) {
  $('#sld-coords').textContent = `x ${p.x.toFixed(1)}  y ${p.y.toFixed(1)} mm`;
}

state.doc = loadInitial();
renderLibrary();
renderInspector();
new ResizeObserver(() => scheduleRender()).observe(svg);
let shown = false;
let sheetFromLink = false;

window.SLD = { state, buildDXF, exportSVG, undo, redo };

return {
  id: 'sld',
  onShow() {
    requestAnimationFrame(() => {
      if (!shown) { shown = true; fitView(); } else scheduleRender();
      if (sheetFromLink) { sheetFromLink = false; openPreview(); }
    });
  },
  onLangChange() {
    localTexts(state.doc);
    toggleMenu(false);
    autosave();
    renderLibrary();
    renderInspector();
    scheduleRender();
    if (!preview.hidden) renderPreview();
  },
  hashParams() { const p = new URLSearchParams(); if (!preview.hidden) p.set('view', 'sheet'); return p; },
  applyHash(p) { if (p.get('view') === 'sheet') sheetFromLink = true; else if (!preview.hidden) closePreview(); },
  shareNote: () => tr('sld.linknote'),
  print() { openPreview(); window.print(); },
};
}
