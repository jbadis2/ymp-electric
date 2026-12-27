const PAUSE = 900;

export function createEraseMode(app) {
  const { state, map, pushHistory, moduleAt, insideAoi } = app;
  const controls = () => app.electricalControls;
  let last = null;

  const justErased = (pt) => last && performance.now() - last.at < PAUSE && Math.hypot(pt.sx - last.sx, pt.sy - last.sy) < 12;

  function targetAt(pt, module) {
    const id = controls().equipmentAt(pt) ? null : app.storageControls.hit(pt);
    return id != null ? { storage: new Set([id]) } : controls().eraseTarget(pt, module);
  }
  function targetIn({ x0, y0, x1, y1 }) {
    const storage = app.storageControls.inBox({ x0, y0, x1, y1 }), target = controls().eraseBoxTarget(x0, y0, x1, y1);
    return storage.size ? { ...target, storage } : target;
  }
  function takeTarget({ storage, ...target }) {
    controls().erase(target, storage ? app.storageControls.drop(storage) : null);
  }

  function panelsIn(box) {
    const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
    const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
    return (app.layout?.mods || []).filter((md) => {
      if (state.removed.has(md.key) !== box.restore) return false;
      const [sx, sy] = map.mercToScreen((md.m[0] + md.m[4]) / 2, (md.m[1] + md.m[5]) / 2);
      return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
    });
  }
  function panelAt(pt, restore) {
    const md = restore ? app.removedAt(pt) : moduleAt(pt);
    return md ? [md] : [];
  }
  function eraseHover() {
    const box = app.eraseBox, pt = app.hoverPt;
    if (box && box.moved) {
      const target = box.restore ? null : targetIn(box);
      return target ? { target } : { panels: panelsIn(box), restore: box.restore };
    }
    if (!pt || !insideAoi(pt.lon, pt.lat)) return null;
    const restore = Boolean(pt.e?.shiftKey), target = restore ? null : targetAt(pt, moduleAt(pt));
    if (target) return { target };
    return justErased(pt) ? null : { panels: panelAt(pt, restore), restore };
  }
  function take(panels, restore) {
    if (!panels.length) return;
    pushHistory();
    for (const { key } of panels) if (restore) state.removed.delete(key); else state.removed.add(key);
    app.afterEdit();
    if (!restore) app.toastDeleted({ panels: panels.length });
  }

  const erase = {
    down(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return false;
      app.eraseBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, restore: pt.e.shiftKey };
      return true;
    },
    drag(pt) {
      if (app.eraseBox) { Object.assign(app.eraseBox, { x1: pt.sx, y1: pt.sy, moved: true }); app.hoverPt = pt; map.redraw(); }
    },
    up(pt, moved) {
      const box = app.eraseBox;
      app.eraseBox = null;
      if (box && moved) {
        const target = box.restore ? null : targetIn(box);
        if (target) takeTarget(target); else take(panelsIn(box), box.restore);
      }
      map.redraw();
    },
    cancel() { app.eraseBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const restore = pt.e.shiftKey, target = restore ? null : targetAt(pt, moduleAt(pt));
      if (target) {
        takeTarget(target);
        last = { at: performance.now(), sx: pt.sx, sy: pt.sy };
      } else if (!justErased(pt)) take(panelAt(pt, restore), restore);
    },
    dblclick(pt) {
      erase.click(pt);
      return true;
    },
    context() { },
    cursor: (pt) => (moduleAt(pt) || targetAt(pt, null) ? 'pointer' : 'crosshair'),
    live: true,
  };
  app.modes.erase = erase;

  return { eraseHover };
}
