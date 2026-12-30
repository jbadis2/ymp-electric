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
const TAB_KEY = 'ymp:layout-tab';
const contentOf = (text) => text?.replace(/,"view":\{[^{}]*\}\}$/, '}') ?? null;
const inOrder = (key, value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).filter((k) => key || k !== 'view').sort().map((k) => [k, value[k]])) : value);
function sameContent(a, b) {
  if (a === b || a === null || b === null) return a === b;
  try { return JSON.stringify(JSON.parse(a), inOrder) === JSON.stringify(JSON.parse(b), inOrder); } catch { return false; }
}
export const NUM_FIELDS = ['setback', 'keepout', 'modLen', 'modWid', 'wp', 'cols', 'gapTable', 'tilt', 'azimuth', 'gapMod', 'pitch', 'minGap'];
export const CONFIGS = ['1P', '2P', '3P', '4P', '1L', '2L', '3L', '4L'];
export const ALIGNMENTS = ['grid', 'free', 'opt', 'custom'];
export const TABLE_SIZES_TEXT_MAX = 1000;
export const URL_KEYS = { setback: 'sb', keepout: 'ko', modLen: 'ml', modWid: 'mw', wp: 'wp', cols: 'nc', gapTable: 'gt', tilt: 'b', azimuth: 'az', gapMod: 'gm', pitch: 'd', minGap: 'mg' };
const GREECE = { lon: 23.9, lat: 38.4, z: 6.6 };
export const hasSavedView = (view) => view && [view.lon, view.lat, view.z].every(Number.isFinite);
const point = (p) => Array.isArray(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null;
function ring(r) {
  if (!Array.isArray(r) || r.length < 3) return null;
  const points = r.map(point);
  return points.includes(null) ? null : points;
}

function parseSavedFill(value) {
  const { origin, sites, zones, roads, params, stale, keep = [], junctions, grid, rules, ground } = value || {};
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
  if (params.minGap === undefined) p.minGap = DEFAULTS.minGap;
  if (align === 'custom' && tableMode === 'table') p.tableSizes = parseTableSizes(params.tableSizes, stack);
  if (validate(p).length || !Number.isFinite(p.pitch) || p.pitch < tableGeom(p).a - 1e-9) return null;
  return {
    origin: centre, sites: boundaries, zones: exclusions, roads: access, params: p, stale: stale === true,
    ...(stations.length && { keep: stations }),
    ...(junctions === true && { junctions }),
    ...([true, 1, 2].includes(grid) && { grid }),
    ...([2, 3].includes(rules) && { rules }),
    ...(heights && { ground: heights }),
  };
}

export function createStore(app) {
  const { $, F } = app;

  const defaultInputs = () => {
    const out = { tableSizes: '' };
    for (const f of NUM_FIELDS) out[f] = F.plain.format(DEFAULTS[f]);
    return out;
  };
  const projectDefaults = () => ({
    view: { ...GREECE },
    sites: [],
    zones: [],
    roads: [],
    origin: null,
    inputs: defaultInputs(),
    orient: DEFAULTS.orient, stack: DEFAULTS.stack, tableMode: DEFAULTS.tableMode, align: DEFAULTS.align,
    roadAlign: DEFAULTS.roadAlign,
    autoPitch: DEFAULTS.autoPitch,
    terrainPitch: DEFAULTS.terrainPitch,
    filled: false,
    fill: null,
    mountHeight: DEFAULT_MOUNT_HEIGHT,
    manualElectrical: parseManualElectrical(),
    storage: [],
    legacyElectrical: null,
    removed: new Set(),
    edits: emptyEdits(),
    pin: null,
    aoi: null,
    project: {},
    sheet: { size: 'A3', orient: 'landscape' },
    underlay: null,
  });
  const state = projectDefaults();
  const PROJ_KEYS = ['name', 'client', 'location', 'designer', 'model', 'dwg', 'rev', 'date', 'siteSource', 'zoneSource'];

  function loadState(s) {
    if (!s || typeof s !== 'object') return;
    if (hasSavedView(s.view)) state.view = { lon: s.view.lon, lat: s.view.lat, z: s.view.z };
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
    sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin,
    inputs: state.inputs, orient: state.orient, stack: state.stack, tableMode: state.tableMode, align: state.align, roadAlign: state.roadAlign,
    autoPitch: state.autoPitch, terrainPitch: state.terrainPitch, filled: state.filled, removed: [...state.removed], edits: state.edits, pin: state.pin,
    ...(state.filled && state.fill && { fill: { ...state.fill, stale: app.stale } }),
    manualElectrical: state.manualElectrical, ...(state.legacyElectrical && { legacyElectrical: state.legacyElectrical }),
    ...(state.storage.length && { storage: state.storage }), mountHeight: state.mountHeight,
    project: state.project, sheet: state.sheet, aoi: state.aoi, underlay: state.underlay, view: state.view,
  });
  const stored = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  const ownCopy = () => { try { return globalThis.sessionStorage?.getItem(TAB_KEY) ?? null; } catch { return null; } };
  const keepCopy = (text) => { try { globalThis.sessionStorage?.setItem(TAB_KEY, text); } catch { try { globalThis.sessionStorage?.removeItem(TAB_KEY); } catch { } } };
  const opened = ownCopy() ?? stored();
  try { loadState(JSON.parse(opened || 'null')); } catch { }
  let known = contentOf(opened), mine = null;
  const changedElsewhere = () => {
    const other = contentOf(stored());
    if (other === null) return false;
    if (!sameContent(other, known)) return true;
    known = other;
    return false;
  };
  let saveTimer = null, unsaved = false;
  const writeSnapshot = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    const text = JSON.stringify(snapshot()), content = contentOf(text);
    keepCopy(text);
    if (changedElsewhere()) {
      if (!sameContent(content, mine)) { unsaved = true; app.askOtherTab?.(); }
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, text);
      known = mine = content;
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
  const settleTabs = (keep) => {
    const text = stored();
    known = contentOf(text);
    if (keep) { unsaved = false; writeSnapshot(); return null; }
    unsaved = false;
    mine = null;
    try { return JSON.parse(text); } catch { return null; }
  };
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY && changedElsewhere()) app.askOtherTab?.(); });
  window.addEventListener('pagehide', () => { if (saveTimer !== null) writeSnapshot(); });
  window.addEventListener('beforeunload', (e) => {
    if (saveTimer !== null) writeSnapshot();
    if (unsaved && state.sites.length) e.preventDefault();
  });

  function siteCentre(ring) {
    const lon0 = ring.reduce((s, p) => s + p[0], 0) / ring.length, lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const f = localFrame(lon0, lat0);
    const [cx, cy] = centroid(ring.map(([lon, lat]) => f.toLocal(lon, lat)));
    return f.toLonLat(cx, cy);
  }

  const undoStack = [], redoStack = [];
  const fillState = ({ origin, sites, zones, roads, params, keep, junctions, grid, rules, ground }) => ({
    origin, sites, zones, roads, params, ...(keep && { keep }), ...(junctions && { junctions }), ...(grid && { grid }), ...(rules && { rules }), ...(ground && { ground }),
  });
  const geomState = (design = designOf(state)) => JSON.stringify({
    b: state.sites, z: state.zones, roads: state.roads, o: state.origin,
    r: [...state.removed], e: state.edits, el: state.manualElectrical, st: state.storage,
    f: state.filled && state.fill ? fillState(state.fill) : null, i: design,
  });
  function pushHistory(before = geomState()) {
    undoStack.push(before);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    syncHistory();
    app.onHistory?.();
  }
  let plotsOf = '', plotsThen = null;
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
    app.electricalControls?.pruneSelection?.();
    app.selectedVertex = null; app.selectedZone = -1; app.selectedSite = app.selectedRoad = -1; app.drawing = null;
    app.cmd = null; app.tableDrag = null; app.selBox = null;
    if (app.mode === 'road' || app.mode === 'electrical') app.setMode('pan');
    if (JSON.stringify(before.f) !== JSON.stringify(g.f)) {
      Object.assign(state, g.i);
      state.fill = g.f && parseSavedFill(g.f);
      state.filled = Boolean(state.fill);
      app.renderZones();
      app.restoreLayout();
    } else {
      if (JSON.stringify(before.e) !== JSON.stringify(g.e)
        || JSON.stringify(before.el?.substations) !== JSON.stringify(state.manualElectrical.substations)
        || JSON.stringify(before.st) !== JSON.stringify(g.st)) app.rebuildLayout();
      if (JSON.stringify(before.b) === JSON.stringify(g.b) && JSON.stringify(before.z) === JSON.stringify(g.z)
        && JSON.stringify(before.roads) === JSON.stringify(g.roads)) app.afterEdit();
      else app.siteChanged({ follow: false });
    }
    syncHistory();
    app.onHistory?.();
  }
  const drawing = () => (app.mode === 'draw' || app.mode === 'zone') && app.drawing?.length > 0;
  const undo = () => {
    if (app.drawingRoad?.()) app.popPoint();
    else if (drawing()) { app.drawing.pop(); app.map.redraw(); }
    else if (app.dragging?.pushed) { app.modes.pan.cancel(); app.map.redraw(); }
    else restoreGeom(undoStack, redoStack);
  };
  const redo = () => { if (!app.drawingRoad?.() && !drawing() && !app.dragging?.pushed) restoreGeom(redoStack, undoStack); };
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
    projectDefaults, state, loadState, snapshot, save, changedElsewhere, settleTabs, siteCentre, geomState, sitesBefore, pushHistory, dropHistory, undo, redo, syncHistory,
    clearHistory,
  };
}
