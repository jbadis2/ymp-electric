/**
 * PV Layout — tool module for the YMP Electric shell (contract: see tools/pitch/app.js).
 *
 * A satellite map (Esri World Imagery or the Greek cadastre orthophotos) where
 * the user sets a boundary (drawn, typed in WGS84 / ΕΓΣΑ87, or from a KML /
 * GeoJSON file), adds keep-out zones, and the engine in fill.js fills it with
 * tables of modules. Modules can be removed one by one or with a box.
 * Exports: PNG, DXF in ΕΓΣΑ87, KML, project file (JSON).
 */
import { createMap, BASEMAPS } from './map.js?v=__BUILD__';
import {
  localFrame, lonLatToMerc, mercToLonLat, parsePoint, parsePointList, parseKmlRings, parseGeoJson, wgsToEgsa,
} from './geo.js?v=__BUILD__';
import {
  fill, summary, tableGeom, autoPitch, area, centroid, selfIntersects, edgeLengths, validate, DEFAULTS,
  sitesOverlap, carryRemoved, tableBreakdown,
} from './fill.js?v=__BUILD__';
import { buildLayoutDXF, buildLayoutKML } from './export.js?v=__BUILD__';
import { renderSheet } from './sheet.js?v=__BUILD__';
import {
  emptyEdits, hasEdits, parseEdits, assignIds, applyEdits, moveTables, copyTables, deleteTables, shiftRemoved,
  findConflicts, fitChecker, quadInBox, quadHitsBox,
} from './edit.js?v=__BUILD__';
import { geographicRoads, nearestRoadEdge, parseRoad } from './roads.js?v=__BUILD__';
import { parseElectrical } from './electrical.js?v=__BUILD__';
import { electricalCsv, electricalLayers, solveElectrical } from './electrical-layout.js?v=__BUILD__';
import { createElectricalControls } from './electrical-controls.js?v=__BUILD__';
import { drawElectricalOverlay } from './electrical-overlay.js?v=__BUILD__';
import { createUnderlay } from './underlay.js?v=__BUILD__';
import { assignEditedInverterPlan, assignInverterPlan, inverterColor, inverterPlanPanelCount, parseInverterPlan } from '../inverter-plan.js?v=__BUILD__';
import { t, numberFormat, parseNum } from '../../i18n.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:layout:v1';
const NUM_FIELDS = ['setback', 'keepout', 'modLen', 'modWid', 'wp', 'cols', 'gapTable', 'tilt', 'azimuth', 'gapMod', 'pitch'];
const CONFIGS = ['1P', '2P', '3P', '4P', '1L', '2L', '3L', '4L'];
const URL_KEYS = { setback: 'sb', keepout: 'ko', modLen: 'ml', modWid: 'mw', wp: 'wp', cols: 'nc', gapTable: 'gt', tilt: 'b', azimuth: 'az', gapMod: 'gm', pitch: 'd' };
const GREECE = { lon: 23.9, lat: 38.4, z: 6.6 };
const DEFAULT_ROAD = { width: 4, offset: 0 };

// Map overlay colours: the map is always a dark photo, so these do not follow the theme.
const C = {
  site: '#c8f03c', siteFill: 'rgba(200, 240, 60, 0.07)', zone: '#ff6b5e', zoneFill: 'rgba(255, 90, 75, 0.2)',
  road: '#536069', roadEdge: '#cbd4ce', roadDash: '#edf2ea', roadBand: 'rgba(200, 240, 60, 0.24)',
  mod: '#244579', modEdge: '#a9bfdc', bad: '#ff4d4d',
  halo: 'rgba(10, 11, 10, 0.78)', text: '#ffffff', sel: '#ffe14a',
};

export function createLayoutTool({ root, toast, changed }) {
  const $ = (s) => root.querySelector(s);

  /* ── formatting ──────────────────────────────────────────────────── */
  let F;
  const buildFormatters = () => {
    F = {
      plain: numberFormat(0, 4), m1: numberFormat(1, 1), m2: numberFormat(2, 2), m0: numberFormat(0, 0),
      kwp: numberFormat(2, 2), int: new Intl.NumberFormat(numberFormat(0, 0).resolvedOptions().locale, { maximumFractionDigits: 0 }),
      deg: numberFormat(5, 5), egsa: numberFormat(2, 2), pct: numberFormat(0, 0),
    };
  };
  buildFormatters();
  const fmtLen = (m) => (m >= 100 ? `${F.m1.format(m)} m` : `${F.m2.format(m)} m`);
  const fmtArea = (a) => `${F.int.format(Math.round(a))} m² · ${F.m2.format(a / 1000)} ${t('ly.stremma')}`;

  /* ── state ───────────────────────────────────────────────────────── */
  const defaultInputs = () => {
    const out = {};
    for (const f of NUM_FIELDS) out[f] = F.plain.format(DEFAULTS[f]);
    return out;
  };
  const projectDefaults = () => ({
    view: { ...GREECE },
    basemap: 'esri',
    sites: [],               // boundaries (fields, roofs): [[[lon, lat]]]
    zones: [],               // [[[lon, lat]]]
    roads: [],               // [{ points: [[lon, lat]], width, offset }]
    origin: null,            // [lon, lat] of the local plane (fixed while the boundary is edited)
    inputs: defaultInputs(),
    orient: DEFAULTS.orient, stack: DEFAULTS.stack, tableMode: DEFAULTS.tableMode, align: DEFAULTS.align,
    autoPitch: DEFAULTS.autoPitch,
    filled: false,
    inverterPlan: null,
    electrical: parseElectrical(),
    removed: new Set(),
    edits: emptyEdits(),     // manual table edits on top of the fill (edit.js)
    pin: null,
    aoi: null,               // work area [west, south, east, north] or null
    project: {},             // sheet title block: name, client, location, designer, model, dwg, rev, date
    sheet: { size: 'A3', orient: 'landscape' },
    underlay: null,          // DXF underlay { id, name }; the drawing itself is in IndexedDB (underlay.js)
  });
  const state = projectDefaults();
  const PROJ_KEYS = ['name', 'client', 'location', 'designer', 'model', 'dwg', 'rev', 'date', 'siteSource', 'zoneSource'];

  function loadState(s) {
    if (!s || typeof s !== 'object') return;
    const ring = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      ? r.map((p) => [Number(p[0]), Number(p[1])]) : null;
    if (s.view && Number.isFinite(s.view.lon) && Number.isFinite(s.view.lat) && Number.isFinite(s.view.z)) state.view = { lon: s.view.lon, lat: s.view.lat, z: s.view.z };
    if (BASEMAPS[s.basemap]) state.basemap = s.basemap;
    state.sites = Array.isArray(s.sites) ? s.sites.map(ring).filter(Boolean) : (ring(s.boundary) ? [ring(s.boundary)] : []);
    state.zones = Array.isArray(s.zones) ? s.zones.map(ring).filter(Boolean) : [];
    state.origin = Array.isArray(s.origin) && s.origin.every(Number.isFinite) ? [s.origin[0], s.origin[1]] : null;
    if (state.sites.length && !state.origin) state.origin = siteCentre(state.sites[0]);
    for (const f of NUM_FIELDS) if (typeof s.inputs?.[f] === 'string') state.inputs[f] = s.inputs[f].slice(0, 20);
    if (s.orient === 'P' || s.orient === 'L') state.orient = s.orient;
    if (Number.isInteger(s.stack) && s.stack >= 1 && s.stack <= 4) state.stack = s.stack;
    if (s.tableMode === 'table' || s.tableMode === 'row') state.tableMode = s.tableMode;
    if (s.align === 'grid' || s.align === 'free' || s.align === 'opt') state.align = s.align;
    if (typeof s.autoPitch === 'boolean') state.autoPitch = s.autoPitch;
    state.inverterPlan = parseInverterPlan(s.inverterPlan);
    state.electrical = parseElectrical(s.electrical);
    const roads = Array.isArray(s.roads) ? s.roads.map(parseRoad) : [];
    state.roads = roads.filter(Boolean);
    state.filled = s.filled === true && state.roads.length === roads.length;
    state.removed = new Set(Array.isArray(s.removed) ? s.removed.filter((k) => typeof k === 'string').slice(0, 200000) : []);
    state.edits = parseEdits(s.edits);
    state.pin = Array.isArray(s.pin) && s.pin.every(Number.isFinite) ? s.pin : null;
    state.aoi = Array.isArray(s.aoi) && s.aoi.length === 4 && s.aoi.every(Number.isFinite)
      && s.aoi[0] < s.aoi[2] && s.aoi[1] < s.aoi[3] ? [...s.aoi] : null;
    state.project = {};
    for (const k of PROJ_KEYS) if (typeof s.project?.[k] === 'string') state.project[k] = s.project[k].slice(0, 120);
    if (s.sheet && ['A3', 'A4'].includes(s.sheet.size)) state.sheet.size = s.sheet.size;
    if (s.sheet && ['landscape', 'portrait'].includes(s.sheet.orient)) state.sheet.orient = s.sheet.orient;
    state.underlay = typeof s.underlay?.id === 'string' ? { id: s.underlay.id.slice(0, 60), name: String(s.underlay.name ?? '').slice(0, 200) } : null;
  }
  const snapshot = () => ({
    ymp: 'layout', v: 1,
    view: state.view, basemap: state.basemap, sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin,
    inputs: state.inputs, orient: state.orient, stack: state.stack, tableMode: state.tableMode, align: state.align,
    autoPitch: state.autoPitch, filled: state.filled, removed: [...state.removed], edits: state.edits, pin: state.pin,
    inverterPlan: state.inverterPlan, electrical: state.electrical,
    project: state.project, sheet: state.sheet, aoi: state.aoi, underlay: state.underlay,
  });
  try { loadState(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch { /* defaults */ }
  let saveTimer = null;
  const writeSnapshot = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot())); } catch { /* full or blocked */ }
  };
  const save = (immediate = false) => {
    if (immediate) writeSnapshot();
    else {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(writeSnapshot, 300);
    }
  };
  window.addEventListener('pagehide', () => { if (saveTimer !== null) writeSnapshot(); });

  function siteCentre(ring) {
    const lon0 = ring.reduce((s, p) => s + p[0], 0) / ring.length, lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const f = localFrame(lon0, lat0);
    const [cx, cy] = centroid(ring.map(([lon, lat]) => f.toLocal(lon, lat)));
    return f.toLonLat(cx, cy);
  }

  /* ── DOM ─────────────────────────────────────────────────────────── */
  const form = $('#ly-form');
  const inputs = Object.fromEntries(NUM_FIELDS.map((f) => [f, form.elements[f]]));
  const out = {
    kwp: $('#ly-out-kwp'), modules: $('#ly-out-modules'), tables: $('#ly-out-tables'), rows: $('#ly-out-rows'),
    gcr: $('#ly-out-gcr'), gap: $('#ly-out-gap'), area: $('#ly-out-area'), msg: $('#ly-msg'),
    removed: $('#ly-removed'), removedN: $('#ly-removed-n'), dims: $('#ly-table-dims'),
  };
  const mapEl = $('#ly-map');
  const aoiTool = $('.ly-tool[data-mode="aoi"]');
  const aoiActions = $('#ly-aoi-actions');
  const aoiConfirm = $('#ly-aoi-confirm');
  const roadPanel = $('#ly-road-panel');
  const roadWidth = $('#ly-road-width');
  const roadOffset = $('#ly-road-offset');
  const roadFinish = $('#ly-road-finish');
  const roadErr = $('#ly-road-err');
  const roadButton = $('#ly-btn-road');
  const statusMsg = $('#ly-status-msg');
  const cursorEl = $('#ly-cursor');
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

  /* ── map ─────────────────────────────────────────────────────────── */
  let mode = 'pan';
  let drawing = null;        // [[lon, lat]] while drawing a boundary, zone or road
  let roadEdit = -1;
  let measure = null;        // { pts: [[lon, lat]], done } — the ruler
  let hoverPt = null;
  let dragging = null;       // { kind: 'vertex', ring, index } | { kind: 'mid', ring, index }
  let eraseBox = null;       // { x0, y0, x1, y1, restore }
  let aoiBox = null;         // { x0, y0, x1, y1 } while dragging a work area
  let aoiDraft = null;       // work area drawn on the map, awaiting confirmation
  let selectedZone = -1;
  let selectedVertex = null;  // { ring: 's<i>' (site) | zone index, index }
  let selectedSite = -1;
  let stale = false;         // inputs changed since the last fill
  let layout = null;         // { result, mods: [{ key, m: Float64Array(8) }], tabs: [Float64Array(8)], frame }
  let layoutBase = null;     // the fill before the manual edits: { tables (with ids), geom, frame, params, fits }
  let selection = new Set(); // ids of the selected tables (mode 'select')
  let selBox = null;         // { x0, y0, x1, y1, add } while dragging a selection box
  let tableDrag = null;      // { start: [lon, lat], d: [mx, my] Mercator, grab, targets } while dragging tables
  let cmd = null;            // { kind: 'move' | 'copy' | 'paste', ids, base: [lon, lat] | null }
  let clipboard = null;      // { ids, base: [lon, lat] } after Ctrl+C
  let spaceDown = false;     // Space held: dragging pans
  let electricalDrag = null;
  let electricalSolution = solveElectrical({ project: parseElectrical() });
  let electricalDrawing = electricalLayers(electricalSolution, state.electrical.visible);

  const map = createMap(mapEl, {
    onRender: (ctx, m) => drawOverlay(ctx, m, false),
    onView: (m) => {
      const [lon, lat] = m.center();
      state.view = { lon, lat, z: m.zoom };
      updateScale();
      save();
    },
    handler: {
      down: onDown, drag: onDrag, up: onUp, cancel: onCancel, click: onClick, dblclick: onDblClick, hover: onHover, context: onContext,
      leave: () => { hoverPt = null; cursorEl.textContent = ''; map.redraw(); },
    },
  });
  // DXF underlay (topographic drawing): drawing, snapping, picking a polyline as a site / zone, its panel
  const underlay = createUnderlay({
    root, map, mapEl, toast,
    getMeta: () => state.underlay,
    setMeta: (meta) => { state.underlay = meta; save(); },
    begin: () => setMode('pan'),
    status: (text) => { statusMsg.textContent = text; },
    onPick: (ring, kind) => {
      pushHistory();
      if (kind === 'site') addSite(ring);
      else { state.zones.push(ring); selectedZone = state.zones.length - 1; selectedSite = -1; siteChanged(); }
    },
  });
  const electricalControls = createElectricalControls({
    root, map, toast, length: fmtLen, format: (n) => F.plain.format(n),
    context: () => ({
      project: state.electrical, plan: state.inverterPlan, solution: electricalSolution, stale,
      frame: layout?.frame || localFrame(...(state.origin || state.electrical.axis?.[0] || state.electrical.acPoint || map.center())),
    }),
    commit: (next, history = true) => {
      if (history) pushHistory();
      state.electrical = parseElectrical(next);
      if (history) refreshElectrical();
      else {
        electricalDrawing = electricalLayers(electricalSolution, state.electrical.visible);
        electricalControls.refresh();
      }
      map.redraw();
      save();
    },
    begin: () => { setMode('electrical'); mapEl.focus(); },
    end: () => { setMode('pan'); mapEl.focus(); },
    status: (text) => { statusMsg.textContent = text; },
    redraw: () => map.redraw(),
  });
  function refreshElectrical() {
    electricalSolution = solveElectrical({
      project: state.electrical, plan: state.inverterPlan, layout, removed: state.removed, origin: state.origin, stale,
    });
    electricalDrawing = electricalLayers(electricalSolution, state.electrical.visible);
    electricalControls.refresh();
  }

  /* ── undo / redo (geometry and removed modules) ──────────────────── */
  const undoStack = [], redoStack = [];
  const geomState = () => JSON.stringify({ b: state.sites, z: state.zones, roads: state.roads, o: state.origin, r: [...state.removed], e: state.edits, el: state.electrical });
  function pushHistory() {
    undoStack.push(geomState());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    syncHistory();
  }
  function restoreGeom(from, to) {
    if (!from.length) return;
    const before = JSON.parse(geomState());
    to.push(geomState());
    const g = JSON.parse(from.pop());
    state.sites = g.b; state.zones = g.z; state.roads = g.roads; state.origin = g.o; state.removed = new Set(g.r);
    state.edits = parseEdits(g.e);
    state.electrical = parseElectrical(g.el);
    selectedVertex = null; selectedZone = -1; selectedSite = -1; drawing = null;
    cmd = null; tableDrag = null; selBox = null;
    if (mode === 'road' || mode === 'electrical') setMode('pan');
    if (JSON.stringify(before.e) !== JSON.stringify(g.e)) rebuildLayout();
    if (JSON.stringify(before.roads) !== JSON.stringify(g.roads)) roadsChanged();
    else if (JSON.stringify(before.b) === JSON.stringify(g.b) && JSON.stringify(before.z) === JSON.stringify(g.z)) afterEdit();
    else siteChanged();
    syncHistory();
  }
  const undo = () => restoreGeom(undoStack, redoStack);
  const redo = () => restoreGeom(redoStack, undoStack);
  function syncHistory() {
    $('#ly-undo').disabled = !undoStack.length;
    $('#ly-redo').disabled = !redoStack.length;
  }
  $('#ly-undo').addEventListener('click', undo);
  $('#ly-redo').addEventListener('click', redo);

  /* ── geometry helpers ────────────────────────────────────────────── */
  const ringRef = (r) => (typeof r === 'string' ? state.sites[Number(r.slice(1))] : state.zones[r]);
  const scr = (lon, lat) => map.lonLatToScreen(lon, lat);
  function hitHandle(pt) {
    const rings = [];
    state.sites.forEach((b, i) => rings.push([`s${i}`, b]));
    state.zones.forEach((z, i) => rings.push([i, z]));
    for (const [r, ring] of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = scr(...ring[i]);
        if (Math.hypot(x - pt.sx, y - pt.sy) < 9) return { kind: 'vertex', ring: r, index: i };
      }
    }
    for (const [r, ring] of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = scr(...ring[i]), [x2, y2] = scr(...ring[(i + 1) % ring.length]);
        if (Math.hypot(x2 - x1, y2 - y1) < 40) continue;
        if (Math.hypot((x1 + x2) / 2 - pt.sx, (y1 + y2) / 2 - pt.sy) < 8) return { kind: 'mid', ring: r, index: i };
      }
    }
    return null;
  }
  const inQuad = (mx, my, q) => {
    let c = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = q[i * 2], yi = q[i * 2 + 1], xj = q[j * 2], yj = q[j * 2 + 1];
      if ((yi > my) !== (yj > my) && mx < ((xj - xi) * (my - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  function moduleAt(pt) {
    if (!layout) return null;
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (const md of layout.mods) if (!state.removed.has(md.key) && inQuad(mx, my, md.m)) return md;
    return null;
  }
  /* Tables on the map: layout.tq[i] = { id, q, box } (Mercator), in the order of layout.result.tables. */
  const liveTable = (i) => layout.result.tables[i].modules.some((md) => !state.removed.has(md.key));
  function tableAt(pt) {
    if (!layout) return null;
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (let i = layout.tq.length - 1; i >= 0; i--) {
      const { id, q, box } = layout.tq[i];
      if (mx < box[0] || mx > box[2] || my < box[1] || my > box[3]) continue;
      if (inQuad(mx, my, q) && liveTable(i)) return id;
    }
    return null;
  }
  /** Tables in a screen box: left → right only those fully inside (window), right → left those touched (crossing). */
  function tablesInBox(b) {
    const [x0, y1] = map.screenToMerc(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1));
    const [x1, y0] = map.screenToMerc(Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
    const box = [x0, y0, x1, y1], window = b.x1 >= b.x0;
    const out = [];
    layout.tq.forEach(({ id, q }, i) => { if ((window ? quadInBox(q, box) : quadHitsBox(q, box)) && liveTable(i)) out.push(id); });
    return out;
  }
  function setSelection(ids) {
    selection = new Set(ids);
    syncEditUi();
    map.redraw();
  }
  /** Map Mercator offset → local metres, at the given lon/lat. */
  function localDelta(fromLL, toLL) {
    const f = layout.frame;
    const [ax, ay] = f.toLocal(...fromLL), [bx, by] = f.toLocal(...toLL);
    return [bx - ax, by - ay];
  }
  /** One edit command: an undo step, the new edits, the removed modules following the tables. */
  function commitEdit(next, removed = state.removed) {
    pushHistory();
    state.edits = next;
    state.removed = removed;
    rebuildLayout();
    afterEdit();
  }
  const selectedTables = () => (layout ? layout.result.tables.filter((tb) => selection.has(tb.id)) : []);
  function moveSelection(d) {
    if (!selection.size || Math.hypot(d[0], d[1]) < 1e-6) return;
    commitEdit(moveTables(state.edits, [...selection], d), shiftRemoved(state.removed, selectedTables(), d));
  }
  function copySelection(d, ids = [...selection]) {
    if (!ids.length) return [];
    const want = new Set(ids), src = layout.result.tables.filter((tb) => want.has(tb.id));
    const r = copyTables(state.edits, ids, d);
    commitEdit(r.edits, shiftRemoved(state.removed, src, d, true));
    return r.ids;
  }
  function deleteSelection() {
    if (!selection.size) return;
    // the removed modules of deleted tables go too: nothing of them is left
    const removed = new Set(state.removed);
    for (const tb of selectedTables()) for (const md of tb.modules) removed.delete(md.key);
    const ids = [...selection];
    selection = new Set();
    commitEdit(deleteTables(state.edits, ids), removed);
  }
  /** Arrow keys: 0.1 m (Shift 1 m) along the rows (←/→) or across them (↑/↓ towards the back). */
  function nudge(key, big) {
    const s = big ? 1 : 0.1, A = ((layout?.params.azimuth || 0) * Math.PI) / 180;
    const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    moveSelection([u * r[0] + v * b[0], u * r[1] + v * b[1]]);
  }
  function startCmd(kind) {
    if (!layout) return;
    if (kind === 'paste') {
      if (!clipboard) return;
      if (mode !== 'select') setMode('select');
      cmd = { kind, ids: clipboard.ids, base: clipboard.base };
    } else {
      if (!selection.size) return;
      cmd = { kind, ids: [...selection], base: null };
    }
    tableDrag = null; selBox = null;
    syncEditUi();
    map.redraw();
  }
  function endCmd() {
    cmd = null;
    syncEditUi();
    map.redraw();
  }
  /** A point of a move / copy command picked on the map (snapped as the ruler). */
  function cmdPoint(pt) {
    const s = snapPt(pt);
    const ll = [s.lon, s.lat];
    if (!cmd.base) { cmd.base = ll; syncEditUi(); map.redraw(); return; }
    const d = localDelta(cmd.base, ll);
    if (cmd.kind === 'move') { moveSelection(d); endCmd(); }
    else if (cmd.kind === 'copy') copySelection(d, cmd.ids);         // more copies until Esc
    else { const made = copySelection(d, cmd.ids); endCmd(); setSelection(made); }
  }
  function copyToClipboard() {
    const tbs = selectedTables();
    if (!tbs.length) return;
    // base point: the lower-left corner of the selection, as AutoCAD
    let x = Infinity, y = Infinity;
    for (const tb of tbs) for (const [cx, cy] of tb.corners) { x = Math.min(x, cx); y = Math.min(y, cy); }
    clipboard = { ids: tbs.map((tb) => tb.id), base: layout.frame.toLonLat(x, y) };
  }
  /** Snap targets for dragging tables: corners and edges of the other tables, site and zone corners (screen px). */
  function dragTargets() {
    const pts = [], segs = [];
    const W = map.width, H = map.height;
    const on = (x, y) => x > -50 && x < W + 50 && y > -50 && y < H + 50;
    for (const ring of [...state.sites, ...state.zones]) for (const [lon, lat] of ring) { const [x, y] = scr(lon, lat); if (on(x, y)) pts.push(x, y); }
    if (layout) {
      layout.tq.forEach(({ id, q }, i) => {
        if (selection.has(id)) return;
        const s = [];
        for (let k = 0; k < 4; k++) s.push(...map.mercToScreen(q[k * 2], q[k * 2 + 1]));
        if (!s.some((v, k) => (k % 2 ? v > -50 && v < H + 50 : v > -50 && v < W + 50)) || !liveTable(i)) return;
        pts.push(...s);
        segs.push(s);
      });
    }
    return { pts, segs };
  }
  /** Screen offset of a table drag, snapped: a corner of the grabbed table onto a corner, or else onto an edge. */
  function snapDrag(dx, dy) {
    const { grab, targets } = tableDrag;
    let best = null, bd = 10;
    for (let k = 0; k < 8; k += 2) {
      const x = grab[k] + dx, y = grab[k + 1] + dy;
      for (let i = 0; i < targets.pts.length; i += 2) {
        const d = Math.hypot(targets.pts[i] - x, targets.pts[i + 1] - y);
        if (d < bd) { bd = d; best = [dx + targets.pts[i] - x, dy + targets.pts[i + 1] - y]; }
      }
    }
    if (best) return { d: best, snapped: true };
    bd = 7;
    for (let k = 0; k < 8; k += 2) {
      const x = grab[k] + dx, y = grab[k + 1] + dy;
      for (const s of targets.segs) {
        for (let e = 0; e < 8; e += 2) {
          const ax = s[e], ay = s[e + 1], bx = s[(e + 2) % 8], by = s[(e + 3) % 8];
          const ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy;
          if (!L2) continue;
          const tt = ((x - ax) * ux + (y - ay) * uy) / L2;
          if (tt < 0 || tt > 1) continue;
          const px = ax + tt * ux, py = ay + tt * uy, d = Math.hypot(px - x, py - y);
          if (d < bd) { bd = d; best = [dx + px - x, dy + py - y]; }
        }
      }
    }
    return best ? { d: best, snapped: true } : { d: [dx, dy], snapped: false };
  }
  const zoneAt = (pt) => ringAt(pt, state.zones);
  const siteAt = (pt) => ringAt(pt, state.sites);
  function ringAt(pt, list) {
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i].map(([lon, lat]) => lonLatToMerc(lon, lat));
      let c = false;
      for (let a = 0, b = q.length - 1; a < q.length; b = a++) {
        if ((q[a][1] > my) !== (q[b][1] > my) && mx < ((q[b][0] - q[a][0]) * (my - q[a][1])) / (q[b][1] - q[a][1]) + q[a][0]) c = !c;
      }
      if (c) return i;
    }
    return -1;
  }

  /* ── pointer handling ────────────────────────────────────────────── */
  function onDown(pt) {
    mapEl.focus({ preventScroll: true });
    if (spaceDown) return false;               // Space + drag pans in every mode
    if (mode === 'select') {
      if (cmd || !layout) return false;          // during Move / Copy a drag pans, a click picks a point
      const id = tableAt(pt);
      if (!id) {
        if (pt.e.pointerType === 'touch') return false;
        selBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: pt.e.shiftKey };
        return true;
      }
      const tq = layout.tq.find((x) => x.id === id);
      const grab = [];
      for (let k = 0; k < 4; k++) grab.push(...map.mercToScreen(tq.q[k * 2], tq.q[k * 2 + 1]));
      tableDrag = { id, sx: pt.sx, sy: pt.sy, start: [pt.lon, pt.lat], grab, targets: null, sd: [0, 0], shift: pt.e.shiftKey };
      return true;
    }
    if (!insideAoi(pt.lon, pt.lat)) return false;
    if (mode === 'erase') { eraseBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, restore: pt.e.shiftKey }; return true; }
    if (mode === 'aoi') { aoiBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy }; return true; }
    if (mode === 'pan') {
      if (state.inverterPlan) {
        const inverter = electricalControls.hitInverter(pt);
        if (inverter >= 0) { electricalDrag = { inverter, point: null }; return true; }
      }
      const h = hitHandle(pt);
      if (h) {
        // Ctrl (⌘) + drag on a corner: a new corner comes out of it
        dragging = h.kind === 'vertex' && (pt.e.ctrlKey || pt.e.metaKey) ? { ...h, kind: 'dup', sx: pt.sx, sy: pt.sy } : h;
        return true;
      }
    }
    return false;
  }
  function onDrag(pt) {
    if (electricalDrag) {
      const point = [pt.lon, pt.lat];
      electricalDrag.point = insideAoi(...point) ? point : null;
      map.redraw();
      return;
    }
    if (selBox) { selBox.x1 = pt.sx; selBox.y1 = pt.sy; map.redraw(); return; }
    if (tableDrag) {
      if (!tableDrag.targets) {
        // the grabbed table joins the selection; the whole selection moves
        if (!selection.has(tableDrag.id)) setSelection(tableDrag.shift ? [...selection, tableDrag.id] : [tableDrag.id]);
        tableDrag.targets = dragTargets();
      }
      const s = snapDrag(pt.sx - tableDrag.sx, pt.sy - tableDrag.sy);
      tableDrag.sd = s.d;
      tableDrag.snapped = s.snapped;
      map.redraw();
      return;
    }
    if (eraseBox) { eraseBox.x1 = pt.sx; eraseBox.y1 = pt.sy; map.redraw(); return; }
    if (aoiBox) { aoiBox.x1 = pt.sx; aoiBox.y1 = pt.sy; map.redraw(); return; }
    if (!dragging) return;
    const ring = ringRef(dragging.ring);
    if (!dragging.pushed) { pushHistory(); dragging.pushed = true; }
    if (dragging.kind === 'mid') {
      ring.splice(dragging.index + 1, 0, [pt.lon, pt.lat]);
      dragging = { kind: 'vertex', ring: dragging.ring, index: dragging.index + 1, pushed: true };
    } else if (dragging.kind === 'dup') {
      // insert on the side the drag heads to: towards the next or the previous corner
      const i = dragging.index, n = ring.length;
      const [cx, cy] = scr(...ring[i]), [nx, ny] = scr(...ring[(i + 1) % n]), [px, py] = scr(...ring[(i - 1 + n) % n]);
      const dx = pt.sx - dragging.sx, dy = pt.sy - dragging.sy;
      const cos = (ax, ay) => (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
      const at = cos(nx - cx, ny - cy) >= cos(px - cx, py - cy) ? i + 1 : i;
      ring.splice(at, 0, [pt.lon, pt.lat]);
      dragging = { kind: 'vertex', ring: dragging.ring, index: at, pushed: true };
    } else if (insideAoi(pt.lon, pt.lat)) ring[dragging.index] = [pt.lon, pt.lat];
    selectedVertex = { ring: dragging.ring, index: dragging.index };
    map.redraw();
  }
  function onCancel() {
    electricalDrag = null;
    eraseBox = null;
    aoiBox = null;
    selBox = null;
    tableDrag = null;
    if (dragging?.pushed) siteChanged();
    dragging = null;
    map.redraw();
  }
  function deleteVertex(v) {
    const ring = v && ringRef(v.ring);
    if (!ring || ring.length <= 3) return false;
    pushHistory();
    ring.splice(v.index, 1);
    selectedVertex = null;
    siteChanged();
    return true;
  }
  /** End of a table drag: the destination of the grabbed point → one move. */
  const dragEnd = () => map.screenToLonLat(tableDrag.sx + tableDrag.sd[0], tableDrag.sy + tableDrag.sd[1]);
  function onUp(pt, moved) {
    if (electricalDrag) {
      const { inverter } = electricalDrag;
      electricalDrag = null;
      if (moved) {
        const point = [pt.lon, pt.lat];
        if (insideAoi(...point)) electricalControls.lockPosition(point, inverter);
        electricalControls.setSelection(inverter);
      }
      map.redraw();
      return;
    }
    if (selBox) {
      const b = selBox;
      selBox = null;
      if (moved && layout) {
        const ids = tablesInBox(b);
        setSelection(b.add ? [...selection, ...ids] : ids);
      } else if (!b.add) setSelection([]);
      map.redraw();
      return;
    }
    if (tableDrag) {
      const td = tableDrag;
      if (!moved || !td.targets) {
        tableDrag = null;
        if (td.shift) {
          const s = new Set(selection);
          if (s.has(td.id)) s.delete(td.id); else s.add(td.id);
          setSelection(s);
        } else setSelection([td.id]);
        return;
      }
      const to = dragEnd();
      tableDrag = null;
      moveSelection(localDelta(td.start, to));
      map.redraw();
      return;
    }
    if (aoiBox) {
      const { x0, y0 } = aoiBox;
      aoiBox = null;
      const x1 = Math.max(0, Math.min(map.width, pt.sx)), y1 = Math.max(0, Math.min(map.height, pt.sy));
      if (moved && Math.abs(x1 - x0) > 30 && Math.abs(y1 - y0) > 30) {
        const [w, n] = map.screenToLonLat(Math.min(x0, x1), Math.min(y0, y1));
        const [e, s] = map.screenToLonLat(Math.max(x0, x1), Math.max(y0, y1));
        aoiDraft = [w, s, e, n];
        aoiConfirm.disabled = false;
      }
      map.redraw();
      return;
    }
    if (eraseBox) {
      if (moved && layout) {
        pushHistory();
        const x0 = Math.min(eraseBox.x0, eraseBox.x1), x1 = Math.max(eraseBox.x0, eraseBox.x1);
        const y0 = Math.min(eraseBox.y0, eraseBox.y1), y1 = Math.max(eraseBox.y0, eraseBox.y1);
        for (const md of layout.mods) {
          const [sx, sy] = map.mercToScreen((md.m[0] + md.m[4]) / 2, (md.m[1] + md.m[5]) / 2);
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
            if (eraseBox.restore) state.removed.delete(md.key); else state.removed.add(md.key);
          }
        }
        afterEdit();
      }
      eraseBox = null;
      map.redraw();
      return;
    }
    if (dragging) {
      dragging = null;
      if (moved) siteChanged();
    }
  }
  /*
   * Snap for every drawing tool: corners first (sites, zones, roads, trenches,
   * inverter line, AC panel, the line being drawn and, zoomed in, table corners)
   * within 12 px, then the nearest point on a site / zone edge or trench within 9 px.
   */
  function snapPt(pt) {
    let best = null, bd = 12;
    const tryLL = (lon, lat) => { const [x, y] = scr(lon, lat); const d = Math.hypot(x - pt.sx, y - pt.sy); if (d < bd) { bd = d; best = [lon, lat]; } };
    const el = state.electrical || {};
    const lines = [...state.sites, ...state.zones, ...state.roads.map(({ points }) => points), ...(el.trenches || []),
      ...(el.axis ? [el.axis] : []), ...(el.acPoint ? [[el.acPoint]] : []), ...(drawing?.length ? [drawing] : [])];
    for (const r of lines) for (const [lon, lat] of r) tryLL(lon, lat);
    if (layout && Math.min(layout.result.geom.mw, layout.result.geom.ml) / map.metresPerPixel() > 4) {
      for (const q of (state.removed.size ? layout.mods.filter((md) => !state.removed.has(md.key)).map((md) => md.m) : layout.tabs)) {
        for (let i = 0; i < 4; i++) {
          const [x, y] = map.mercToScreen(q[i * 2], q[i * 2 + 1]);
          const d = Math.hypot(x - pt.sx, y - pt.sy);
          if (d < bd) { bd = d; best = mercToLonLat(q[i * 2], q[i * 2 + 1]); }
        }
      }
    }
    const uc = underlay.snapCorner(pt, bd);      // DXF underlay vertices and survey points
    if (uc) { bd = uc.d; best = [uc.lon, uc.lat]; }
    if (!best) {
      let ed = 9;
      const edges = (r, closed) => {
        const q = r.map(([lon, lat]) => scr(lon, lat));
        for (let i = 0; i + (closed ? 0 : 1) < q.length; i++) {
          const [ax, ay] = q[i], [bx, by] = q[(i + 1) % q.length], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
          if (!l2) continue;
          const k = Math.max(0, Math.min(1, ((pt.sx - ax) * vx + (pt.sy - ay) * vy) / l2));
          const x = ax + k * vx, y = ay + k * vy, d = Math.hypot(x - pt.sx, y - pt.sy);
          if (d < ed) { ed = d; best = [x, y]; }
        }
      };
      for (const r of [...state.sites, ...state.zones]) if (r.length > 2) edges(r, true);
      for (const r of el.trenches || []) edges(r, false);
      const ue = underlay.snapEdge(pt, ed);
      if (ue) { ed = ue.d; best = [ue.sx, ue.sy]; }
      if (best) return { ...mercToLL(map.screenToMerc(...best)), sx: best[0], sy: best[1], snapped: true, edge: true };
    }
    if (!best) return { lon: pt.lon, lat: pt.lat, sx: pt.sx, sy: pt.sy, snapped: false };
    const [sx, sy] = scr(...best);
    return { lon: best[0], lat: best[1], sx, sy, snapped: true };
  }
  const mercToLL = ([x, y]) => { const [lon, lat] = mercToLonLat(x, y); return { lon, lat }; };
  /** Snap marker: a square on a corner, a diamond on an edge. */
  function drawSnap(ctx, s) {
    if (!s?.snapped) return;
    ctx.save();
    ctx.translate(s.sx, s.sy);
    if (s.edge) ctx.rotate(Math.PI / 4);
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.strokeRect(-6, -6, 12, 12);
    ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.strokeRect(-6, -6, 12, 12);
    ctx.restore();
  }
  /** The hover / click point after snapping, for the drawing tools. */
  const snapDraw = (pt) => (pt ? { ...pt, ...snapPt(pt) } : pt);
  function snapRoadPoint(pt) {
    const [x, y] = map.screenToMerc(pt.sx, pt.sy);
    const [nearX] = map.screenToMerc(pt.sx + 12, pt.sy);
    const hit = nearestRoadEdge([x, y], roadSnapSites, nearX - x);
    if (!hit) return null;
    const point = mercToLonLat(...hit.point);
    return insideAoi(...point) ? point : null;
  }
  function onClick(pt) {
    if (underlay.click(pt)) return;              // picking a DXF polyline as a site / zone
    if (mode === 'electrical') { electricalControls.click(snapDraw(pt), insideAoi); return; }
    if (mode === 'road') {
      if (roadEdit < 0) {
        const s = snapPt(pt);
        const point = (!s.snapped || s.edge) && snapRoadPoint(pt) || [s.lon, s.lat];
        if (!insideAoi(...point)) return;
        const last = drawing[drawing.length - 1];
        if (last?.[0] === point[0] && last[1] === point[1]) return;
        drawing.push(point);
        syncRoadPanel();
        map.redraw();
      }
      return;
    }
    if (mode === 'select') { if (cmd) cmdPoint(pt); return; }
    if (mode === 'aoi' || !insideAoi(pt.lon, pt.lat)) return;
    if (mode === 'pan' && state.inverterPlan) {
      const inverter = electricalControls.hitInverter(pt);
      if (inverter >= 0) { electricalControls.setSelection(inverter); return; }
    }
    if (mode === 'measure') {
      const s = snapPt(pt);
      if (!measure || measure.done) measure = { pts: [], done: false };
      measure.pts.push([s.lon, s.lat]);
      map.redraw();
      return;
    }
    if (mode === 'draw' || mode === 'zone') {
      if (!drawing) drawing = [];
      if (drawing.length >= 3) {
        const [fx, fy] = scr(...drawing[0]);
        if (Math.hypot(fx - pt.sx, fy - pt.sy) < 10) { finishDrawing(); return; }
      }
      const s = snapPt(pt);
      drawing.push([s.lon, s.lat]);
      map.redraw();
      return;
    }
    if (mode === 'erase') {
      const md = moduleAt(pt);
      if (md) {
        pushHistory();
        if (state.removed.has(md.key)) state.removed.delete(md.key); else state.removed.add(md.key);
        afterEdit();
      }
      return;
    }
    const h = hitHandle(pt);
    selectedVertex = h?.kind === 'vertex' ? { ring: h.ring, index: h.index } : null;
    const z = selectedVertex ? (typeof selectedVertex.ring === 'number' ? selectedVertex.ring : -1) : zoneAt(pt);
    const st = selectedVertex ? (typeof selectedVertex.ring === 'string' ? Number(selectedVertex.ring.slice(1)) : -1) : (z < 0 ? siteAt(pt) : -1);
    if (z !== selectedZone || st !== selectedSite) { selectedZone = z; selectedSite = st; renderZones(); }
    map.redraw();
  }
  function onDblClick(pt) {
    if (mode === 'electrical') { electricalControls.finishTrench(); return true; }
    if (mode === 'road') { if (roadEdit < 0) finishRoad(); return true; }
    if (mode === 'select') {
      if (cmd) { cmdPoint(pt); return true; }      // quick clicks of Copy are points, not a zoom
      return !!tableAt(pt);
    }
    if (mode === 'aoi' || !insideAoi(pt.lon, pt.lat)) return true;
    if (mode === 'measure') { if (measure) measure.done = true; map.redraw(); return true; }
    if (mode === 'erase') { onClick(pt); return true; }   // a quick second click toggles, it does not zoom
    if ((mode === 'draw' || mode === 'zone') && drawing) {
      if (drawing.length >= 3) finishDrawing();
      return true;
    }
    if (mode === 'pan') {
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') { deleteVertex(h); return true; }
    }
    return false;
  }
  function onContext(pt) {
    if (mode === 'electrical') { electricalControls.back(); return; }
    if (mode === 'aoi') { setMode('pan'); return; }
    if (mode === 'select') { if (cmd) endCmd(); return; }   // right click ends Move / Copy, as Enter
    if (!insideAoi(pt.lon, pt.lat)) return;
    if (mode === 'road') {
      if (roadEdit < 0) { drawing.pop(); syncRoadPanel(); map.redraw(); }
      return;
    }
    if (mode === 'measure' && measure?.pts.length) { measure.pts.pop(); measure.done = false; if (!measure.pts.length) measure = null; map.redraw(); return; }
    if (drawing?.length) { drawing.pop(); map.redraw(); return; }
    const h = mode === 'pan' ? hitHandle(pt) : null;
    if (h?.kind === 'vertex') deleteVertex(h);
  }
  function onHover(pt) {
    hoverPt = pt;
    const [E, N] = wgsToEgsa(pt.lon, pt.lat);
    cursorEl.textContent = `${F.deg.format(pt.lat)}, ${F.deg.format(pt.lon)}  ·  ΕΓΣΑ87 ${F.egsa.format(E)} ${F.egsa.format(N)}`;
    let cur = '';
    if (spaceDown) cur = '';
    else if (mode === 'select') {
      const id = cmd ? null : tableAt(pt);
      cur = cmd ? 'crosshair' : id ? (selection.has(id) ? 'move' : 'pointer') : 'default';
    } else if (mode === 'pan') cur = state.inverterPlan && electricalControls.hitInverter(pt) >= 0 ? 'pointer' : hitHandle(pt) ? 'move' : '';
    else if (mode === 'erase') cur = moduleAt(pt) ? 'pointer' : 'crosshair';
    else cur = 'crosshair';
    mapEl.dataset.cursor = cur;
    if (mode === 'draw' || mode === 'zone' || mode === 'road' || mode === 'erase' || mode === 'measure' || mode === 'electrical' || (mode === 'select' && cmd)) map.redraw();
    else if (underlay.hover(pt)) map.redraw();
  }

  function finishDrawing() {
    const ring = drawing;
    drawing = null;
    if (!ring || ring.length < 3) { map.redraw(); return; }
    pushHistory();
    if (mode === 'draw') addSite(ring);
    else { state.zones.push(ring); selectedZone = state.zones.length - 1; renderZones(); siteChanged(); }
    setMode('pan');
  }

  function addSite(ring, { fit = false } = {}) {
    const r = ring.map((p) => [p[0], p[1]]);
    state.sites.push(r);
    if (!state.origin) state.origin = siteCentre(r);
    selectedSite = state.sites.length - 1; selectedZone = -1;
    siteChanged();
    if (fit) map.fitLonLat(r);
    const f = localFrame(...state.origin);
    toast(t('ly.toast.site', { a: fmtArea(area(r.map(([lon, lat]) => f.toLocal(lon, lat)))) }));
  }
  const allPoints = () => [...state.sites.flat(), ...state.zones.flat(), ...state.roads.flatMap(({ points }) => points)];

  /* ── modes ───────────────────────────────────────────────────────── */
  function setMode(m) {
    underlay.setPicking(false);
    electricalDrag = null;
    if (m === 'aoi' && state.aoi) m = 'pan';
    if (mode !== m || !['draw', 'zone', 'road'].includes(m)) drawing = null;
    if (m !== 'road') roadEdit = -1;
    if (m !== 'electrical') electricalControls.reset();
    if (m !== 'measure') measure = null;
    if (m !== 'aoi') { aoiDraft = null; aoiBox = null; }
    if (m !== 'select') { selection = new Set(); cmd = null; selBox = null; tableDrag = null; }
    mode = m;
    for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    $('#ly-btn-draw').classList.toggle('on', m === 'draw');
    $('#ly-btn-zone').classList.toggle('on', m === 'zone');
    roadButton.classList.toggle('on', m === 'road');
    roadButton.setAttribute('aria-pressed', String(m === 'road'));
    roadPanel.hidden = m !== 'road';
    if (m === 'road') syncRoadPanel();
    mapEl.dataset.mode = m;
    aoiActions.hidden = m !== 'aoi';
    aoiConfirm.disabled = !aoiDraft;
    aoiTool.disabled = !!state.aoi;
    aoiTool.title = t(state.aoi ? 'ly.aoi.locked' : 'ly.t.aoi');
    aoiTool.setAttribute('aria-label', aoiTool.title);
    statusMsg.textContent = m === 'road' && roadEdit < 0 ? t('ly.st.road') : m === 'draw' || m === 'zone' ? t('ly.st.draw') : m === 'erase' ? t('ly.st.erase') : m === 'measure' ? t('ly.st.measure') : m === 'aoi' ? t('ly.st.aoi') : state.aoi ? t('ly.aoi.locked') : '';
    syncEditUi();
    electricalControls.refresh();
    map.redraw();
  }
  /** Table editing: action buttons and the status line (selection count, command prompt, conflicts). */
  function syncEditUi() {
    const has = mode === 'select' && selection.size > 0 && !!layout;
    for (const id of ['#ly-sel-move', '#ly-sel-copy', '#ly-sel-del']) $(id).disabled = !has;
    for (const [id, kind] of [['#ly-sel-move', 'move'], ['#ly-sel-copy', 'copy']]) $(id).setAttribute('aria-pressed', String(cmd?.kind === kind));
    if (mode !== 'select') return;
    const parts = [];
    if (cmd) parts.push(t(!cmd.base ? 'ly.cmd.base' : cmd.kind === 'copy' ? 'ly.cmd.copyTo' : cmd.kind === 'paste' ? 'ly.cmd.paste' : 'ly.cmd.dest'));
    else parts.push(t('ly.st.select'));
    if (selection.size) parts.push(t('ly.sel.n', { n: F.int.format(selection.size) }));
    if (layout?.conflicts.size) parts.push(t('ly.sel.conflicts', { n: F.int.format(layout.conflicts.size) }));
    statusMsg.textContent = parts.join(' · ');
  }
  for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.addEventListener('click', () => { setMode(b.dataset.mode); mapEl.focus(); });
  $('#ly-btn-draw').addEventListener('click', () => { setMode(mode === 'draw' ? 'pan' : 'draw'); mapEl.focus(); });
  $('#ly-btn-zone').addEventListener('click', () => { setMode(mode === 'zone' ? 'pan' : 'zone'); mapEl.focus(); });
  roadButton.addEventListener('click', () => { if (mode === 'road') cancelRoad(); else beginRoad(); });
  $('#ly-zoom-in').addEventListener('click', () => map.zoomBy(1));
  $('#ly-zoom-out').addEventListener('click', () => map.zoomBy(-1));
  $('#ly-fit').addEventListener('click', () => {
    if (state.sites.length || state.roads.length) map.fitLonLat(allPoints());
    else if (state.aoi) map.setClip(aoiMercator(), { fit: true });
    else if (state.pin) map.setView(state.pin[0], state.pin[1], 18, true);
    else underlay.fitTo();
  });

  mapEl.addEventListener('keydown', (e) => {
    if (e.target !== mapEl) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) redo();
    else if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) {
      if (!layout) return;
      if (mode !== 'select') setMode('select');
      cmd = null;
      setSelection(layout.tq.filter((x, i) => liveTable(i)).map((x) => x.id));
    }
    else if (k === ' ') { if (!spaceDown) { spaceDown = true; mapEl.dataset.cursor = ''; } }
    else if (mode === 'select' && selectKey(e)) { /* handled */ }
    else if (mode === 'electrical' && k === 'Escape') setMode('pan');
    else if (mode === 'electrical' && k === 'Enter') electricalControls.finishTrench();
    else if (mode === 'electrical' && k === 'Backspace') electricalControls.back();
    else if (k === 'Escape' && mode === 'road') cancelRoad();
    else if (k === 'Enter' && mode === 'road') finishRoad();
    else if ((k === 'Backspace' || k === 'Delete') && mode === 'road') {
      if (k === 'Backspace' && roadEdit < 0) { drawing.pop(); syncRoadPanel(); map.redraw(); }
    }
    else if (k === 'Escape' && measure) { measure = null; map.redraw(); }
    else if (k === 'Escape') { if (drawing) { drawing = null; map.redraw(); } else { selectedVertex = null; setMode('pan'); } }
    else if (k === 'Enter' && drawing && drawing.length >= 3) finishDrawing();
    else if (k === 'Backspace' && drawing?.length) { drawing.pop(); map.redraw(); }
    else if ((k === 'Delete' || k === 'Backspace') && selectedVertex) deleteVertex(selectedVertex);
    else if ((k === 'Delete' || k === 'Backspace') && selectedZone >= 0) deleteZone(selectedZone);
    else if ((k === 'Delete' || k === 'Backspace') && selectedSite >= 0) deleteSite(selectedSite);
    else if (k === '+' || k === '=') map.zoomBy(1);
    else if (k === '-') map.zoomBy(-1);
    else if (k === 'ArrowLeft') map.panBy(-80, 0);
    else if (k === 'ArrowRight') map.panBy(80, 0);
    else if (k === 'ArrowUp') map.panBy(0, -80);
    else if (k === 'ArrowDown') map.panBy(0, 80);
    else return;
    e.preventDefault();
  });
  mapEl.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });
  mapEl.addEventListener('blur', () => { spaceDown = false; });
  /** Keys of the select mode (AutoCAD-like); true when the key was used. */
  function selectKey(e) {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === 'Escape') {
      if (tableDrag || selBox) { tableDrag = null; selBox = null; map.redraw(); }
      else if (cmd) endCmd();
      else if (selection.size) setSelection([]);
      else return false;                       // nothing to clear: Esc goes back to Pan
      return true;
    }
    if (k === 'Enter' && cmd) { endCmd(); return true; }
    if (ctrl && (k === 'c' || k === 'C')) { copyToClipboard(); return true; }
    if (ctrl && (k === 'v' || k === 'V')) { startCmd('paste'); return true; }
    if (ctrl || e.altKey) return false;
    if (k === 'm' || k === 'M') { startCmd('move'); return true; }
    if (k === 'c' || k === 'C') { startCmd('copy'); return true; }
    if ((k === 'Delete' || k === 'Backspace') && selection.size && !cmd) { deleteSelection(); return true; }
    if (k.startsWith('Arrow') && selection.size && !cmd && !tableDrag) { nudge(k, e.shiftKey); return true; }
    return false;
  }
  for (const [id, fn] of [['#ly-sel-move', () => (cmd?.kind === 'move' ? endCmd() : startCmd('move'))],
    ['#ly-sel-copy', () => (cmd?.kind === 'copy' ? endCmd() : startCmd('copy'))], ['#ly-sel-del', deleteSelection]]) {
    $(id).addEventListener('click', () => { fn(); mapEl.focus(); });
  }

  /* ── roads ───────────────────────────────────────────────────────── */
  const roadDimensions = () => ({ width: parseNum(roadWidth.value), offset: parseNum(roadOffset.value) });
  function syncRoadPanel() {
    const { width, offset } = roadDimensions();
    const valid = width > 0 && offset >= 0 && Number.isFinite(width + 2 * offset);
    roadErr.hidden = valid;
    roadErr.textContent = valid ? '' : t('ly.road.invalid');
    roadFinish.textContent = t(roadEdit < 0 ? 'ly.road.finish' : 'ly.save');
    roadFinish.disabled = !valid || (drawing?.length || 0) < 2;
  }
  function beginRoad(index = -1) {
    const { points = [], width, offset } = state.roads[index] || DEFAULT_ROAD;
    roadWidth.value = F.plain.format(width);
    roadOffset.value = F.plain.format(offset);
    roadEdit = index;
    setMode('road');
    drawing = [...points];
    hoverPt = null;
    syncRoadPanel();
    mapEl.focus();
    if (points.length) map.fitLonLat(points, 100, 20);
  }
  function cancelRoad() {
    setMode('pan');
    mapEl.focus();
  }
  function finishRoad() {
    if (mode !== 'road' || roadFinish.disabled) return;
    const road = parseRoad({ points: drawing, ...roadDimensions() });
    if (!road) return;
    const previous = state.roads[roadEdit];
    if (previous?.width === road.width && previous.offset === road.offset) { cancelRoad(); return; }
    pushHistory();
    if (roadEdit < 0) state.roads.push(road);
    else state.roads[roadEdit] = road;
    cancelRoad();
    roadsChanged();
  }
  function roadsChanged() {
    state.filled = false;
    layout = null;
    stale = false;
    siteChanged();
  }
  for (const input of [roadWidth, roadOffset]) input.addEventListener('input', () => { syncRoadPanel(); map.redraw(); });
  $('#ly-road-cancel').addEventListener('click', cancelRoad);
  roadFinish.addEventListener('click', finishRoad);
  roadPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cancelRoad(); }
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); finishRoad(); }
  });

  /* ── zones list ──────────────────────────────────────────────────── */
  function deleteSite(i) {
    pushHistory();
    state.sites.splice(i, 1);
    if (!state.sites.length) { state.origin = null; layout = null; state.filled = false; state.removed.clear(); state.edits = emptyEdits(); }
    selectedSite = -1; selectedVertex = null;
    siteChanged();
  }
  function deleteZone(i) {
    pushHistory();
    state.zones.splice(i, 1);
    selectedZone = -1;
    renderZones();
    siteChanged();
  }
  function renderZones() {
    const f = state.origin ? localFrame(...state.origin) : null;
    const fill1 = (ul, list, sel, name, onSel, onDel) => {
      ul.textContent = '';
      list.forEach((z, i) => {
        const li = document.createElement('li');
        li.className = i === sel ? 'sel' : '';
        const nm = document.createElement('button');
        nm.type = 'button';
        nm.className = 'ly-zone-name';
        const a = f ? area(z.map(([lon, lat]) => f.toLocal(lon, lat))) : 0;
        nm.innerHTML = '<b></b><span></span>';
        nm.querySelector('b').textContent = name(i + 1);
        nm.querySelector('span').textContent = `${F.int.format(Math.round(a))} m²`;
        nm.addEventListener('click', () => { onSel(i); renderZones(); map.redraw(); map.fitLonLat(z, 120, 20); });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'ly-zone-del';
        del.title = t('ly.del');
        del.setAttribute('aria-label', `${t('ly.del')} ${name(i + 1)}`);
        del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        del.addEventListener('click', () => onDel(i));
        li.append(nm, del);
        ul.append(li);
      });
    };
    fill1($('#ly-sites'), state.sites, selectedSite, (n) => t('ly.site.n', { n }), (i) => { selectedSite = i; selectedZone = -1; }, deleteSite);
    fill1($('#ly-zones'), state.zones, selectedZone, (n) => t('ly.zone.n', { n }), (i) => { selectedZone = i; selectedSite = -1; }, deleteZone);
    const roads = document.createDocumentFragment();
    state.roads.forEach(({ width, offset }, i) => {
      const li = document.createElement('li');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'ly-zone-name';
      const name = document.createElement('b');
      name.textContent = t('ly.road.n', { n: i + 1 });
      const size = document.createElement('span');
      size.textContent = t('ly.road.dimensions', { width: fmtLen(width), offset: fmtLen(offset) });
      edit.append(name, size);
      edit.addEventListener('click', () => beginRoad(i));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ly-zone-del';
      del.title = t('ly.del');
      del.setAttribute('aria-label', `${t('ly.del')} ${name.textContent}`);
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      del.addEventListener('click', () => {
        pushHistory();
        if (mode === 'road') setMode('pan');
        state.roads.splice(i, 1);
        roadsChanged();
      });
      li.append(edit, del);
      roads.append(li);
    });
    $('#ly-roads').replaceChildren(roads);
  }

  /* ── inputs ──────────────────────────────────────────────────────── */
  const readParams = () => {
    const p = { ...DEFAULTS };
    for (const f of NUM_FIELDS) p[f] = parseNum(state.inputs[f]);
    if (state.inverterPlan) p.wp = state.inverterPlan.moduleWp;
    p.orient = state.orient; p.stack = state.stack; p.tableMode = state.tableMode; p.align = state.align; p.autoPitch = state.autoPitch;
    return p;
  };
  const errText = (e) => (e.code === 'range' ? t('err.range', { min: F.plain.format(e.params.min), max: F.plain.format(e.params.max) }) : t(`err.${e.code}`));

  function syncControls() {
    // an automatic pitch is shown even in the focused field (typing turns Auto off first)
    for (const f of NUM_FIELDS) if (document.activeElement !== inputs[f] || (f === 'pitch' && state.autoPitch)) inputs[f].value = state.inputs[f];
    inputs.wp.readOnly = !!state.inverterPlan;
    if (state.inverterPlan) inputs.wp.value = F.plain.format(state.inverterPlan.moduleWp);
    const tilt = parseNum(state.inputs.tilt);
    if (Number.isFinite(tilt)) tiltRange.value = String(Math.round(tilt));
    for (const b of configsEl.children) b.setAttribute('aria-pressed', String(b.dataset.config === `${state.stack}${state.orient}`));
    for (const b of root.querySelectorAll('[data-table-mode]')) b.setAttribute('aria-pressed', String(b.dataset.tableMode === state.tableMode));
    for (const b of root.querySelectorAll('[data-align]')) b.setAttribute('aria-pressed', String(b.dataset.align === state.align));
    for (const b of root.querySelectorAll('[data-basemap]')) b.setAttribute('aria-pressed', String(b.dataset.basemap === state.basemap));
    root.querySelector('.ly-only-tables').hidden = state.tableMode === 'row';
    $('#ly-auto-pitch').setAttribute('aria-pressed', String(state.autoPitch));
    inputs.pitch.classList.toggle('ly-auto-value', state.autoPitch);     // editable: typing turns Auto off
    const az = parseNum(state.inputs.azimuth);
    $('#ly-compass').querySelector('.ly-compass-arrow').style.transform = `rotate(${Number.isFinite(az) ? az : 0}deg)`;
    $('#ly-attr').textContent = BASEMAPS[state.basemap].attribution;
  }

  form.addEventListener('input', (e) => {
    const name = e.target.name;
    if (!NUM_FIELDS.includes(name)) return;
    if (e.target.readOnly) return;
    if (name === 'pitch') state.autoPitch = false;                     // a typed pitch is kept in every mode
    state.inputs[name] = e.target.value.slice(0, 20);
    if (name === 'tilt') { const v = parseNum(e.target.value); if (Number.isFinite(v)) tiltRange.value = String(Math.round(v)); }
    schedule();
  });
  form.addEventListener('focusout', (e) => {
    const name = e.target.name;
    if (!NUM_FIELDS.includes(name) || e.target.readOnly) return;
    const v = parseNum(state.inputs[name]);
    if (Number.isFinite(v)) { state.inputs[name] = F.plain.format(v); e.target.value = state.inputs[name]; }
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  tiltRange.addEventListener('input', () => {
    state.inputs.tilt = F.plain.format(Number(tiltRange.value));
    inputs.tilt.value = state.inputs.tilt;
    schedule();
  });
  configsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-config]');
    if (!b) return;
    state.stack = Number(b.dataset.config[0]);
    state.orient = b.dataset.config[1];
    schedule(true);
  });
  root.addEventListener('click', (e) => {
    const tm = e.target.closest('[data-table-mode]');
    if (tm) { state.tableMode = tm.dataset.tableMode; schedule(true); return; }
    const al = e.target.closest('[data-align]');
    if (al) { state.align = al.dataset.align; schedule(true); return; }
    const bm = e.target.closest('[data-basemap]');
    if (bm) { state.basemap = bm.dataset.basemap; map.setBasemap(state.basemap); syncControls(); save(); changed(); }
  });
  $('#ly-auto-pitch').addEventListener('click', () => {
    state.autoPitch = !state.autoPitch;
    schedule(true);
  });

  /* ── search ──────────────────────────────────────────────────────── */
  const insideAoi = (lon, lat) => !state.aoi
    || (lon >= state.aoi[0] && lon <= state.aoi[2] && lat >= state.aoi[1] && lat <= state.aoi[3]);
  const aoiMercator = () => state.aoi
    ? [...lonLatToMerc(state.aoi[0], state.aoi[1]), ...lonLatToMerc(state.aoi[2], state.aoi[3])] : null;
  $('#ly-aoi-cancel').addEventListener('click', () => { setMode('pan'); mapEl.focus(); });
  aoiConfirm.addEventListener('click', () => {
    if (!aoiDraft || state.aoi) return;
    state.aoi = aoiDraft;
    if (state.pin && !insideAoi(...state.pin)) state.pin = null;
    $('#ly-search-err').textContent = '';
    map.setClip(aoiMercator(), { fit: true });
    setMode('pan');
    save(true);
    changed();
    mapEl.focus();
  });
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
    setMode('pan');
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
      setInverterPlan(plan);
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
    setMode('pan');
    pushHistory();
    for (const r of rings) addSite(r);
    map.fitLonLat(rings.flat());
  });
  $('#ly-remove-plan').addEventListener('click', () => setInverterPlan(null));
  $('#ly-btn-clear').addEventListener('click', () => {
    if (!state.sites.length && !state.zones.length && !state.roads.length) return;
    pushHistory();
    layout = null; state.filled = false;
    state.sites = []; state.zones = []; state.roads = []; state.origin = null; state.removed.clear(); state.edits = emptyEdits();
    if (mode === 'road') setMode('pan');
    drawing = null; selectedZone = -1; selectedSite = -1; selectedVertex = null;
    renderZones();
    siteChanged();
  });
  $('#ly-restore').addEventListener('click', () => { pushHistory(); state.removed.clear(); afterEdit(); });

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

  /* ── computation ─────────────────────────────────────────────────── */
  let calcTimer;
  function setInverterPlan(plan) {
    clearTimeout(calcTimer);
    if (plan && state.inverterPlan && JSON.stringify(plan) !== JSON.stringify(state.inverterPlan)) {
      state.electrical = { ...state.electrical, placements: {}, dcModes: {}, acTrenches: {} };
    }
    if (mode === 'electrical') setMode('pan');
    state.inverterPlan = plan;
    state.filled = false;
    layout = null;
    stale = false;
    recompute();
    save(true);
  }
  function schedule(now = false) {
    syncControls();
    clearTimeout(calcTimer);
    if (now) recompute(); else calcTimer = setTimeout(recompute, 120);
  }
  function siteChanged() {
    renderZones();
    recompute();
  }
  function afterEdit() {
    renderResults();
    map.redraw();
    save();
  }
  function afterLoad() {
    const { lon, lat, z } = state.view;
    map.setBasemap(state.basemap);
    map.setClip(aoiMercator());
    map.setView(lon, lat, z);
    setMode('pan');
    selectedZone = -1; selectedSite = -1; selectedVertex = null; layout = null;
    renderZones();
    recompute(state.filled);
    underlay.sync();
  }

  function clearProjectSession() {
    fileRead++;
    clearTimeout(calcTimer);
    undoStack.length = redoStack.length = 0;
    syncHistory();
    stale = false;
    hoverPt = dragging = eraseBox = null;
    selection = new Set(); cmd = clipboard = tableDrag = selBox = layoutBase = null;
    mapEl.dataset.cursor = '';
    cursorEl.textContent = '';
    $('#ly-search').value = dlgText.value = '';
    $('#ly-search-err').textContent = $('#ly-site-err').textContent = '';
    closePreview();
  }

  let lastParams = null, lastSummary = null, lastError = '', siteLocal = null;
  let lastTables = null;     // tables of the last fill, kept when a road change clears the layout
  let roadShapes = [], roadSnapSites = [];
  /**
   * Inputs → derived values and checks. The modules are placed only by fill()
   * (the "Fill" button); after any change an existing layout stays on the map,
   * marked as out of date, until the next fill.
   */
  function recompute(doFill = false) {
    const p = readParams();
    const lat = state.origin ? state.origin[1] : state.view.lat;
    if (state.autoPitch) {
      const ap = autoPitch({ ...p, pitch: 1 }, lat);
      if (Number.isFinite(ap)) {
        p.pitch = Math.ceil(ap * 100) / 100;            // rounded up to the centimetre
        state.inputs.pitch = F.plain.format(p.pitch);
      }
    }
    const errors = validate(p);
    for (const lbl of form.querySelectorAll('[data-field]')) {
      const e = errors.find((x) => x.field === lbl.dataset.field);
      lbl.classList.toggle('invalid', !!e);
      const el = lbl.querySelector('.err');
      if (el) el.textContent = e ? errText(e) : '';
    }
    syncControls();
    lastParams = errors.length ? null : p;
    lastError = '';

    if (lastParams) {
      const g = tableGeom(p);
      out.dims.textContent = state.tableMode === 'row'
        ? `${state.stack}${state.orient} · ${fmtLen(g.a)}`
        : `${state.stack}${state.orient} · ${g.cols * state.stack} × ${F.m0.format(p.wp)} Wp · ${F.m2.format(g.W)} × ${F.m2.format(g.a)} m`;
      if (p.pitch < g.a - 1e-9) lastError = t('ly.err.pitch', { a: fmtLen(g.a) });
    } else out.dims.textContent = '—';

    siteLocal = null;
    if (state.sites.length) {
      const f = localFrame(...state.origin);
      const sites = state.sites.map((r) => r.map(([lon, la]) => f.toLocal(lon, la)));
      siteLocal = { f, sites, area: sites.reduce((sum, r) => sum + area(r), 0) };
    } else { layout = null; state.filled = false; }
    roadShapes = geographicRoads(state.roads, state.sites, state.origin);
    roadSnapSites = state.sites.map((ring) => ring.map(([lon, lat]) => lonLatToMerc(lon, lat)));

    if (doFill && lastParams && siteLocal && !lastError) {
      const { f, sites } = siteLocal;
      const bad = sites.findIndex((r) => selfIntersects(r));
      let ov = null;
      for (let i = 0; i < sites.length && !ov; i++) for (let j = i + 1; j < sites.length && !ov; j++) if (sitesOverlap(sites[i], sites[j])) ov = [i + 1, j + 1];
      if (bad >= 0) lastError = t('ly.err.self', { n: bad + 1 });
      else if (ov) lastError = t('ly.err.overlap', { a: ov[0], b: ov[1] });
      else {
        const zones = state.zones.map((r) => r.map(([lon, la]) => f.toLocal(lon, la)));
        const roads = state.roads.map(({ points, width, offset }) => ({
          points: points.map(([lon, la]) => f.toLocal(lon, la)), width, offset,
        }));
        const candidates = [];
        let geom = null;
        sites.forEach((site, si) => {
          const r = fill(site, zones, p, roads, sites);
          geom = r.geom;
          for (const tb of r.tables) candidates.push({ ...tb, row: `${si}:${tb.row}` });
        });
        assignIds(candidates);
        if (!candidates.length) lastError = t('ly.err.none');
        // Removals belong to the layout they were made on (the one shown, or the last
        // one before a road change); a reopened project has none to compare with.
        const previous = layout ? layout.result.tables : state.filled ? null : lastTables;
        layoutBase = { tables: candidates, geom, frame: f, params: p, fits: fitChecker(sites, zones, p, roads) };
        layout = buildLayout(layoutBase);
        state.removed = carryRemoved(state.removed, layout.result.tables, previous);
        lastTables = layout.result.tables;
        state.filled = true;
        stale = false;
      }
    } else if (layout) stale = true;
    if (doFill && lastError && layout) stale = true;

    const canFill = !!(lastParams && siteLocal);
    const fb = $('#ly-fill');
    fb.disabled = !canFill;
    fb.classList.toggle('pulse', canFill && (!layout || stale));
    fb.querySelector('span').textContent = t(layout ? 'ly.refill' : 'ly.fill');
    $('#ly-unfill').hidden = !layout;
    renderResults();
    map.redraw();
    save();
    changed();
  }
  /**
   * The layout shown: the fill (layoutBase) with the manual edits applied, then the
   * inverter plan, in Mercator for drawing. Unchanged tables reuse their quads.
   */
  const quadCache = new WeakMap();     // corners array → Float64Array(8) Mercator quad
  function buildLayout(lb) {
    const f = lb.frame;
    const quad = (c) => {
      let q = quadCache.get(c);
      if (!q) {
        q = new Float64Array(8);
        c.forEach((pt, i) => { const [mx, my] = lonLatToMerc(...f.toLonLat(...pt)); q[i * 2] = mx; q[i * 2 + 1] = my; });
        quadCache.set(c, q);
      }
      return q;
    };
    const { tables: edited, edited: editedIds } = applyEdits(lb.tables, state.edits);
    const allocation = state.inverterPlan && (hasEdits(state.edits)
      ? assignEditedInverterPlan(lb.tables, edited, state.inverterPlan)
      : assignInverterPlan(edited, state.inverterPlan));
    const tables = allocation ? allocation.tables : edited;
    const mods = [], tabs = [], tq = [];
    const inverterGroups = allocation ? new Map() : null;
    for (const tb of tables) {
      const q = quad(tb.corners);
      tq.push({ id: tb.id, q, box: [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])] });
      if (!allocation) tabs.push(q);
      for (const md of tb.modules) {
        const mod = { key: md.key, m: quad(md.corners) };
        mods.push(mod);
        if (allocation) {
          const { inverter } = allocation.assignments.get(md.key);
          if (!inverterGroups.has(inverter)) inverterGroups.set(inverter, []);
          inverterGroups.get(inverter).push(mod);
          tabs.push(mod.m);
        }
      }
    }
    const conflicts = findConflicts(tables, editedIds, lb.fits);
    return { result: { tables, geom: lb.geom }, mods, tabs, tq, frame: f, params: lb.params, allocation, inverterGroups, conflicts };
  }
  /** After an edit, undo or redo: the shown layout again from the same fill (no new fill). */
  function rebuildLayout() {
    if (!layout || !layoutBase) return;
    layout = buildLayout(layoutBase);
    lastTables = layout.result.tables;
    const ids = new Set(layout.tq.map((x) => x.id));
    selection = new Set([...selection].filter((id) => ids.has(id)));
    syncEditUi();
  }
  function runFill() {
    // a new fill starts from scratch: manual table edits are lost (after asking)
    if (hasEdits(state.edits)) {
      if (!window.confirm(t('ly.edit.discard'))) return;
      pushHistory();
      state.edits = emptyEdits();
      selection = new Set();
      cmd = null;
    }
    recompute(true);
    syncEditUi();
    if (lastError) toast(lastError);
  }
  $('#ly-fill').addEventListener('click', runFill);
  $('#ly-unfill').addEventListener('click', () => { pushHistory(); layout = null; state.filled = false; state.removed.clear(); state.edits = emptyEdits(); recompute(); });

  function renderPlan() {
    const plan = state.inverterPlan;
    $('#ly-inverter-plan').hidden = !plan;
    if (!plan) return;
    const info = $('#ly-plan-info');
    const missing = $('#ly-plan-missing');
    const fmt = (n) => F.int.format(n);
    const target = inverterPlanPanelCount(plan);
    const placed = new Array(plan.inverters.length).fill(0);
    if (layout?.inverterGroups) for (const [inverter, mods] of layout.inverterGroups) {
      for (const mod of mods) if (!state.removed.has(mod.key)) placed[inverter]++;
    }
    info.textContent = layout
      ? t('ly.plan.placed', { placed: fmt(lastSummary.modules), target: fmt(target) })
      : t('ly.plan.ready', { target: fmt(target) });
    const short = layout?.allocation ? target - layout.allocation.placed : 0;
    missing.hidden = short <= 0;
    missing.textContent = short > 0 ? t('ly.plan.short', { n: fmt(short) }) : '';
    const fragment = document.createDocumentFragment();
    plan.inverters.forEach(({ strings }, i) => {
      const counts = new Map();
      let panels = 0;
      for (const n of strings) { counts.set(n, (counts.get(n) || 0) + 1); panels += n; }
      const sizes = [...counts].map(([n, count]) => `${fmt(count)} × ${fmt(n)}`).join(' + ');
      const li = document.createElement('li');
      li.className = 'ly-plan-row';
      const swatch = document.createElement('span');
      swatch.className = 'ly-plan-swatch';
      swatch.style.backgroundColor = inverterColor(i);
      swatch.setAttribute('aria-hidden', 'true');
      const detail = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = t('ly.plan.inverter', { n: fmt(i + 1) });
      const stringSizes = document.createElement('small');
      stringSizes.textContent = t('ly.plan.strings', { n: fmt(strings.length), sizes });
      detail.append(name, stringSizes);
      const count = document.createElement('span');
      count.className = 'ly-plan-count';
      count.textContent = layout ? `${fmt(placed[i])}/${fmt(panels)}` : fmt(panels);
      count.setAttribute('aria-label', layout
        ? t('ly.plan.placed', { placed: fmt(placed[i]), target: fmt(panels) }) : t('ly.plan.target', { n: fmt(panels) }));
      li.append(swatch, detail, count);
      fragment.append(li);
    });
    $('#ly-plan-list').replaceChildren(fragment);
  }

  function renderResults() {
    const p = lastParams;
    const s = layout ? summary(layout.result, layout.params, state.removed) : null;
    lastSummary = s;
    const dash = '—';
    out.kwp.textContent = s ? F.kwp.format(s.kwp) : dash;
    out.modules.textContent = s ? F.int.format(s.modules) : dash;
    out.tables.textContent = s && layout.params.tableMode !== 'row' ? F.int.format(s.tables) : dash;
    out.rows.textContent = s ? F.int.format(s.rows) : dash;
    out.gcr.textContent = p ? `${F.pct.format((tableGeom(p).D / p.pitch) * 100)}%` : dash;
    out.gap.textContent = p ? fmtLen(Math.max(0, p.pitch - tableGeom(p).a)) : dash;
    out.area.textContent = siteLocal ? fmtArea(siteLocal.area) : dash;
    out.msg.hidden = !lastError;
    out.msg.textContent = lastError;
    // removed modules of this layout: placed minus counted (keys from other layouts do not count)
    const gone = s ? layout.mods.length - s.modules : state.removed.size;
    out.removed.hidden = !gone;
    out.removedN.textContent = t('ly.removed', { n: F.int.format(gone) });
    const res = root.querySelector('.ly-res');
    res.classList.toggle('stale', !s || stale);
    renderPlan();
    refreshElectrical();
  }

  /* ── overlay drawing ─────────────────────────────────────────────── */
  function label(ctx, text, x, y, opt = {}) {
    ctx.font = `${opt.bold ? 700 : 600} ${opt.size || 11}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = opt.align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.halo;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = opt.color || C.text;
    ctx.fillText(text, x, y);
  }
  const pathRing = (ctx, ring) => {
    ring.forEach(([lon, lat], i) => { const [x, y] = scr(lon, lat); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
  };

  function drawRoad(ctx, m, { axis, body, margin, pavement, width }) {
    if (axis.length < 2) return;
    const path = (rings) => {
      ctx.beginPath();
      for (const ring of rings) pathRing(ctx, ring);
    };
    ctx.save();
    if (margin.length) {
      path(margin);
      ctx.fillStyle = C.roadBand;
      ctx.fill();
    }
    const metresPerPixel = m.metresPerPixel();
    const pixels = width / metresPerPixel;
    path(body);
    ctx.fillStyle = pixels < 5 ? C.road : C.roadEdge;
    ctx.fill();
    if (pixels >= 5 || !body.length) {
      if (body.length) {
        ctx.clip();
        path(pavement);
        ctx.fillStyle = C.road;
        ctx.fill();
      }
      ctx.beginPath();
      axis.forEach(([lon, lat], i) => {
        const [x, y] = m.lonLatToScreen(lon, lat);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.setLineDash([Math.max(3, 2.5 / metresPerPixel), Math.max(2, 1.8 / metresPerPixel)]);
      ctx.lineWidth = Math.min(1.6, Math.max(0.75, pixels * 0.045));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = C.roadDash;
      ctx.stroke();
    }
    ctx.restore();
  }

  /* PV modules: ground shadow, glass, cells and the aluminium frame. Each detail
     fades in over a zoom range, so nothing pops in or out while zooming, and the
     shading is tied to the layout (not the screen), so it moves with the panels. */
  const ramp = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const PV_LOOK = {
    glass: ['#294d8b', '#21427b', '#1a3567'], frame: '208, 216, 228', cell: '150, 184, 236', split: '214, 226, 242',
    shadow: 'rgba(4, 10, 6, 0.36)',
  };
  const pvLooks = new WeakMap();
  /** Per-layout constants in Mercator: extent of the panels, shadow offset and cell grid. */
  function pvLook(lay) {
    let look = pvLooks.get(lay);
    if (look) return look;
    const g = lay.result.geom, p = lay.params;
    look = { box: null, shadow: [0, 0], grid: null };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { m: q } of lay.mods) {
      x0 = Math.min(x0, q[0], q[2], q[4], q[6]); x1 = Math.max(x1, q[0], q[2], q[4], q[6]);
      y0 = Math.min(y0, q[1], q[3], q[5], q[7]); y1 = Math.max(y1, q[1], q[3], q[5], q[7]);
    }
    if (x1 > x0 && y1 > y0) look.box = [x0, y0, x1, y1];
    // whole tables cast one shadow without seams; mods were stored table by table
    let next = 0;
    look.tables = lay.result.tables.map((tb, i) => {
      const q = lay.tq[i].q;                                      // the table quads of buildLayout()
      next += tb.modules.length;
      return { q, full: tb.modules.length === tb.cols * p.stack, mods: lay.mods.slice(next - tb.modules.length, next) };
    });
    // fill colours: the glass, or one per inverter
    look.colors = [null];
    look.group = null;
    if (lay.inverterGroups) {
      look.colors = [];
      look.group = new Map();
      for (const [inverter, mods] of lay.inverterGroups) {
        for (const md of mods) look.group.set(md, look.colors.length);
        look.colors.push(inverterColor(inverter));
      }
    }
    // module corners: 0 front-left, 1 front-right, 2 back-right, 3 back-left; the back is away from the sun
    const q = lay.mods[0]?.m, depth = g.ml * Math.cos((p.tilt * Math.PI) / 180);
    if (q && depth > 1e-6) {
      const len = Math.min(0.5 * g.h, 0.4 * Math.max(0, p.pitch - g.a)) / depth;   // stays inside the row gap
      look.shadow = [(q[6] - q[0]) * len, (q[7] - q[1]) * len];
    }
    // half-cut cells: 6 across the short side, two halves of n cells along the long side
    const short = Math.min(g.ml, g.mw), n = Math.max(1, Math.round(Math.max(g.ml, g.mw) / (short / 6)));
    look.grid = { longV: g.ml >= g.mw, across: 6, halves: 2 * n };
    pvLooks.set(lay, look);
    return look;
  }

  function drawModules(ctx, m, dim) {
    const g = layout.result.geom, look = pvLook(layout), removed = state.removed;
    const mpp = m.metresPerPixel();
    const px = Math.min(g.mw, g.ml) / mpp;                        // short side of a module on screen
    const [shx, shy] = look.shadow;
    const [o0, o1] = m.mercToScreen(0, 0), [s0, s1] = m.mercToScreen(shx, shy);
    const sdx = s0 - o0, sdy = s1 - o1;
    // cull to the view, widened by the shadow and the stroke width
    const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
    const W0 = west - Math.max(0, shx), E0 = east - Math.min(0, shx), S0 = south - Math.max(0, shy), N0 = north - Math.min(0, shy);
    const visible = (q) => Math.min(q[0], q[2], q[4], q[6]) < E0 && Math.max(q[0], q[2], q[4], q[6]) > W0
      && Math.min(q[1], q[3], q[5], q[7]) < N0 && Math.max(q[1], q[3], q[5], q[7]) > S0;
    const corners = [];                                           // screen corners of live modules, for the detail
    const keep = px >= 12;
    // Quads end with a lineTo back to the start, not closePath(): in Chromium each closePath()
    // costs time proportional to the path so far, which made big layouts take seconds per frame.
    const put = (path, q, store) => {
      const [x0, y0] = m.mercToScreen(q[0], q[1]);
      path.moveTo(x0, y0);
      if (store) corners.push(x0, y0);
      for (let i = 1; i < 4; i++) {
        const [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]);
        path.lineTo(x, y);
        if (store) corners.push(x, y);
      }
      path.lineTo(x0, y0);
    };
    // While the gaps between modules are below a pixel, a whole table is one quad:
    // module quads would leave faint antialiasing seams across the glass.
    const frameA = ramp(px, 4, 20);
    const useTables = (layout.params.gapMod || 0) / mpp < 0.5;
    const bodies = look.colors.map(() => new Path2D()), edges = frameA > 0 ? new Path2D() : null;
    const groupOf = (md) => (look.group ? look.group.get(md) : 0);
    for (const tb of look.tables) {
      if (!tb.mods.length || !visible(tb.q)) continue;
      const g0 = groupOf(tb.mods[0]);
      const whole = tb.full && useTables && tb.mods.every((md) => !removed.has(md.key) && groupOf(md) === g0);
      if (whole) put(bodies[g0], tb.q, false);
      if (whole && !edges) continue;
      for (const md of tb.mods) {
        if (removed.has(md.key)) continue;             // a removed module leaves no trace
        if (!whole) put(bodies[groupOf(md)], md.m, false);
        if (edges) put(edges, md.m, keep);
      }
    }
    ctx.save();
    ctx.globalAlpha = dim ? 0.45 : 1;
    // shadow on the ground behind each row
    const shade = ramp(px, 1, 3);
    if (shade > 0 && Math.hypot(sdx, sdy) > 0.4) {
      const shadow = new Path2D();
      for (const tb of look.tables) {
        if (!visible(tb.q)) continue;
        if (tb.full && !tb.mods.some((md) => removed.has(md.key))) put(shadow, tb.q, false);
        else for (const md of tb.mods) if (!removed.has(md.key)) put(shadow, md.m, false);
      }
      ctx.save();
      ctx.translate(sdx, sdy);
      ctx.globalAlpha *= shade;
      ctx.fillStyle = PV_LOOK.shadow;
      ctx.fill(shadow);
      ctx.restore();
    }
    // glass: one gradient over the whole layout, anchored to it
    let glass = PV_LOOK.glass[1];
    if (look.box) {
      const [a0, a1] = m.mercToScreen(look.box[0], look.box[3]), [b0, b1] = m.mercToScreen(look.box[2], look.box[1]);
      if (Math.hypot(b0 - a0, b1 - a1) > 1) {
        glass = ctx.createLinearGradient(a0, a1, b0, b1);
        PV_LOOK.glass.forEach((c, i) => glass.addColorStop(i / (PV_LOOK.glass.length - 1), c));
      }
    }
    bodies.forEach((path, i) => { ctx.fillStyle = look.colors[i] || glass; ctx.fill(path); });
    // cells and the half-cut line across the long side
    const cellA = ramp(px, 12, 24);
    if (cellA > 0 && corners.length) {
      const { longV, across, halves } = look.grid;
      const nu = longV ? across : halves, nv = longV ? halves : across;
      const halfA = ramp(Math.max(g.ml, g.mw) / mpp / halves, 4, 8);
      const major = new Path2D(), minor = new Path2D(), split = new Path2D();
      const pick = (i, n, long) => (!long ? major : i * 2 === n ? split : i % 2 ? (halfA > 0 ? minor : null) : major);
      for (let k = 0; k < corners.length; k += 8) {
        const x0 = corners[k], y0 = corners[k + 1], x1 = corners[k + 2], y1 = corners[k + 3];
        const x2 = corners[k + 4], y2 = corners[k + 5], x3 = corners[k + 6], y3 = corners[k + 7];
        for (let i = 1; i < nu; i++) {
          const path = pick(i, nu, !longV), t = i / nu;
          if (path) { path.moveTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); path.lineTo(x3 + (x2 - x3) * t, y3 + (y2 - y3) * t); }
        }
        for (let j = 1; j < nv; j++) {
          const path = pick(j, nv, longV), t = j / nv;
          if (path) { path.moveTo(x0 + (x3 - x0) * t, y0 + (y3 - y0) * t); path.lineTo(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); }
        }
      }
      const lw = Math.min(1, Math.max(0.5, px / 70));
      ctx.lineWidth = lw;
      ctx.strokeStyle = `rgba(${PV_LOOK.cell}, ${(0.3 * cellA).toFixed(3)})`; ctx.stroke(major);
      if (halfA > 0) { ctx.strokeStyle = `rgba(${PV_LOOK.cell}, ${(0.18 * cellA * halfA).toFixed(3)})`; ctx.stroke(minor); }
      ctx.lineWidth = lw * 1.6;
      ctx.strokeStyle = `rgba(${PV_LOOK.split}, ${(0.5 * cellA).toFixed(3)})`; ctx.stroke(split);
    }
    // aluminium frame, which also marks the seams between modules
    if (edges) {
      ctx.lineWidth = Math.min(2.2, Math.max(0.6, 0.035 / mpp));
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'square';                                     // closes the corner where each quad starts
      ctx.strokeStyle = `rgba(${PV_LOOK.frame}, ${(0.75 * frameA).toFixed(3)})`;
      ctx.stroke(edges);
    }
    ctx.restore();
  }

  /* Table editing on the map: selection outlines and grips, conflicts in red, the
     preview of a move / copy with its distance, the selection box. Screen only. */
  function drawEdit(ctx, m) {
    // quads end with a lineTo to the start, not closePath() (slow on long paths in Chromium)
    const putQ = (p, q) => {
      const [x0, y0] = m.mercToScreen(q[0], q[1]);
      p.moveTo(x0, y0);
      for (let i = 1; i < 4; i++) { const [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]); p.lineTo(x, y); }
      p.lineTo(x0, y0);
    };
    const [vx0, vy1] = m.screenToMerc(-20, -20), [vx1, vy0] = m.screenToMerc(m.width + 20, m.height + 20);
    const inView = (b, dx = 0, dy = 0) => b[2] + dx > vx0 && b[0] + dx < vx1 && b[3] + dy > vy0 && b[1] + dy < vy1;
    const conflicts = layout.conflicts, sel = selection;
    if (!conflicts.size && !sel.size && !selBox) return;
    const red = new Path2D(), lime = new Path2D(), grips = [];
    let selN = 0;
    layout.tq.forEach(({ id, q, box }, i) => {
      const isSel = sel.has(id), bad = conflicts.has(id);
      if ((!isSel && !bad) || !inView(box) || !liveTable(i)) return;
      if (bad) putQ(red, q);
      if (isSel) { putQ(lime, q); selN++; if (grips.length < 4000) for (let k = 0; k < 4; k++) grips.push(m.mercToScreen(q[k * 2], q[k * 2 + 1])); }
    });
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (selN) {
      ctx.fillStyle = 'rgba(200, 240, 60, 0.14)'; ctx.fill(lime);
      ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.stroke(lime);
      ctx.lineWidth = 1.8; ctx.strokeStyle = C.site; ctx.stroke(lime);
      // grips at the corners while a table is big enough on screen
      const big = layout.result.geom && Math.min(layout.result.geom.W || 0, layout.result.geom.a || 0) / m.metresPerPixel() > 18;
      if (big) {
        ctx.fillStyle = C.site; ctx.strokeStyle = '#0a0b0a'; ctx.lineWidth = 1;
        for (const [x, y] of grips) { ctx.fillRect(x - 3, y - 3, 6, 6); ctx.strokeRect(x - 3, y - 3, 6, 6); }
      }
    }
    // conflicts last, so a selected table in conflict still shows red
    if (conflicts.size) {
      ctx.lineWidth = 4; ctx.strokeStyle = C.halo; ctx.stroke(red);
      ctx.lineWidth = 2.2; ctx.strokeStyle = C.bad; ctx.stroke(red);
    }
    ctx.restore();
  }
  /** Live preview of a drag, Move, Copy or Paste: the tables at the destination and the displacement. */
  function drawEditPreview(ctx, m) {
    let from = null, to = null, ids = null, snapped = false;
    if (tableDrag?.targets) { from = tableDrag.start; to = dragEnd(); ids = selection; snapped = tableDrag.snapped; }
    else if (cmd && hoverPt) {
      const s = snapPt(hoverPt);
      snapped = s.snapped;
      if (cmd.base) { from = cmd.base; to = [s.lon, s.lat]; ids = new Set(cmd.ids); }
      else if (s.snapped) {
        const [x, y] = m.lonLatToScreen(s.lon, s.lat);
        ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.strokeRect(x - 6, y - 6, 12, 12);
      }
    }
    if (!from) return;
    const [ax, ay] = lonLatToMerc(...from), [bx, by] = lonLatToMerc(...to);
    const dx = bx - ax, dy = by - ay;
    const path = new Path2D();
    const [vx0, vy1] = m.screenToMerc(-20, -20), [vx1, vy0] = m.screenToMerc(m.width + 20, m.height + 20);
    let n = 0;
    for (const { id, q, box } of layout.tq) {
      if (!ids.has(id) || box[2] + dx < vx0 || box[0] + dx > vx1 || box[3] + dy < vy0 || box[1] + dy > vy1) continue;
      const [x0, y0] = m.mercToScreen(q[0] + dx, q[1] + dy);
      path.moveTo(x0, y0);
      for (let i = 1; i < 4; i++) { const [x, y] = m.mercToScreen(q[i * 2] + dx, q[i * 2 + 1] + dy); path.lineTo(x, y); }
      path.lineTo(x0, y0);
      n++;
    }
    ctx.save();
    if (n) {
      ctx.fillStyle = 'rgba(41, 77, 139, 0.75)'; ctx.fill(path);
      ctx.setLineDash([5, 3]); ctx.lineWidth = 1.6; ctx.strokeStyle = C.site; ctx.stroke(path); ctx.setLineDash([]);
    }
    // base point → destination, with the distance in metres
    const [sx0, sy0] = m.mercToScreen(ax, ay), [sx1, sy1] = m.mercToScreen(bx, by);
    ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1);
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = C.site; ctx.stroke();
    for (const [x, y] of [[sx0, sy0], [sx1, sy1]]) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = C.site; ctx.fill(); }
    if (snapped) { ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.strokeRect(sx1 - 6, sy1 - 6, 12, 12); }
    const [ux, uy] = localDelta(from, to);
    label(ctx, fmtLen(Math.hypot(ux, uy)), sx1 + 14, sy1 - 14, { align: 'left', color: C.site, bold: true, size: 13 });
    ctx.restore();
  }
  /** Selection box: left → right a window (blue, solid), right → left a crossing (green, dashed), as AutoCAD. */
  function drawSelBox(ctx) {
    const b = selBox, window = b.x1 >= b.x0;
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    ctx.save();
    ctx.fillStyle = window ? 'rgba(60, 130, 255, 0.16)' : 'rgba(70, 210, 110, 0.16)';
    ctx.fillRect(x, y, w, h);
    if (!window) ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5; ctx.strokeStyle = window ? '#5c9dff' : '#52d67a';
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function drawOverlay(ctx, m, forExport) {
    const showHandles = !forExport && mode === 'pan';
    if (!forExport) underlay.draw(ctx, m);        // the DXF drawing, below our own geometry
    // keep-out zones
    state.zones.forEach((z, i) => {
      ctx.beginPath(); pathRing(ctx, z);
      ctx.fillStyle = C.zoneFill; ctx.fill();
      ctx.setLineDash([6, 4]); ctx.lineWidth = i === selectedZone && !forExport ? 2.6 : 1.8;
      ctx.strokeStyle = i === selectedZone && !forExport ? C.sel : C.zone; ctx.stroke(); ctx.setLineDash([]);
    });
    // sites
    state.sites.forEach((b, i) => {
      const sel = i === selectedSite && !forExport;
      ctx.beginPath(); pathRing(ctx, b);
      ctx.fillStyle = C.siteFill; ctx.fill();
      ctx.lineWidth = sel ? 3 : 2.2; ctx.strokeStyle = sel ? C.sel : C.site; ctx.stroke();
    });
    roadShapes.forEach((road, i) => { if (forExport || i !== roadEdit) drawRoad(ctx, m, road); });
    const roadHover = !forExport && mode === 'road' && roadEdit < 0 && hoverPt ? snapPt(hoverPt) : null;
    const roadSnap = roadHover && (!roadHover.snapped || roadHover.edge) ? snapRoadPoint(hoverPt) : null;
    if (roadHover?.snapped && !roadSnap) drawSnap(ctx, roadHover);
    const roadTarget = roadSnap || (roadHover?.snapped ? [roadHover.lon, roadHover.lat] : null);
    if (!forExport && mode === 'road' && drawing?.length) {
      const target = roadTarget || (roadEdit < 0 && hoverPt && insideAoi(hoverPt.lon, hoverPt.lat)
        ? [hoverPt.lon, hoverPt.lat] : null);
      const points = target ? [...drawing, target] : drawing;
      const { width, offset } = roadDimensions();
      const size = width > 0 && offset >= 0 && Number.isFinite(width + 2 * offset) ? { width, offset } : { width: 0, offset: 0 };
      if (points.length > 1) drawRoad(ctx, m, geographicRoads([{ points, ...size }], state.sites, state.origin)[0]);
      ctx.fillStyle = C.roadEdge;
      for (const [lon, lat] of drawing) {
        const [x, y] = m.lonLatToScreen(lon, lat);
        ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (roadSnap) {
      const [x, y] = m.lonLatToScreen(...roadSnap);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = C.site; ctx.strokeStyle = C.halo; ctx.lineWidth = 2;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }
    // modules
    if (layout) {
      const quad = (q) => {
        const [x0, y0] = m.mercToScreen(q[0], q[1]); ctx.moveTo(x0, y0);
        for (let i = 1; i < 4; i++) { const [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]); ctx.lineTo(x, y); }
        ctx.closePath();
      };
      drawModules(ctx, m, stale && !forExport);
      if (!forExport) drawEdit(ctx, m);
      if (!forExport && mode === 'erase' && hoverPt && !eraseBox) {
        const md = moduleAt(hoverPt);
        if (md) { ctx.beginPath(); quad(md.m); ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.stroke(); }
      }
    }
    // handles
    if (state.inverterPlan) {
      const focus = forExport ? null : electricalControls.focus();
      if (focus?.inverter >= 0 && layout?.inverterGroups?.has(focus.inverter)) {
        const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
        ctx.beginPath();
        for (const { key, m: q } of layout.inverterGroups.get(focus.inverter)) {
          if (focus.string >= 0 && layout.allocation.assignments.get(key)?.string !== focus.string) continue;
          if (state.removed.has(key) || Math.max(q[0], q[2], q[4], q[6]) < west || Math.min(q[0], q[2], q[4], q[6]) > east
            || Math.max(q[1], q[3], q[5], q[7]) < south || Math.min(q[1], q[3], q[5], q[7]) > north) continue;
          ctx.moveTo(...m.mercToScreen(q[0], q[1]));
          for (let i = 2; i < 8; i += 2) ctx.lineTo(...m.mercToScreen(q[i], q[i + 1]));
          ctx.lineTo(...m.mercToScreen(q[0], q[1]));
        }
        ctx.lineWidth = 1.1; ctx.strokeStyle = C.sel; ctx.stroke();
      }
      const elHover = !forExport && mode === 'electrical' && hoverPt ? snapDraw(hoverPt) : null;
      if (elHover) drawSnap(ctx, elHover);
      const draft = forExport ? null : mode === 'electrical' ? electricalControls.draft(elHover, insideAoi)
        : electricalDrag && { action: 'move', points: [], point: electricalDrag.point };
      drawElectricalOverlay(ctx, m, {
        data: electricalDrawing, focus,
        axis: !forExport && (mode === 'electrical' || electricalDrag) ? state.electrical.axis : null,
        draft, trenches: draft?.action === 'trench' ? state.electrical.trenches : [],
      });
    }
    if (showHandles) {
      const rings = [];
      state.sites.forEach((b, i) => rings.push([b, i === selectedSite ? C.sel : C.site]));
      state.zones.forEach((z, i) => rings.push([z, i === selectedZone ? C.sel : C.zone]));
      for (const [ring, col] of rings) {
        ring.forEach(([lon, lat], i) => {
          const [x, y] = scr(lon, lat);
          const sel = selectedVertex && ringRef(selectedVertex.ring) === ring && selectedVertex.index === i;
          ctx.beginPath(); ctx.arc(x, y, sel ? 7 : 5, 0, Math.PI * 2);
          ctx.fillStyle = sel ? C.sel : '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = sel ? '#0a0b0a' : col; ctx.stroke();
          const [x2, y2] = scr(...ring[(i + 1) % ring.length]);
          if (Math.hypot(x2 - x, y2 - y) >= 40) {
            ctx.beginPath(); ctx.arc((x + x2) / 2, (y + y2) / 2, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = col; ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1;
          }
        });
      }
    }
    // drawing in progress
    if (!forExport && (mode === 'draw' || mode === 'zone') && !drawing?.length && hoverPt) drawSnap(ctx, snapPt(hoverPt));
    if (!forExport && mode !== 'road' && drawing && drawing.length) {
      const col = mode === 'zone' ? C.zone : C.site;
      const pts = drawing.map(([lon, lat]) => scr(lon, lat));
      const hs = hoverPt ? snapPt(hoverPt) : null;
      const live = hs ? [hs.sx, hs.sy] : null;
      drawSnap(ctx, hs);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (live) ctx.lineTo(...live);
      ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      if (live && pts.length >= 2) {
        ctx.beginPath(); ctx.moveTo(...live); ctx.lineTo(...pts[0]);
        ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
      }
      pts.forEach(([x, y], i) => {
        ctx.beginPath(); ctx.arc(x, y, i === 0 && pts.length >= 3 ? 6.5 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      });
    }
    // Work area preview and lock share the outline; the map clips tiles only after locking.
    const aoi = state.aoi || (!aoiBox && aoiDraft);
    if (aoi && !forExport) {
      const [x0, y0] = scr(aoi[0], aoi[3]), [x1, y1] = scr(aoi[2], aoi[1]);
      ctx.beginPath(); ctx.rect(0, 0, m.width, m.height); ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = 'rgba(10, 11, 10, 0.86)'; ctx.fill('evenodd');
      ctx.setLineDash([8, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = C.site; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
    }
    if (aoiBox && !forExport) {
      ctx.setLineDash([8, 5]); ctx.lineWidth = 1.8; ctx.strokeStyle = C.site;
      ctx.strokeRect(Math.min(aoiBox.x0, aoiBox.x1), Math.min(aoiBox.y0, aoiBox.y1), Math.abs(aoiBox.x1 - aoiBox.x0), Math.abs(aoiBox.y1 - aoiBox.y0));
      ctx.setLineDash([]);
    }
    // ruler
    if (!forExport && mode === 'measure') {
      const live = measure && !measure.done && hoverPt ? snapPt(hoverPt) : (!measure && hoverPt ? snapPt(hoverPt) : null);
      const ll = measure ? [...measure.pts, ...(live && !measure.done ? [[live.lon, live.lat]] : [])] : [];
      if (ll.length) {
        const f = localFrame(...ll[0]);
        const loc = ll.map((q) => f.toLocal(...q)), pts = ll.map((q) => scr(...q));
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.lineWidth = 4; ctx.strokeStyle = C.halo; ctx.stroke();
        ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.stroke();
        let tot = 0;
        for (let i = 1; i < pts.length; i++) {
          const d = Math.hypot(loc[i][0] - loc[i - 1][0], loc[i][1] - loc[i - 1][1]);
          tot += d;
          const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
          if (Math.hypot(x2 - x1, y2 - y1) > 46) label(ctx, fmtLen(d), (x1 + x2) / 2, (y1 + y2) / 2 - 12, { color: C.sel, bold: true });
        }
        pts.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.stroke(); });
        if (pts.length > 1) {
          const [lx, ly] = pts[pts.length - 1];
          label(ctx, pts.length > 2 ? `Σ ${fmtLen(tot)}` : fmtLen(tot), lx + 12, ly + 16, { align: 'left', color: C.sel, bold: true, size: 13 });
        }
      }
      if (live?.snapped) {
        const [x, y] = scr(live.lon, live.lat);
        ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.strokeRect(x - 6, y - 6, 12, 12);
      }
    }
    // table editing: move / copy preview and the selection box
    if (!forExport && layout && mode === 'select') drawEditPreview(ctx, m);
    if (!forExport && selBox) drawSelBox(ctx);
    // erase box
    if (!forExport && eraseBox) {
      ctx.beginPath();
      ctx.rect(Math.min(eraseBox.x0, eraseBox.x1), Math.min(eraseBox.y0, eraseBox.y1), Math.abs(eraseBox.x1 - eraseBox.x0), Math.abs(eraseBox.y1 - eraseBox.y0));
      ctx.fillStyle = eraseBox.restore ? 'rgba(159, 192, 255, 0.15)' : 'rgba(255, 90, 75, 0.15)'; ctx.fill();
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4; ctx.strokeStyle = eraseBox.restore ? C.modEdge : C.zone; ctx.stroke(); ctx.setLineDash([]);
    }
    // search pin
    if (state.pin && !forExport) {
      const [x, y] = scr(...state.pin);
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.bezierCurveTo(x - 9, y - 12, x - 9, y - 24, x, y - 24); ctx.bezierCurveTo(x + 9, y - 24, x + 9, y - 12, x, y);
      ctx.fillStyle = C.site; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#0a0b0a'; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y - 16, 3, 0, Math.PI * 2); ctx.fillStyle = '#0a0b0a'; ctx.fill();
    }
  }

  /* ── scale bar ───────────────────────────────────────────────────── */
  function niceScale(mpp, maxPx = 110) {
    const raw = mpp * maxPx;
    const p = 10 ** Math.floor(Math.log10(raw));
    const n = [5, 2, 1].map((k) => k * p).find((v) => v <= raw) || p;
    return { m: n, px: n / mpp };
  }
  function updateScale() {
    const s = niceScale(map.metresPerPixel());
    $('#ly-scale-bar').style.width = `${s.px.toFixed(1)}px`;
    $('#ly-scale-txt').textContent = s.m >= 1000 ? `${F.plain.format(s.m / 1000)} km` : `${F.plain.format(s.m)} m`;
  }

  /* ── exports ─────────────────────────────────────────────────────── */
  const stamp = () => new Date().toISOString().slice(0, 10);
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  /** "96 × 28 + 6 × 14" (tables × modules per table), or '' when it would not help. */
  function tableSizesText(s) {
    if (!s || layout?.allocation || !s.tableSizes?.length || s.tableSizes.length > 3) return '';
    return tableBreakdown(s.tableSizes, (n) => F.int.format(n));
  }
  function summaryLines() {
    const p = layout?.params || lastParams, s = lastSummary;
    if (!p || !s) return [t('ly.x.title')];
    const tableCount = `${F.int.format(s.tables)} ${t('ly.x.tables').toLowerCase()}`;
    const sizes = tableSizesText(s);
    const tableCapacity = !sizes ? '' : s.tableSizes.length === 1 ? ` × ${F.int.format(s.tableSizes[0][0])}` : ` (${sizes})`;
    return [
      t('ly.x.title'),
      `${F.kwp.format(s.kwp)} kWp · ${F.int.format(s.modules)} × ${F.m0.format(p.wp)} Wp`,
      `${t('ly.x.layout')}: ${p.stack}${p.orient} · ${p.tableMode === 'row' ? t('ly.rows') : tableCount + tableCapacity} · β ${F.plain.format(p.tilt)}° · ${t('ly.azimuth')} ${F.plain.format(p.azimuth)}°`,
      `${t('ly.x.pitch')} ${fmtLen(p.pitch)} · GCR ${F.pct.format((tableGeom(p).D / p.pitch) * 100)}% · ${t('ly.x.site')} ${siteLocal ? fmtArea(siteLocal.area) : '—'}`,
      stamp(),
    ];
  }
  const liveModules = () => (layout ? layout.result.tables.flatMap((tb) => tb.modules.filter((md) => !state.removed.has(md.key))) : []);
  const toLL = (c) => c.map(([x, y]) => layout.frame.toLonLat(x, y));
  $('#ly-el-csv').addEventListener('click', () => {
    const excel = {
      headers: t('ly.el.csv.head').split('|'), total: t('ly.el.csv.total'),
      decimal: (1.5).toLocaleString(document.documentElement.lang || undefined).includes(',') ? ',' : '.',
      words: { ok: t('ly.el.csv.ok'), incomplete: t('ly.el.csv.incomplete'), chain: t('ly.el.chain'), leapfrog: 'Leapfrog' },
    };
    excel.sep = excel.decimal === ',' ? ';' : ',';
    download(`pv-cables-${stamp()}.csv`, electricalCsv(electricalSolution, excel), 'text/csv;charset=utf-8');
  });

  $('#ly-x-dxf').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const mods = liveModules();
    const tables = layout ? layout.result.tables.filter((tb) => tb.modules.some((md) => !state.removed.has(md.key))).map((tb) => toLL(tb.corners)) : [];
    const dxf = buildLayoutDXF({
      sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin,
      tables, modules: mods.map((md) => toLL(md.corners)), electrical: electricalDrawing, lines: summaryLines(),
    });
    download(`pv-layout-${stamp()}.dxf`, dxf, 'application/dxf');
  });
  $('#ly-x-kml').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const kml = buildLayoutKML({
      title: t('ly.x.title'), lines: summaryLines(), sites: state.sites, zones: state.zones,
      roads: state.roads, origin: state.origin,
      modules: liveModules().map((md) => toLL(md.corners)),
      names: {
        site: (n) => t('ly.site.n', { n }), zone: (n) => t('ly.zone.n', { n }), modules: t('ly.x.modules'),
        road: (n) => t('ly.x.roadName', { n }), roadMargin: (n) => t('ly.x.roadMarginName', { n }),
      },
    });
    download(`pv-layout-${stamp()}.kml`, kml, 'application/vnd.google-earth.kml+xml');
  });
  $('#ly-x-save').addEventListener('click', () => {
    const underlayData = underlay.exportData(2e6);   // the DXF drawing travels with the project when small
    download(`pv-layout-${stamp()}.json`, JSON.stringify(underlayData ? { ...snapshot(), underlayData } : snapshot(), null, 1), 'application/json');
    toast(t('ly.toast.saved'));
  });
  $('#ly-x-png').addEventListener('click', async () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const W = map.width, H = map.height, k = 2;
    const cv = document.createElement('canvas');
    cv.width = W * k; cv.height = H * k;
    const c = cv.getContext('2d');
    c.scale(k, k);
    c.fillStyle = '#1a1d1a'; c.fillRect(0, 0, W, H);
    if (BASEMAPS[state.basemap].cors) for (const tl of map.visibleTiles()) { try { c.drawImage(tl.img, tl.x, tl.y, tl.size + 0.5, tl.size + 0.5); } catch { /* skip */ } }
    drawOverlay(c, map, true);
    // scale bar + north arrow
    const sc = niceScale(map.metresPerPixel(), 140);
    const sx = W - sc.px - 24, sy = H - 26;
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx, sy - 4); c.lineTo(sx, sy); c.lineTo(sx + sc.px, sy); c.lineTo(sx + sc.px, sy - 4); c.stroke();
    label(c, sc.m >= 1000 ? `${F.plain.format(sc.m / 1000)} km` : `${F.plain.format(sc.m)} m`, sx + sc.px / 2, sy - 11);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(W - 34, 16); c.lineTo(W - 26, 38); c.lineTo(W - 34, 33); c.lineTo(W - 42, 38); c.closePath(); c.fill();
    label(c, 'N', W - 34, 50, { bold: true });
    c.font = '500 10px system-ui, sans-serif'; c.fillStyle = 'rgba(255,255,255,.75)'; c.textAlign = 'right';
    c.fillText(BASEMAPS[state.basemap].cors ? BASEMAPS[state.basemap].attribution : '', W - 10, H - 6);
    cv.toBlob((b) => { if (b) download(`pv-layout-${stamp()}.png`, b, 'image/png'); }, 'image/png');
  });

  /* ── project sheet (print / PDF) ─────────────────────────────────── */
  const printEl = $('#ly-print'), sheetEl = $('#ly-sheet');
  function sheetData() {
    const p = layout?.params || lastParams, s = lastSummary;
    const all = state.sites.flat();
    const lons = all.map((q) => q[0]), lats = all.map((q) => q[1]);
    const lon = (Math.min(...lons) + Math.max(...lons)) / 2, lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const [E, N] = wgsToEgsa(lon, lat);
    const perim = siteLocal.sites.reduce((sum, r) => sum + edgeLengths(r).reduce((a, b) => a + b, 0), 0);
    const pr = state.project, dash = '—';
    const g = p ? tableGeom(p) : null;
    const rows = [
      [t('ly.p.wgs'), `${lat.toFixed(6)}, ${lon.toFixed(6)}`],
      [t('ly.p.egsa'), `${E.toFixed(2)}, ${N.toFixed(2)}`],
      [t('ly.m.area'), fmtArea(siteLocal.area)],
      [t('ly.p.perim'), fmtLen(perim)],
    ];
    if (state.sites.length > 1) rows.push([t('ly.p.sites'), F.int.format(state.sites.length)]);
    if (state.zones.length) rows.push([t('ly.x.zones'), F.int.format(state.zones.length)]);
    if (state.roads.length) rows.push([t('ly.p.roads'), F.int.format(state.roads.length)]);
    rows.push([t('ly.power'), s ? `${F.kwp.format(s.kwp)} kWp` : dash]);
    rows.push([t('ly.m.modules'), s && p ? `${F.int.format(s.modules)} × ${F.m0.format(p.wp)} Wp` : dash]);
    if (stale && layout) rows.push([t('ly.p.layoutStatus'), t('ly.p.layoutStale')]);
    if (pr.model) rows.push([t('ly.p.model'), pr.model]);
    if (p) {
      const count = s ? F.int.format(s.tables) : dash;
      // "tables × modules per table" (by table length, e.g. 96 × 28 + 6 × 14), so it adds up to the module count
      const sizes = tableSizesText(s);
      const structure = p.tableMode === 'row' ? t('ly.rows') : !s && !layout?.allocation ? `${count} × ${g.cols * p.stack}`
        : sizes || `${count} ${t('ly.x.tables').toLowerCase()}`;
      rows.push([t('ly.x.layout'), `${p.stack}${p.orient} · ${structure}`]);
      rows.push([t('ly.p.tiltaz'), `${F.plain.format(p.tilt)}° / ${F.plain.format(p.azimuth)}°`]);
      rows.push([t('ly.p.pitchgap'), `${fmtLen(p.pitch)} / ${fmtLen(Math.max(0, p.pitch - g.a))}`]);
      rows.push([t('ly.m.gcr'), `${F.pct.format((g.D / p.pitch) * 100)}%`]);
      rows.push([t('ly.p.setbacks'), `${fmtLen(p.setback)} / ${fmtLen(p.keepout)}`]);
    }
    const sources = [[t('ly.p.siteSource'), pr.siteSource?.trim() || t('ly.p.sourceMissing')]];
    if (state.zones.length) sources.push([t('ly.p.zoneSource'), pr.zoneSource?.trim() || t('ly.p.sourceMissing')]);
    const printedModules = (mods) => mods.filter((md) => !state.removed.has(md.key)).map((md) => md.m);
    const pv = printedModules(layout?.mods || []);
    const pvGroups = layout?.inverterGroups && [...layout.inverterGroups].map(([inverter, mods]) => ({
      color: inverterColor(inverter), modules: printedModules(mods),
    }));
    return {
      size: state.sheet.size, orient: state.sheet.orient,
      fmtRatio: (v) => F.int.format(v),
      sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin, pv, pvGroups, electrical: electricalDrawing,
      underlay: underlay.sheetPaths(),
      tx: {
        sub: t('ly.p.drawing'), dataHead: t('ly.p.data'), legendHead: t('ly.p.legend'),
        legend: [t('ly.p.site'), t('ly.zones'), t('ly.p.pv')],
        road: t('ly.p.road'), roadMargin: t('ly.p.roadMargin'),
        inverter: 'Inverter', trench: t('ly.el.trenches'), dc: 'DC', ac: 'AC', outlet: t('ly.el.outlet'),
        rows, sources, sourcesHead: t('ly.p.sources'), sourceNote: t('ly.p.sourceNote'),
        scaleLbl: t('ly.p.scale'), stamp: t('ly.p.stamp'),
        block: [
          [t('ly.p.name'), pr.name || t('ly.x.title')],
          [t('ly.p.client'), pr.client || ''], [t('ly.p.location'), pr.location || ''],
          [t('ly.p.designer'), pr.designer || ''], [t('ly.p.date'), pr.date || stamp()],
          [t('ly.p.dwg'), pr.dwg || ''], [t('ly.p.rev'), pr.rev || ''],
        ],
      },
    };
  }
  let previewViewport = null, projTimer;
  function renderPreview() {
    const d = sheetData();
    const r = renderSheet({ ...d, viewport: previewViewport, workArea: aoiMercator() });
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
  $('#ly-p-close').addEventListener('click', closePreview);
  $('#ly-p-print').addEventListener('click', printSheet);
  $('#ly-x-print').addEventListener('click', openPreview);
  printEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePreview(); });

  /* ── beta gate: the tool is still in progress ────────────────────── */
  // SHA-256 of "ympbeta:" + code; a light gate, not security.
  const BETA_HASH = 'fe9478bef2a13f845d190dcb35081ceea622a32a3aaa91e74c344aa69aae7bc3';
  const betaEl = $('#ly-beta');
  const betaInput = $('#ly-beta-code');
  const betaError = $('#ly-beta-err');
  let betaUnlocked = false;
  let betaAttempt = 0;
  try { localStorage.removeItem('ymp:beta'); } catch { /* storage unavailable */ }

  function betaGate() {
    betaEl.hidden = betaUnlocked;
    if (!betaUnlocked) betaInput.focus({ preventScroll: true });
  }
  async function betaTry() {
    const attempt = ++betaAttempt;
    const code = betaInput.value.trim().toLowerCase();
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ympbeta:${code}`));
    if (attempt !== betaAttempt) return;
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== BETA_HASH) { betaError.textContent = t('ly.beta.bad'); return; }
    betaUnlocked = true;
    betaInput.value = '';
    betaError.textContent = '';
    betaGate();
    map.redraw();
  }
  $('#ly-beta-go').addEventListener('click', betaTry);
  betaInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') betaTry(); });

  /* ── share link ──────────────────────────────────────────────────── */
  const ringStr = (r) => r.map(([lon, lat]) => `${lon.toFixed(7)},${lat.toFixed(7)}`).join(';');
  const parseRing = (s) => {
    const r = String(s || '').split(';').map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
    return r.length >= 3 ? r : null;
  };
  const roadStr = ({ points, width, offset }) => `${width},${offset}~${ringStr(points)}`;
  const parseSharedRoad = (s) => {
    const [size, line, extra] = s.split('~');
    const dims = size.split(',');
    if (dims.length !== 2 || dims.some((v) => !v.trim()) || !line || extra !== undefined) return null;
    const [width, offset] = dims.map(Number);
    const coords = line.split(';').map((p) => p.split(','));
    if (coords.some((p) => p.length !== 2 || p.some((v) => !v.trim()))) return null;
    const points = coords.map((p) => p.map(Number));
    return parseRoad({ points, width, offset });
  };
  function hashParams() {
    const p = new URLSearchParams();
    p.set('v', `${state.view.lat.toFixed(6)},${state.view.lon.toFixed(6)},${state.view.z.toFixed(2)}`);
    if (state.basemap !== 'esri') p.set('bm', state.basemap);
    p.set('cfg', `${state.stack}${state.orient}`);
    if (state.tableMode === 'row') p.set('tm', 'row');
    if (state.align !== 'grid') p.set('al', state.align);
    if (!state.autoPitch) p.set('ap', '0');
    for (const [f, key] of Object.entries(URL_KEYS)) {
      if (f === 'pitch' && state.autoPitch) continue;
      const v = parseNum(state.inputs[f]);
      if (Number.isFinite(v) && v !== DEFAULTS[f]) p.set(key, String(v));
    }
    if (state.sites.length) p.set('sites', state.sites.map(ringStr).join('|'));
    if (state.filled && !state.inverterPlan) p.set('f', '1');
    if (state.zones.length) p.set('zones', state.zones.map(ringStr).join('|'));
    if (state.roads.length) p.set('roads', state.roads.map(roadStr).join('|'));
    return p;
  }
  function applyHash(p) {
    const sites = (p.get('sites') || p.get('site') || '').split('|').map(parseRing).filter(Boolean);
    const v = (p.get('v') || '').split(',').map(Number);
    // The address bar often repeats this browser's own (older) state, or carries no layout:
    // then the saved work is kept as it is. Only a link with other sites replaces it.
    if (!sites.length || sites.map(ringStr).join('|') === state.sites.map(ringStr).join('|')) {
      if (!state.sites.length && !state.aoi && v.length === 3 && v.every(Number.isFinite)) state.view = { lat: v[0], lon: v[1], z: v[2] };
      if (!sites.length && !state.sites.length && !state.zones.length && !state.roads.length && p.has('roads')) {
        state.roads = p.get('roads').split('|').map(parseSharedRoad).filter(Boolean);
      }
      afterLoad();
      return;
    }
    // a shared link carries the whole layout: start from the defaults, not the saved state
    clearProjectSession();
    Object.assign(state, projectDefaults());
    if (v.length === 3 && v.every(Number.isFinite)) state.view = { lat: v[0], lon: v[1], z: v[2] };
    if (BASEMAPS[p.get('bm')]) state.basemap = p.get('bm');
    const cfg = p.get('cfg');
    if (cfg && CONFIGS.includes(cfg)) { state.stack = Number(cfg[0]); state.orient = cfg[1]; }
    if (p.has('tm')) state.tableMode = p.get('tm') === 'row' ? 'row' : 'table';
    if (p.has('al')) state.align = ['free', 'opt'].includes(p.get('al')) ? p.get('al') : 'grid';
    if (p.has('ap')) state.autoPitch = p.get('ap') !== '0';
    for (const [f, key] of Object.entries(URL_KEYS)) {
      const n = parseNum(p.get(key));
      if (p.has(key) && Number.isFinite(n)) state.inputs[f] = F.plain.format(n);
    }
    state.sites = sites;
    state.origin = siteCentre(sites[0]);
    const roads = p.has('roads') ? p.get('roads').split('|').map(parseSharedRoad) : [];
    state.roads = roads.filter(Boolean);
    state.filled = p.get('f') === '1' && state.roads.length === roads.length;
    if (p.has('zones')) state.zones = (p.get('zones') || '').split('|').map(parseRing).filter(Boolean);
    afterLoad();
  }

  /* ── boot ────────────────────────────────────────────────────────── */
  afterLoad();
  syncHistory();
  updateScale();

  return {
    id: 'layout',
    onShow() { betaGate(); map.redraw(); updateScale(); },
    onHide() {
      betaAttempt++;
      betaUnlocked = false;
      betaEl.hidden = false;
      betaInput.value = '';
      betaError.textContent = '';
      closePreview();
    },
    onLangChange() {
      const vals = {};
      for (const f of NUM_FIELDS) vals[f] = parseNum(state.inputs[f]);
      buildFormatters();
      for (const f of NUM_FIELDS) if (Number.isFinite(vals[f])) state.inputs[f] = F.plain.format(vals[f]);
      setMode(mode);
      renderZones();
      underlay.refresh();
      recompute();
      updateScale();
      if (!printEl.hidden) renderPreview();
    },
    hashParams,
    applyHash,
    print() { if (betaUnlocked && openPreview()) printSheet(); },
  };
}
