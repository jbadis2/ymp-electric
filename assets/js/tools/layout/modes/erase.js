/**
 * PV Layout — Eraser: a click removes what lies on top under it — an inverter,
 * the AC point, a cable, a trench, a string — and, once nothing electrical is
 * left there, the module itself. A box does the same for everything in it:
 * first the electrical objects, then (a second box) the modules.
 * Shift + click or Shift + box restores removed modules.
 */
export function createEraseMode(app) {
  const { state, map, pushHistory, moduleAt, insideAoi } = app;
  const controls = () => app.electricalControls;

  const erase = {
    down(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return false;
      app.eraseBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, restore: pt.e.shiftKey };
      return true;
    },
    drag(pt) {
      if (app.eraseBox) { app.eraseBox.x1 = pt.sx; app.eraseBox.y1 = pt.sy; map.redraw(); }
    },
    up(pt, moved) {
      const box = app.eraseBox;
      app.eraseBox = null;
      if (!box) return;
      if (moved && !box.restore && controls()?.eraseIn(box.x0, box.y0, box.x1, box.y1)) { map.redraw(); return; }
      if (moved && app.layout) {
        pushHistory();
        const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
        const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
        for (const md of app.layout.mods) {
          const [sx, sy] = map.mercToScreen((md.m[0] + md.m[4]) / 2, (md.m[1] + md.m[5]) / 2);
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
            if (box.restore) state.removed.delete(md.key); else state.removed.add(md.key);
          }
        }
        app.afterEdit();
      }
      map.redraw();
    },
    cancel() { app.eraseBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const md = moduleAt(pt);
      if (!pt.e.shiftKey && controls()?.eraseAt(pt, md)) return;
      if (md) {
        const removed = state.removed.has(md.key);
        if (removed !== pt.e.shiftKey) return;   // Shift restores, a plain click removes
        pushHistory();
        if (removed) state.removed.delete(md.key); else state.removed.add(md.key);
        app.afterEdit();
      }
    },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      erase.click(pt);                   // a quick second click erases the next layer, it does not zoom
      return true;
    },
    context() { /* nothing to undo in this mode */ },
    cursor: (pt) => (moduleAt(pt) || controls()?.eraseTarget(pt, null) ? 'pointer' : 'crosshair'),
    live: true,
  };
  app.modes.erase = erase;

  return {};
}
