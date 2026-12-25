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
import { letterOf } from '../../keys.js?v=__BUILD__';

export function createInteraction(app) {
  const {
    root, $, F, state, mapEl, statusMsg, cursorEl, map, electricalControls, underlay, undo, redo, allPoints, aoiMercator,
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
  /** Does the tool keep what is selected? The others start from an empty selection. */
  const keeps = (m, { kind }) => m === 'pan' || m === 'hand' || (m === 'select' && kind === 'tables')
    || (m === 'storage' && kind === 'storage')
    || (m === 'electrical' && ['strings', 'cable', 'inverter', 'outlet', 'substation', 'trench'].includes(kind));
  function setMode(m) {
    underlay.setPicking(false);
    if (m === 'aoi' && state.aoi) m = 'pan';
    const selected = app.selected();
    if (selected && !keeps(m, selected)) app.select(null);
    if (app.mode !== m || !['draw', 'zone', 'road'].includes(m)) app.drawing = null;
    if (m !== 'road') { app.roadEdit = -1; app.roadAround = null; }
    if (m !== 'electrical') electricalControls.reset();
    if (m !== 'storage') app.storageControls.reset();
    if (m !== 'measure') app.measure = null;
    if (m !== 'aoi') { app.aoiDraft = null; app.aoiBox = null; }
    if (m !== 'select') { app.cmd = null; app.selBox = null; app.tableDrag = null; }
    app.eraseBox = null;
    app.electricalBox = null;
    app.mode = m;
    for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    for (const [id, on] of [['#ly-btn-draw', m === 'draw'], ['#ly-btn-zone', m === 'zone']]) {
      $(id).classList.toggle('on', on);
      $(id).setAttribute('aria-pressed', String(on));
    }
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
    statusMsg.textContent = m === 'road' ? app.roadStatus() : m === 'draw' || m === 'zone' ? t('ly.st.draw') : m === 'erase' ? t('ly.st.erase') : m === 'measure' ? t('ly.st.measure') : m === 'aoi' ? t('ly.st.aoi') : '';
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
  function undoKey(e) {
    const k = (e.ctrlKey || e.metaKey) && !e.altKey ? letterOf(e) : '';
    if (k !== 'z' && k !== 'y') return false;
    if (k === 'y' || e.shiftKey) redo(); else undo();
    return true;
  }
  function mapKey(e) {
    const k = e.key;
    if (undoKey(e)) { /* undo or redo */ }
    else if ((e.ctrlKey || e.metaKey) && letterOf(e) === 'a') {
      if (!app.layout) return;
      if (app.mode === 'electrical' && electricalControls.copying()) { e.preventDefault(); electricalControls.allTargets(); return; }
      if (app.mode !== 'select') setMode('select');
      app.cmd = null;
      app.select(app.allTables());
    }
    else if (k === ' ') { if (!app.spaceDown) { app.spaceDown = true; mapEl.dataset.cursor = ''; } }
    else if (current().key?.(e)) { /* handled by the mode */ }
    else if (k === 'Escape') { app.select(null); setMode('pan'); }
    else if ((k === 'Delete' || k === 'Backspace') && !app.cmd && !gesture && app.deleteSelected()) { /* what was lit is gone */ }
    else if (k === '+' || k === '=') map.zoomBy(1);
    else if (k === '-') map.zoomBy(-1);
    else if (k === 'ArrowLeft') map.panBy(-80, 0);
    else if (k === 'ArrowRight') map.panBy(80, 0);
    else if (k === 'ArrowUp') map.panBy(0, -80);
    else if (k === 'ArrowDown') map.panBy(0, 80);
    else return;
    e.preventDefault();
  }
  mapEl.addEventListener('keydown', (e) => { if (e.target === mapEl) mapKey(e); });

  // The keys work from the whole tool: after a button of a panel the focus is not on the map.
  let typed = null;            // a field with text not entered yet keeps its own undo
  root.addEventListener('input', ({ target }) => { if (target.matches('input:not([type="checkbox"], [type="range"]), textarea')) typed = target; });
  for (const type of ['change', 'focusout']) root.addEventListener(type, () => { typed = null; });
  document.addEventListener('keydown', (e) => {
    const at = e.target;
    if (e.defaultPrevented || root.hidden || at === mapEl || !(at === document.body || root.contains(at))) return;
    if (document.querySelector('dialog[open]') || !$('#ly-print').hidden) return;
    if (at === document.body) mapKey(e);
    else if (at !== typed && undoKey(e)) e.preventDefault();
    else if (at.matches('button') && ['Escape', 'Delete', 'Backspace'].includes(e.key)) mapKey(e);
  });
  document.addEventListener('keyup', (e) => { if (e.key === ' ') app.spaceDown = false; });
  mapEl.addEventListener('blur', () => { app.spaceDown = false; });
  window.addEventListener('blur', () => { app.spaceDown = false; });

  return { onDown, onDrag, onCancel, onUp, onClick, onDblClick, onContext, onHover, setMode };
}
