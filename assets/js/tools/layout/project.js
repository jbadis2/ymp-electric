/**
 * PV Layout — project actions: search, coordinates dialog, file open / import (project, KML,
 * GeoJSON, inverter plan), clear, restore, new project; load and session reset.
 */
import { localFrame, parsePoint, parsePointList, parseKmlRings, parseGeoJson } from './geo.js?v=__BUILD__';
import { area } from './fill.js?v=__BUILD__';
import { emptyEdits } from './edit.js?v=__BUILD__';
import { parseInverterPlan } from '../inverter-plan.js?v=__BUILD__';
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
    app.selectedSite = state.sites.length - 1; app.selectedZone = -1;
    app.siteChanged();
    if (fit) map.fitLonLat(r);
    const f = localFrame(...state.origin);
    toast(t('ly.toast.site', { a: fmtArea(area(r.map(([lon, lat]) => f.toLocal(lon, lat)))) }));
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
    if (r.bad) parts.push(t('ly.dlg.bad', { n: r.bad }));
    dlgInfo.textContent = parts.join(' · ');
    dlgInfo.classList.toggle('bad', r.bad > 0);
    $('#ly-dlg-apply').disabled = r.points.length < 3;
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
    if (r.points.length < 3) return;
    dlg.close();
    app.setMode('pan');
    pushHistory();
    addSite(r.points.map((p) => [p.lon, p.lat]), { fit: true });
    dlgText.value = '';
  });

  const fileInput = $('#ly-file');
  const projectFileTypes = fileInput.accept;
  let fileRead = 0;
  let planOnly = false;
  function chooseFile(inverterPlanOnly = false) {
    planOnly = inverterPlanOnly;
    fileInput.accept = planOnly ? '.json,application/json' : projectFileTypes;
    fileInput.click();
  }
  $('#ly-btn-file').addEventListener('click', () => chooseFile());
  $('#ly-x-open').addEventListener('click', () => chooseFile());
  $('#ly-import-plan').addEventListener('click', () => chooseFile(true));
  fileInput.addEventListener('change', async () => {
    const expectPlan = planOnly;
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (!expectPlan && /\.(dxf|dwg)$/i.test(file.name)) { $('#ly-site-err').textContent = ''; underlay.importFile(file); return; }
    const reading = ++fileRead;
    const text = await file.text().catch(() => '');
    if (reading !== fileRead) return;
    const errEl = $('#ly-site-err');
    errEl.textContent = '';
    let data;
    try { data = JSON.parse(text); } catch { /* may be KML */ }
    if (expectPlan || data?.ymp === 'pv-inverter-plan') {
      const plan = parseInverterPlan(data);
      if (!plan) { toast(t('ly.plan.invalid')); return; }
      app.setInverterPlan(plan);
      toast(t('ly.plan.imported'));
      return;
    }
    if (data?.ymp === 'layout') {
      clearProjectSession();
      Object.assign(state, projectDefaults());
      loadState(data);
      if (data.underlayData) underlay.adopt(data.underlayData);
      afterLoad();
      if (state.sites.length && !state.aoi) map.fitLonLat(allPoints());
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
  $('#ly-remove-plan').addEventListener('click', () => app.setInverterPlan(null));
  $('#ly-btn-clear').addEventListener('click', () => {
    if (!state.sites.length && !state.zones.length && !state.roads.length) return;
    pushHistory();
    app.layout = null; state.filled = false;
    state.sites = []; state.zones = []; state.roads = []; state.origin = null; state.removed.clear(); state.edits = emptyEdits();
    if (app.mode === 'road') app.setMode('pan');
    app.drawing = null; app.selectedZone = -1; app.selectedSite = -1; app.selectedVertex = null;
    app.renderZones();
    app.siteChanged();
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
    app.selectedZone = -1; app.selectedSite = -1; app.selectedVertex = null; app.layout = null;
    app.renderZones();
    app.recompute(state.filled);
    underlay.sync();
  }

  function clearProjectSession() {
    fileRead++;
    app.cancelCalc();
    clearHistory();
    app.stale = false;
    app.hoverPt = app.dragging = app.eraseBox = null;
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
