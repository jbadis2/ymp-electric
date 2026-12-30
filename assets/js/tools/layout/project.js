import { landArea } from './geo.js?v=__BUILD__';
import { parsePoint, parsePointList } from './coord-text.js?v=__BUILD__';
import { parsePlots } from './plots-file.js?v=__BUILD__';
import { boundaryCrosses, createImported } from './imported.js?v=__BUILD__';
import { systemRead } from './source-notes.js?v=__BUILD__';
import { emptyEdits } from './edit.js?v=__BUILD__';
import { hasSavedView } from './state.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createProject(app) {
  const {
    toast, changed, $, fmtSurvey, projectDefaults, state, loadState, save, settleTabs, siteCentre, mapEl, cursorEl, map,
    pushHistory, clearHistory, allPoints, insideAoi, aoiMercator, underlay,
  } = app;
  const { addPlots, moveOnto, refreshSource, forgetSources } = createImported(app);

  function addSite(ring) {
    const r = ring.map((p) => [p[0], p[1]]);
    state.sites.push(r);
    if (!state.origin) state.origin = siteCentre(r);
    app.siteChanged();
    app.select({ kind: 'site', ids: new Set([state.sites.length - 1]) });
    if (boundaryCrosses(r)) toast(t('ly.err.self', { n: state.sites.length }), 5000);
    else toast(t('ly.toast.site', { a: fmtSurvey(landArea(r)) }));
  }

  function goSearch() {
    const err = $('#ly-search-err');
    const p = parsePoint($('#ly-search').value);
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

  const dlg = $('#ly-dlg');
  const dlgText = $('#ly-dlg-text');
  const dlgInfo = $('#ly-dlg-info');
  const dlgParse = () => {
    const r = parsePointList(dlgText.value);
    const parts = [];
    if (r.points.length) parts.push(t('ly.dlg.count', { n: r.points.length, sys: systemRead({ crs: r.sys, by: r.by }) }));
    if (r.broken.length) parts.push(t('ly.dlg.broken', { n: r.broken[0].n, text: r.broken[0].text.slice(0, 40) }));
    dlgInfo.textContent = parts.join(' · ');
    dlgInfo.classList.toggle('bad', r.broken.length > 0);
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
    addPlots({ plots: (r.rings || [r.points]).map((ring) => ({ outer: ring.map((p) => [p.lon, p.lat]), holes: [] })), zones: [], sys: r.sys, by: r.by, also: r.also });
    dlgText.value = '';
  });

  function unread(data) {
    const count = (list) => (Array.isArray(list) ? list.length : 0), from = data.manualElectrical, to = state.manualElectrical;
    return [
      ['ly.sites', count(data.sites) > state.sites.length],
      ['ly.zones', count(data.zones) > state.zones.length],
      ['ly.roads', count(data.roads) > state.roads.length],
      ['ly.p.pv', data.filled === true && Boolean(data.fill) && !state.fill],
      ['ly.ob.section', count(data.storage) > state.storage.length],
      ['ly.manual.title', ['strings', 'inverters', 'substations', 'routes'].some((key) => count(from?.[key]) > count(to[key]))],
    ].filter(([, lost]) => lost).map(([key]) => t(key));
  }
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
    const text = await file.text().catch(() => null);
    if (reading !== fileRead) return;
    const errEl = $('#ly-site-err');
    errEl.textContent = text === null ? t('ly.ul.err.read') : '';
    if (text === null) return;
    let data;
    try { data = JSON.parse(text); } catch { }
    if (data?.ymp === 'layout') {
      const wrong = data.v > 1 ? 'ly.open.newer' : Array.isArray(data.sites) || 'boundary' in data ? '' : 'ly.open.bad';
      if (wrong) { errEl.textContent = t(wrong); return; }
      if (app.hasWork() && !window.confirm(t('ly.open.replace'))) return;
      $('#ly-ul-err').textContent = '';
      clearProjectSession();
      Object.assign(state, projectDefaults());
      loadState(data);
      if (data.underlayData) underlay.adopt(data.underlayData);
      afterLoad();
      if (state.sites.length && !state.aoi && !hasSavedView(data.view)) map.fitLonLat(allPoints());
      const lost = unread(data);
      if (lost.length) toast(`${t('ly.toast.opened')} · ${t('ly.open.part', { list: lost.join(', ') })}`, 9000);
      else toast(t('ly.toast.opened'));
      return;
    }
    const read = parsePlots(text);
    errEl.textContent = read.error ? t(`ly.file.err.${read.error}`, { crs: read.crs }) : addPlots(read, file.name);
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
    const gates = app.siteChanged();
    app.toastDeleted({ ...gone, ...(gates && { objects: { gate: gates } }) });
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

  const tabDialog = $('#ly-tab-dialog');
  function askOtherTab() {
    if (tabDialog.open) return;
    tabDialog.returnValue = '';
    tabDialog.showModal();
  }
  tabDialog.addEventListener('close', () => {
    if (tabDialog.returnValue === 'mine') { settleTabs(true); return; }
    if (tabDialog.returnValue !== 'other') return;
    const data = settleTabs(false);
    clearProjectSession();
    Object.assign(state, projectDefaults());
    loadState(data);
    afterLoad();
    changed({ immediate: true });
  });

  const hasWork = () => Boolean(state.sites.length || state.zones.length || state.roads.length || state.storage.length
    || state.manualElectrical.inverters.length || state.manualElectrical.substations.length);

  function afterLoad() {
    const { lon, lat, z } = state.view;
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
    forgetSources();
    app.stale = false;
    app.selectedZone = app.selectedSite = app.selectedRoad = -1; app.selectedVertex = app.selectedStorage = null;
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

  return { addSite, moveOnto, refreshSource, afterLoad, hasWork, clearProjectSession, askOtherTab };
}
