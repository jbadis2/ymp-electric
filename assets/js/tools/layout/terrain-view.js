import { localFrame } from './geo.js?v=__BUILD__';
import { createTerrain, fetchTerrain, MAX_MOUNT_HEIGHT } from './terrain.js?v=__BUILD__';
import { terrainDesign, terrainScene } from './terrain-scene.js?v=__BUILD__';
import { terrainRenderer } from './terrain-render.js?v=__BUILD__';
import { approached, dragged, gripped, landed, overHill, settled, shifted, turned, walked } from './terrain-moves.js?v=__BUILD__';
import { createHeights } from './terrain-heights.js?v=__BUILD__';
import { parseNum, t } from '../../i18n.js?v=__BUILD__';

// The opening view looks this way; its zoom then frames the plots.
const initialView = { azimuth: 0.54, pitch: 0.5, zoom: 1.36, target: [0, 0] };
const EASE_MS = 420, REST_MS = 120;   // REST_MS: a view this long still is made finer
const TURN = 0.0065, LOOK = 0.0032;   // radians per pixel: around a point, and from where the camera stands

export function createTerrainView(app) {
  const { $, state } = app;
  const dialog = $('#ly-3d-dialog'), canvas = $('#ly-3d-canvas'), input = $('#ly-3d-height');
  const status = $('#ly-3d-status'), flat = $('#ly-3d-flat'), retry = $('#ly-3d-retry');
  const pending = $('#ly-3d-pending');
  const compass = $('#ly-3d-compass'), colors = $('#ly-3d-colors');
  const camera = { ...initialView };
  let renderer = null, design = null, terrain = null, world = null, request = null, cache = null, paint = 0, glide = 0;
  const pointers = new Map();
  let hold = null, goal = null, wheel = null;     // hold: what the hand has taken; wheel: the way it still has to go
  let opening = true;      // still the opening view: it follows the window and the ground
  let frame = null;
  let drawnAt = 0, finer = 0, rest = 0;
  const calm = () => { clearTimeout(rest); cancelAnimationFrame(finer); rest = finer = 0; };
  const refine = () => { finer = renderer?.refine() ? requestAnimationFrame(refine) : 0; };
  const draw = () => {
    if (!paint) paint = requestAnimationFrame((now) => {
      paint = 0;
      calm();
      if (now - drawnAt < REST_MS) renderer?.pace(now - drawnAt);
      drawnAt = now;
      renderer?.draw(camera, state.mountHeight);
      rest = setTimeout(refine, REST_MS);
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
  const settle = () => { cancelAnimationFrame(glide); glide = 0; goal = wheel = null; };
  const show = (view) => { opening = false; settle(); Object.assign(camera, view); draw(); };
  const openingView = () => renderer?.fit(initialView, state.mountHeight) ?? initialView;
  const frameOpening = () => { if (opening && !glide) Object.assign(camera, openingView()); };
  const cameraNow = (view = camera) => renderer?.frameOf(view, state.mountHeight);
  // A view whose target has a height, as those of the free moves.
  const inSpace = (view) => (view.target.length > 2 ? view : { ...view, target: cameraNow(view)?.target ?? [...view.target, 0] });
  // Buttons ease to their view; a drag or the wheel takes over at once.
  function easeTo(view) {
    settle();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { show(view); return; }
    const from = inSpace(camera), to = inSpace(view), start = performance.now();
    const turn = Math.atan2(Math.sin(view.azimuth - from.azimuth), Math.cos(view.azimuth - from.azimuth));
    const step = (now) => {
      const part = Math.max(0, Math.min(1, (now - start) / EASE_MS)), k = 1 - (1 - part) ** 3;
      const mix = (a, b) => a + (b - a) * k;
      Object.assign(camera, {
        azimuth: from.azimuth + turn * k, pitch: mix(from.pitch, to.pitch), zoom: from.zoom * (to.zoom / from.zoom) ** k,
        target: from.target.map((value, i) => mix(value, to.target[i])),
      });
      const passing = world && cameraNow();
      if (part >= 1) Object.assign(camera, view);
      else if (passing) Object.assign(camera, overHill(world, camera, passing));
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
    world = scene;
    frameOpening();
    const now = cameraNow();
    if (now) Object.assign(camera, settled(scene, camera, now));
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
    calm();
    renderer = terrain = world = design = frame = hold = null;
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
    colors.disabled = !design.assignments?.size && !design.equipment.length;
    design.inverterColors = !colors.disabled && colors.getAttribute('aria-pressed') === 'true';
    Object.assign(camera, initialView);
    opening = true;
    input.value = app.F.plain.format(state.mountHeight);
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
    status.textContent = t('ly.3d.lost');
  });
  // Escape first takes the pin away, then closes the dialog.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !dialog.open || !heights.unpin()) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  colors.addEventListener('click', () => {
    if (!design || !terrain) return;
    design.inverterColors = !design.inverterColors;
    colors.setAttribute('aria-pressed', String(design.inverterColors));
    updateScene(terrain);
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
  const typedHeight = () => parseNum(input.value), validHeight = () => typedHeight() >= 0 && typedHeight() <= 20;
  input.addEventListener('input', () => {
    if (!validHeight()) return;
    state.mountHeight = typedHeight();
    app.save();
    app.changed();
    draw();
  });
  input.addEventListener('blur', () => { if (!validHeight()) input.value = app.F.plain.format(state.mountHeight); });
  // A move of the camera (terrain-moves.js) from where it is now.
  const move = (by, ...how) => { const now = cameraNow(); if (now && world) show(by(world, camera, now, ...how)); };
  const zoomStep = (by) => {
    const from = goal && glide ? goal : { ...camera }, now = cameraNow(from);
    if (!now || !world) return;
    opening = false;
    const next = approached(world, from, now, by);
    easeTo(next);
    goal = next;
  };
  $('#ly-3d-plus').addEventListener('click', () => zoomStep(1.5));
  $('#ly-3d-minus').addEventListener('click', () => zoomStep(1 / 1.5));
  $('#ly-3d-reset').addEventListener('click', () => { easeTo(openingView()); opening = true; });
  // Arrows or W A S D go over the ground, Q and E down and up; with Shift the arrows turn.
  const STEPS = {
    ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], KeyA: [-1, 0, 0], KeyD: [1, 0, 0],
    KeyW: [0, 1, 0], KeyS: [0, -1, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1], PageUp: [0, 0, 1], PageDown: [0, 0, -1],
  };
  canvas.addEventListener('keydown', (event) => {
    const step = STEPS[event.code], closer = { '+': 1.24, '=': 1.24, '-': 1 / 1.24 }[event.key];
    if ((!step && !closer) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (closer) move(approached, closer);
    else if (event.shiftKey && event.code.startsWith('Arrow')) move(turned, null, step[0] * -0.08, step[1] * -0.06);
    else move(walked, step.map((value) => value * 0.07));
  });
  // The left button takes the ground along, the right one turns the view around what it is on, the
  // wheel button (or Shift) moves it up, down and sideways. One finger is the left button; two turn and zoom.
  const onCanvas = ([x, y]) => { const box = canvas.getBoundingClientRect(); return [x - box.left, y - box.top]; };
  const grip = () => {
    const [a, b = a] = pointers.values();
    return { at: onCanvas([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), reach: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  const take = (way) => {
    const now = cameraNow(), { at } = grip();
    settle();
    hold = now && world ? { way, last: at, ...gripped(world, now, at) } : null;
    canvas.dataset.move = way;
  };
  const wayOf = ({ button, shiftKey, ctrlKey, metaKey }) => (button === 2 || ctrlKey || metaKey ? 'turn' : button === 1 || shiftKey ? 'lift' : 'drag');
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('mousedown', (event) => { if (event.button === 1) event.preventDefault(); });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button > 2 || pointers.size > 1) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    take(pointers.size > 1 ? 'turn' : wayOf(event));
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId) || !hold) return;
    const before = grip();
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    const { at, reach } = grip();
    if (at[0] === hold.last[0] && at[1] === hold.last[1] && reach === before.reach) return;
    if (hold.way === 'drag') show(dragged(world, camera, hold, at));
    else if (hold.way === 'lift') show(shifted(world, camera, hold, at));
    else {
      const by = hold.point ? TURN : LOOK;
      move(turned, hold.point, (at[0] - hold.last[0]) * -by, (at[1] - hold.last[1]) * by);
      if (pointers.size > 1 && before.reach > 10 && reach > 10) move(approached, reach / before.reach, at);
    }
    if (hold) hold.last = at;
  });
  for (const type of ['lostpointercapture', 'pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) take('drag');
    else { hold = null; delete canvas.dataset.move; }
  });
  canvas.addEventListener('dblclick', (event) => {
    const now = cameraNow(), point = now && world && !heights.isOn() && gripped(world, now, onCanvas([event.clientX, event.clientY])).point;
    if (!point) return;
    opening = false;
    easeTo(landed(world, camera, now, point));
  });
  // The wheel goes towards what is under the pointer; its steps run into one another.
  const roll = () => {
    const by = Math.abs(wheel.left) < 0.004 ? wheel.left : wheel.left * 0.28, { at, left } = wheel, now = cameraNow();
    if (!now || !world) { settle(); return; }
    Object.assign(camera, approached(world, camera, now, Math.exp(by), at));
    draw();
    wheel = left === by ? null : { at, left: left - by };
    glide = wheel ? requestAnimationFrame(roll) : 0;
  };
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const by = -Math.max(-200, Math.min(200, event.deltaY * (event.deltaMode === 1 ? 33 : 1))) * 0.0025, at = onCanvas([event.clientX, event.clientY]);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { move(approached, Math.exp(by), at); return; }
    const left = (wheel?.left ?? 0) + by;
    if (!wheel) settle();
    opening = false;
    wheel = { at, left };
    hold = null;
    if (!glide) glide = requestAnimationFrame(roll);
  }, { passive: false });
  return { closeTerrain, loadProjectTerrain };
}
