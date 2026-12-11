/**
 * PV Layout — computation and results: inputs → fill → the layout shown (with the manual table
 * edits and the inverter plan), the results panel, the inverter plan list, the electrical solution,
 * and the summary lines / sheet data used by the exports and the print sheet.
 */
import { localFrame, lonLatToMerc, wgsToEgsa } from './geo.js?v=__BUILD__';
import {
  DEFAULTS, autoPitch, validate, tableGeom, area, selfIntersects, sitesOverlap, fill, carryRemoved, summary,
  tableBreakdown, edgeLengths,
} from './fill.js?v=__BUILD__';
import { assignIds, fitChecker, applyEdits, hasEdits, findConflicts, emptyEdits } from './edit.js?v=__BUILD__';
import { geographicRoads } from './roads.js?v=__BUILD__';
import { solveElectrical, electricalLayers } from './electrical-layout.js?v=__BUILD__';
import {
  assignEditedInverterPlan, assignInverterPlan, inverterPlanPanelCount, inverterColor,
} from '../inverter-plan.js?v=__BUILD__';
import { parseNum, t } from '../../i18n.js?v=__BUILD__';
import { NUM_FIELDS } from './state.js?v=__BUILD__';

export function createResults(app) {
  const { changed, toast, root, $, F, fmtLen, fmtArea, state, save, form, map, electricalControls, pushHistory, underlay } = app;

  const out = {
    kwp: $('#ly-out-kwp'), modules: $('#ly-out-modules'), tables: $('#ly-out-tables'), rows: $('#ly-out-rows'),
    gcr: $('#ly-out-gcr'), gap: $('#ly-out-gap'), area: $('#ly-out-area'), msg: $('#ly-msg'),
    removed: $('#ly-removed'), removedN: $('#ly-removed-n'), dims: $('#ly-table-dims'),
  };

  const axisKey = () => JSON.stringify(state.electrical.axis || null);
  function refreshElectrical() {
    // a new or moved inverter line regroups the tables of the inverter plan
    if (app.layout?.allocation && app.layoutBase && app.layout.axisKey !== axisKey()) {
      rebuildLayout();
      renderResults();
      return;
    }
    app.electricalSolution = solveElectrical({
      project: state.electrical, plan: state.inverterPlan, layout: app.layout, removed: state.removed, origin: state.origin, stale: app.stale,
    });
    app.electricalDrawing = electricalLayers(app.electricalSolution, state.electrical.visible);
    electricalControls.refresh();
  }

  function roadsChanged() {
    state.filled = false;
    app.layout = null;
    app.stale = false;
    siteChanged();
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

  /* ── computation ─────────────────────────────────────────────────── */
  let calcTimer;
  function setInverterPlan(plan) {
    clearTimeout(calcTimer);
    if (plan && state.inverterPlan && JSON.stringify(plan) !== JSON.stringify(state.inverterPlan)) {
      state.electrical = { ...state.electrical, placements: {}, dcModes: {}, acTrenches: {} };
    }
    if (app.mode === 'electrical') app.setMode('pan');
    state.inverterPlan = plan;
    state.filled = false;
    app.layout = null;
    app.stale = false;
    recompute();
    save(true);
  }
  const cancelCalc = () => clearTimeout(calcTimer);
  function schedule(now = false) {
    app.syncControls();
    clearTimeout(calcTimer);
    if (now) recompute(); else calcTimer = setTimeout(recompute, 120);
  }
  function siteChanged() {
    app.renderZones();
    recompute(false, { geometryChanged: true });
  }
  function afterEdit() {
    renderResults();
    map.redraw();
    save();
  }

  let lastParams = null, lastSummary = null, lastError = '', siteLocal = null;
  let lastTables = null;     // tables of the last fill, kept when a road change clears the layout
  app.roadShapes = []; app.roadSnapSites = [];
  /**
   * Inputs → derived values and checks. The modules are placed only by fill()
   * (the "Fill" button); after any change an existing layout stays on the map,
   * marked as out of date, until the next fill.
   */
  function recompute(doFill = false, { geometryChanged = false } = {}) {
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
    app.syncControls();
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
    } else { app.layout = null; state.filled = false; }
    app.roadShapes = geographicRoads(state.roads, state.sites, state.origin);
    app.roadSnapSites = state.sites.map((ring) => ring.map(([lon, lat]) => lonLatToMerc(lon, lat)));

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
        const previous = app.layout ? app.layout.result.tables : state.filled ? null : lastTables;
        app.layoutBase = { tables: candidates, geom, frame: f, params: p, fits: fitChecker(sites, zones, p, roads) };
        app.layout = buildLayout(app.layoutBase);
        state.removed = carryRemoved(state.removed, app.layout.result.tables, previous);
        lastTables = app.layout.result.tables;
        state.filled = true;
        app.stale = false;
      }
    } else if (app.layout && (geometryChanged || Object.keys(p).some((key) => p[key] !== app.layout.params[key]))) {
      app.stale = true;
    }
    if (doFill && lastError && app.layout) app.stale = true;

    const canFill = !!(lastParams && siteLocal);
    const fb = $('#ly-fill');
    fb.disabled = !canFill;
    fb.classList.toggle('pulse', canFill && (!app.layout || app.stale));
    fb.querySelector('span').textContent = t(app.layout ? 'ly.refill' : 'ly.fill');
    $('#ly-unfill').hidden = !app.layout;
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
    // the inverter blocks follow the inverter line when there is one
    const axis = state.electrical.axis;
    const options = { axis: axis && axis.map((point) => f.toLocal(...point)) };
    const allocation = state.inverterPlan && (hasEdits(state.edits)
      ? assignEditedInverterPlan(lb.tables, edited, state.inverterPlan, options)
      : assignInverterPlan(edited, state.inverterPlan, options));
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
    return {
      result: { tables, geom: lb.geom }, mods, tabs, tq, frame: f, params: lb.params, allocation, inverterGroups, conflicts,
      axisKey: axisKey(),
    };
  }
  /** After an edit, undo or redo: the shown layout again from the same fill (no new fill). */
  function rebuildLayout() {
    if (!app.layout || !app.layoutBase) return;
    app.layout = buildLayout(app.layoutBase);
    lastTables = app.layout.result.tables;
    const ids = new Set(app.layout.tq.map((x) => x.id));
    app.selection = new Set([...app.selection].filter((id) => ids.has(id)));
    app.syncEditUi();
  }
  function runFill() {
    // a new fill starts from scratch: manual table edits are lost (after asking)
    if (hasEdits(state.edits)) {
      if (!window.confirm(t('ly.edit.discard'))) return;
      pushHistory();
      state.edits = emptyEdits();
      app.selection = new Set();
      app.cmd = null;
    }
    recompute(true);
    app.syncEditUi();
    if (lastError) toast(lastError);
  }
  $('#ly-fill').addEventListener('click', runFill);
  $('#ly-unfill').addEventListener('click', () => { pushHistory(); app.layout = null; state.filled = false; state.removed.clear(); state.edits = emptyEdits(); recompute(); });

  function renderPlan() {
    const plan = state.inverterPlan;
    $('#ly-inverter-plan').hidden = !plan;
    if (!plan) return;
    const info = $('#ly-plan-info');
    const missing = $('#ly-plan-missing');
    const fmt = (n) => F.int.format(n);
    const target = inverterPlanPanelCount(plan);
    const placed = new Array(plan.inverters.length).fill(0);
    if (app.layout?.inverterGroups) for (const [inverter, mods] of app.layout.inverterGroups) {
      for (const mod of mods) if (!state.removed.has(mod.key)) placed[inverter]++;
    }
    info.textContent = app.layout
      ? t('ly.plan.placed', { placed: fmt(lastSummary.modules), target: fmt(target) })
      : t('ly.plan.ready', { target: fmt(target) });
    const short = app.layout?.allocation ? target - app.layout.allocation.placed : 0;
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
      count.textContent = app.layout ? `${fmt(placed[i])}/${fmt(panels)}` : fmt(panels);
      count.setAttribute('aria-label', app.layout
        ? t('ly.plan.placed', { placed: fmt(placed[i]), target: fmt(panels) }) : t('ly.plan.target', { n: fmt(panels) }));
      li.append(swatch, detail, count);
      fragment.append(li);
    });
    $('#ly-plan-list').replaceChildren(fragment);
  }

  function renderResults() {
    const p = lastParams;
    const s = app.layout ? summary(app.layout.result, app.layout.params, state.removed) : null;
    lastSummary = s;
    const dash = '—';
    out.kwp.textContent = s ? F.kwp.format(s.kwp) : dash;
    out.modules.textContent = s ? F.int.format(s.modules) : dash;
    out.tables.textContent = s && app.layout.params.tableMode !== 'row' ? F.int.format(s.tables) : dash;
    out.rows.textContent = s ? F.int.format(s.rows) : dash;
    out.gcr.textContent = p ? `${F.pct.format((tableGeom(p).D / p.pitch) * 100)}%` : dash;
    out.gap.textContent = p ? fmtLen(Math.max(0, p.pitch - tableGeom(p).a)) : dash;
    out.area.textContent = siteLocal ? fmtArea(siteLocal.area) : dash;
    out.msg.hidden = !lastError;
    out.msg.textContent = lastError;
    // removed modules of this layout: placed minus counted (keys from other layouts do not count)
    const gone = s ? app.layout.mods.length - s.modules : state.removed.size;
    out.removed.hidden = !gone;
    out.removedN.textContent = t('ly.removed', { n: F.int.format(gone) });
    const res = root.querySelector('.ly-res');
    res.classList.toggle('stale', !s || app.stale);
    renderPlan();
    refreshElectrical();
  }

  /** "96 × 28 + 6 × 14" (tables × modules per table), or '' when it would not help. */
  function tableSizesText(s) {
    if (!s || app.layout?.allocation || !s.tableSizes?.length || s.tableSizes.length > 3) return '';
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
      `${t('ly.x.pitch')} ${fmtLen(p.pitch)} · GCR ${F.pct.format((tableGeom(p).D / p.pitch) * 100)}% · ${t('ly.x.site')} ${siteLocal ? fmtArea(siteLocal.area) : '—'}`,
      app.stamp(),
    ];
  }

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
    if (app.stale && app.layout) rows.push([t('ly.p.layoutStatus'), t('ly.p.layoutStale')]);
    if (pr.model) rows.push([t('ly.p.model'), pr.model]);
    if (p) {
      const count = s ? F.int.format(s.tables) : dash;
      // "tables × modules per table" (by table length, e.g. 96 × 28 + 6 × 14), so it adds up to the module count
      const sizes = tableSizesText(s);
      const structure = p.tableMode === 'row' ? t('ly.rows') : !s && !app.layout?.allocation ? `${count} × ${g.cols * p.stack}`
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
    const pv = printedModules(app.layout?.mods || []);
    const pvGroups = app.layout?.inverterGroups && [...app.layout.inverterGroups].map(([inverter, mods]) => ({
      color: inverterColor(inverter), modules: printedModules(mods),
    }));
    return {
      size: state.sheet.size, orient: state.sheet.orient,
      fmtRatio: (v) => F.int.format(v),
      sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin, pv, pvGroups, electrical: app.electricalDrawing,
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
          [t('ly.p.designer'), pr.designer || ''], [t('ly.p.date'), pr.date || app.stamp()],
          [t('ly.p.dwg'), pr.dwg || ''], [t('ly.p.rev'), pr.rev || ''],
        ],
      },
    };
  }

  return {
    refreshElectrical, roadsChanged, setInverterPlan, cancelCalc, schedule, siteChanged, afterEdit, recompute,
    rebuildLayout, summaryLines, sheetData,
  };
}
