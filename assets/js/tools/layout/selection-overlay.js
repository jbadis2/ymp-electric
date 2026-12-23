/**
 * PV Layout — how the selection looks on the map (lime), and what the eraser is about to take (red).
 * drawElectricalOverlay() dims the rest of the design around it.
 */
import { drawSubstationFocus } from './substation-overlay.js?v=__BUILD__';
import { drawStorageFocus } from './storage-overlay.js?v=__BUILD__';

const LIME = '#c8f03c', RED = '#ff4d4d', HALO = 'rgba(10, 11, 10, 0.78)';
const LOOK = {
  // white fill: a lime one turns orange on the panels of a red inverter
  lime: { line: LIME, fill: 'rgba(255, 255, 255, 0.26)', glow: 'rgba(200, 240, 60, 0.45)' },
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
  /**
   * Picking the tables that get a copy: the source in white, a lime edge on the tables that can
   * take it, a veil on the others, and the new strings on the picked ones and under the pointer.
   */
  function drawCopyStep(ctx, m, { source, modules, tables }) {
    const quad = (path, q) => { for (let i = 0; i <= 8; i += 2) { const p = m.mercToScreen(q[i % 8], q[i % 8 + 1]); if (i) path.lineTo(...p); else path.moveTo(...p); } };
    const veil = new Path2D(), can = new Path2D(), from = new Path2D(), picked = [], hover = [];
    for (const { id, q, box } of app.layout.tq) {
      const table = tables.get(id);
      const [x0, y1] = m.mercToScreen(box[0], box[1]), [x1, y0] = m.mercToScreen(box[2], box[3]);
      if (x1 < 0 || y1 < 0 || x0 > m.width || y0 > m.height) continue;
      if (id === source) quad(from, q);
      else if (table?.state === 'no') quad(veil, q);
      else if (table) {
        quad(can, q);
        if (table.strings) (table.state === 'hover' ? hover : picked).push(...table.strings);
      }
    }
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(10, 11, 10, 0.62)'; ctx.fill(veil);
    ctx.lineWidth = 1.4; ctx.strokeStyle = LIME; ctx.stroke(can);
    drawPanels(ctx, m, modules);
    ctx.lineWidth = 7; ctx.strokeStyle = HALO; ctx.stroke(from);
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.stroke(from);
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const [strings, alpha] of [[hover, 0.55], [picked, 1]]) {
      ctx.globalAlpha = alpha;
      drawPanels(ctx, m, strings.flat());
      const wires = new Path2D(), size = m.metresPerPixel() <= 0.2 ? 4.5 : 2.2;
      for (const string of strings) string.forEach(({ center }, i) => { const p = m.lonLatToScreen(...center); if (i) wires.lineTo(...p); else wires.moveTo(...p); });
      ctx.lineWidth = 3.4; ctx.strokeStyle = HALO; ctx.stroke(wires);
      ctx.lineWidth = 1.6; ctx.strokeStyle = LIME; ctx.stroke(wires);
      // + red and − black, as on the strings
      for (const string of strings) for (const [mod, color] of [[string[0], '#c8102e'], [string.at(-1), '#16181b']]) {
        ctx.beginPath(); ctx.arc(...m.lonLatToScreen(...mod.center), size, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      }
    }
    ctx.restore();
  }
  const inverterPoint = (id) => project().inverters.find((item) => item.id === id)?.point;

  /** The objects of a deletion target or of the selection; strings as panels. */
  function drawObjects(ctx, m, { strings, routes, inverters = [], trenches = [], outlet, substations, storage }, look) {
    if (storage?.size) drawStorageFocus(ctx, m, state.storage.filter(({ id }) => storage.has(id)), look);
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

  return { drawPanels, drawCopyStep, drawSelection, drawEraseTarget };
}
