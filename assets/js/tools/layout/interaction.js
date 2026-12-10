/**
 * PV Layout — map interaction: dispatches the map's pointer events and the keyboard to the current
 * mode, switches modes (setMode) and wires the toolbar.
 *
 * Each mode registers a handler in app.modes (see modes/*.js); every member is optional:
 *   down(pt) → true      takes the press: drag / up / cancel then go to this mode until release
 *   drag(pt), up(pt, moved), cancel()
 *   click(pt), context(pt)
 *   dblclick(pt) → true  used (otherwise the map zooms in)
 *   cursor(pt) → string  CSS cursor while hovering (default 'crosshair')
 *   live                 true, or a function: the hover redraws the map (snap markers, previews)
 *   key(e) → true        a key the mode used; the others fall through to the common keys below
 * Space + drag pans in every mode. The previews themselves are drawn in overlay.js.
 */
import { wgsToEgsa } from './geo.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createInteraction(app) {
  const {
    root, $, F, state, mapEl, statusMsg, cursorEl, map, electricalControls, underlay, undo, redo, liveTable, allPoints, aoiMercator,
  } = app;

  const current = () => app.modes[app.mode];
  let gesture = null;          // the mode that took the current press

  /* ── pointer handling ────────────────────────────────────────────── */
  function onDown(pt) {
    mapEl.focus({ preventScroll: true });
    gesture = null;
    if (app.spaceDown) return false;               // Space + drag pans in every mode
    const mode = current();
    if (mode.down?.(pt) !== true) return false;
    gesture = mode;
    return true;
  }
  function onDrag(pt) { gesture?.drag?.(pt); }
  function onUp(pt, moved) {
    const g = gesture;
    gesture = null;
    g?.up?.(pt, moved);
  }
  function onCancel() {
    const g = gesture;
    gesture = null;
    g?.cancel?.();
    map.redraw();
  }
  function onClick(pt) {
    if (underlay.click(pt)) return;              // picking a DXF polyline as a site / zone
    current().click?.(pt);
  }
  function onDblClick(pt) { return current().dblclick?.(pt) === true; }
  function onContext(pt) { current().context?.(pt); }
  function onHover(pt) {
    app.hoverPt = pt;
    const [E, N] = wgsToEgsa(pt.lon, pt.lat);
    cursorEl.textContent = `${F.deg.format(pt.lat)}, ${F.deg.format(pt.lon)}  ·  ΕΓΣΑ87 ${F.egsa.format(E)} ${F.egsa.format(N)}`;
    const mode = current();
    mapEl.dataset.cursor = app.spaceDown ? '' : mode.cursor ? mode.cursor(pt) : 'crosshair';
    if (typeof mode.live === 'function' ? mode.live() : mode.live) map.redraw();
    else if (underlay.hover(pt)) map.redraw();
  }

  /* ── modes ───────────────────────────────────────────────────────── */
  function setMode(m) {
    underlay.setPicking(false);
    app.electricalDrag = app.axisDrag = app.electricalBox = null;
    if (m === 'aoi' && state.aoi) m = 'pan';
    if (app.mode !== m || !['draw', 'zone', 'road'].includes(m)) app.drawing = null;
    if (m !== 'road') app.roadEdit = -1;
    if (m !== 'electrical') electricalControls.reset();
    if (m !== 'measure') app.measure = null;
    if (m !== 'aoi') { app.aoiDraft = null; app.aoiBox = null; }
    if (m !== 'select') { app.selection = new Set(); app.cmd = null; app.selBox = null; app.tableDrag = null; }
    app.mode = m;
    for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    $('#ly-btn-draw').classList.toggle('on', m === 'draw');
    $('#ly-btn-zone').classList.toggle('on', m === 'zone');
    app.roadButton.classList.toggle('on', m === 'road');
    app.roadButton.setAttribute('aria-pressed', String(m === 'road'));
    app.roadPanel.hidden = m !== 'road';
    if (m === 'road') app.syncRoadPanel();
    mapEl.dataset.mode = m;
    app.aoiActions.hidden = m !== 'aoi';
    app.aoiConfirm.disabled = !app.aoiDraft;
    app.aoiTool.disabled = !!state.aoi;
    app.aoiTool.title = t(state.aoi ? 'ly.aoi.locked' : 'ly.t.aoi');
    app.aoiTool.setAttribute('aria-label', app.aoiTool.title);
    statusMsg.textContent = m === 'road' && app.roadEdit < 0 ? t('ly.st.road') : m === 'draw' || m === 'zone' ? t('ly.st.draw') : m === 'erase' ? t('ly.st.erase') : m === 'measure' ? t('ly.st.measure') : m === 'aoi' ? t('ly.st.aoi') : state.aoi ? t('ly.aoi.locked') : '';
    app.syncEditUi();
    electricalControls.refresh();
    map.redraw();
  }

  for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.addEventListener('click', () => { setMode(b.dataset.mode); mapEl.focus(); });
  $('#ly-btn-draw').addEventListener('click', () => { setMode(app.mode === 'draw' ? 'pan' : 'draw'); mapEl.focus(); });
  $('#ly-btn-zone').addEventListener('click', () => { setMode(app.mode === 'zone' ? 'pan' : 'zone'); mapEl.focus(); });

  $('#ly-zoom-in').addEventListener('click', () => map.zoomBy(1));
  $('#ly-zoom-out').addEventListener('click', () => map.zoomBy(-1));
  $('#ly-fit').addEventListener('click', () => {
    if (state.sites.length || state.roads.length) map.fitLonLat(allPoints());
    else if (state.aoi) map.setClip(aoiMercator(), { fit: true });
    else if (state.pin) map.setView(state.pin[0], state.pin[1], 18, true);
    else underlay.fitTo();
  });

  /* ── keyboard: shortcuts, then the mode's keys, then the common keys ── */
  mapEl.addEventListener('keydown', (e) => {
    if (e.target !== mapEl) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) redo();
    else if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A') && electricalControls.picking()) electricalControls.selectInverters(null);
    else if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) {
      if (!app.layout) return;
      if (app.mode !== 'select') setMode('select');
      app.cmd = null;
      app.setSelection(app.layout.tq.filter((x, i) => liveTable(i)).map((x) => x.id));
    }
    else if (k === ' ') { if (!app.spaceDown) { app.spaceDown = true; mapEl.dataset.cursor = ''; } }
    else if (current().key?.(e)) { /* handled by the mode */ }
    else if (k === 'Escape') { app.selectedVertex = null; electricalControls.clearSelection(); setMode('pan'); }
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedVertex) app.deleteVertex(app.selectedVertex);
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedZone >= 0) app.deleteZone(app.selectedZone);
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedSite >= 0) app.deleteSite(app.selectedSite);
    else if (k === '+' || k === '=') map.zoomBy(1);
    else if (k === '-') map.zoomBy(-1);
    else if (k === 'ArrowLeft') map.panBy(-80, 0);
    else if (k === 'ArrowRight') map.panBy(80, 0);
    else if (k === 'ArrowUp') map.panBy(0, -80);
    else if (k === 'ArrowDown') map.panBy(0, 80);
    else return;
    e.preventDefault();
  });
  mapEl.addEventListener('keyup', (e) => { if (e.key === ' ') app.spaceDown = false; });
  mapEl.addEventListener('blur', () => { app.spaceDown = false; });

  return { onDown, onDrag, onCancel, onUp, onClick, onDblClick, onContext, onHover, setMode };
}
