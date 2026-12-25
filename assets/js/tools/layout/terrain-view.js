import { localFrame } from './geo.js?v=__BUILD__';
import { createTerrain, fetchTerrain, MAX_MOUNT_HEIGHT } from './terrain.js?v=__BUILD__';
import { terrainDesign, terrainScene } from './terrain-scene.js?v=__BUILD__';
import { terrainRenderer } from './terrain-render.js?v=__BUILD__';
import { MAX_PITCH, MIN_PITCH, panned, zoomed } from './terrain-camera.js?v=__BUILD__';
import { createHeights } from './terrain-heights.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

// The opening view looks this way; its zoom then frames the plots.
const initialView = { azimuth: 0.54, pitch: 0.6, zoom: 1.36, target: [0, 0] };
const EASE_MS = 420;

export function createTerrainView(app) {
  const { $, state } = app;
  const dialog = $('#ly-3d-dialog'), canvas = $('#ly-3d-canvas'), input = $('#ly-3d-height');
  const status = $('#ly-3d-status'), flat = $('#ly-3d-flat'), retry = $('#ly-3d-retry');
  const pending = $('#ly-3d-pending');
  const compass = $('#ly-3d-compass');
  const camera = { ...initialView };
  let renderer = null, design = null, terrain = null, request = null, cache = null, paint = 0, glide = 0;
  const pointers = new Map();
  let panning = false, goal = null;
  let opening = true;      // still the opening view: it follows the window and the ground
  let frame = null;
  const draw = () => {
    if (!paint) paint = requestAnimationFrame(() => {
      paint = 0;
      renderer?.draw(camera, state.mountHeight);
      if (heights.isOn()) heights.update(cameraNow());
      const bearing = Math.atan2(Math.sin(camera.azimuth), Math.cos(camera.azimuth) * Math.sin(camera.pitch));
      compass?.style.setProperty('--ly-north', `${bearing}rad`);
    });
  };
  let relief = '';
  const heights = createHeights(app, {
    canvas, button: $('#ly-3d-heights'),
    changed(contours) {
      if (!renderer) return;
      renderer.setContours?.(contours);
      if (relief) status.textContent = contours && renderer.setContours ? `${relief} · ${t('ly.3d.contours', { m: app.F.plain.format(contours.step) })}` : relief;
      draw();
    },
  });
  const settle = () => { cancelAnimationFrame(glide); glide = 0; };
  const show = (view) => { opening = false; settle(); Object.assign(camera, view); draw(); };
  const openingView = () => renderer?.fit(initialView, state.mountHeight) ?? initialView;
  const frameOpening = () => { if (opening && !glide) Object.assign(camera, openingView()); };
  // Buttons ease to their view; a drag or the wheel takes over at once.
  function easeTo(view) {
    settle();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { show(view); return; }
    const from = { ...camera }, start = performance.now();
    const turn = Math.atan2(Math.sin(view.azimuth - from.azimuth), Math.cos(view.azimuth - from.azimuth));
    const step = (now) => {
      const part = Math.max(0, Math.min(1, (now - start) / EASE_MS)), k = 1 - (1 - part) ** 3;
      const mix = (a, b) => a + (b - a) * k;
      Object.assign(camera, {
        azimuth: from.azimuth + turn * k, pitch: mix(from.pitch, view.pitch), zoom: from.zoom * (view.zoom / from.zoom) ** k,
        target: [mix(from.target[0], view.target[0]), mix(from.target[1], view.target[1])],
      });
      draw();
      glide = part < 1 ? requestAnimationFrame(step) : 0;
      if (!glide) goal = null;
    };
    glide = requestAnimationFrame(step);
  }
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    renderer?.resize(width, height);
    frameOpening();
    draw();
  });
  const updateScene = (ground) => {
    const scene = terrainScene(ground, design);
    renderer.setScene(scene);
    frameOpening();
    terrain = ground;
    draw();
    return scene;
  };
  async function loadProjectTerrain(siteFrame, bounds, signal) {
    const key = JSON.stringify([siteFrame.toLonLat(0, 0), bounds]);
    if (cache?.key === key) return cache.terrain;
    const ground = await fetchTerrain(siteFrame, bounds, signal);
    if (!signal.aborted) cache = { key, terrain: ground };
    return ground;
  }
  function showRelief(ground) {
    const scene = updateScene(ground);
    status.textContent = relief = t('ly.3d.relief', { m: app.F.m1.format(scene.relief) });
    heights.setGround(scene, design.sites);
  }
  async function load() {
    request?.abort();
    request = null;
    retry.hidden = flat.hidden = true;
    if (!terrain) updateScene(createTerrain(design.bounds, 1, 1, [0, 0, 0, 0]));
    status.textContent = t('ly.3d.loading');
    flat.hidden = false;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort('timeout'), 12000);
    try {
      const current = await loadProjectTerrain(frame, design.bounds, controller.signal);
      if (request !== controller || !dialog.open) return;
      showRelief(current);
      flat.hidden = true;
    } catch {
      if (request !== controller || !dialog.open) return;
      status.textContent = t('ly.3d.flatFailed');
      retry.hidden = false;
      flat.hidden = true;
    } finally {
      clearTimeout(timeout);
      controller.abort();
      if (request === controller) request = null;
    }
  }
  function cleanup() {
    request?.abort();
    request = null;
    observer.disconnect();
    renderer?.destroy();
    renderer = terrain = design = frame = null;
    relief = '';
    heights.setGround(null);
    pointers.clear();
    settle();
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
  }
  function closeTerrain() {
    if (dialog.open) dialog.close();
    cleanup();
  }
  $('#ly-3d-open').addEventListener('click', () => {
    if (!state.sites.length) { app.toast(t('ly.3d.noSite')); return; }
    cleanup();
    frame = app.layout?.frame || localFrame(...(state.origin || state.sites[0][0]));
    design = terrainDesign(state, app.layout, app.electricalSolution, frame);
    Object.assign(camera, initialView);
    opening = true;
    input.value = state.mountHeight;
    input.max = MAX_MOUNT_HEIGHT;
    input.disabled = retry.hidden = flat.hidden = true;
    pending.hidden = !app.stale || !app.layout;
    dialog.showModal();
    const theme = document.documentElement.dataset.theme;
    const day = theme ? theme === 'light' : !matchMedia('(prefers-color-scheme: dark)').matches;
    canvas.parentElement.classList.toggle('is-day', day);
    try {
      renderer = terrainRenderer(canvas);
      renderer.setTheme(day ? 'light' : 'dark');
    } catch {
      status.textContent = t('ly.3d.no3d');
      return;
    }
    canvas.focus();
    input.disabled = false;
    observer.observe(canvas);
    load();
  });
  $('#ly-3d-close').addEventListener('click', closeTerrain);
  dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    cleanup();
    flat.hidden = retry.hidden = true;
    input.disabled = true;
    status.textContent = t('ly.3d.no3d');
  });
  // Escape first takes the pin away, then closes the dialog.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !dialog.open || !heights.unpin()) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  retry.addEventListener('click', load);
  flat.addEventListener('click', () => {
    const active = request;
    request = null;
    active?.abort();
    flat.hidden = true;
    retry.hidden = false;
    status.textContent = t('ly.3d.flatNotice');
  });
  const validHeight = () => input.validity.valid && Number.isFinite(input.valueAsNumber);
  input.addEventListener('input', () => {
    if (!validHeight()) return;
    state.mountHeight = input.valueAsNumber;
    app.save();
    app.changed();
    draw();
  });
  input.addEventListener('blur', () => { if (!validHeight()) input.value = state.mountHeight; });
  const orbit = (x, y) => show({ azimuth: camera.azimuth + x, pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, camera.pitch + y)) });
  const cameraNow = () => renderer?.frameOf(camera, state.mountHeight);
  const zoom = (by, at) => { const now = cameraNow(); if (now) show(zoomed(camera, now, by, at)); };
  const pan = (dx, dy) => { const now = cameraNow(); if (now) show(panned(camera, now, dx, dy)); };
  const zoomStep = (by) => {
    const now = cameraNow();
    opening = false;
    if (now) easeTo(goal = zoomed(goal && glide ? goal : { ...camera }, now, by));
  };
  $('#ly-3d-plus').addEventListener('click', () => zoomStep(1.5));
  $('#ly-3d-minus').addEventListener('click', () => zoomStep(1 / 1.5));
  $('#ly-3d-reset').addEventListener('click', () => { goal = null; easeTo(openingView()); opening = true; });
  canvas.addEventListener('keydown', (event) => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    const closer = { '+': 1.24, '=': 1.24, '-': 1 / 1.24 }[event.key];
    if ((!direction && !closer) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (closer) zoom(closer);
    else if (event.shiftKey) pan(direction[0] * -60, direction[1] * 60);
    else orbit(direction[0] * 0.12, direction[1] * 0.09);
  });
  // One pointer turns the view (with the right button or Shift it moves it); two fingers move and zoom.
  const onCanvas = ([x, y]) => { const box = canvas.getBoundingClientRect(); return [x - box.left, y - box.top]; };
  const grip = () => {
    const [a, b = a] = pointers.values();
    return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], reach: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button > 2 || pointers.size > 1) return;
    if (event.button === 1) event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    panning = event.button > 0 || event.shiftKey;
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const before = grip();
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    const now = grip(), dx = now.at[0] - before.at[0], dy = now.at[1] - before.at[1];
    if (pointers.size > 1) {
      pan(dx, dy);
      if (before.reach > 10 && now.reach > 10) zoom(now.reach / before.reach, onCanvas(now.at));
    } else if (panning) pan(dx, dy);
    else orbit(dx * -0.009, dy * 0.009);
  });
  for (const type of ['lostpointercapture', 'pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => { pointers.delete(event.pointerId); });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom(Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.0025), onCanvas([event.clientX, event.clientY]));
  }, { passive: false });
  return { closeTerrain, loadProjectTerrain };
}
