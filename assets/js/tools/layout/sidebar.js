/**
 * PV Layout — sidebar: sites / zones / roads lists, the numeric inputs, table configuration,
 * alignment, auto pitch and basemap buttons (syncControls).
 */
import { BASEMAPS } from './map.js?v=__BUILD__';
import { landArea } from './geo.js?v=__BUILD__';
import { emptyEdits } from './edit.js?v=__BUILD__';
import { t, parseNum } from '../../i18n.js?v=__BUILD__';
import { NUM_FIELDS, CONFIGS, TABLE_SIZES_TEXT_MAX } from './state.js?v=__BUILD__';
import { tableSizeEntry, tableTotal } from './design-inputs.js?v=__BUILD__';

export function createSidebar(app) {
  const { root, changed, $, F, fmtLen, state, save, form, map, pushHistory } = app;

  const inputs = Object.fromEntries(NUM_FIELDS.map((f) => [f, form.elements[f]]));
  const tableSizes = $('#ly-table-sizes');
  const customButton = root.querySelector('[data-align="custom"]');
  const tableOptions = root.querySelector('.ly-only-tables');

  const tiltRange = $('#ly-tilt-range');
  const configsEl = $('#ly-configs');

  // Table configuration buttons, each with a small drawing of the table cross-section.
  for (const cfg of CONFIGS) {
    const n = Number(cfg[0]), land = cfg[1] === 'L';
    const w = land ? 12 : 7, h = land ? 7 : 12, gap = 1.5;
    const H = n * h + (n - 1) * gap;
    const rects = Array.from({ length: n }, (_, i) => `<rect x="${(16 - w) / 2}" y="${(H - (i + 1) * h - i * gap).toFixed(1)}" width="${w}" height="${h}" rx="1"/>`).join('');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.config = cfg;
    b.innerHTML = `<svg viewBox="0 0 16 ${H.toFixed(1)}" aria-hidden="true">${rects}</svg><b>${cfg}</b>`;
    configsEl.append(b);
  }

  /* ── sites / zones / roads lists ─────────────────────────────────── */
  function deleteSite(i) {
    pushHistory();
    app.boundaryDeleted(...state.sites.splice(i, 1));
    if (!state.sites.length) { state.origin = null; app.layout = null; state.filled = false; state.removed.clear(); state.edits = emptyEdits(); }
    app.select(null);
    const gates = app.siteChanged();
    app.toastDeleted({ sites: 1, ...(gates && { objects: { gate: gates } }) });
  }
  function deleteZone(i) {
    pushHistory();
    app.boundaryDeleted(...state.zones.splice(i, 1));
    app.select(null);
    renderZones();
    app.siteChanged();
    app.toastDeleted({ zones: 1 });
  }
  function deleteRoad(i) {
    pushHistory();
    if (app.mode === 'road') app.setMode('pan');
    state.roads.splice(i, 1);
    app.select(null);
    app.siteChanged();
    app.toastDeleted({ roads: 1 });
  }
  /** A road of the list: selected on the map; once more opens its panel. */
  function pickRoad(i) {
    if (app.mode === 'pan' && app.selectedRoad === i) { app.beginRoad(i); return; }
    if (app.mode !== 'pan') app.setMode('pan');
    app.select({ kind: 'road', ids: new Set([i]) });
    map.fitLonLat(state.roads[i].points, 100, 20);
  }
  function renderZones() {
    const fill1 = (ul, list, sel, name, onSel, onDel) => {
      ul.textContent = '';
      list.forEach((z, i) => {
        const li = document.createElement('li');
        li.className = i === sel ? 'sel' : '';
        const nm = document.createElement('button');
        nm.type = 'button';
        nm.className = 'ly-zone-name';
        const a = landArea(z);
        nm.innerHTML = '<b></b><span></span>';
        nm.querySelector('b').textContent = name(i + 1);
        nm.querySelector('span').textContent = `${F.int.format(Math.round(a))} m²`;
        nm.addEventListener('click', () => { onSel(i); map.fitLonLat(z, 120, 20); });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'ly-zone-del';
        del.title = `${t('ly.del')}: ${name(i + 1)}`;
        del.setAttribute('aria-label', del.title);
        del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        del.addEventListener('click', () => onDel(i));
        li.append(nm, del);
        ul.append(li);
      });
    };
    fill1($('#ly-sites'), state.sites, app.selectedSite, (n) => t('ly.site.n', { n }), (i) => app.select({ kind: 'site', ids: new Set([i]) }), deleteSite);
    fill1($('#ly-zones'), state.zones, app.selectedZone, (n) => t('ly.zone.n', { n }), (i) => app.select({ kind: 'zone', ids: new Set([i]) }), deleteZone);
    const roads = document.createDocumentFragment();
    state.roads.forEach(({ width, offset, shift }, i) => {
      const li = document.createElement('li');
      li.className = i === app.pickedRoad() ? 'sel' : '';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'ly-zone-name';
      const name = document.createElement('b');
      name.textContent = t('ly.road.n', { n: i + 1 });
      const size = document.createElement('span');
      size.textContent = t('ly.road.dimensions', { width: fmtLen(width), offset: fmtLen(offset) })
        + (shift ? ` · ${t('ly.road.shift')} ${fmtLen(shift)}` : '');
      edit.append(name, size);
      edit.addEventListener('click', () => pickRoad(i));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ly-zone-del';
      del.title = `${t('ly.del')}: ${name.textContent}`;
      del.setAttribute('aria-label', del.title);
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      del.addEventListener('click', () => deleteRoad(i));
      li.append(edit, del);
      roads.append(li);
    });
    $('#ly-roads').replaceChildren(roads);
  }

  function syncControls() {
    // an automatic pitch is shown even in the focused field (typing turns Auto off first)
    for (const f of NUM_FIELDS) if (document.activeElement !== inputs[f] || (f === 'pitch' && state.autoPitch)) inputs[f].value = state.inputs[f];
    const tilt = parseNum(state.inputs.tilt);
    if (Number.isFinite(tilt)) tiltRange.value = String(Math.round(tilt));
    for (const b of configsEl.children) b.setAttribute('aria-pressed', String(b.dataset.config === `${state.stack}${state.orient}`));
    for (const b of root.querySelectorAll('[data-table-mode]')) b.setAttribute('aria-pressed', String(b.dataset.tableMode === state.tableMode));
    const tableMode = state.tableMode === 'table';
    const custom = tableMode && state.align === 'custom';
    const align = !tableMode && state.align === 'custom' ? 'grid' : state.align;
    for (const b of root.querySelectorAll('[data-align]')) b.setAttribute('aria-pressed', String(b.dataset.align === align));
    customButton.hidden = !tableMode;
    $('#ly-road-align').setAttribute('aria-pressed', String(state.roadAlign));
    if (document.activeElement !== tableSizes) tableSizes.value = custom ? state.inputs.tableSizes : tableTotal(parseNum(state.inputs.cols), state.stack);
    for (const b of root.querySelectorAll('[data-basemap]')) b.setAttribute('aria-pressed', String(b.dataset.basemap === state.basemap));
    tableOptions.hidden = !tableMode;
    $('#ly-auto-pitch').setAttribute('aria-pressed', String(state.autoPitch && !state.terrainPitch));
    $('#ly-terrain-pitch').setAttribute('aria-pressed', String(state.terrainPitch));
    $('#ly-min-gap').hidden = !state.terrainPitch;
    syncTerrainPitch();
    inputs.pitch.classList.toggle('ly-auto-value', state.autoPitch);     // editable: typing turns Auto off
    const az = parseNum(state.inputs.azimuth);
    $('#ly-compass').querySelector('.ly-compass-arrow').style.transform = `rotate(${Number.isFinite(az) ? az : 0}deg)`;
    $('#ly-attr').textContent = BASEMAPS[state.basemap].attribution;
  }

  /** By slope there is no single pitch: the field shows the range of the fill until a value is typed. */
  function syncTerrainPitch() {
    if (state.terrainPitch) inputs.pitch.value = '';
    inputs.pitch.placeholder = state.terrainPitch ? app.pitchRange() || '—' : '';
  }

  // one field for the size of the tables: several sizes switch the alignment to the given sizes,
  // and one size typed again brings back the alignment there was
  let alignBefore = null;
  function setAlign(align) {
    if (align === 'custom' && state.align !== 'custom') state.inputs.tableSizes = tableTotal(parseNum(state.inputs.cols), state.stack);
    else if (align !== 'custom' && state.align === 'custom') {
      const { cols } = tableSizeEntry(state.inputs.tableSizes.split(/[\s,;]+/)[0] || '', state.stack);
      if (cols) state.inputs.cols = cols;
    }
    state.align = align;
  }
  form.addEventListener('input', (e) => {
    const name = e.target.name;
    if (name === 'tableSizes') {
      const entry = tableSizeEntry(e.target.value.slice(0, TABLE_SIZES_TEXT_MAX), state.stack);
      if ('tableSizes' in entry && state.align !== 'custom') { alignBefore = state.align; state.align = 'custom'; }
      else if ('cols' in entry && state.align === 'custom' && alignBefore) { state.align = alignBefore; alignBefore = null; }
      if (state.align === 'custom') state.inputs.tableSizes = e.target.value.slice(0, TABLE_SIZES_TEXT_MAX);
      else state.inputs.cols = entry.cols;
      app.schedule();
      return;
    }
    if (!NUM_FIELDS.includes(name)) return;
    if (e.target.readOnly) return;
    if (name === 'pitch') state.autoPitch = state.terrainPitch = false;                     // a typed pitch is kept in every mode
    state.inputs[name] = e.target.value.slice(0, 20);
    if (name === 'tilt') { const v = parseNum(e.target.value); if (Number.isFinite(v)) tiltRange.value = String(Math.round(v)); }
    app.schedule();
  });
  form.addEventListener('focusout', (e) => {
    const name = e.target.name;
    if (!NUM_FIELDS.includes(name) || e.target.readOnly) return;
    if (name === 'pitch' && state.terrainPitch) return;
    const v = parseNum(state.inputs[name]);
    if (Number.isFinite(v)) { state.inputs[name] = F.plain.format(v); e.target.value = state.inputs[name]; }
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  tiltRange.addEventListener('input', () => {
    state.inputs.tilt = F.plain.format(Number(tiltRange.value));
    inputs.tilt.value = state.inputs.tilt;
    app.schedule();
  });
  configsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-config]');
    if (!b) return;
    state.stack = Number(b.dataset.config[0]);
    state.orient = b.dataset.config[1];
    app.schedule(true);
  });
  root.addEventListener('click', (e) => {
    const tm = e.target.closest('[data-table-mode]');
    if (tm) { state.tableMode = tm.dataset.tableMode; app.schedule(true); return; }
    const al = e.target.closest('[data-align]');
    if (al) {
      alignBefore = null;
      setAlign(al.dataset.align);
      app.schedule(true);
      if (state.align === 'custom') { syncControls(); tableSizes.focus(); tableSizes.select(); }
      return;
    }
    const bm = e.target.closest('[data-basemap]');
    if (bm) { state.basemap = bm.dataset.basemap; map.setBasemap(state.basemap); syncControls(); save(); changed(); }
  });
  $('#ly-road-align').addEventListener('click', () => {
    state.roadAlign = !state.roadAlign;
    app.schedule(true);
  });
  $('#ly-auto-pitch').addEventListener('click', () => {
    state.autoPitch = state.terrainPitch || !state.autoPitch;
    state.terrainPitch = false;
    app.schedule(true);
  });
  $('#ly-terrain-pitch').addEventListener('click', () => {
    state.autoPitch = state.terrainPitch = !state.terrainPitch;
    app.schedule(true);
  });

  return { deleteSite, deleteZone, deleteRoad, renderZones, syncControls, syncTerrainPitch };
}
