/**
 * PV Layout — project sheet preview and print (PDF).
 */
import { renderSheet } from './sheet.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createPrint(app) {
  const { toast, $, state, save, map, aoiMercator } = app;

  /* ── project sheet (print / PDF) ─────────────────────────────────── */
  const printEl = $('#ly-print'), sheetEl = $('#ly-sheet');

  let previewViewport = null, projTimer;
  const view = $('#ly-p-view');       // the whole plot, or what the map shows
  function renderPreview() {
    const d = app.sheetData();
    const r = renderSheet({ ...d, viewport: view.value === 'map' ? previewViewport : null, workArea: aoiMercator() });
    sheetEl.setAttribute('viewBox', `0 0 ${r.W} ${r.H}`);
    sheetEl.setAttribute('width', `${r.W}mm`);
    sheetEl.setAttribute('height', `${r.H}mm`);
    sheetEl.innerHTML = r.svg;
    sheetEl.dataset.page = state.sheet.size.toLowerCase() + (state.sheet.orient === 'portrait' ? 'p' : 'l');
  }
  function openPreview() {
    if (!state.sites.length) { toast(t('ly.err.export')); return false; }
    if (!printEl.hidden) return true;
    map.finishView();
    const [west, north] = map.screenToMerc(0, 0), [east, south] = map.screenToMerc(map.width, map.height);
    previewViewport = map.width > 1 && map.height > 1 ? [west, south, east, north] : null;
    for (const el of printEl.querySelectorAll('[data-proj]')) el.value = state.project[el.dataset.proj] || '';
    $('#ly-p-zone-source').hidden = !state.zones.length;
    view.value = 'site';
    $('#ly-p-size').value = state.sheet.size;
    $('#ly-p-orient').value = state.sheet.orient;
    renderPreview();
    printEl.hidden = false;
    $('#ly-p-print').focus();
    return true;
  }
  function closePreview() {
    clearTimeout(projTimer);
    printEl.hidden = true;
    previewViewport = null;
  }
  function printSheet() {
    clearTimeout(projTimer);
    renderPreview();
    save(true);
    window.print();
  }
  for (const el of printEl.querySelectorAll('[data-proj]')) {
    el.addEventListener('input', () => {
      state.project[el.dataset.proj] = el.value.slice(0, 120);
      save();
      clearTimeout(projTimer); projTimer = setTimeout(renderPreview, 250);
    });
  }
  $('#ly-p-size').addEventListener('change', (e) => { state.sheet.size = e.target.value; save(); renderPreview(); });
  $('#ly-p-orient').addEventListener('change', (e) => { state.sheet.orient = e.target.value; save(); renderPreview(); });
  view.addEventListener('change', renderPreview);
  $('#ly-p-close').addEventListener('click', closePreview);
  $('#ly-p-print').addEventListener('click', printSheet);
  $('#ly-x-print').addEventListener('click', openPreview);
  printEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePreview(); });
  function refreshPreview() { if (!printEl.hidden) renderPreview(); }

  return { openPreview, closePreview, printSheet, refreshPreview };
}
