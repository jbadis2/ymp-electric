/**
 * PV Layout — project actions: search, coordinates dialog, file open / import (project, KML,
 * GeoJSON), clear, restore, new project; load and session reset.
 */
import { landArea, parsePoint, parsePointList, parseKmlRings, parseGeoJson } from './geo.js?v=__BUILD__';
import { emptyEdits } from './edit.js?v=__BUILD__';
import { hasSavedView } from './state.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createProject(app) {
  const {
    toast, changed, $, fmtArea, projectDefaults, state, loadState, save, siteCentre, mapEl, cursorEl, map,
    pushHistory, clearHistory, allPoints, insideAoi, aoiMercator, underlay,
  } = app;

  function addSite(ring, { fit = false } = {}) {
    const r = ring.map((p) => [p[0], p[1]]);
    state.sites.push(r);
    if (!state.origin) state.origin = siteCentre(r);
    app.siteChanged();
    app.select({ kind: 'site', ids: new Set([state.sites.length - 1]) });
    if (fit) map.fitLonLat(r);
    toast(t('ly.toast.site', { a: fmtArea(landArea(r)) }));
  }

  /* ── search ──────────────────────────────────────────────────────── */
  function goSearch() {
    const err = $('#ly-search-err');
    const p = parsePoint($('#ly-search').value, 'auto');
    if (!p) { err.textContent = t('ly.err.search'); return; }
    if (!insideAoi(p.lon, p.lat)) { err.textContent = t('ly.aoi.outside'); return; }
    err.textContent = '';
    state.pin = [p.lon, p.lat];
    map.setView(p.lon, p.lat, Math.max(map.zoom, 18), true);
    save();
  }
  $('#ly-go').addEventListener('click', goSearch);
  $('#ly-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goSearch(); } });
  $('#ly-search').addEventListener('input', () => { $('#ly-search-err').textContent = ''; });

  /* ── boundary: coordinates dialog, file, delete ──────────────────── */
  const dlg = $('#ly-dlg');
  const dlgText = $('#ly-dlg-text');
  const dlgInfo = $('#ly-dlg-info');
  const dlgParse = () => {
    const r = parsePointList(dlgText.value, 'auto');
    const parts = [];
    if (r.points.length) parts.push(t('ly.dlg.count', { n: r.points.length, sys: r.sys === 'egsa' ? 'ΕΓΣΑ87' : 'WGS84' }));
    if (r.broken.length) parts.push(t('ly.dlg.broken', { n: r.broken[0].n, text: r.broken[0].text.slice(0, 40) }));
    else if (r.bad) parts.push(t('ly.dlg.bad', { n: r.bad }));
    dlgInfo.textContent = parts.join(' · ');
    dlgInfo.classList.toggle('bad', r.bad > 0);
    $('#ly-dlg-apply').disabled = r.points.length < 3 || r.broken.length > 0;
    return r;
  };
  $('#ly-btn-coords').addEventListener('click', () => {
    dlgParse();
    dlg.showModal();
    dlgText.focus();
  });
  dlgText.addEventListener('input', dlgParse);
  $('#ly-dlg-cancel').addEventListener('click', () => dlg.close());
  $('#ly-dlg-apply').addEventListener('click', () => {
    const r = dlgParse();
    if (r.points.length < 3 || r.broken.length) return;
    dlg.close();
    app.setMode('pan');
    pushHistory();
    addSite(r.points.map((p) => [p.lon, p.lat]), { fit: true });
    dlgText.value = '';
  });

  const fileInput = $('#ly-file');
  let fileRead = 0;
  $('#ly-btn-file').addEventListener('click', () => fileInput.click());
  $('#ly-x-open').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const reading = ++fileRead;
    if (/\.(dxf|dwg)$/i.test(file.name)) { $('#ly-site-err').textContent = ''; underlay.importFile(file); return; }
    const text = await file.text().catch(() => '');
    if (reading !== fileRead) return;
    const errEl = $('#ly-site-err');
    errEl.textContent = '';
    let data;
    try { data = JSON.parse(text); } catch { /* may be KML */ }
    if (data?.ymp === 'layout') {
      clearProjectSession();
      Object.assign(state, projectDefaults());
      loadState(data);
      if (data.underlayData) underlay.adopt(data.underlayData);
      afterLoad();
      if (state.sites.length && !state.aoi && !hasSavedView(data.view)) map.fitLonLat(allPoints());
      toast(t('ly.toast.opened'));
      return;
    }
    const rings = /<kml|<coordinates/i.test(text) ? parseKmlRings(text) : [parseGeoJson(text)].filter(Boolean);
    if (!rings.length) { errEl.textContent = t('ly.err.file'); return; }
    app.setMode('pan');
    pushHistory();
    for (const r of rings) addSite(r);
    map.fitLonLat(rings.flat());
  });
  $('#ly-btn-clear').addEventListener('click', () => {
    if (!state.sites.length && !state.zones.length && !state.roads.length) return;
    const gone = { sites: state.sites.length, zones: state.zones.length };
    pushHistory();
    app.select(null);
    app.layout = null; state.filled = false;
    state.sites = []; state.zones = []; state.roads = []; state.origin = null; state.removed.clear(); state.edits = emptyEdits();
    if (app.mode === 'road') app.setMode('pan');
    app.drawing = null;
    app.renderZones();
    app.siteChanged();
    app.toastDeleted(gone);
  });
  $('#ly-restore').addEventListener('click', () => { pushHistory(); state.removed.clear(); app.afterEdit(); });

  const newDialog = $('#ly-new-dialog');
  $('#ly-new').addEventListener('click', () => {
    newDialog.returnValue = 'cancel';
    newDialog.showModal();
  });
  newDialog.addEventListener('close', () => {
    if (newDialog.returnValue !== 'new') return;
    clearProjectSession();
    underlay.discard();
    Object.assign(state, projectDefaults());
    afterLoad();
    save(true);
    changed({ immediate: true });
    mapEl.focus();
  });

  function afterLoad() {
    const { lon, lat, z } = state.view;
    map.setBasemap(state.basemap);
    map.setClip(aoiMercator());
    map.setView(lon, lat, z);
    app.setMode('pan');
    app.select(null);
    app.renderZones();
    app.restoreLayout();
    app.storageControls?.projectOpened();
    underlay.sync();
  }

  function clearProjectSession() {
    fileRead++;
    app.cancelCalc();
    clearHistory();
    app.stale = false;
    app.selectedZone = app.selectedSite = app.selectedRoad = -1; app.selectedVertex = app.selectedStorage = null;   // a selection points into the project being closed
    app.hoverPt = app.dragging = app.eraseBox = null;
    app.electricalControls?.setSelection(null);
    app.selection = new Set(); app.cmd = app.clipboard = app.tableDrag = app.selBox = app.layoutBase = null;
    mapEl.dataset.cursor = '';
    cursorEl.textContent = '';
    $('#ly-search').value = dlgText.value = '';
    $('#ly-search-err').textContent = $('#ly-site-err').textContent = '';
    app.closePreview();
    app.closeTerrain();
  }

  return { addSite, afterLoad, clearProjectSession };
}
