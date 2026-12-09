/**
 * PV Layout — Measure mode (the ruler): clicks add snapped points, a double click ends the line,
 * a right click takes the last point back, Esc clears it.
 */
export function createMeasureMode(app) {
  const { map, snapPt, insideAoi } = app;

  app.modes.measure = {
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const s = snapPt(pt);
      if (!app.measure || app.measure.done) app.measure = { pts: [], done: false };
      app.measure.pts.push([s.lon, s.lat]);
      map.redraw();
    },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      if (app.measure) app.measure.done = true;
      map.redraw();
      return true;
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (app.measure?.pts.length) {
        app.measure.pts.pop();
        app.measure.done = false;
        if (!app.measure.pts.length) app.measure = null;
        map.redraw();
      }
    },
    live: true,
    key(e) {
      if (e.key === 'Escape' && app.measure) { app.measure = null; map.redraw(); return true; }
      return false;
    },
  };

  return {};
}
