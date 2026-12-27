import { drawSubstationFocus } from './substation-overlay.js?v=__BUILD__';
import { drawStorageFocus } from './storage-overlay.js?v=__BUILD__';

const LIME = '#c8f03c', RED = '#ff4d4d', HALO = 'rgba(10, 11, 10, 0.78)';
const LOOK = {
  lime: { line: LIME, fill: 'rgba(255, 255, 255, 0.26)', glow: 'rgba(200, 240, 60, 0.45)' },
  red: { line: RED, fill: 'rgba(255, 60, 60, 0.42)', glow: 'rgba(255, 77, 77, 0.75)' },
  end: { line: 'rgba(200, 240, 60, 0.75)', fill: 'rgba(200, 240, 60, 0.2)' },
  aimed: { line: LIME, fill: 'rgba(200, 240, 60, 0.5)' },
};

export function createSelectionOverlay(app) {
  const { state, electricalControls: controls } = app;
  const project = () => state.manualElectrical;

  function drawPanels(ctx, m, modules, { line, fill } = LOOK.lime) {
    if (!modules.length) return;
    const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
    const path = new Path2D();
    for (const { m: q } of modules) {
      if (Math.max(q[0], q[2], q[4], q[6]) < west || Math.min(q[0], q[2], q[4], q[6]) > east
        || Math.max(q[1], q[3], q[5], q[7]) < south || Math.min(q[1], q[3], q[5], q[7]) > north) continue;
      const [x, y] = m.mercToScreen(q[0], q[1]);
      path.moveTo(x, y);
      for (let i = 2; i < 8; i += 2) path.lineTo(...m.mercToScreen(q[i], q[i + 1]));
      path.lineTo(x, y);
    }
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = fill; ctx.fill(path);
    ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.stroke(path);
    ctx.lineWidth = 1.5; ctx.strokeStyle = line; ctx.stroke(path);
    ctx.restore();
  }
  function drawStringEnds(ctx, m, ends) {
    drawPanels(ctx, m, ends.filter(({ hover }) => !hover).map(({ module }) => module), LOOK.end);
    drawPanels(ctx, m, ends.filter(({ hover }) => hover).map(({ module }) => module), LOOK.aimed);
  }
  function drawTablePicks(ctx, m, { picked, open }) {
    const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
    const chosen = new Path2D(), quiet = new Path2D();
    for (const { id, q, box } of app.layout?.tq || []) {
      const path = picked.has(id) ? chosen : open.has(id) ? quiet : null;
      if (!path || box[2] < west || box[0] > east || box[3] < south || box[1] > north) continue;
      path.moveTo(...m.mercToScreen(q[0], q[1]));
      for (let i = 2; i < 8; i += 2) path.lineTo(...m.mercToScreen(q[i], q[i + 1]));
      path.closePath();
    }
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(200, 240, 60, 0.45)'; ctx.stroke(quiet);
    ctx.fillStyle = 'rgba(200, 240, 60, 0.18)'; ctx.fill(chosen);
    ctx.lineWidth = 4.5; ctx.strokeStyle = HALO; ctx.stroke(chosen);
    ctx.lineWidth = 2.2; ctx.strokeStyle = LIME; ctx.stroke(chosen);
    ctx.restore();
  }
  function drawLines(ctx, m, lines, { glow }, width) {
    if (!lines.length) return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    for (const points of lines) points.forEach((p, i) => { const q = m.lonLatToScreen(...p); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); });
    ctx.lineWidth = width; ctx.strokeStyle = glow; ctx.stroke();
    ctx.restore();
  }
  function drawSpot(ctx, m, point, half, { line }) {
    const [x, y] = m.lonLatToScreen(...point);
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 5; ctx.strokeStyle = HALO; ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
    ctx.lineWidth = 2.4; ctx.strokeStyle = line; ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
    ctx.restore();
  }
  const inverterPoint = (id) => project().inverters.find((item) => item.id === id)?.point;

  function drawObjects(ctx, m, { strings, routes, inverters = [], trenches = [], outlet, substations, storage }, look) {
    if (storage?.size) drawStorageFocus(ctx, m, state.storage.filter(({ id }) => storage.has(id)), look);
    if (substations?.size) {
      const stations = (app.electricalSolution.substations || []).filter(({ id }) => substations.has(id));
      drawSubstationFocus(ctx, m, stations, look);
      for (const { inverters: own } of stations) for (const id of own) { const point = inverterPoint(id); if (point) drawSpot(ctx, m, point, 10, look); }
    }
    if (strings?.size && app.layout && !app.stale) drawPanels(ctx, m, controls.modulesOfStrings(strings).filter(({ key }) => !state.removed.has(key)), look);
    if (routes?.size) drawLines(ctx, m, controls.linesOf(routes), look, 8);
    drawLines(ctx, m, [...trenches].map((i) => project().trenches[i]).filter(Boolean), look, 11);
    for (const id of inverters) { const point = inverterPoint(id); if (point) drawSpot(ctx, m, point, 10, look); }
    if (outlet && project().acPoint) drawSpot(ctx, m, project().acPoint, 12, look);
  }

  function drawSelection(ctx, m) {
    const now = controls.selected();
    if (!now) return;
    const { kind, ids } = now;
    drawObjects(ctx, m, { strings: { strings: ids }, cable: { routes: ids }, inverter: { inverters: ids }, trench: { trenches: ids }, outlet: { outlet: true }, substation: { substations: ids } }[kind], LOOK.lime);
  }
  function drawEraseTarget(ctx, m) {
    const next = app.eraseHover();
    if (next?.target) drawObjects(ctx, m, next.target, LOOK.red);
    else if (next?.panels) drawPanels(ctx, m, next.panels, next.restore ? LOOK.lime : LOOK.red);
  }

  return { drawPanels, drawStringEnds, drawTablePicks, drawSelection, drawEraseTarget };
}
