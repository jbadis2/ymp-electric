import { egsaToWgs, isGreeceLonLat, lonLatToMerc, mercToLonLat, planFrame, wgsToEgsa, MERC_MAX } from './geo.js?v=__BUILD__';

const WORLD = 2 * MERC_MAX;
const Z_MIN = 3, Z_MAX = 22;

export const BASEMAP = {
  maxNative: 19,
  tileSize: 1024,
  attribution: '© Ελληνικό Κτηματολόγιο',
  url: (srs, box, px) => 'https://gis.ktimanet.gr/wms/wmsopen/wmsserver.aspx?SERVICE=WMS&VERSION=1.1.0&REQUEST=GetMap'
    + `&LAYERS=BASEMAP&STYLES=&SRS=${srs}&FORMAT=image/jpeg&WIDTH=${px}&HEIGHT=${px}&BBOX=${box.join(',')}`,
};

const GRID_FROM = 11;
const gridSide = (z) => 250 * 2 ** (17 - z);

function worldTile(z, x, y) {
  const ts = WORLD / 2 ** z, left = -MERC_MAX + x * ts, top = MERC_MAX - y * ts;
  const box = [...mercToLonLat(left, top - ts), ...mercToLonLat(left + ts, top)].map((v) => v.toFixed(8));
  return { key: `${z}/${x}/${y}`, z, srs: 'EPSG:4326', box, at: [left, top], u: [ts, 0], v: [0, -ts] };
}

function gridTile(z, i, j) {
  const side = gridSide(z), E = i * side, N = j * side;
  const corner = (e, n) => lonLatToMerc(...egsaToWgs(e, n));
  const a = corner(E, N + side), b = corner(E + side, N + side), c = corner(E, N), d = corner(E + side, N);
  const u = [0, 1].map((k) => (b[k] - a[k] + d[k] - c[k]) / 2), v = [0, 1].map((k) => (c[k] - a[k] + d[k] - b[k]) / 2);
  const at = [0, 1].map((k) => (a[k] + b[k] + c[k] + d[k]) / 4 - (u[k] + v[k]) / 2);
  return { key: `g${z}/${i}/${j}`, z, srs: 'EPSG:2100', box: [E, N, E + side, N + side], at, u, v };
}

export function tilesFor(z, [x0, y0, x1, y1]) {
  const out = [];
  if (!(x1 > x0 && y1 > y0)) return out;
  if (z >= GRID_FROM && isGreeceLonLat(...mercToLonLat((x0 + x1) / 2, (y0 + y1) / 2))) {
    const side = gridSide(z), rim = [];
    for (let k = 0; k <= 4; k++) {
      const x = x0 + ((x1 - x0) * k) / 4, y = y0 + ((y1 - y0) * k) / 4;
      for (const p of [[x, y0], [x, y1], [x0, y], [x1, y]]) rim.push(wgsToEgsa(...mercToLonLat(...p)));
    }
    const range = (k) => { const v = rim.map((p) => p[k]); return [Math.floor(Math.min(...v) / side), Math.floor(Math.max(...v) / side)]; };
    const [i0, i1] = range(0), [j0, j1] = range(1);
    for (let j = j1; j >= j0; j--) {
      for (let i = i0; i <= i1; i++) {
        const t = gridTile(z, i, j), [ax, ay] = t.at, xs = [ax, ax + t.u[0], ax + t.v[0], ax + t.u[0] + t.v[0]], ys = [ay, ay + t.u[1], ay + t.v[1], ay + t.u[1] + t.v[1]];
        if (Math.max(...xs) > x0 && Math.min(...xs) < x1 && Math.max(...ys) > y0 && Math.min(...ys) < y1) out.push(t);
      }
    }
    return out;
  }
  const n = 2 ** z, ts = WORLD / n;
  const tx0 = Math.max(0, Math.floor((x0 + MERC_MAX) / ts)), tx1 = Math.min(n - 1, Math.ceil((x1 + MERC_MAX) / ts) - 1);
  const ty0 = Math.max(0, Math.floor((MERC_MAX - y1) / ts)), ty1 = Math.min(n - 1, Math.ceil((MERC_MAX - y0) / ts) - 1);
  for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) out.push(worldTile(z, x, y));
  return out;
}

export function groundScale(mx, my) {
  const frame = planFrame(...mercToLonLat(mx, my)), at = (dx, dy) => frame.toLocal(...mercToLonLat(mx + dx, my + dy));
  const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) / 200;
  return { x: length(at(-100, 0), at(100, 0)), y: length(at(0, -100), at(0, 100)) };
}

const RETRY = 3000, MAX_RETRIES = 4;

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
  const tiles = new Map(), misses = new Map();
  let raf = 0;

  const res = (z = view.z) => WORLD / 256 / 2 ** z;

  const mercToScreen = (mx, my) => [(mx - view.cx) / res() + W / 2, (view.cy - my) / res() + H / 2];
  const screenToMerc = (sx, sy) => [view.cx + (sx - W / 2) * res(), view.cy - (sy - H / 2) * res()];
  const lonLatToScreen = (lon, lat) => { const [x, y] = lonLatToMerc(lon, lat); return mercToScreen(x, y); };
  const screenToLonLat = (sx, sy) => { const [x, y] = screenToMerc(sx, sy); return mercToLonLat(x, y); };
  let scale = null;
  const scaleHere = () => {
    if (scale?.cx !== view.cx || scale.cy !== view.cy) scale = { cx: view.cx, cy: view.cy, ...groundScale(view.cx, view.cy) };
    return scale;
  };
  const metresPerPixel = () => res() * Math.sqrt(scaleHere().x * scaleHere().y);
  const metresPerPixelAcross = () => res() * scaleHere().x;

  function renderTiles() {
    const px = BASEMAP.tileSize, lz = Math.log2(px / 256);
    const tz = Math.max(lz, Math.min(BASEMAP.maxNative, Math.round(view.z))) - lz;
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
    const need = new Set();
    let allLoaded = true;
    for (const tile of tilesFor(tz, [x0m, y0m, x1m, y1m])) {
      need.add(tile.key);
      let t = tiles.get(tile.key);
      if (t?.failed && performance.now() >= t.again) { t.img.remove(); tiles.delete(tile.key); t = null; }
      if (!t) {
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.draggable = false;
        t = { ...tile, img, loaded: false };
        img.addEventListener('load', () => {
          t.loaded = true;
          misses.delete(tile.key);
          img.classList.add('in'); schedule();
        });
        img.addEventListener('error', () => {
          const n = (misses.get(tile.key) || 0) + 1, wait = RETRY * 2 ** (n - 1);
          misses.set(tile.key, n);
          t.loaded = t.failed = true;
          t.again = n > MAX_RETRIES ? Infinity : performance.now() + wait;
          if (n <= MAX_RETRIES) setTimeout(schedule, wait + 50);
          schedule();
        });
        img.src = BASEMAP.url(tile.srs, tile.box, px);
        tilesEl.append(img);
        tiles.set(tile.key, t);
      }
      if (!t.loaded) allLoaded = false;
    }
    for (const [key, t] of tiles) {
      const current = need.has(key);
      if (!current && (allLoaded || !t.loaded || Math.abs(t.z - tz) > 3)) {
        t.img.remove(); tiles.delete(key); continue;
      }
      const [left, top] = mercToScreen(...t.at), across = Math.hypot(...t.u), down = Math.hypot(...t.v);
      const turn = [t.u[0] / across, -t.u[1] / across, t.v[0] / down, -t.v[1] / down].map((v) => v.toFixed(8));
      t.img.style.transform = `matrix(${turn.join(',')},${left.toFixed(2)},${top.toFixed(2)})`;
      t.img.style.width = `${(across / r + 0.6).toFixed(2)}px`;
      t.img.style.height = `${(down / r + 0.6).toFixed(2)}px`;
      t.img.style.zIndex = current ? 2 : 1;
    }
  }

  globalThis.window?.addEventListener?.('online', () => {
    misses.clear();
    for (const t of tiles.values()) if (t.failed) t.again = 0;
    schedule();
  });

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

  let clip = null;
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

  const pointers = new Map();
  let drag = null;
  let lastClick = { t: 0, x: 0, y: 0 };
  let rightDrag = false;
  const evPoint = (e) => {
    const r = container.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [lon, lat] = screenToLonLat(sx, sy);
    return { sx, sy, lon, lat, e };
  };

  canvas.addEventListener('pointerdown', (e) => {
    const middle = (e.button === 1 || e.button === 2) && e.pointerType === 'mouse';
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
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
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
    setTilesVisible(visible) {
      tilesEl.hidden = !visible;
      schedule();
    },
    redraw: schedule,
    setClip(box, { fit = false } = {}) {
      stopAnimation();
      clip = box;
      if (box && fit) setCenterZoom((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, clipZoom());
      else if (box) setCenterZoom(view.cx, view.cy, view.z);
      else schedule();
    },
  };
  return api;
}
