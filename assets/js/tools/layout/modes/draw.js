import { landArea } from '../geo.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';

const same = (a, b) => Boolean(a) && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

export function createDrawMode(app) {
  const { state, map, pushHistory, scr, snapPt, insideAoi } = app;

  function finishDrawing() {
    const ring = app.drawing;
    if (ring?.length >= 3 && landArea(ring) < 0.01) { app.toast(t('ly.err.flat')); return; }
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
      if (same(app.drawing.at(-1), [s.lon, s.lat])) return;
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
