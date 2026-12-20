import { localFrame } from './geo.js?v=__BUILD__';
import { createTerrain, fetchTerrain, MAX_MOUNT_HEIGHT } from './terrain.js?v=__BUILD__';
import { terrainDesign, terrainScene } from './terrain-scene.js?v=__BUILD__';
import { terrainRenderer } from './terrain-render.js?v=__BUILD__';
import { fetchImagery } from './terrain-imagery.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

const initialView = { azimuth: 0.54, pitch: 0.72, zoom: 1.39 };

export function createTerrainView(app) {
  const { $, state } = app;
  const dialog = $('#ly-3d-dialog'), canvas = $('#ly-3d-canvas'), input = $('#ly-3d-height');
  const status = $('#ly-3d-status'), flat = $('#ly-3d-flat'), retry = $('#ly-3d-retry');
  const pending = $('#ly-3d-pending');
  const compass = $('#ly-3d-compass'), imageryCredit = $('#ly-3d-imagery');
  const camera = { ...initialView };
  let renderer = null, design = null, terrain = null, request = null, cache = null, pointer = null, paint = 0;
  let frame = null, imageryRequest = null, imageryCache = null;
  const draw = () => {
    if (!paint) paint = requestAnimationFrame(() => {
      paint = 0;
      renderer?.draw(camera, state.mountHeight);
      const bearing = Math.atan2(Math.sin(camera.azimuth), Math.cos(camera.azimuth) * Math.sin(camera.pitch));
      compass?.style.setProperty('--ly-north', `${bearing}rad`);
    });
  };
  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    renderer?.resize(width, height);
    draw();
  });
  const updateScene = (ground) => {
    const scene = terrainScene(ground, design);
    renderer.setScene(scene);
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
  async function loadImagery() {
    const controller = new AbortController();
    imageryRequest = controller;
    const key = JSON.stringify([frame.toLonLat(0, 0), design.bounds]);
    try {
      const image = imageryCache?.key === key ? imageryCache.image : await fetchImagery(frame, design.bounds, controller.signal);
      imageryCache = { key, image };
      if (imageryRequest !== controller || !renderer) return;
      if (renderer.setImagery(image, design.bounds)) {
        imageryCredit.hidden = false;
        draw();
      }
    } catch {
      // Without imagery the ground keeps its natural grass tint.
    } finally {
      if (imageryRequest === controller) imageryRequest = null;
    }
  }
  function showRelief(ground) {
    const scene = updateScene(ground);
    status.textContent = t('ly.3d.relief', { m: app.F.m1.format(scene.relief) });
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
    imageryRequest?.abort();
    request = imageryRequest = null;
    observer.disconnect();
    renderer?.destroy();
    renderer = terrain = design = frame = pointer = null;
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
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
    input.disabled = retry.hidden = flat.hidden = imageryCredit.hidden = true;
    pending.hidden = !app.stale || !app.layout;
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
    loadImagery();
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
  return { closeTerrain, loadProjectTerrain };
}
