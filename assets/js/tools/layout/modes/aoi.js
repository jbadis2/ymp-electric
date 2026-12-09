/**
 * PV Layout — Work area (AOI) mode: drag a box on the map, then confirm it; once locked, the map
 * and every tool stay inside it.
 */
export function createAoiMode(app) {
  const { changed, $, state, save, mapEl, map, insideAoi, aoiMercator } = app;

  const aoiTool = $('.ly-tool[data-mode="aoi"]');
  const aoiActions = $('#ly-aoi-actions');
  const aoiConfirm = $('#ly-aoi-confirm');

  $('#ly-aoi-cancel').addEventListener('click', () => { app.setMode('pan'); mapEl.focus(); });
  aoiConfirm.addEventListener('click', () => {
    if (!app.aoiDraft || state.aoi) return;
    state.aoi = app.aoiDraft;
    if (state.pin && !insideAoi(...state.pin)) state.pin = null;
    $('#ly-search-err').textContent = '';
    map.setClip(aoiMercator(), { fit: true });
    app.setMode('pan');
    save(true);
    changed();
    mapEl.focus();
  });

  app.modes.aoi = {
    down(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return false;
      app.aoiBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy };
      return true;
    },
    drag(pt) {
      if (app.aoiBox) { app.aoiBox.x1 = pt.sx; app.aoiBox.y1 = pt.sy; map.redraw(); }
    },
    up(pt, moved) {
      if (!app.aoiBox) return;
      const { x0, y0 } = app.aoiBox;
      app.aoiBox = null;
      const x1 = Math.max(0, Math.min(map.width, pt.sx)), y1 = Math.max(0, Math.min(map.height, pt.sy));
      if (moved && Math.abs(x1 - x0) > 30 && Math.abs(y1 - y0) > 30) {
        const [w, n] = map.screenToLonLat(Math.min(x0, x1), Math.min(y0, y1));
        const [e, s] = map.screenToLonLat(Math.max(x0, x1), Math.max(y0, y1));
        app.aoiDraft = [w, s, e, n];
        aoiConfirm.disabled = false;
      }
      map.redraw();
    },
    cancel() { app.aoiBox = null; },
    click() { /* the box is dragged */ },
    dblclick: () => true,
    context() { app.setMode('pan'); },
  };

  return { aoiTool, aoiActions, aoiConfirm };
}
