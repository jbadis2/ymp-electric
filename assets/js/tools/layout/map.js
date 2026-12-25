/**
 * PV Layout — a small slippy map: satellite tiles underneath, one canvas on top.
 *
 * View = centre in Web Mercator metres + fractional zoom. Tiles are <img>
 * elements placed with CSS transforms (allowed by the page CSP); tiles of the
 * previous zoom stay underneath until the new ones have loaded, so zooming
 * never shows blank gaps. Beyond a layer's native zoom the last level is
 * enlarged.
 *
 * Pointer input goes first to `handler` (the tool decides: draw, drag a
 * vertex …); what it does not take pans and zooms the map.
 */
import { lonLatToMerc, mercToLonLat, planFrame, MERC_MAX } from './geo.js?v=__BUILD__';

const WORLD = 2 * MERC_MAX;
const Z_MIN = 3, Z_MAX = 22;

export const BASEMAPS = {
  esri: {
    maxNative: 19,
    cors: true,
    attribution: 'Esri, Maxar, Earthstar Geographics',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
  ktimatologio: {
    maxNative: 19,
    tileSize: 1024,      // one image per 4 × 4 tiles: the service stamps its logo once per image
    cors: false,
    attribution: '© Ελληνικό Κτηματολόγιο',
    // The open WMS answers in EPSG:4326 / 2100 only (its EPSG:900913 output is blank).
    // Over one tile the difference between a lat/lon and a Mercator image is far below a pixel.
    url: (z, x, y, px) => {
      const n = 2 ** z, ts = WORLD / n;
      const [w, s] = mercToLonLat(-MERC_MAX + x * ts, MERC_MAX - (y + 1) * ts);
      const [e, nn] = mercToLonLat(-MERC_MAX + (x + 1) * ts, MERC_MAX - y * ts);
      return 'https://gis.ktimanet.gr/wms/wmsopen/wmsserver.aspx?SERVICE=WMS&VERSION=1.1.0&REQUEST=GetMap'
        + `&LAYERS=BASEMAP&STYLES=&SRS=EPSG:4326&FORMAT=image/jpeg&WIDTH=${px}&HEIGHT=${px}`
        + `&BBOX=${w.toFixed(8)},${s.toFixed(8)},${e.toFixed(8)},${nn.toFixed(8)}`;
    },
  },
};

/*
 * Esri answers past its imagery with a grey "Map data not yet available"
 * tile. Such a tile is recognised by its pixels, and the deepest zoom with
 * imagery is then remembered per zoom-12 cell, so the map (and the printed
 * sheet) shows the last real imagery enlarged instead.
 */
const CAP_Z = 12;
const caps = new Map();                       // `${basemap}/${x12}/${y12}` → highest zoom with imagery
const capKey = (bm, mx, my) => {
  const ts = WORLD / 2 ** CAP_Z;
  return `${bm}/${Math.floor((mx + MERC_MAX) / ts)}/${Math.floor((MERC_MAX - my) / ts)}`;
};
/** Highest tile zoom worth asking for at Mercator (mx, my). */
export function nativeMax(basemap, mx, my) {
  const bm = BASEMAPS[basemap] || BASEMAPS.esri;
  return Math.min(bm.maxNative, caps.get(capKey(basemap, mx, my)) ?? Infinity);
}
let probe;
function isPlaceholder(img) {
  try {
    probe = probe || Object.assign(document.createElement('canvas'), { width: 16, height: 16 });
    const c = probe.getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0, 16, 16);
    const d = c.getImageData(0, 0, 16, 16).data;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (Math.abs(r - g) < 5 && Math.abs(g - b) < 5 && r > 180 && r < 225) grey++;
    }
    return grey > 0.8 * 256;
  } catch { return false; }
}

/** Metres of the plane of the layout per Mercator metre at (mx, my), west to east and south to north: they differ by 0.4%. */
export function groundScale(mx, my) {
  const frame = planFrame(...mercToLonLat(mx, my)), at = (dx, dy) => frame.toLocal(...mercToLonLat(mx + dx, my + dy));
  const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) / 200;
  return { x: length(at(-100, 0), at(100, 0)), y: length(at(0, -100), at(0, 100)) };
}

export function createMap(container, { handler = {}, onRender = () => {}, onView = () => {}, showTiles = true } = {}) {
  const tilesEl = document.createElement('div');
  tilesEl.className = 'ly-tiles';
  tilesEl.hidden = !showTiles;
  const canvas = document.createElement('canvas');
  canvas.className = 'ly-canvas';
  container.prepend(tilesEl, canvas);
  const ctx = canvas.getContext('2d');

  const view = { cx: 0, cy: 0, z: 6 };
  let W = 0, H = 0, dpr = 1;
  let basemap = 'esri';
  const tiles = new Map();          // key → { img, z, x, y, loaded, layer }
  let raf = 0;

  const res = (z = view.z) => WORLD / 256 / 2 ** z;   // Mercator metres per CSS pixel

  /* ── coordinates ───────────────────────────────────────────────────── */
  const mercToScreen = (mx, my) => [(mx - view.cx) / res() + W / 2, (view.cy - my) / res() + H / 2];
  const screenToMerc = (sx, sy) => [view.cx + (sx - W / 2) * res(), view.cy - (sy - H / 2) * res()];
  const lonLatToScreen = (lon, lat) => { const [x, y] = lonLatToMerc(lon, lat); return mercToScreen(x, y); };
  const screenToLonLat = (sx, sy) => { const [x, y] = screenToMerc(sx, sy); return mercToLonLat(x, y); };
  let scale = null;                 // of the ground at the centre of the view
  const scaleHere = () => {
    if (scale?.cx !== view.cx || scale.cy !== view.cy) scale = { cx: view.cx, cy: view.cy, ...groundScale(view.cx, view.cy) };
    return scale;
  };
  /** Ground metres per screen pixel at the centre of the view, the mean of the two directions. */
  const metresPerPixel = () => res() * Math.sqrt(scaleHere().x * scaleHere().y);
  /** The same across the screen: for a scale bar. */
  const metresPerPixelAcross = () => res() * scaleHere().x;

  /* ── tiles ─────────────────────────────────────────────────────────── */
  function renderTiles() {
    const bm = BASEMAPS[basemap];
    const px = bm.tileSize || 256, lz = Math.log2(px / 256);
    const tz = Math.max(lz, Math.min(nativeMax(basemap, view.cx, view.cy), Math.round(view.z))) - lz;   // zoom of the tile grid
    const n = 2 ** tz, ts = WORLD / n;
    const r = res();
    let [x0m, y1m] = screenToMerc(0, 0);
    let [x1m, y0m] = screenToMerc(W, H);
    if (clip) {
      const [left, top] = mercToScreen(clip[0], clip[3]), [right, bottom] = mercToScreen(clip[2], clip[1]);
      const insets = [top, W - right, H - bottom, left].map((v) => Math.max(0, v) + 'px');
      tilesEl.style.clipPath = 'inset(' + insets.join(' ') + ')';
      x0m = Math.max(x0m, clip[0]); y0m = Math.max(y0m, clip[1]);
      x1m = Math.min(x1m, clip[2]); y1m = Math.min(y1m, clip[3]);
    } else tilesEl.style.clipPath = '';
    const tx0 = Math.max(0, Math.floor((x0m + MERC_MAX) / ts)), tx1 = Math.min(n - 1, Math.ceil((x1m + MERC_MAX) / ts) - 1);
    const ty0 = Math.max(0, Math.floor((MERC_MAX - y1m) / ts)), ty1 = Math.min(n - 1, Math.ceil((MERC_MAX - y0m) / ts) - 1);
    const need = new Set();
    let allLoaded = true;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${basemap}/${tz}/${tx}/${ty}`;
        need.add(key);
        let t = tiles.get(key);
        if (!t) {
          const img = new Image();
          img.alt = '';
          img.decoding = 'async';
          img.draggable = false;
          if (bm.cors) img.crossOrigin = 'anonymous';
          t = { img, z: tz, x: tx, y: ty, loaded: false, layer: basemap };
          img.addEventListener('load', () => {
            t.loaded = true;
            if (bm.cors && tz >= 16 && isPlaceholder(img)) {
              const tsz = WORLD / 2 ** tz;
              const k = capKey(t.layer, -MERC_MAX + (tx + 0.5) * tsz, MERC_MAX - (ty + 0.5) * tsz);
              caps.set(k, Math.min(caps.get(k) ?? Infinity, tz - 1));
              t.failed = true;
              schedule();
              return;
            }
            img.classList.add('in'); schedule();
          });
          img.addEventListener('error', () => { t.loaded = true; t.failed = true; schedule(); });
          img.src = bm.url(tz, tx, ty, px);
          tilesEl.append(img);
          tiles.set(key, t);
        }
        if (!t.loaded) allLoaded = false;
      }
    }
    for (const [key, t] of tiles) {
      const current = need.has(key);
      // Old tiles stay under the new ones until those have loaded, then go.
      if (!current && (allLoaded || t.layer !== basemap || !t.loaded || Math.abs(t.z - tz) > 3)) {
        t.img.remove(); tiles.delete(key); continue;
      }
      const tsz = WORLD / 2 ** t.z;
      const left = (-MERC_MAX + t.x * tsz - view.cx) / r + W / 2;
      const top = (view.cy - (MERC_MAX - t.y * tsz)) / r + H / 2;
      const size = tsz / r;
      t.img.style.transform = `translate(${left.toFixed(2)}px, ${top.toFixed(2)}px)`;
      t.img.style.width = t.img.style.height = `${(size + 0.6).toFixed(2)}px`;
      t.img.style.zIndex = current ? 2 : 1;
    }
  }

  /* ── drawing loop ──────────────────────────────────────────────────── */
  function resize() {
    const r = container.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    if (clip && W > 1 && H > 1) setCenterZoom(view.cx, view.cy, view.z);
  }
  function frame() {
    raf = 0;
    if (!container.isConnected || container.offsetParent === null) return;
    const r = container.getBoundingClientRect();
    if (Math.round(r.width) !== W || Math.round(r.height) !== H) resize();
    if (!tilesEl.hidden) renderTiles();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    onRender(ctx, api);
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function viewChanged() { schedule(); onView(api); }

  /* ── view control ──────────────────────────────────────────────────── */
  let clip = null;                               // [x0, y0, x1, y1] Mercator, or null
  function fitZoom(x0, y0, x1, y1, pad) {
    const w = Math.max(1, W - 2 * pad), h = Math.max(1, H - 2 * pad);
    const span = Math.max((x1 - x0) / w, (y1 - y0) / h, 1e-9);
    return Math.log2(WORLD / 256 / span);
  }
  const clipZoom = () => fitZoom(...clip, 20);
  const clampZ = (z) => Math.min(Z_MAX, Math.max(Z_MIN, clip && W > 1 && H > 1 ? clipZoom() : Z_MIN, z));
  const constrainAxis = (c, a, b, half) => 2 * half >= b - a ? (a + b) / 2 : Math.max(a + half, Math.min(b - half, c));
  function setCenterZoom(cx, cy, z) {
    view.z = clampZ(z);
    const [x0, y0, x1, y1] = clip || [-MERC_MAX, -MERC_MAX, MERC_MAX, MERC_MAX];
    view.cx = constrainAxis(cx, x0, x1, clip ? W * res() / 2 : 0);
    view.cy = constrainAxis(cy, y0, y1, clip ? H * res() / 2 : 0);
    viewChanged();
  }
  let anim = 0, targetView = null;
  function stopAnimation() {
    cancelAnimationFrame(anim);
    targetView = null;
  }
  function animateTo(cx, cy, z, ms = 280) {
    stopAnimation();
    z = clampZ(z);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setCenterZoom(cx, cy, z); return; }
    targetView = [cx, cy, z];
    const s = { cx: view.cx, cy: view.cy, z: view.z }, t0 = performance.now();
    // Interpolate in screen space so the motion looks even at every zoom.
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
      const zz = s.z + (z - s.z) * e;
      setCenterZoom(s.cx + (cx - s.cx) * e, s.cy + (cy - s.cy) * e, zz);
      if (k < 1) anim = requestAnimationFrame(step);
      else targetView = null;
    };
    anim = requestAnimationFrame(step);
  }
  function zoomAround(sx, sy, dz, animated = false) {
    const [mx, my] = screenToMerc(sx, sy);
    const z = clampZ(view.z + dz);
    const k = 2 ** (view.z - z);
    const cx = mx - (mx - view.cx) * k, cy = my - (my - view.cy) * k;
    if (animated) animateTo(cx, cy, z, 220);
    else { stopAnimation(); setCenterZoom(cx, cy, z); }
  }
  function fitLonLat(points, pad = 60, maxZ = 19) {
    if (!points.length) return;
    const ms = points.map(([lon, lat]) => lonLatToMerc(lon, lat));
    const xs = ms.map((p) => p[0]), ys = ms.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const z = Math.min(maxZ, fitZoom(x0, y0, x1, y1, pad));
    animateTo((x0 + x1) / 2, (y0 + y1) / 2, z, 420);
  }

  /* ── pointer input ─────────────────────────────────────────────────── */
  const pointers = new Map();
  let drag = null;          // { kind: 'pan' | 'handler' | 'pinch', … }
  let lastClick = { t: 0, x: 0, y: 0 };
  let rightDrag = false;    // the menu event that follows a right drag is not a right click
  const evPoint = (e) => {
    const r = container.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [lon, lat] = screenToLonLat(sx, sy);
    return { sx, sy, lon, lat, e };
  };

  canvas.addEventListener('pointerdown', (e) => {
    const middle = (e.button === 1 || e.button === 2) && e.pointerType === 'mouse';   // middle or right drag always pans
    rightDrag = false;
    if (e.button !== 0 && e.pointerType === 'mouse' && !middle) return;
    if (middle) e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopAnimation();
    if (pointers.size === 2) {
      if (drag?.kind === 'handler') handler.cancel?.();
      container.classList.remove('panning');
      const [a, b] = [...pointers.values()];
      drag = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
      return;
    }
    const pt = evPoint(e);
    const taken = !middle && handler.down?.(pt) === true;
    drag = { kind: taken ? 'handler' : 'pan', x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, pt, middle };
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (drag?.kind === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = container.getBoundingClientRect();
      zoomAround((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, Math.log2(d / drag.d) - (view.z - drag.z));
      return;
    }
    const pt = evPoint(e);
    if (!drag) { handler.hover?.(pt); return; }
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) drag.moved = true;
    if (drag.kind === 'handler') { if (drag.moved) handler.drag?.(pt); return; }
    if (drag.moved) {
      container.classList.add('panning');
      const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
      drag.lx = e.clientX; drag.ly = e.clientY;
      setCenterZoom(view.cx - dx * res(), view.cy + dy * res(), view.z);
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    const d = drag;
    rightDrag = e.button === 2 && d.moved;
    if (d.kind === 'pinch') { if (!pointers.size) drag = null; return; }
    drag = null;
    container.classList.remove('panning');
    if (e.type === 'pointercancel') { if (d.kind === 'handler') handler.cancel?.(); return; }
    const pt = evPoint(e);
    if (d.kind === 'handler') handler.up?.(pt, d.moved);
    if (!d.moved && !d.middle && e.type === 'pointerup') {
      const now = performance.now();
      const dbl = now - lastClick.t < 350 && Math.hypot(pt.sx - lastClick.x, pt.sy - lastClick.y) < 8;
      lastClick = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: pt.sx, y: pt.sy };
      if (dbl) { if (handler.dblclick?.(pt) !== true) zoomAround(pt.sx, pt.sy, 1, true); }
      else handler.click?.(pt);
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!drag) handler.leave?.(); });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!rightDrag) handler.context?.(evPoint(e)); rightDrag = false; });
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });   // no autoscroll
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = container.getBoundingClientRect();
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
    zoomAround(e.clientX - r.left, e.clientY - r.top, Math.max(-1, Math.min(1, -px / 300)));
  }, { passive: false });

  new ResizeObserver(() => { resize(); schedule(); }).observe(container);
  resize();

  const api = {
    canvas, ctx,
    get width() { return W; },
    get height() { return H; },
    get zoom() { return view.z; },
    get basemap() { return basemap; },
    center: () => mercToLonLat(view.cx, view.cy),
    mercToScreen, screenToMerc, lonLatToScreen, screenToLonLat, metresPerPixel, metresPerPixelAcross,
    setView(lon, lat, z = view.z, animated = false) {
      const [x, y] = lonLatToMerc(lon, lat);
      if (animated) animateTo(x, y, z, 520);
      else { stopAnimation(); setCenterZoom(x, y, z); }
    },
    finishView() {
      if (!targetView) return;
      const finalView = targetView;
      stopAnimation();
      setCenterZoom(...finalView);
    },
    zoomBy(dz) { zoomAround(W / 2, H / 2, dz, true); },
    panBy(dx, dy) { setCenterZoom(view.cx + dx * res(), view.cy - dy * res(), view.z); },
    fitLonLat,
    setBasemap(id) {
      if (!BASEMAPS[id] || id === basemap) return;
      basemap = id;
      schedule();
    },
    setTilesVisible(visible) {
      tilesEl.hidden = !visible;
      schedule();
    },
    redraw: schedule,
    /** Limit the map to a work area (Mercator box) or lift the limit (null). */
    setClip(box, { fit = false } = {}) {
      stopAnimation();
      clip = box;
      if (box && fit) setCenterZoom((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, clipZoom());
      else if (box) setCenterZoom(view.cx, view.cy, view.z);
      else schedule();
    },
    /** Loaded tiles of the current layer (for the PNG export). */
    visibleTiles() {
      const out = [];
      const r = res();
      for (const t of tiles.values()) {
        if (t.layer !== basemap || !t.loaded || t.failed) continue;
        const tsz = WORLD / 2 ** t.z;
        out.push({ img: t.img, z: t.z, x: (-MERC_MAX + t.x * tsz - view.cx) / r + W / 2, y: (view.cy - (MERC_MAX - t.y * tsz)) / r + H / 2, size: tsz / r });
      }
      return out.sort((a, b) => a.z - b.z);
    },
  };
  return api;
}
