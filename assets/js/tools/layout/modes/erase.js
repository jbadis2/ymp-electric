/**
 * PV Layout — Erase mode: a click removes or restores one module, a box removes the modules in it
 * (Shift + box restores them).
 */
export function createEraseMode(app) {
  const { state, map, pushHistory, moduleAt, insideAoi } = app;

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
      if (!app.eraseBox) return;
      if (moved && app.layout) {
        pushHistory();
        const x0 = Math.min(app.eraseBox.x0, app.eraseBox.x1), x1 = Math.max(app.eraseBox.x0, app.eraseBox.x1);
        const y0 = Math.min(app.eraseBox.y0, app.eraseBox.y1), y1 = Math.max(app.eraseBox.y0, app.eraseBox.y1);
        for (const md of app.layout.mods) {
          const [sx, sy] = map.mercToScreen((md.m[0] + md.m[4]) / 2, (md.m[1] + md.m[5]) / 2);
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
            if (app.eraseBox.restore) state.removed.delete(md.key); else state.removed.add(md.key);
          }
        }
        app.afterEdit();
      }
      app.eraseBox = null;
      map.redraw();
    },
    cancel() { app.eraseBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const md = moduleAt(pt);
      if (md) {
        pushHistory();
        if (state.removed.has(md.key)) state.removed.delete(md.key); else state.removed.add(md.key);
        app.afterEdit();
      }
    },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      erase.click(pt);                   // a quick second click toggles, it does not zoom
      return true;
    },
    context() { /* nothing to undo in this mode */ },
    cursor: (pt) => (moduleAt(pt) ? 'pointer' : 'crosshair'),
    live: true,
  };
  app.modes.erase = erase;

  return {};
}
