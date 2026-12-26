/**
 * PV Layout — computation and results: inputs, fill, table edits, manual electrical
 * design, and the summary lines / sheet data used by exports and print.
 */
import { landArea, localFrame, lonLatToMerc, planFrame, mercToLonLat, wgsToEgsa } from './geo.js?v=__BUILD__';
import {
  DEFAULTS, LIMITS, autoPitch, parseTableSizes, validate, tableGeom, selfIntersects, sitesOverlap, fill,
  carryRemoved, summary, tableBreakdown, edgeLengths,
} from './fill.js?v=__BUILD__';
import { assignIds, fitChecker, applyEdits, hasEdits, findConflicts, closeTables, emptyEdits } from './edit.js?v=__BUILD__';
import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { parseRoad } from './roads.js?v=__BUILD__';
import { designOfFill } from './design-inputs.js?v=__BUILD__';
import { manualElectricalLayers, manualModuleKey, solveManualElectrical } from './manual-electrical.js?v=__BUILD__';
import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { blockedTables, fillKeepouts, keepoutOf } from './substation.js?v=__BUILD__';
import { tablesOnStorage } from './storage.js?v=__BUILD__';
import { storageLines, storageObjects } from './storage-report.js?v=__BUILD__';
import { parseNum, t } from '../../i18n.js?v=__BUILD__';
import { NUM_FIELDS } from './state.js?v=__BUILD__';
import { heightFromProject } from './terrain.js?v=__BUILD__';
import { terrainDesign } from './terrain-scene.js?v=__BUILD__';
import { packGround, rowSpacing, spacingText, unpackGround } from './terrain-pitch.js?v=__BUILD__';
import { sheetCableRows, sheetStationRows } from './sheet.js?v=__BUILD__';

export function createResults(app) {
  const { changed, toast, root, $, F, fmtLen, fmtArea, state, save, form, map, electricalControls, pushHistory, underlay } = app;

  const out = {
    kwp: $('#ly-out-kwp'), modules: $('#ly-out-modules'), tables: $('#ly-out-tables'), rows: $('#ly-out-rows'),
    gcr: $('#ly-out-gcr'), gap: $('#ly-out-gap'), area: $('#ly-out-area'), msg: $('#ly-msg'),
    removed: $('#ly-removed'), removedN: $('#ly-removed-n'), dims: $('#ly-table-dims'),
  };

  const electricalSolutionFor = (project) => solveManualElectrical({
    project, layout: app.layout, removed: state.removed, origin: state.origin, stale: app.stale,
    sites: project === state.manualElectrical ? state.sites : [],
    geometry: { mountHeight: heightFromProject(state.mountHeight) },
  });

  function refreshElectrical() {
    const solution = electricalSolutionFor(state.manualElectrical);
    app.electricalSolution = solution;
    app.electricalDrawing = manualElectricalLayers(solution, state.manualElectrical.visible);
    const layout = app.layout;
    if (layout) {
      const assignments = new Map(), groups = new Map();
      const unassigned = [];
      for (const [ref, mod] of layout.moduleByRef) {
        const string = solution.stringById.get(solution.stringByModule.get(ref));
        if (string && !app.stale && !state.removed.has(mod.key)) {
          assignments.set(mod.key, { inverter: string.inverter, string: string.id });
        }
        const inverter = assignments.get(mod.key)?.inverter;
        if (inverter == null) unassigned.push(mod);
        else {
          if (!groups.has(inverter)) groups.set(inverter, []);
          groups.get(inverter).push(mod);
        }
      }
      if (groups.size && unassigned.length) groups.set(null, unassigned);
      layout.manualAssignments = assignments;
      layout.inverterGroups = groups.size ? groups : null;
    }
    electricalControls.refresh();
    app.refreshSingleLineExport?.();
  }

  /* ── inputs ──────────────────────────────────────────────────────── */
  const readParams = () => {
    const p = { ...DEFAULTS };
    for (const f of NUM_FIELDS) p[f] = parseNum(state.inputs[f]);
    p.orient = state.orient; p.stack = state.stack; p.tableMode = state.tableMode; p.align = state.align; p.autoPitch = state.autoPitch;
    p.terrainPitch = state.terrainPitch; p.roadAlign = state.roadAlign;
    if (!p.terrainPitch) p.minGap = DEFAULTS.minGap;
    if (p.align === 'custom') {
      if (p.tableMode === 'row') p.align = 'grid';
      else p.tableSizes = parseTableSizes(state.inputs.tableSizes, p.stack);
    }
    return p;
  };
  const errText = (e, p) => {
    if (e.field === 'tableSizes' || e.field === 'cols') return t('ly.tableSizes.invalid', { max: F.int.format(LIMITS.cols.max * p.stack) });
    if (e.code === 'range') return t('err.range', { min: F.plain.format(e.params.min), max: F.plain.format(e.params.max) });
    return t(`err.${e.code}`);
  };
  const fillGeometry = ({ origin, sites, zones, roads }) => ({ origin, sites, zones, roads });
  // the same roads whatever the order of their keys
  const geometryKey = (source) => JSON.stringify({ ...fillGeometry(source), roads: source.roads.map(parseRoad) });
  const sameSizes = (a, b) => Object.is(a, b)
    || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((size, i) => size === b[i]));
  const paramsChanged = (p, previous) => Object.keys(p).some((key) => key === 'tableSizes'
    ? !sameSizes(p[key], previous[key]) : !Object.is(p[key], previous[key]));
  const formatSizes = (sizes) => [...sizes].reverse().map((size) => F.int.format(size)).join(' / ');
  /**
   * `grid`: 2 = filled on the ΕΓΣΑ87 grid, 1 = on that grid with the coordinates of its first day.
   * A fill saved before that keeps its own plane, so its tables and strings stay.
   */
  function localSites({ origin, sites, grid }) {
    const f = grid ? planFrame(...origin, grid === 1 ? 1 : 3) : localFrame(...origin);
    return { f, sites: sites.map((ring) => ring.map(([lon, lat]) => f.toLocal(lon, lat))) };
  }

  /* ── computation ─────────────────────────────────────────────────── */
  let calcTimer;
  const cancelCalc = () => clearTimeout(calcTimer);
  function schedule(now = false) {
    app.syncControls();
    clearTimeout(calcTimer);
    app.invalidateSingleLineExport?.();
    if (now) recompute(); else calcTimer = setTimeout(recompute, 120);
  }
  /** After an edit of the plots, the zones or the roads. How many gates left with their boundary. */
  function siteChanged({ follow = true } = {}) {
    const gone = (follow && app.storageControls?.followBoundary()) || 0;
    app.renderZones();
    recompute();
    return gone;
  }
  function afterEdit() {
    renderResults();
    map.redraw();
    save();
  }

  let lastParams = null, lastSummary = null, lastError = '', siteLocal = null;
  let lastTables = null;     // tables of the last fill, kept when the layout is cleared
  const mercator = (ring) => ring.map(([lon, lat]) => lonLatToMerc(lon, lat));
  // the axes (there and back, as rings), then the edges of the asphalt
  const roadSnaps = ({ roads, surfaces }) => [roads.map(({ axis }) => mercator([...axis, ...axis.slice(1, -1).reverse()])),
    surfaces.flatMap(({ body }) => body.map(mercator))];
  /** What a point of a road can snap to: the other roads. */
  const roadSnapsWithout = (index) => roadSnaps(geographicRoads(state.roads.filter((_, i) => i !== index), state.sites, state.origin));
  app.roadShapes = geographicRoads(); app.roadSnapSites = []; app.roadSnapRoads = [];
  /**
   * Inputs → derived values and checks. The modules are placed only by fill()
   * (the "Fill" button); after any change an existing layout stays on the map,
   * marked as out of date, until the next fill.
   */
  function recompute(doFill = false, { restoring = false } = {}) {
    const p = readParams();
    const lat = state.origin ? state.origin[1] : state.view.lat;
    if (state.autoPitch) {
      const ap = autoPitch({ ...p, pitch: 1 }, lat);
      if (Number.isFinite(ap)) {
        p.pitch = Math.ceil(ap * 100) / 100;            // rounded up to the centimetre
        state.inputs.pitch = F.plain.format(p.pitch);
      }
    }
    let awaitsGround = false;
    const errors = validate(p);
    for (const lbl of form.querySelectorAll('[data-field]')) {
      const sizes = lbl.dataset.field === 'cols';            // one field for the size or the sizes of the tables
      const e = errors.find((x) => x.field === lbl.dataset.field || (sizes && x.field === 'tableSizes'));
      lbl.classList.toggle('invalid', !!e);
      const el = lbl.querySelector('.err');
      if (el) el.textContent = e ? errText(e, p) : '';
      if (sizes) lbl.querySelector('input').setAttribute('aria-invalid', String(!!e));
    }
    app.syncControls();
    lastParams = errors.length ? null : p;
    lastError = '';

    if (lastParams) {
      const g = tableGeom(p);
      let dimensions = fmtLen(g.a);
      if (p.align === 'custom') dimensions = t('ly.tableSizes.dims', { sizes: formatSizes(p.tableSizes), wp: F.m0.format(p.wp), depth: fmtLen(g.a) });
      else if (p.tableMode === 'table') dimensions = `${g.cols * p.stack} × ${F.m0.format(p.wp)} Wp · ${F.m2.format(g.W)} × ${F.m2.format(g.a)} m`;
      out.dims.textContent = `${p.stack}${p.orient} · ${dimensions}`;
      if (p.pitch < g.a - 1e-9) lastError = t('ly.err.pitch', { a: fmtLen(g.a) });
    } else out.dims.textContent = '—';

    siteLocal = null;
    if (state.sites.length) {
      siteLocal = localSites({ ...fillGeometry(state), grid: 2 });
      siteLocal.area = state.sites.reduce((sum, r) => sum + landArea(r), 0);
    } else { app.layout = null; state.filled = false; }
    app.roadShapes = geographicRoads(state.roads, state.sites, state.origin);
    app.roadSnapSites = state.sites.map(mercator);
    app.roadSnapRoads = roadSnaps(app.roadShapes);

    const saved = restoring ? state.fill : null;
    if (doFill && siteLocal && saved) {
      // `true` is of the first day, by either rule: the one whose tables carry the saved work
      const source = saved.grid === true
        ? [2, 1].map((grid) => ({ ...saved, grid })).reduce((a, b) => (savedWorkOn(b) > savedWorkOn(a) ? b : a)) : saved;
      placeTables(source, localSites(source), saved.junctions === true);
      app.stale = !!app.layout && (saved.stale || paramsChanged(p, saved.params)
        || geometryKey(saved) !== geometryKey(state));
    } else if (doFill && lastParams && siteLocal && !lastError) {
      // the substations as keep-out zones, as they stand at this fill
      const keep = fillKeepouts(state.manualElectrical.substations, p.keepout);
      const junctions = !restoring || app.linkJunctions === true;
      // a link or project of before the ΕΓΣΑ87 grid opens on the plane it was made on
      const grid = !restoring || app.linkGrid === true ? 2 : null;
      const source = { ...fillGeometry(state), ...(grid && { grid }), params: p, ...(keep.length && { keep }) };
      if (!p.terrainPitch) placeTables(source, grid ? siteLocal : localSites(source), junctions);
      else if (ground?.key === groundPlace()?.key) placeTables({ ...source, grid: 2, ground: { ...ground.value, latitude: lat } }, siteLocal, true);
      else awaitsGround = restoring;                 // a shared link: filled once the heights are here
    } else if (app.layout) {
      // out of date only while something differs from the fill: putting a value back is enough
      app.stale = paramsChanged(p, app.layout.params) || !state.fill
        || geometryKey(state.fill) !== geometryKey(state);
    }
    if (restoring && awaitsGround) loadGround().then((ok) => {
      if (ok) recompute(true);
      else if (ok === false) { state.filled = false; save(); changed(); }
    });
    if (restoring) app.linkJunctions = app.linkGrid = false;
    if (restoring && !app.layout && !awaitsGround) state.filled = false;   // a link stays filled while its heights load
    if (!state.filled) state.fill = null;
    if (doFill && lastError && app.layout) app.stale = true;
    if (!lastError && app.layoutBase && app.layout && !app.stale && !app.layoutBase.tables.length) lastError = t('ly.err.none');

    const canFill = !!(lastParams && siteLocal);
    const fb = $('#ly-fill');
    fb.disabled = !canFill || Boolean(groundRequest);
    fb.classList.toggle('pulse', canFill && (!app.layout || app.stale));
    fb.querySelector('span').textContent = t(groundRequest ? 'ly.terrain.loading' : app.layout ? 'ly.refill' : 'ly.fill');
    $('#ly-unfill').hidden = !app.layout;
    renderResults();
    map.redraw();
    save();
    changed();
  }

  /* ── heights of the ground, for the pitch by slope (the data and the area of the 3D view) ── */
  let ground = null, groundRequest = null;      // { key, value } of the last area loaded; the request on its way
  function groundPlace() {
    if (!siteLocal) return null;
    const { bounds } = terrainDesign(state, null, null, siteLocal.f);
    return { frame: siteLocal.f, bounds, key: JSON.stringify([state.origin, bounds]) };
  }
  /** Loads the heights of the sites as they are now. False: not available; null: no longer asked for. */
  async function loadGround() {
    if (groundRequest) return null;
    const request = groundRequest = new AbortController();
    let failed = false;
    try {
      for (let place = groundPlace(); place && ground?.key !== place.key; place = groundPlace()) {
        recompute();                              // the button shows the wait
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
        const terrain = await app.loadProjectTerrain(place.frame, place.bounds, signal);
        if (request.signal.aborted) return null;
        ground = { key: place.key, value: packGround(terrain) };
      }
    } catch { failed = true; }
    finally { if (groundRequest === request) groundRequest = null; }
    if (request.signal.aborted) return null;
    recompute();
    if (failed) toast(t('ly.terrain.failed'));
    return !failed && Boolean(siteLocal);
  }
  function cancelGround() { groundRequest?.abort(); groundRequest = null; }

  /** The tables of a fill, with their ids. */
  function tablesOf({ params: p, ...source }, { f, sites }, junctions) {
    const local = (ring) => ring.map(([lon, lat]) => f.toLocal(lon, lat));
    const zones = [...source.zones, ...(source.keep || [])].map(local);
    const roads = source.roads.map((road) => ({ ...road, points: local(road.points) }));
    const heights = source.ground ? { terrain: unpackGround(source.ground), latitude: source.ground.latitude } : null;
    const candidates = [];
    let geom = null;
    sites.forEach((site, si) => {
      const r = fill(site, zones, p, roads, sites, junctions, heights);
      geom = r.geom;
      for (const tb of r.tables) candidates.push({ ...tb, row: `${si}:${tb.row}` });
    });
    assignIds(candidates);
    return { geom, candidates, zones, roads };
  }
  /** How many saved edits, removed modules and strings find their place on the tables of this fill. */
  function savedWorkOn(source) {
    const local = localSites(source);
    if (local.sites.some((r) => selfIntersects(r))) return 0;
    const { candidates } = tablesOf(source, local, source.junctions === true);
    const ids = new Set(candidates.map(({ id }) => id)), keys = new Set(candidates.flatMap((tb) => tb.modules.map(({ key }) => key)));
    const { del, move, add } = state.edits;
    const used = [...del, ...Object.keys(move), ...add.map(({ src }) => src),
      ...state.manualElectrical.strings.flatMap(({ modules }) => modules.map(({ tableId }) => tableId))];
    return used.filter((id) => ids.has(id)).length + [...state.removed].filter((key) => keys.has(key)).length;
  }

  /**
   * `junctions`: panels also keep off the rounded corners where roads meet. A fill saved before
   * those existed keeps its tables, so its strings stay; the tables now on a road show as conflicts.
   */
  function placeTables(source, { f, sites }, junctions = true) {
    const bad = sites.findIndex((r) => selfIntersects(r));
    if (bad >= 0) { lastError = t('ly.err.self', { n: bad + 1 }); return; }
    for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
      if (sitesOverlap(sites[i], sites[j])) { lastError = t('ly.err.overlap', { a: i + 1, b: j + 1 }); return; }
    }

    const p = source.params;
    const { geom, candidates, zones, roads } = tablesOf(source, { f, sites }, junctions);
    if (!candidates.length && !lastError) lastError = t('ly.err.none');
    // On refill, keep removals on unchanged tables. On reopen, the saved layout owns the removals.
    const previous = app.layout ? app.layout.placed : state.filled ? null : lastTables;
    // a substation that moved leaves its old place free; where it stands now, buildLayout sees to it
    const own = zones.slice(0, source.zones.length), fits = fitChecker(sites, own, p, roads);
    const onRoad = new Set();
    if (!junctions && roads.length) {
      const before = fitChecker(sites, own, p, roads, false);
      for (const { id, corners } of candidates) if (!fits(corners) && before(corners)) onRoad.add(id);
    }
    app.layoutBase = { tables: candidates, geom, frame: f, params: p, fits, onRoad };
    app.layout = buildLayout(app.layoutBase);
    state.removed = carryRemoved(state.removed, app.layout.placed, previous);
    lastTables = app.layout.placed;
    state.fill = { ...structuredClone(source), ...(roads.length && junctions && { junctions: true }) };
    state.filled = true;
    app.stale = false;
  }

  function restoreLayout() {
    cancelGround();
    app.layout = app.layoutBase = null;
    app.stale = false;
    lastTables = null;
    recompute(state.filled, { restoring: true });
  }
  /**
   * The fill with manual edits, in Mercator for drawing. The table and position
   * in the table identify a module after a move. Its mounting pattern protects
   * a saved string if the same table centre is reused by a different fill.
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
    const edited = applyEdits(lb.tables, state.edits);
    // no panels on a substation or within its keep-out: those tables are left out, as a zone would leave them
    const blocked = blockedTables(edited.tables, state.manualElectrical.substations, f, lb.params.keepout);
    // nor on a battery or PCS: they keep only their own footprint
    for (const id of tablesOnStorage(edited.tables, state.storage, f)) blocked.add(id);
    const tables = blocked.size ? edited.tables.filter(({ id }) => !blocked.has(id)) : edited.tables;
    const editedIds = edited.edited;
    const mods = [], tabs = [], tq = [];
    const moduleByRef = new Map();
    const { modLen, modWid, orient, stack, gapMod, tilt, azimuth } = lb.params;
    const mounting = [modLen, modWid, orient, stack, gapMod, tilt, azimuth].join(':');
    for (const tb of tables) {
      const q = quad(tb.corners);
      tq.push({ id: tb.id, q, box: [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])] });
      tabs.push(q);
      const pattern = `${mounting}:${tb.modules.length}`;
      for (const [slot, md] of tb.modules.entries()) {
        const m = quad(md.corners);
        const ref = { tableId: tb.id, slot, pattern };
        const center = mercToLonLat((m[0] + m[4]) / 2, (m[1] + m[5]) / 2);
        const mod = { key: md.key, m, ref, center };
        mods.push(mod);
        moduleByRef.set(manualModuleKey(ref), mod);
      }
    }
    const conflicts = findConflicts(tables, editedIds, lb.fits);
    for (const { id } of tables) if (lb.onRoad.has(id) && !editedIds.has(id)) conflicts.add(id);
    return {
      placed: edited.tables,           // also those that give way to a substation
      result: { tables, geom: lb.geom }, mods, tabs, tq, frame: f, params: lb.params, moduleByRef, conflicts, blocked,
      close: closeTables(tables, editedIds, lb.params, lb.geom.a),
    };
  }
  /** After an edit, undo or redo: the shown layout again from the same fill (no new fill). */
  function rebuildLayout() {
    if (!app.layout || !app.layoutBase) return;
    app.layout = buildLayout(app.layoutBase);
    lastTables = app.layout.placed;
    const ids = new Set(app.layout.tq.map((x) => x.id));
    app.selection = new Set([...app.selection].filter((id) => ids.has(id)));
    app.syncEditUi();
  }
  function runFill() {
    // one undo step brings back the panels on the map, the manual edits and the values they were made with
    const before = app.geomState(designOfFill(state, F.plain.format)), { edits, fill: previous, removed } = state;
    // a new fill starts from scratch: manual table edits are lost (after asking)
    if (hasEdits(edits)) {
      if (!window.confirm(t('ly.edit.discard'))) return;
      state.edits = emptyEdits();
    }
    app.select(null);
    app.cmd = null;
    recompute(true);
    if (state.fill === previous) { state.edits = edits; app.rebuildLayout(); } else pushHistory(before);
    app.syncEditUi();
    if (lastError) { toast(lastError); return; }
    const lost = app.electricalSolution.strings.filter(({ pending }) => pending).length;
    const back = removed.size - state.removed.size;
    const notes = [lost && t('ly.refill.lost', { n: F.int.format(lost) }), back > 0 && t('ly.refill.back', { n: F.int.format(back) })].filter(Boolean);
    if (notes.length) app.toastUndo(notes.join(' · '));
  }
  $('#ly-fill').addEventListener('click', async () => {
    cancelCalc();                                 // a value just typed is read now, not after the fill
    if (!state.terrainPitch || await loadGround()) runFill();     // without heights nothing is filled as if level
  });
  $('#ly-unfill').addEventListener('click', () => {
    const panels = lastSummary?.modules || 0;
    pushHistory();
    app.select(null);
    app.layout = null; state.filled = false; state.removed.clear(); state.edits = emptyEdits();
    recompute();
    app.toastDeleted({ panels });
  });

  function renderResults() {
    const p = lastParams;
    const s = app.layout ? summary(app.layout.result, app.layout.params, state.removed) : null;
    lastSummary = s;
    const dash = '—';
    out.kwp.textContent = s ? F.kwp.format(s.kwp) : dash;
    out.modules.textContent = s ? F.int.format(s.modules) : dash;
    out.tables.textContent = s && app.layout.params.tableMode !== 'row' ? F.int.format(s.tables) : dash;
    out.rows.textContent = s ? F.int.format(s.rows) : dash;
    const spacing = p && spacingOf(p);
    out.gcr.textContent = spacing ? spacing.gcr : dash;
    out.gap.textContent = spacing ? spacing.gap : dash;
    app.syncTerrainPitch?.();
    out.area.textContent = siteLocal ? fmtArea(siteLocal.area) : dash;
    out.msg.hidden = !lastError;
    out.msg.textContent = lastError;
    // removed modules of this layout: placed minus counted (keys from other layouts do not count)
    const gone = s ? app.layout.mods.length - s.modules : state.removed.size;
    out.removed.hidden = !gone;
    out.removedN.textContent = t('ly.removed', { n: F.int.format(gone) });
    const res = root.querySelector('.ly-res');
    res.classList.toggle('stale', !s || app.stale);
    refreshElectrical();
  }

  /** Pitch, row gap and GCR as text; by slope they come from the fill on the map. */
  function spacingOf(p) {
    if (!p.terrainPitch) return spacingText(p, tableGeom(p), [], F, fmtLen);
    const fillParams = app.layout?.params;
    return fillParams?.terrainPitch ? spacingText(fillParams, app.layout.result.geom, app.layoutBase.tables, F, fmtLen) : spacingText(p, tableGeom(p), [], F, fmtLen);
  }
  const pitchRange = () => (state.terrainPitch && app.layout?.params.terrainPitch ? spacingOf(app.layout.params).range : '');

  /** "96 × 28 + 6 × 14" (tables × modules per table), or '' when it would not help. */
  function tableSizesText(s) {
    if (!s?.tableSizes?.length || s.tableSizes.length > 3) return '';
    return tableBreakdown(s.tableSizes, (n) => F.int.format(n));
  }
  function summaryLines() {
    const p = app.layout?.params || lastParams, s = lastSummary;
    if (!p || !s) return [t('ly.x.title')];
    const tableCount = `${F.int.format(s.tables)} ${t('ly.x.tables').toLowerCase()}`;
    const sizes = tableSizesText(s);
    const tableCapacity = !sizes ? '' : s.tableSizes.length === 1 ? ` × ${F.int.format(s.tableSizes[0][0])}` : ` (${sizes})`;
    return [
      t('ly.x.title'),
      `${F.kwp.format(s.kwp)} kWp · ${F.int.format(s.modules)} × ${F.m0.format(p.wp)} Wp`,
      `${t('ly.x.layout')}: ${p.stack}${p.orient} · ${p.tableMode === 'row' ? t('ly.rows') : tableCount + tableCapacity} · β ${F.plain.format(p.tilt)}° · ${t('ly.azimuth')} ${F.plain.format(p.azimuth)}°`,
      `${t('ly.x.pitch')} ${spacingOf(p).pitch} · GCR ${spacingOf(p).gcr} · ${t('ly.x.site')} ${siteLocal ? fmtArea(siteLocal.area) : '—'}`,
      app.stamp(),
    ];
  }

  /** The substations as the reports give them: rating, size, inverters (names) and their AC / DC power. */
  function substationRows() {
    const controls = app.electricalControls, solution = app.electricalSolution;
    const loads = new Map(controls.loads().map((load) => [load.id, load]));
    return (solution.substations || []).map((station) => {
      const load = loads.get(station.id);
      return {
        id: station.id, name: controls.names.substation(station), kva: station.kva, length: station.length, width: station.width, height: station.height,
        inverters: (load?.inverters || []).map((id) => controls.names.inverter(solution.inverterById.get(id) || { id })),
        ac: load?.ac ?? 0, dc: load?.dc ?? 0, estimated: Boolean(load?.estimated && load.inverters.length), over: Boolean(load?.over),
      };
    });
  }

  /** What a drawing must say about its panels: older than the inputs, tables on something they may not touch. */
  const layoutStatus = () => (app.layout ? [app.stale && t('ly.p.layoutStale'),
    app.layout.conflicts.size && t('ly.sel.conflicts', { n: F.int.format(app.layout.conflicts.size) })].filter(Boolean) : []);
  function sheetData() {
    const p = app.layout?.params || lastParams, s = lastSummary;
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
    for (const status of layoutStatus()) rows.push([t('ly.p.layoutStatus'), status]);
    if (pr.model) rows.push([t('ly.p.model'), pr.model]);
    if (p) {
      const count = s ? F.int.format(s.tables) : dash;
      // "tables × modules per table" (by table length, e.g. 96 × 28 + 6 × 14), so it adds up to the module count
      const sizes = tableSizesText(s);
      const requested = p.align === 'custom' ? formatSizes(p.tableSizes) : String(g.cols * p.stack);
      const structure = p.tableMode === 'row' ? t('ly.rows') : !s ? `${count} × ${requested}`
        : sizes || `${count} ${t('ly.x.tables').toLowerCase()}`;
      rows.push([t('ly.x.layout'), `${p.stack}${p.orient} · ${structure}`]);
      rows.push([t('ly.p.tiltaz'), `${F.plain.format(p.tilt)}° / ${F.plain.format(p.azimuth)}°`]);
      rows.push([t('ly.p.pitchgap'), `${spacingOf(p).pitch} / ${spacingOf(p).gap}`]);
      rows.push([t('ly.m.gcr'), spacingOf(p).gcr]);
      rows.push([t('ly.p.setbacks'), `${fmtLen(p.setback)} / ${fmtLen(p.keepout)}`]);
    }
    const solution = app.electricalSolution, drawing = app.electricalDrawing;
    const placed = solution.inverters.length, strung = solution.strings.length;
    if (placed || strung) rows.push([t('ly.p.invStrings'), `${F.int.format(placed)} / ${F.int.format(strung)}`]);
    const acMissing = solution.schedule?.ac.filter(({ status }) => status === 'ac-missing').length || 0;
    if (acMissing) rows.push([t('ly.el.xlsx.inv.ac-missing'), F.int.format(acMissing), true]);
    const stationRows = substationRows(), byId = new Map(stationRows.map((row) => [row.id, row]));
    const zoneKeepout = app.layout?.params?.keepout ?? p?.keepout ?? 0;
    const electrical = {
      ...drawing,
      substations: (drawing.substations || []).map((station) => ({
        ...station, reach: keepoutOf(station, zoneKeepout), over: Boolean(byId.get(station.id)?.over),
        label: `${byId.get(station.id)?.name ?? station.name ?? ''} · ${F.int.format(station.kva)} kVA`,
      })),
    };
    const fmt = { m1: (v) => F.m1.format(v), int: (v) => F.int.format(v), plain: (v) => F.plain.format(v), label: t };
    const stations = sheetStationRows(stationRows, fmt);
    const reserve = solution.schedule?.settings.reserve ?? 0;
    const sources = [[t('ly.p.siteSource'), pr.siteSource?.trim() || t('ly.p.sourceMissing')]];
    if (state.zones.length) sources.push([t('ly.p.zoneSource'), pr.zoneSource?.trim() || t('ly.p.sourceMissing')]);
    const printedModules = (mods) => mods.filter((md) => !state.removed.has(md.key)).map((md) => md.m);
    const pv = printedModules(app.layout?.mods || []);
    const pvGroups = app.layout?.inverterGroups && [...app.layout.inverterGroups].map(([inverter, mods]) => ({
      color: inverter == null ? undefined : inverterColor(inverter), modules: printedModules(mods),
    }));
    return {
      size: state.sheet.size, orient: state.sheet.orient,
      fmtRatio: (v) => F.int.format(v),
      sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin, pv, pvGroups, electrical,
      storage: storageObjects(state.storage),
      underlay: underlay.sheetPaths(),
      tx: {
        sub: t('ly.p.drawing'), dataHead: t('ly.p.data'), legendHead: t('ly.p.legend'),
        legend: [t('ly.p.site'), t('ly.zones'), t('ly.p.pv')],
        road: t('ly.p.road'), roadMargin: t('ly.p.roadMargin'),
        inverter: t('ly.p.inverter'), trench: t('ly.el.trenches'), dc: t('ly.p.dc'), ac: t('ly.el.xlsx.item.ac'), outlet: t('ly.el.outlet'),
        dcPos: t('ly.el.xlsx.item.dcPos'), dcNeg: t('ly.el.xlsx.item.dcNeg'), extension: t('ly.p.extension'), acMissing: t('ly.p.acMissing'),
        storage: storageLines(state.storage, fmt),
        substation: t('ly.p.substation'), keepout: t('ly.p.keepout'),
        compartments: [t('ly.p.ss.mv'), t('ly.p.ss.tr'), t('ly.p.ss.lv')],
        cablesHead: t('ly.p.cables', { r: F.plain.format(reserve) }), cables: sheetCableRows(solution.schedule, fmt),
        stationsHead: t('ly.el.xlsx.substations'), stations,
        stationCols: [t('ly.ss.xlsx.col.name'), 'kVA', t('ly.ss.xlsx.col.count'), t('ly.ss.xlsx.col.ac')],
        stationNote: stations.some(({ over }) => over) ? `! ${t('ly.ss.over')}` : '',
        rows, sources, sourcesHead: t('ly.p.sources'), sourceNote: t('ly.p.sourceNote'),
        scaleLbl: t('ly.p.scale'), stamp: t('ly.p.stamp'),
        block: [
          [t('ly.p.name'), pr.name || t('ly.x.title')],
          [t('ly.p.client'), pr.client || ''], [t('ly.p.location'), pr.location || ''],
          [t('ly.p.designer'), pr.designer || ''], [t('ly.p.date'), pr.date || app.stamp()],
          [t('ly.p.dwg'), pr.dwg || ''], [t('ly.p.rev'), pr.rev || ''],
        ],
      },
    };
  }

  return {
    refreshElectrical, electricalSolutionFor, roadSnapsWithout, cancelCalc, schedule, siteChanged, afterEdit, recompute,
    pitchRange, restoreLayout, rebuildLayout, summaryLines, layoutStatus, sheetData, substationRows,
  };
}
