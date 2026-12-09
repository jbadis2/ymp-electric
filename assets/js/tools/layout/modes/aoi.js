/**
 * PV Layout — work area (AOI): confirm / cancel of the drawn area.
 */

export function createAoiTools(app) {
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

  return { aoiTool, aoiActions, aoiConfirm };
}
