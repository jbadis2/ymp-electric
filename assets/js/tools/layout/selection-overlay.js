/**
 * PV Layout — how the selection looks on the map (lime), and what the eraser is about to take (red).
 * drawElectricalOverlay() dims the rest of the design around it.
 */
import { drawSubstationFocus } from './substation-overlay.js?v=__BUILD__';

const LIME = '#c8f03c', RED = '#ff4d4d', HALO = 'rgba(10, 11, 10, 0.78)';
const LOOK = {
  lime: { line: LIME, fill: 'rgba(200, 240, 60, 0.28)', glow: 'rgba(200, 240, 60, 0.45)' },
  red: { line: RED, fill: 'rgba(255, 60, 60, 0.42)', glow: 'rgba(255, 77, 77, 0.75)' },
};

export function createSelectionOverlay(app) {
  const { state, electricalControls: controls } = app;
  const project = () => state.manualElectrical;

  /** Panels with a tint and an outline that reads on the photo and on the panels. */
  function drawPanels(ctx, m, modules, { line, fill } = LOOK.lime) {
    if (!modules.length) return;
    const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
    const path = new Path2D();
    for (const { m: q } of modules) {
      if (Math.max(q[0], q[2], q[4], q[6]) < west || Math.min(q[0], q[2], q[4], q[6]) > east
        || Math.max(q[1], q[3], q[5], q[7]) < south || Math.min(q[1], q[3], q[5], q[7]) > north) continue;
      const [x, y] = m.mercToScreen(q[0], q[1]);
      path.moveTo(x, y);                          // a lineTo back to the start: closePath() is slow on long paths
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

  /** The objects of a deletion target or of the selection; strings as panels. */
  function drawObjects(ctx, m, { strings, routes, inverters = [], trenches = [], outlet, substations }, look) {
    if (substations?.size) {
      const stations = (app.electricalSolution.substations || []).filter(({ id }) => substations.has(id));
      drawSubstationFocus(ctx, m, stations, inverterPoint, look);
      for (const { inverters: own } of stations) for (const id of own) { const point = inverterPoint(id); if (point) drawSpot(ctx, m, point, 10, look); }
    }
    if (strings?.size && app.layout && !app.stale) drawPanels(ctx, m, controls.modulesOfStrings(strings).filter(({ key }) => !state.removed.has(key)), look);
    if (routes?.size) drawLines(ctx, m, controls.linesOf(routes), look, 8);
    drawLines(ctx, m, [...trenches].map((i) => project().trenches[i]).filter(Boolean), look, 11);
    for (const id of inverters) { const point = inverterPoint(id); if (point) drawSpot(ctx, m, point, 10, look); }
    if (outlet && project().acPoint) drawSpot(ctx, m, project().acPoint, 12, look);
  }

  /** The selected electrical objects. Tables, plots and zones are drawn by overlay.js. */
  function drawSelection(ctx, m) {
    const now = controls.selected();
    if (!now) return;
    const { kind, ids } = now;
    drawObjects(ctx, m, { strings: { strings: ids }, cable: { routes: ids }, inverter: { inverters: ids }, trench: { trenches: ids }, outlet: { outlet: true }, substation: { substations: ids } }[kind], LOOK.lime);
  }
  /** Exactly what a click, or the release of the box, will delete. */
  function drawEraseTarget(ctx, m) {
    const next = app.eraseHover();
    if (next?.target) drawObjects(ctx, m, next.target, LOOK.red);
    else if (next?.panels) drawPanels(ctx, m, next.panels, next.restore ? LOOK.lime : LOOK.red);
  }

  return { drawPanels, drawSelection, drawEraseTarget };
}
