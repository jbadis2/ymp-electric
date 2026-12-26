/**
 * PV Layout — project state: defaults, load / snapshot / save (localStorage), and the undo / redo history
 * of the geometry, removed modules, table edits and electrical layout.
 */
import { BASEMAPS } from './map.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { DEFAULTS, centroid, parseTableSizes, tableGeom, validate } from './fill.js?v=__BUILD__';
import { emptyEdits, parseEdits } from './edit.js?v=__BUILD__';
import { parseRoad } from './roads.js?v=__BUILD__';
import { manualElectricalFromProject, parseManualElectrical } from './manual-electrical.js?v=__BUILD__';
import { DEFAULT_MOUNT_HEIGHT, heightFromProject } from './terrain.js?v=__BUILD__';
import { parseStorage } from './storage.js?v=__BUILD__';
import { designOf } from './design-inputs.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';
import { parseGround } from './terrain-pitch.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:layout:v1';
export const NUM_FIELDS = ['setback', 'keepout', 'modLen', 'modWid', 'wp', 'cols', 'gapTable', 'tilt', 'azimuth', 'gapMod', 'pitch', 'minGap'];
export const CONFIGS = ['1P', '2P', '3P', '4P', '1L', '2L', '3L', '4L'];
export const ALIGNMENTS = ['grid', 'free', 'opt', 'custom'];
export const TABLE_SIZES_TEXT_MAX = 1000;
export const URL_KEYS = { setback: 'sb', keepout: 'ko', modLen: 'ml', modWid: 'mw', wp: 'wp', cols: 'nc', gapTable: 'gt', tilt: 'b', azimuth: 'az', gapMod: 'gm', pitch: 'd', minGap: 'mg' };
const GREECE = { lon: 23.9, lat: 38.4, z: 6.6 };
export const hasSavedView = (view) => view && [view.lon, view.lat, view.z].every(Number.isFinite);
const point = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null;
function ring(r) {
  if (!Array.isArray(r) || r.length < 3) return null;
  const points = r.map(point);
  return points.includes(null) ? null : points;
}

function parseSavedFill(value) {
  const { origin, sites, zones, roads, params, stale, keep = [], junctions, grid, ground } = value || {};
  const centre = point(origin);
  if (!centre || !Array.isArray(sites) || !sites.length || !Array.isArray(zones) || !Array.isArray(roads) || !params) return null;
  const boundaries = sites.map(ring), exclusions = zones.map(ring), access = roads.map(parseRoad);
  const stations = Array.isArray(keep) ? keep.map(ring) : [null];
  if (boundaries.includes(null) || exclusions.includes(null) || access.includes(null) || stations.includes(null)) return null;
  const { orient, stack, tableMode, align, autoPitch } = params;
  if (!['P', 'L'].includes(orient) || !['table', 'row'].includes(tableMode)
    || !ALIGNMENTS.includes(align) || typeof autoPitch !== 'boolean') return null;
  const heights = params.terrainPitch === true ? parseGround(ground) : null;
  if (params.terrainPitch === true && !heights) return null;
  const p = { ...DEFAULTS, orient, stack, tableMode, align, autoPitch, terrainPitch: Boolean(heights), roadAlign: params.roadAlign === true };
  for (const f of NUM_FIELDS) p[f] = typeof params[f] === 'number' ? params[f] : NaN;
  if (params.minGap === undefined) p.minGap = DEFAULTS.minGap;     // saved before the pitch by slope
  if (align === 'custom' && tableMode === 'table') p.tableSizes = parseTableSizes(params.tableSizes, stack);
  if (validate(p).length || !Number.isFinite(p.pitch) || p.pitch < tableGeom(p).a - 1e-9) return null;
  return {
    origin: centre, sites: boundaries, zones: exclusions, roads: access, params: p, stale: stale === true,
    ...(stations.length && { keep: stations }),   // the substations kept clear at that fill
    ...(junctions === true && { junctions }),     // and the corners where roads meet
    ...([true, 1, 2].includes(grid) && { grid }), // filled on the ΕΓΣΑ87 grid (see results.js)
    ...(heights && { ground: heights }),          // the heights its rows were spaced on
  };
}

export function createStore(app) {
  const { $, F } = app;

  /* ── state ───────────────────────────────────────────────────────── */
  const defaultInputs = () => {
    const out = { tableSizes: '' };
    for (const f of NUM_FIELDS) out[f] = F.plain.format(DEFAULTS[f]);
    return out;
  };
  const projectDefaults = () => ({
    view: { ...GREECE },
    basemap: 'esri',
    sites: [],               // boundaries (fields, roofs): [[[lon, lat]]]
    zones: [],               // [[[lon, lat]]]
    roads: [],               // [{ points: [[lon, lat]], width, offset, shift?, closed? }] (roads.js)
    origin: null,            // [lon, lat] of the local plane (fixed while the boundary is edited)
    inputs: defaultInputs(),
    orient: DEFAULTS.orient, stack: DEFAULTS.stack, tableMode: DEFAULTS.tableMode, align: DEFAULTS.align,
    roadAlign: DEFAULTS.roadAlign,         // together with any of the alignments
    autoPitch: DEFAULTS.autoPitch,
    terrainPitch: DEFAULTS.terrainPitch,   // only together with autoPitch
    filled: false,
    fill: null,              // geometry and parameters used by the last fill
    mountHeight: DEFAULT_MOUNT_HEIGHT,
    manualElectrical: parseManualElectrical(),
    storage: [],             // batteries, cabinets and PCS (storage.js), and the site equipment (site-objects.js)
    legacyElectrical: null,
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
    if (hasSavedView(s.view)) state.view = { lon: s.view.lon, lat: s.view.lat, z: s.view.z };
    if (BASEMAPS[s.basemap]) state.basemap = s.basemap;
    state.sites = (Array.isArray(s.sites) ? s.sites : [s.boundary]).map(ring).filter(Boolean);
    state.zones = Array.isArray(s.zones) ? s.zones.map(ring).filter(Boolean) : [];
    state.origin = point(s.origin);
    if (state.sites.length && !state.origin) state.origin = siteCentre(state.sites[0]);
    for (const f of NUM_FIELDS) if (typeof s.inputs?.[f] === 'string') state.inputs[f] = s.inputs[f].slice(0, 20);
    state.inputs.tableSizes = typeof s.inputs?.tableSizes === 'string' ? s.inputs.tableSizes.slice(0, TABLE_SIZES_TEXT_MAX) : '';
    if (s.orient === 'P' || s.orient === 'L') state.orient = s.orient;
    if (Number.isInteger(s.stack) && s.stack >= 1 && s.stack <= 4) state.stack = s.stack;
    if (s.tableMode === 'table' || s.tableMode === 'row') state.tableMode = s.tableMode;
    if (ALIGNMENTS.includes(s.align)) state.align = s.align;
    state.roadAlign = s.roadAlign === true;
    if (typeof s.autoPitch === 'boolean') state.autoPitch = s.autoPitch;
    state.terrainPitch = state.autoPitch && s.terrainPitch === true;
    const electrical = manualElectricalFromProject(s);
    state.manualElectrical = electrical.manual;
    state.legacyElectrical = electrical.archive;
    if (electrical.legacyModuleWp != null) state.inputs.wp = F.plain.format(electrical.legacyModuleWp);
    state.storage = parseStorage(s.storage);
    state.mountHeight = heightFromProject(s.mountHeight);
    const roads = Array.isArray(s.roads) ? s.roads.map(parseRoad) : [];
    state.roads = roads.filter(Boolean);
    state.filled = s.filled === true && state.roads.length === roads.length;
    state.fill = state.filled ? parseSavedFill(s.fill) : null;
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
    inputs: state.inputs, orient: state.orient, stack: state.stack, tableMode: state.tableMode, align: state.align, roadAlign: state.roadAlign,
    autoPitch: state.autoPitch, terrainPitch: state.terrainPitch, filled: state.filled, removed: [...state.removed], edits: state.edits, pin: state.pin,
    ...(state.filled && state.fill && { fill: { ...state.fill, stale: app.stale } }),
    manualElectrical: state.manualElectrical, ...(state.legacyElectrical && { legacyElectrical: state.legacyElectrical }),
    ...(state.storage.length && { storage: state.storage }), mountHeight: state.mountHeight,
    project: state.project, sheet: state.sheet, aoi: state.aoi, underlay: state.underlay,
  });
  try { loadState(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch { /* defaults */ }
  let saveTimer = null, unsaved = false;      // unsaved: the browser has no room for this project (or blocks storage)
  const writeSnapshot = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot()));
      unsaved = false;
    } catch {
      if (!unsaved) app.toast?.(t('ly.err.nosave'), 9000);
      unsaved = true;
    }
  };
  const save = (immediate = false) => {
    if (immediate) writeSnapshot();
    else {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(writeSnapshot, 300);
    }
  };
  window.addEventListener('pagehide', () => { if (saveTimer !== null) writeSnapshot(); });
  window.addEventListener('beforeunload', (e) => {
    if (saveTimer !== null) writeSnapshot();
    if (unsaved && state.sites.length) e.preventDefault();       // the browser asks before the work is lost
  });

  function siteCentre(ring) {
    const lon0 = ring.reduce((s, p) => s + p[0], 0) / ring.length, lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const f = localFrame(lon0, lat0);
    const [cx, cy] = centroid(ring.map(([lon, lat]) => f.toLocal(lon, lat)));
    return f.toLonLat(cx, cy);
  }

  /* ── undo / redo (geometry, the fill with its inputs, removed modules) ── */
  const undoStack = [], redoStack = [];
  const fillState = ({ origin, sites, zones, roads, params, keep, junctions, grid, ground }) => ({
    origin, sites, zones, roads, params, ...(keep && { keep }), ...(junctions && { junctions }), ...(grid && { grid }), ...(ground && { ground }),
  });
  const geomState = (design = designOf(state)) => JSON.stringify({
    b: state.sites, z: state.zones, roads: state.roads, o: state.origin,
    r: [...state.removed], e: state.edits, el: state.manualElectrical, st: state.storage,
    f: state.filled && state.fill ? fillState(state.fill) : null, i: design,
  });
  /** One undo step: the state now, or one taken earlier with geomState(). */
  function pushHistory(before = geomState()) {
    undoStack.push(before);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    syncHistory();
    app.onHistory?.();
  }
  let plotsOf = '', plotsThen = null;
  /** The plots as they were before the edit under way (its undo step); null without one. */
  function sitesBefore() {
    const last = undoStack.at(-1);
    if (last !== plotsOf) { plotsOf = last; plotsThen = last ? JSON.parse(last).b : null; }
    return plotsThen;
  }
  function restoreGeom(from, to) {
    if (!from.length) return;
    const before = JSON.parse(geomState());
    to.push(geomState());
    const g = JSON.parse(from.pop());
    state.sites = g.b; state.zones = g.z; state.roads = g.roads; state.origin = g.o; state.removed = new Set(g.r);
    state.edits = parseEdits(g.e);
    state.manualElectrical = parseManualElectrical(g.el);
    state.storage = parseStorage(g.st);
    app.selectedVertex = null; app.selectedZone = -1; app.selectedSite = app.selectedRoad = -1; app.drawing = null;
    app.cmd = null; app.tableDrag = null; app.selBox = null;
    if (app.mode === 'road' || app.mode === 'electrical') app.setMode('pan');
    if (JSON.stringify(before.f) !== JSON.stringify(g.f)) {
      // the panels come back as they were, with the inputs that made them
      Object.assign(state, g.i);
      state.fill = g.f && parseSavedFill(g.f);
      state.filled = Boolean(state.fill);
      app.renderZones();
      app.restoreLayout();
    } else {
      // the tables under the substations and the batteries come and go with them
      if (JSON.stringify(before.e) !== JSON.stringify(g.e)
        || JSON.stringify(before.el?.substations) !== JSON.stringify(state.manualElectrical.substations)
        || JSON.stringify(before.st) !== JSON.stringify(g.st)) app.rebuildLayout();
      if (JSON.stringify(before.b) === JSON.stringify(g.b) && JSON.stringify(before.z) === JSON.stringify(g.z)
        && JSON.stringify(before.roads) === JSON.stringify(g.roads)) app.afterEdit();
      else app.siteChanged({ follow: false });       // the gates are back where they were
    }
    syncHistory();
    app.onHistory?.();
  }
  // while a road is drawn, undo takes back its last point: the road is not lost, nor the work before it
  // a plot or zone being drawn likewise; and a corner still being dragged goes back to where it was
  const drawing = () => (app.mode === 'draw' || app.mode === 'zone') && app.drawing?.length > 0;
  const undo = () => {
    if (app.drawingRoad?.()) app.popPoint();
    else if (drawing()) { app.drawing.pop(); app.map.redraw(); }
    else if (app.dragging?.pushed) { app.modes.pan.cancel(); app.map.redraw(); }
    else restoreGeom(undoStack, redoStack);
  };
  const redo = () => { if (!app.drawingRoad?.() && !drawing() && !app.dragging?.pushed) restoreGeom(redoStack, undoStack); };
  /** Takes back the last pushHistory() of a change that was given up. */
  function dropHistory() {
    undoStack.pop();
    syncHistory();
  }
  function syncHistory() {
    $('#ly-undo').disabled = !undoStack.length;
    $('#ly-redo').disabled = !redoStack.length;
  }
  function clearHistory() {
    undoStack.length = redoStack.length = 0;
    syncHistory();
  }
  $('#ly-undo').addEventListener('click', undo);
  $('#ly-redo').addEventListener('click', redo);

  return {
    projectDefaults, state, loadState, snapshot, save, siteCentre, geomState, sitesBefore, pushHistory, dropHistory, undo, redo, syncHistory,
    clearHistory,
  };
}
