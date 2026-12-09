/**
 * PV Layout — the DXF underlay (topographic drawing) on the map.
 *
 * Owns the imported drawing (see dxf-import.js): drawing below our own
 * geometry with a grid index (only what is on screen is drawn), snap targets
 * (vertices, survey points and edges), picking a closed polyline to turn it
 * into a site or a keep-out zone, the sidebar panel (layers, opacity,
 * remove), and persistence in IndexedDB (localStorage is too small); the
 * project keeps only { id, name } (getMeta / setMeta).
 */
import { t, numberFormat } from '../../i18n.js?v=__BUILD__';
import { lonLatToMerc } from './geo.js?v=__BUILD__';
import { importDxf, parseUnderlay } from './dxf-import.js?v=__BUILD__';

const LINE = '#dff4ff';                 // light cyan-white: reads on the satellite photo
const HALO = 'rgba(8, 12, 14, 0.5)';
const HILITE = '#ffe14a';
const DB = 'ymp-layout', STORE = 'underlay', KEEP = 6;
const MAX_TEXTS = 2500;

/* ── IndexedDB ─────────────────────────────────────────────────────── */
let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const idbGet = (key) => idb('readonly', (s) => s.get(key));
const idbDel = (key) => idb('readwrite', (s) => s.delete(key));
async function idbPut(key, value) {
  await idb('readwrite', (s) => s.put(value, key));
  // keep the newest few drawings (other projects opened in this browser)
  const keys = await idb('readonly', (s) => s.getAllKeys());
  const old = keys.filter((k) => typeof k === 'string').sort().slice(0, -KEEP);
  for (const k of old) if (k !== key) await idbDel(k);
}

/* ── the render model: Mercator, bounding boxes, grid index ─────────── */
function buildModel(u) {
  const nl = u.lines.length, np = u.points.length;
  const items = [];                                   // lines then points
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (const [l, c, ll] of u.lines) {
    const xy = new Float64Array(ll.length);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < ll.length; i += 2) {
      const [x, y] = lonLatToMerc(ll[i], ll[i + 1]);
      xy[i] = x; xy[i + 1] = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // an open polyline whose ends meet is a ring too
    const n = ll.length;
    const closed = !!c || (n >= 8 && Math.abs(ll[0] - ll[n - 2]) < 1e-9 && Math.abs(ll[1] - ll[n - 1]) < 1e-9);
    items.push({ l, closed, xy, ll, box: [x0, y0, x1, y1] });
    if (x0 < X0) X0 = x0; if (x1 > X1) X1 = x1; if (y0 < Y0) Y0 = y0; if (y1 > Y1) Y1 = y1;
  }
  for (const [l, lon, lat] of u.points) {
    const [x, y] = lonLatToMerc(lon, lat);
    items.push({ l, point: true, xy: [x, y], ll: [lon, lat], box: [x, y, x, y] });
    if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y;
  }
  const texts = u.texts.map(([l, lon, lat, h, rot, s, hj, vj]) => {
    const [x, y] = lonLatToMerc(lon, lat);
    if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y;
    return { l, x, y, h: h / Math.cos((lat * Math.PI) / 180), rot: (-rot * Math.PI) / 180, lines: s.split('\n'), hj, vj };
  });
  // grid index
  const G = Math.max(1, Math.min(256, Math.ceil(Math.sqrt((nl + np) / 6))));
  const cw = Math.max(X1 - X0, 1e-6) / G, ch = Math.max(Y1 - Y0, 1e-6) / G;
  const cells = Array.from({ length: G * G }, () => []);
  const big = [];
  const cx = (x) => Math.max(0, Math.min(G - 1, Math.floor((x - X0) / cw)));
  const cy = (y) => Math.max(0, Math.min(G - 1, Math.floor((y - Y0) / ch)));
  items.forEach((it, i) => {
    const a = cx(it.box[0]), b = cx(it.box[2]), c = cy(it.box[1]), d = cy(it.box[3]);
    if ((b - a + 1) * (d - c + 1) > 64) { big.push(i); return; }
    for (let gx = a; gx <= b; gx++) for (let gy = c; gy <= d; gy++) cells[gy * G + gx].push(i);
  });
  const stamp = new Uint32Array(items.length);
  let frame = 0;
  /** Calls fn(index) once per item whose box meets [x0, y0, x1, y1]. */
  function query(x0, y0, x1, y1, fn) {
    if (x1 < X0 || x0 > X1 || y1 < Y0 || y0 > Y1) return;
    frame = (frame + 1) >>> 0 || 1;
    const hit = (i) => {
      if (stamp[i] === frame) return;
      stamp[i] = frame;
      const b = items[i].box;
      if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) return;
      fn(i);
    };
    for (const i of big) hit(i);
    const a = cx(x0), b = cx(x1), c = cy(y0), d = cy(y1);
    for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) for (const i of cells[gy * G + gx]) hit(i);
  }
  return { items, texts, query, bbox: [X0, Y0, X1, Y1], nl };
}

const ringArea = (xy) => {
  let a = 0;
  for (let i = 0, j = xy.length - 2; i < xy.length; j = i, i += 2) a += xy[j] * xy[i + 1] - xy[i] * xy[j + 1];
  return Math.abs(a / 2);
};
const inRing = (x, y, xy) => {
  let c = false;
  for (let i = 0, j = xy.length - 2; i < xy.length; j = i, i += 2) {
    const yi = xy[i + 1], yj = xy[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xy[j] - xy[i]) * (y - yi)) / (yj - yi) + xy[i]) c = !c;
  }
  return c;
};

/**
 * @param {object} o
 *   root, map, mapEl, getMeta() → { id, name } | null, setMeta(meta), onPick(ring [[lon, lat]], 'site' | 'zone'),
 *   begin() (the app goes to Pan before picking), status(text), toast(text)
 */
export function createUnderlay({ root, map, mapEl, getMeta, setMeta, onPick, begin, status, toast }) {
  const $ = (s) => root.querySelector(s);
  const panel = $('#ly-ul');
  const nameEl = $('#ly-ul-name');
  const errEl = $('#ly-ul-err');
  const layersEl = $('#ly-ul-layers');
  const opacityEl = $('#ly-ul-opacity');
  const pickBtn = $('#ly-ul-pick');
  const fileEl = $('#ly-ul-file');
  let data = null;        // the stored underlay (parseUnderlay shape)
  let model = null;
  let hidden = [];        // per layer index
  let id = null;
  let loading = 0;
  let picking = false;
  let hot = -1;           // item under the pointer while picking
  let chosen = -1;        // item waiting for Site / Zone
  let persistTimer = null;

  // the Site / Zone chooser over the map
  const chooser = document.createElement('div');
  chooser.className = 'ly-ul-choose';
  chooser.hidden = true;
  const mk = (kind) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.dataset.kind = kind;
    return b;
  };
  const toSite = mk('site'), toZone = mk('zone'), closeChooser = mk('cancel');
  closeChooser.classList.add('icon');
  closeChooser.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  chooser.append(toSite, toZone, closeChooser);
  mapEl.append(chooser);
  chooser.addEventListener('pointerdown', (e) => e.stopPropagation());
  chooser.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    hideChooser();
    mapEl.focus({ preventScroll: true });
    map.redraw();
  });
  chooser.addEventListener('click', (e) => {
    const kind = e.target.closest('button')?.dataset.kind;
    if (!kind) return;
    const i = chosen;
    hideChooser();
    if (kind !== 'cancel' && model && i >= 0) {
      const { ll } = model.items[i];
      const ring = [];
      for (let k = 0; k < ll.length; k += 2) ring.push([ll[k], ll[k + 1]]);
      const [a, b] = [ring[0], ring[ring.length - 1]];
      if (ring.length > 3 && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) ring.pop();
      if (ring.length >= 3) onPick(ring, kind);
    }
    mapEl.focus({ preventScroll: true });
    map.redraw();
  });
  function hideChooser() { chooser.hidden = true; chosen = -1; }
  function labels() {
    toSite.textContent = t('ly.ul.site');
    toZone.textContent = t('ly.ul.zone');
    closeChooser.title = t('ly.dlg.cancel');
    closeChooser.setAttribute('aria-label', closeChooser.title);
  }
  labels();

  /* ── panel ───────────────────────────────────────────────────────── */
  const int = () => numberFormat(0, 0);
  function renderPanel() {
    panel.hidden = !data;
    pickBtn.setAttribute('aria-pressed', String(picking));
    if (!data) { layersEl.textContent = ''; return; }
    nameEl.textContent = data.name || 'DXF';
    nameEl.title = data.name || '';
    opacityEl.value = String(Math.round(data.opacity * 100));
    const counts = new Array(data.layers.length).fill(0);
    for (const l of data.lines) counts[l[0]]++;
    for (const p of data.points) counts[p[0]]++;
    for (const x of data.texts) counts[x[0]]++;
    const frag = document.createDocumentFragment();
    const row = (label, n, checked, onChange, cls = '') => {
      const li = document.createElement('li');
      if (cls) li.className = cls;
      const lab = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => onChange(cb.checked));
      const nm = document.createElement('span');
      nm.textContent = label;
      nm.title = label;
      const cnt = document.createElement('i');
      cnt.textContent = n === null ? '' : int().format(n);
      lab.append(cb, nm, cnt);
      li.append(lab);
      frag.append(li);
      return cb;
    };
    if (data.layers.length > 1) {
      const all = row(t('ly.ul.all'), null, hidden.every((h) => !h), (on) => {
        hidden = hidden.map(() => !on);
        layersChanged();
        renderPanel();
      }, 'ly-ul-all');
      all.indeterminate = hidden.some((h) => h) && hidden.some((h) => !h);
    }
    data.layers.forEach((l, i) => row(l.name, counts[i], !hidden[i], (on) => {
      hidden[i] = !on;
      layersChanged();
      renderPanel();
    }));
    layersEl.replaceChildren(frag);
  }
  function layersChanged() {
    layerVersion++;
    data.hidden = data.layers.filter((l, i) => hidden[i]).map((l) => l.name);
    hot = -1;
    hideChooser();
    map.redraw();
    persistSoon();
  }
  opacityEl.addEventListener('input', () => {
    if (!data) return;
    data.opacity = Math.min(1, Math.max(0.2, Number(opacityEl.value) / 100));
    map.redraw();
    persistSoon();
  });
  $('#ly-ul-del').addEventListener('click', () => { discard(); mapEl.focus({ preventScroll: true }); });
  pickBtn.addEventListener('click', () => {
    if (picking) setPicking(false);
    else { begin(); setPicking(true); }
    mapEl.focus({ preventScroll: true });
  });
  $('#ly-ul-add').addEventListener('click', () => fileEl.click());
  fileEl.addEventListener('change', () => {
    const f = fileEl.files?.[0];
    fileEl.value = '';
    if (f) importFile(f);
  });

  /* ── data ────────────────────────────────────────────────────────── */
  function use(u, newId) {
    data = u;
    id = newId;
    model = u ? buildModel(u) : null;
    layerVersion++;
    if (!u) cache = null;
    // the snap grid, ahead of the first snap
    const built = model;
    if (built) (window.requestIdleCallback || setTimeout)(() => { if (model === built) segIndex(); });
    hidden = u ? u.layers.map((l) => u.hidden.includes(l.name)) : [];
    hot = -1;
    hideChooser();
    if (!u) setPicking(false);
    renderPanel();
    map.redraw();
  }
  function persistSoon() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => { if (data && id) idbPut(id, data).catch(() => {}); }, 500);
  }
  /** A new drawing for the current project (import or a project file). */
  function adopt(u, { fit = false } = {}) {
    const clean = parseUnderlay(u);
    if (!clean) return false;
    const newId = `u${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    use(clean, newId);
    setMeta({ id: newId, name: clean.name });
    idbPut(newId, clean).catch(() => {});
    if (fit) fitTo();
    return true;
  }
  function fitTo() {
    if (!data?.bbox) return;
    const [w, s, e, n] = data.bbox;
    map.fitLonLat([[w, s], [e, n]], 40, 20);
  }
  async function importFile(file) {
    errEl.textContent = '';
    const reading = ++loading;
    let res;
    try {
      const buf = await file.arrayBuffer();
      if (reading !== loading) return;
      res = importDxf(new Uint8Array(buf), file.name);
    } catch { res = { error: 'read' }; }
    if (reading !== loading) return;
    if (res.error) { errEl.textContent = t(`ly.ul.err.${res.error}`); return; }
    const u = res.underlay;
    adopt(u, { fit: true });
    const parts = [t('ly.ul.toast', { n: int().format(u.lines.length + u.points.length), t: int().format(u.texts.length) })];
    if (u.skipped) parts.push(t('ly.ul.skipped', { n: int().format(u.skipped) }));
    toast(parts.join(' · '));
  }
  /** After the project changed (boot, open, new): load the drawing it names. */
  async function sync() {
    const meta = getMeta();
    if (!meta) { if (data) use(null, null); return; }
    if (meta.id === id) return;
    const reading = ++loading;
    use(null, null);
    let u = null;
    try { u = parseUnderlay(await idbGet(meta.id)); } catch { /* blocked */ }
    if (reading !== loading) return;
    if (u) use(u, meta.id);
    else setMeta(null);
  }
  /** Removes the drawing from the project and the browser. */
  function discard() {
    loading++;
    const old = id;
    use(null, null);
    setMeta(null);
    errEl.textContent = '';
    if (old) idbDel(old).catch(() => {});
  }
  /** The drawing for a project file, if its JSON is under maxBytes. */
  function exportData(maxBytes = 2e6) {
    if (!data) return null;
    const s = JSON.stringify(data);
    return s.length <= maxBytes ? data : null;
  }

  /* ── drawing ─────────────────────────────────────────────────────── */
  function view(m) {
    const [x0, y1] = m.screenToMerc(0, 0), [x1, y0] = m.screenToMerc(m.width, m.height);
    const k = m.width / (x1 - x0);           // px per Mercator metre
    return { x0, y0, x1, y1, k };
  }
  /*
   * The drawing is painted into a cached bitmap per view (centre, scale, size,
   * visible layers), so redraws for the pointer (snap markers, drafts) only
   * blit it; opacity applies when the bitmap is drawn. When a paint is slow
   * (a very large drawing), pans and zooms move the last bitmap and the
   * drawing is painted again once the view rests.
   */
  let cache = null, cacheKey = '', cacheView = null, layerVersion = 0, paintMs = 0, settle = null, force = false;
  function draw(ctx, m) {
    if (!model) return;
    const { x0, y1, k } = view(m);
    const tf = ctx.getTransform();
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const base = `${W},${H},${tf.a},${tf.d},${tf.e},${tf.f},${layerVersion}`;
    const key = `${x0.toFixed(3)},${y1.toFixed(3)},${k.toPrecision(9)},${base}`;
    ctx.save();
    let t0 = -1;
    if (key !== cacheKey || !cache) {
      if (cache && !force && paintMs > 60 && cacheView?.base === base) {
        // the last bitmap, moved and scaled to the new view
        const s = k / cacheView.k;
        ctx.globalAlpha = data.opacity;
        ctx.translate((cacheView.x0 - x0) * k, (y1 - cacheView.y1) * k);
        ctx.scale(s, s);
        ctx.drawImage(cache, 0, 0, W / tf.a, H / tf.d);
        ctx.restore();
        clearTimeout(settle);
        settle = setTimeout(() => { force = true; map.redraw(); }, 160);
        drawMark(ctx, x0, y1, k);
        return;
      }
      if (!cache) cache = document.createElement('canvas');
      if (cache.width !== W || cache.height !== H) { cache.width = W; cache.height = H; }
      const c = cache.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, W, H);
      c.setTransform(tf);
      t0 = performance.now();
      paint(c, m);
      cacheKey = key;
      cacheView = { x0, y1, k, base };
      force = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = data.opacity;
    ctx.drawImage(cache, 0, 0);
    ctx.restore();
    if (t0 >= 0) paintMs = performance.now() - t0;    // the canvas rasterizes on the first drawImage: counted too
    drawMark(ctx, x0, y1, k);
  }
  function drawMark(ctx, x0, y1, k) {
    // the polyline under the pointer (picking) or waiting for Site / Zone
    const mark = chosen >= 0 ? chosen : picking ? hot : -1;
    if (mark >= 0) {
      const xy = model.items[mark].xy;
      const sx = (x) => (x - x0) * k, sy = (y) => (y1 - y) * k;
      ctx.save();
      ctx.beginPath();
      for (let j = 0; j < xy.length; j += 2) (j ? ctx.lineTo(sx(xy[j]), sy(xy[j + 1])) : ctx.moveTo(sx(xy[j]), sy(xy[j + 1])));
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 225, 74, 0.16)'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = HALO; ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = HILITE; ctx.stroke();
      ctx.restore();
    }
  }
  function paint(ctx, m) {
    const { x0, y0, x1, y1, k } = view(m);
    const pad = 2 / k;
    const sx = (x) => (x - x0) * k, sy = (y) => (y1 - y) * k;
    const path = new Path2D();
    let segs = 0;
    model.query(x0 - pad, y0 - pad, x1 + pad, y1 + pad, (i) => {
      const it = model.items[i];
      if (hidden[it.l] || it.point) return;
      const b = it.box;
      if ((b[2] - b[0]) * k < 0.8 && (b[3] - b[1]) * k < 0.8) return;     // smaller than a pixel
      const xy = it.xy;
      let lx = sx(xy[0]), ly = sy(xy[1]);
      path.moveTo(lx, ly);
      const n = xy.length;
      for (let j = 2; j < n; j += 2) {
        const px = sx(xy[j]), py = sy(xy[j + 1]);
        if (j < n - 2 && Math.abs(px - lx) < 1 && Math.abs(py - ly) < 1) continue;
        path.lineTo(px, py);
        lx = px; ly = py;
        segs++;
      }
      if (it.closed) { path.closePath(); segs++; }
    });
    ctx.save();
    if (segs) {
      // a dark halo under thin lines reads on the photo; skipped for very large drawings (speed)
      if (segs < 40000) { ctx.lineJoin = 'round'; ctx.lineWidth = 2.4; ctx.strokeStyle = HALO; ctx.stroke(path); }
      ctx.lineWidth = 1; ctx.strokeStyle = LINE; ctx.stroke(path);
    }
    // survey points, zoomed in
    if (k > 0.6) {
      ctx.fillStyle = LINE;
      model.query(x0, y0, x1, y1, (i) => {
        const it = model.items[i];
        if (!it.point || hidden[it.l]) return;
        ctx.fillRect(sx(it.xy[0]) - 1.5, sy(it.xy[1]) - 1.5, 3, 3);
      });
    }
    // texts: only when they are legible
    let drawn = 0;
    const BASE = ['alphabetic', 'bottom', 'middle', 'top'], ALIGN = ['left', 'center', 'right'];
    for (const tx of model.texts) {
      if (drawn >= MAX_TEXTS) break;
      if (hidden[tx.l]) continue;
      const px = tx.h * k;
      if (px < 7) continue;
      const reach = px * 30;
      const X = sx(tx.x), Y = sy(tx.y);
      if (X < -reach || X > m.width + reach || Y < -reach || Y > m.height + reach) continue;
      const fs = Math.min(px / 0.72, 120);
      ctx.save();
      ctx.translate(X, Y);
      if (tx.rot) ctx.rotate(tx.rot);
      ctx.font = `${fs.toFixed(1)}px Arial, sans-serif`;
      ctx.textAlign = ALIGN[tx.hj] || 'left';
      ctx.textBaseline = BASE[tx.vj] || 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, fs / 6);
      ctx.strokeStyle = HALO;
      ctx.fillStyle = LINE;
      const lh = px * 1.6, nl = tx.lines.length;
      const top = tx.vj === 2 ? -((nl - 1) * lh) / 2 : tx.vj === 1 || tx.vj === 0 ? -(nl - 1) * lh : 0;
      tx.lines.forEach((s, j) => {
        ctx.strokeText(s, 0, top + j * lh);
        ctx.fillText(s, 0, top + j * lh);
      });
      ctx.restore();
      drawn++;
    }
    ctx.restore();
  }

  /* ── snapping ────────────────────────────────────────────────────── */
  /*
   * Segment grid for snapping (built on the first snap): every segment (and
   * survey point) is listed in the cells its box touches, so a snap looks only
   * at the few cells around the pointer, however long the polylines are.
   * Entries are (item, segment) pairs; segment -1 is a survey point.
   */
  function segIndex() {
    if (model.seg) return model.seg;
    const { items } = model;
    const [X0, Y0, X1, Y1] = model.bbox;
    let total = 0;
    for (const it of items) total += it.point ? 1 : it.closed ? it.xy.length / 2 : it.xy.length / 2 - 1;
    const G = Math.max(1, Math.min(2048, Math.ceil(Math.sqrt(total / 3))));
    const cw = Math.max(X1 - X0, 1e-6) / G, ch = Math.max(Y1 - Y0, 1e-6) / G;
    const cx = (x) => Math.max(0, Math.min(G - 1, Math.floor((x - X0) / cw)));
    const cy = (y) => Math.max(0, Math.min(G - 1, Math.floor((y - Y0) / ch)));
    const start = new Uint32Array(G * G + 1);
    const long = [];
    const each = (fn) => {
      items.forEach((it, i) => {
        const xy = it.xy, n = xy.length;
        if (it.point) { fn(i, -1, xy[0], xy[1], xy[0], xy[1]); return; }
        const segs = it.closed ? n / 2 : n / 2 - 1;
        for (let s = 0; s < segs; s++) {
          const a = s * 2, b = (a + 2) % n;
          fn(i, s, Math.min(xy[a], xy[b]), Math.min(xy[a + 1], xy[b + 1]), Math.max(xy[a], xy[b]), Math.max(xy[a + 1], xy[b + 1]));
        }
      });
    };
    each((i, s, x0, y0, x1, y1) => {
      const a = cx(x0), b = cx(x1), c = cy(y0), d = cy(y1);
      if ((b - a + 1) * (d - c + 1) > 64) return;
      for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) start[gy * G + gx + 1]++;
    });
    for (let q = 1; q <= G * G; q++) start[q] += start[q - 1];
    const fillAt = start.slice(0, G * G);
    const item = new Int32Array(start[G * G]), seg = new Int32Array(start[G * G]);
    each((i, s, x0, y0, x1, y1) => {
      const a = cx(x0), b = cx(x1), c = cy(y0), d = cy(y1);
      if ((b - a + 1) * (d - c + 1) > 64) { long.push(i, s); return; }
      for (let gy = c; gy <= d; gy++) {
        for (let gx = a; gx <= b; gx++) { const q = fillAt[gy * G + gx]++; item[q] = i; seg[q] = s; }
      }
    });
    /** Calls fn(item, segment) for the segments listed around [x0, y0, x1, y1] (repeats possible). */
    const near = (x0, y0, x1, y1, fn) => {
      for (let q = 0; q < long.length; q += 2) fn(long[q], long[q + 1]);
      if (x1 < X0 || x0 > X1 || y1 < Y0 || y0 > Y1) return;
      const a = cx(x0), b = cx(x1), c = cy(y0), d = cy(y1);
      for (let gy = c; gy <= d; gy++) {
        for (let gx = a; gx <= b; gx++) {
          const cell = gy * G + gx;
          for (let q = start[cell]; q < start[cell + 1]; q++) fn(item[q], seg[q]);
        }
      }
    };
    model.seg = near;
    return near;
  }
  /** Nearest vertex or survey point within maxD px: { lon, lat, d } | null. */
  function snapCorner(pt, maxD) {
    if (!model) return null;
    const { k } = view(map);
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    const r = maxD / k;
    let bi = -1, bj = -1, bd = maxD;
    const tryV = (i, j, xy) => {
      const dx = xy[j] - mx, dy = xy[j + 1] - my;
      if (dx > r || dx < -r || dy > r || dy < -r) return;
      const d = Math.hypot(dx, dy) * k;
      if (d < bd) { bd = d; bi = i; bj = j; }
    };
    segIndex()(mx - r, my - r, mx + r, my + r, (i, s) => {
      const it = model.items[i];
      if (hidden[it.l]) return;
      if (s < 0) { tryV(i, 0, it.xy); return; }
      tryV(i, s * 2, it.xy);
      tryV(i, (s * 2 + 2) % it.xy.length, it.xy);
    });
    if (bi < 0) return null;
    const it = model.items[bi];
    return { lon: it.ll[bj], lat: it.ll[bj + 1], d: bd };
  }
  /** Nearest point on an edge within maxD px: { sx, sy, d } | null. */
  function snapEdge(pt, maxD) {
    if (!model) return null;
    const { k } = view(map);
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    const r = maxD / k;
    let best = null, bd = maxD;
    segIndex()(mx - r, my - r, mx + r, my + r, (i, s) => {
      const it = model.items[i];
      if (s < 0 || hidden[it.l]) return;
      const xy = it.xy, a = s * 2, b = (a + 2) % xy.length;
      const ax = xy[a], ay = xy[a + 1], bx = xy[b], by = xy[b + 1];
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
      if (!l2) return;
      const q = Math.max(0, Math.min(1, ((mx - ax) * vx + (my - ay) * vy) / l2));
      const px = ax + q * vx, py = ay + q * vy, d = Math.hypot(px - mx, py - my) * k;
      if (d < bd) { bd = d; best = [px, py]; }
    });
    if (!best) return null;
    const [sx, sy] = map.mercToScreen(best[0], best[1]);
    return { sx, sy, d: bd };
  }

  /* ── picking a closed polyline ───────────────────────────────────── */
  function pickAt(pt) {
    if (!model) return -1;
    const { k } = view(map);
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    let best = -1, ba = Infinity;
    model.query(mx, my, mx, my, (i) => {
      const it = model.items[i];
      if (!it.closed || hidden[it.l] || it.xy.length < 6) return;
      if (!inRing(mx, my, it.xy)) return;
      const a = ringArea(it.xy);
      if (a < ba) { ba = a; best = i; }
    });
    if (best >= 0) return best;
    // else a closed polyline whose edge is near the pointer
    const r = 8 / k;
    let bd = r;
    model.query(mx - r, my - r, mx + r, my + r, (i) => {
      const it = model.items[i];
      if (!it.closed || hidden[it.l] || it.xy.length < 6) return;
      const xy = it.xy, n = xy.length;
      for (let a = 0; a < n; a += 2) {
        const b = (a + 2) % n, vx = xy[b] - xy[a], vy = xy[b + 1] - xy[a + 1], l2 = vx * vx + vy * vy;
        if (!l2) continue;
        const q = Math.max(0, Math.min(1, ((mx - xy[a]) * vx + (my - xy[a + 1]) * vy) / l2));
        const d = Math.hypot(xy[a] + q * vx - mx, xy[a + 1] + q * vy - my);
        if (d < bd) { bd = d; best = i; }
      }
    });
    return best;
  }
  function setPicking(on) {
    on = !!on && !!model;
    if (picking === on) { pickBtn.setAttribute('aria-pressed', String(picking)); return; }
    picking = on;
    hot = -1;
    hideChooser();
    pickBtn.setAttribute('aria-pressed', String(on));
    if (on) status(t('ly.st.ulpick'));
    else status('');
    map.redraw();
  }
  /** A click on the map; true when the underlay used it. */
  function click(pt) {
    if (!picking) return false;
    const i = pickAt(pt);
    if (i < 0) { hideChooser(); status(t('ly.ul.nohit')); map.redraw(); return true; }
    chosen = i;
    chooser.hidden = false;
    const W = mapEl.clientWidth, H = mapEl.clientHeight;
    const w = chooser.offsetWidth || 200, h = chooser.offsetHeight || 40;
    chooser.style.left = `${Math.max(8, Math.min(W - w - 8, pt.sx + 12))}px`;
    chooser.style.top = `${Math.max(8, Math.min(H - h - 8, pt.sy + 12))}px`;
    toSite.focus({ preventScroll: true });
    map.redraw();
    return true;
  }
  /** Pointer move; true when the map must be redrawn. */
  function hover(pt) {
    if (!picking || chosen >= 0) return false;
    const i = pickAt(pt);
    if (i === hot) return false;
    hot = i;
    return true;
  }

  /** Visible polylines for the print sheet: [{ xy: Mercator [x, y, …], box, closed }]. */
  function sheetPaths() {
    if (!model) return [];
    return model.items.filter((it) => !it.point && !hidden[it.l]).map(({ xy, box, closed }) => ({ xy, box, closed }));
  }

  return {
    draw, snapCorner, snapEdge, click, hover, setPicking, importFile, adopt, sync, discard, exportData, sheetPaths, fitTo,
    get picking() { return picking; },
    get active() { return !!model; },
    refresh() { labels(); renderPanel(); if (picking) status(t('ly.st.ulpick')); },
  };
}

