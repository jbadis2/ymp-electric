/**
 * Pitch Calculator — the 3D view: canvas, dimensions over it, and turning.
 * Paints only when the values, the size or the view change.
 */
import { buildModel, fitCamera, homeView } from './scene.js?v=__BUILD__';
import { createRenderer } from './render.js?v=__BUILD__';
import { drawOverlay, overlayPoints } from './overlay.js?v=__BUILD__';

const TURN = { yaw: [-8, 62], pitch: [7, 52] };        // degrees a drag can reach
const clamp = (v, [lo, hi]) => Math.min(Math.max(v, lo), hi);

export function createView(canvas, overlay) {
  const renderer = createRenderer(canvas);
  let model = null, home = null, rest = homeView(0), view = rest, inputs = null, frame = 0, grab = null, back = 0;

  const paint = () => {
    frame = 0;
    if (!model) return;
    const turned = view !== rest;
    const camera = turned ? home.turn(view) : home;
    renderer.draw(camera);
    overlay.innerHTML = drawOverlay(model, camera, inputs.fmt, turned);
  };
  const request = () => { frame ||= requestAnimationFrame(paint); };

  /** W×H: the box in CSS pixels. */
  function show(mode, input, result, fmt, W, H) {
    inputs = { fmt };
    const small = W < 560;
    const pad = small ? { l: 16, r: 14, t: 62, b: 14 } : { l: 40, r: 20, t: 40, b: 18 };
    model = buildModel(mode, input, result);
    let fit = fitCamera(model.solid, W, H, pad, model.gamma);
    const place = (m) => (fit = fitCamera([...m.solid, ...overlayPoints(m, fit.scaleAt([0, m.last, m.k]), small)], W, H, pad, m.gamma));
    // the ground on the cut face gets the height its two dimension lines need
    for (let i = 0; i < 5; i++) {
      const scale = place(model).scaleAt([model.near, 0, 0]);
      const outside = !small && result.base * scale < 112;            // no room for the label of a on its line
      model = buildModel(mode, input, result, { under: (small ? 62 : 84) / scale, lead: outside ? 112 / scale : 0 });
    }
    home = place(model);
    // turned views are fitted too: the model never runs out of the box
    const points = [...model.solid, ...overlayPoints(model, home.scaleAt([0, model.last, model.k]), small)], { gamma } = model;
    home.turn = (to) => fitCamera(points, W, H, pad, gamma, to);
    const still = view === rest;
    rest = home.view;
    if (still) view = rest;
    renderer.setModel(model);
    request();
  }

  /* turning: drag, then it eases back */
  const stop = () => { cancelAnimationFrame(back); back = 0; };
  const release = () => {
    if (!grab) return;
    grab = null;
    const from = { ...view }, start = performance.now();
    const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 520;
    const step = (now) => {
      const t = time ? Math.min(1, (now - start) / time) : 1, e = 1 - (1 - t) ** 3;
      view = t < 1 ? { yaw: from.yaw + (rest.yaw - from.yaw) * e, pitch: from.pitch + (rest.pitch - from.pitch) * e } : rest;
      paint();
      back = t < 1 ? requestAnimationFrame(step) : 0;
    };
    stop();
    back = requestAnimationFrame(step);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || !model) return;
    stop();
    canvas.setPointerCapture(e.pointerId);
    grab = { x: e.clientX, y: e.clientY, view: { ...view } };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!grab || !e.isPrimary) return;
    view = {
      yaw: clamp(grab.view.yaw + (e.clientX - grab.x) * 0.22, TURN.yaw),
      pitch: clamp(grab.view.pitch + (e.clientY - grab.y) * 0.18, TURN.pitch),
    };
    request();
  });
  canvas.addEventListener('lostpointercapture', release);
  return { show };
}
