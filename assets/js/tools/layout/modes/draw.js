/**
 * PV Layout — Draw and Zone modes: a site boundary or a keep-out zone, corner by corner (snapped);
 * closed on the first corner, with a double click or Enter.
 */
export function createDrawMode(app) {
  const { state, map, pushHistory, scr, snapPt, insideAoi } = app;

  function finishDrawing() {
    const ring = app.drawing;
    app.drawing = null;
    if (!ring || ring.length < 3) { map.redraw(); return; }
    pushHistory();
    if (app.mode === 'draw') app.addSite(ring);
    else { state.zones.push(ring); app.siteChanged(); app.select({ kind: 'zone', ids: new Set([state.zones.length - 1]) }); }
    app.setMode('pan');
  }

  const draw = {
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (!app.drawing) app.drawing = [];
      if (app.drawing.length >= 3) {
        const [fx, fy] = scr(...app.drawing[0]);
        if (Math.hypot(fx - pt.sx, fy - pt.sy) < 10) { finishDrawing(); return; }
      }
      const s = snapPt(pt);
      app.drawing.push([s.lon, s.lat]);
      map.redraw();
    },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      if (app.drawing) {
        if (app.drawing.length >= 3) finishDrawing();
        return true;
      }
      return false;
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (app.drawing?.length) { app.drawing.pop(); map.redraw(); }
    },
    live: true,
    key(e) {
      const k = e.key;
      if (k === 'Escape' && app.drawing) { app.drawing = null; map.redraw(); return true; }
      if (k === 'Enter' && app.drawing && app.drawing.length >= 3) { finishDrawing(); return true; }
      if (k === 'Backspace' && app.drawing?.length) { app.drawing.pop(); map.redraw(); return true; }
      return false;
    },
  };
  app.modes.draw = draw;
  app.modes.zone = draw;

  return {};
}
