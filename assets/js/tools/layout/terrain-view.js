import { localFrame } from './geo.js?v=__BUILD__';
import { createTerrain, fetchTerrain, MAX_MOUNT_HEIGHT } from './terrain.js?v=__BUILD__';
import { terrainDesign, terrainScene } from './terrain-scene.js?v=__BUILD__';
import { terrainRenderer } from './terrain-render.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

const initialView = { azimuth: 0.53, pitch: 0.65, zoom: 1.28 };

export function createTerrainView(app) {
  const { $, state } = app;
  const dialog = $('#ly-3d-dialog'), canvas = $('#ly-3d-canvas'), input = $('#ly-3d-height');
  const status = $('#ly-3d-status'), flat = $('#ly-3d-flat'), retry = $('#ly-3d-retry');
  const pending = $('#ly-3d-pending');
  const camera = { ...initialView };
  let renderer = null, design = null, terrain = null, request = null, cache = null, pointer = null, paint = 0;
  let frame = null, flatMode = false, heightRender = 0;
  const draw = () => {
    if (!paint) paint = requestAnimationFrame(() => { paint = 0; renderer?.draw(camera); });
  };
  const observer = new ResizeObserver(draw);
  const updateScene = () => {
    if (!renderer || !terrain) return;
    const scene = terrainScene(terrain, design, state.mountHeight);
    renderer.setScene(scene);
    status.textContent = flatMode ? t('ly.3d.flatNotice') : t('ly.3d.relief', { m: app.F.m1.format(scene.relief) });
    draw();
  };
  async function load() {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    retry.hidden = flat.hidden = true;
    status.textContent = t('ly.3d.loading');
    const key = JSON.stringify([frame.toLonLat(0, 0), design.bounds]);
    const timeout = setTimeout(() => controller.abort('timeout'), 12000);
    try {
      const current = cache?.key === key ? cache.terrain : await fetchTerrain(frame, design.bounds, controller.signal);
      if (request !== controller || !dialog.open) return;
      terrain = current;
      flatMode = false;
      cache = { key, terrain };
      updateScene();
    } catch {
      if (request !== controller || !dialog.open) return;
      status.textContent = t(terrain ? 'ly.3d.flatFailed' : 'ly.3d.failed');
      flatMode = Boolean(terrain);
      retry.hidden = false;
      flat.hidden = Boolean(terrain);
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
    renderer = terrain = design = frame = pointer = null;
    if (paint) cancelAnimationFrame(paint);
    if (heightRender) cancelAnimationFrame(heightRender);
    paint = heightRender = 0;
  }
  function closeTerrain() {
    if (dialog.open) dialog.close();
    cleanup();
  }
  $('#ly-3d-open').addEventListener('click', () => {
    if (!app.betaOpen()) return;
    if (!state.sites.length) { app.toast(t('ly.3d.noSite')); return; }
    cleanup();
    frame = app.layout?.frame || localFrame(...(state.origin || state.sites[0][0]));
    design = terrainDesign(state, app.layout, app.electricalSolution, frame);
    Object.assign(camera, initialView);
    input.value = state.mountHeight;
    input.max = MAX_MOUNT_HEIGHT;
    input.disabled = retry.hidden = flat.hidden = true;
    pending.hidden = !app.stale || !app.layout;
    flatMode = false;
    dialog.showModal();
    try {
      renderer = terrainRenderer(canvas);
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
  retry.addEventListener('click', load);
  flat.addEventListener('click', () => {
    flatMode = true;
    flat.hidden = true;
    terrain = createTerrain(design.bounds, 1, 1, [0, 0, 0, 0]);
    updateScene();
  });
  const validHeight = () => input.validity.valid && Number.isFinite(input.valueAsNumber);
  input.addEventListener('input', () => {
    if (!validHeight()) return;
    state.mountHeight = input.valueAsNumber;
    app.save();
    app.changed();
    if (!heightRender) heightRender = requestAnimationFrame(() => { heightRender = 0; updateScene(); });
  });
  input.addEventListener('blur', () => { if (!validHeight()) input.value = state.mountHeight; });
  const orbit = (x, y) => {
    camera.azimuth += x;
    camera.pitch = Math.max(0.08, Math.min(1.52, camera.pitch + y));
    draw();
  };
  const zoom = (by) => { camera.zoom = Math.max(0.55, Math.min(18, camera.zoom * by)); draw(); };
  $('#ly-3d-plus').addEventListener('click', () => zoom(1.24));
  $('#ly-3d-minus').addEventListener('click', () => zoom(1 / 1.24));
  $('#ly-3d-reset').addEventListener('click', () => { Object.assign(camera, initialView); draw(); });
  canvas.addEventListener('keydown', (event) => {
    const direction = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.09], ArrowDown: [0, -0.09] }[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    orbit(...direction);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = [event.clientX, event.clientY];
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointer || !event.isPrimary) return;
    orbit((event.clientX - pointer[0]) * -0.009, (event.clientY - pointer[1]) * 0.009);
    pointer = [event.clientX, event.clientY];
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = null; });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom(Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.0025));
  }, { passive: false });
  return { closeTerrain };
}
