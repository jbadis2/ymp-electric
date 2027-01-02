import { createMap } from './map.js?v=__BUILD__';
import { parseManualElectrical, solveManualElectrical, manualElectricalLayers } from './manual-electrical.js?v=__BUILD__';
import { createManualElectricalControls } from './manual-electrical-controls.js?v=__BUILD__';
import { createStorageControls } from './storage-controls.js?v=__BUILD__';
import { createUnderlay } from './underlay.js?v=__BUILD__';
import { numberFormat, t, parseNum } from '../../i18n.js?v=__BUILD__';
import { NUM_FIELDS, createStore } from './state.js?v=__BUILD__';
import { createHitTest } from './hit.js?v=__BUILD__';
import { createResults } from './results.js?v=__BUILD__';
import { createOverlay } from './overlay.js?v=__BUILD__';
import { createInteraction } from './interaction.js?v=__BUILD__';
import { createPanMode } from './modes/pan.js?v=__BUILD__';
import { createSelectMode } from './modes/select.js?v=__BUILD__';
import { createDrawMode } from './modes/draw.js?v=__BUILD__';
import { createRoadMode } from './modes/road.js?v=__BUILD__';
import { createEraseMode } from './modes/erase.js?v=__BUILD__';
import { createAoiMode } from './modes/aoi.js?v=__BUILD__';
import { createMeasureMode } from './modes/measure.js?v=__BUILD__';
import { createManualElectricalMode } from './modes/manual-electrical.js?v=__BUILD__';
import { createSidebar } from './sidebar.js?v=__BUILD__';
import { createProject } from './project.js?v=__BUILD__';
import { createExports } from './exports.js?v=__BUILD__';
import { createPrint } from './print.js?v=__BUILD__';
import { createShare } from './share.js?v=__BUILD__';
import { createUndoToast } from './undo-toast.js?v=__BUILD__';
import { createSelection } from './selection.js?v=__BUILD__';
import { createSelectionBar } from './selection-bar.js?v=__BUILD__';
import { createSelectionOverlay } from './selection-overlay.js?v=__BUILD__';
import { createTerrainView } from './terrain-view.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

export function createLayoutTool({ root, toast, changed }) {
  const $ = (s) => root.querySelector(s);
  const app = { root, toast: (text, shown) => { app.hideUndo?.(); toast(text, shown); }, changed, $, modes: {} };

  const F = {};
  const buildFormatters = () => {
    Object.assign(F, {
      plain: numberFormat(0, 4), m1: numberFormat(1, 1), m2: numberFormat(2, 2), m0: numberFormat(0, 0),
      kwp: numberFormat(2, 2), int: new Intl.NumberFormat(numberFormat(0, 0).resolvedOptions().locale, { maximumFractionDigits: 0 }),
      survey: new Intl.NumberFormat(numberFormat(0, 0).resolvedOptions().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      deg: numberFormat(5, 5), egsa: numberFormat(2, 2), pct: numberFormat(0, 0),
    });
  };
  buildFormatters();
  const fmtLen = (m) => (m >= 100 ? `${F.m1.format(m)} m` : `${F.m2.format(m)} m`);
  const fmtArea = (a) => `${F.int.format(Math.round(a))} m² · ${F.m2.format(a / 1000)} ${t('ly.stremma')}`;
  const fmtSurvey = (a) => `${F.survey.format(a)} m² · ${F.m2.format(a / 1000)} ${t('ly.stremma')}`;
  Object.assign(app, { $, F, fmtLen, fmtArea, fmtSurvey });
  Object.assign(app, createStore(app));
  const { state, save, pushHistory, syncHistory } = app;

  const form = $('#ly-form');
  const mapEl = $('#ly-map');
  const statusMsg = $('#ly-status-msg');
  const cursorEl = $('#ly-cursor');

  app.mode = 'pan';
  app.drawing = null;
  app.roadEdit = -1;
  app.measure = null;
  app.hoverPt = null;
  app.dragging = null;
  app.eraseBox = null;
  app.aoiBox = null;
  app.aoiDraft = null;
  app.selectedZone = -1;
  app.selectedVertex = null;
  app.selectedSite = -1;
  app.selectedStorage = null;
  app.selectedRoad = -1;
  app.stale = false;
  app.layout = null;
  app.layoutBase = null;
  app.selection = new Set();
  app.selBox = null;
  app.tableDrag = null;
  app.cmd = null;
  app.clipboard = null;
  app.spaceDown = false;
  app.electricalSolution = solveManualElectrical({ project: state.manualElectrical });
  app.electricalDrawing = manualElectricalLayers(app.electricalSolution, state.manualElectrical.visible);

  const map = createMap(mapEl, {
    onRender: (ctx, m) => app.drawOverlay(ctx, m, false),
    onView: (m) => {
      const [lon, lat] = m.center();
      state.view = { lon, lat, z: m.zoom };
      app.updateScale();
      save();
    },
    handler: {
      down: (pt) => app.onDown(pt), drag: (pt) => app.onDrag(pt), up: (pt, moved) => app.onUp(pt, moved), cancel: () => app.onCancel(),
      click: (pt) => app.onClick(pt), dblclick: (pt) => app.onDblClick(pt), hover: (pt) => app.onHover(pt), context: (pt) => app.onContext(pt),
      leave: () => { app.hoverPt = null; cursorEl.textContent = ''; map.redraw(); },
    },
  });
  const underlay = createUnderlay({
    root, map, mapEl, toast: app.toast, fmtArea: fmtSurvey,
    onMove: (change) => app.moveOnto(change),
    getMeta: () => state.underlay,
    setMeta: (meta) => { state.underlay = meta; save(); },
    begin: () => app.setMode('pan'),
    status: (text) => { statusMsg.textContent = text; },
    onPick: (ring, kind) => {
      pushHistory();
      if (kind === 'site') app.addSite(ring);
      else { state.zones.push(ring); app.siteChanged(); app.select({ kind: 'zone', ids: new Set([state.zones.length - 1]) }); }
    },
  });
  Object.assign(app, { form, mapEl, statusMsg, cursorEl, map, underlay });
  const electricalControls = createManualElectricalControls(app, {
    commit: (next, history = true) => {
      const parsed = parseManualElectrical(next);
      if (JSON.stringify(parsed) === JSON.stringify(state.manualElectrical)) return;
      if (history) pushHistory();
      const stations = JSON.stringify(state.manualElectrical.substations);
      state.manualElectrical = parsed;
      if (JSON.stringify(parsed.substations) !== stations) {
        app.rebuildLayout();
        app.electricalControls.followBlocked();
        app.afterEdit();
        return;
      }
      app.refreshElectrical();
      map.redraw();
      save();
    },
    begin: () => { app.setMode('electrical'); mapEl.focus(); },
    end: () => { app.setMode('pan'); mapEl.focus(); },
  });
  app.electricalControls = electricalControls;
  app.storageControls = createStorageControls(app);

  Object.assign(app, createUndoToast(app));
  Object.assign(app, createHitTest(app));
  Object.assign(app, createSelection(app));
  Object.assign(app, createResults(app));
  Object.assign(app, createSelectionOverlay(app));
  Object.assign(app, createOverlay(app));
  Object.assign(app, createPanMode(app));
  Object.assign(app, createSelectMode(app));
  Object.assign(app, createDrawMode(app));
  Object.assign(app, createRoadMode(app));
  Object.assign(app, createEraseMode(app));
  Object.assign(app, createAoiMode(app));
  Object.assign(app, createMeasureMode(app));
  createManualElectricalMode(app);
  Object.assign(app, createSelectionBar(app));
  Object.assign(app, createInteraction(app));
  Object.assign(app, createSidebar(app));
  Object.assign(app, createProject(app));
  Object.assign(app, createExports(app));
  Object.assign(app, createPrint(app));
  Object.assign(app, createShare(app));
  Object.assign(app, createTerrainView(app));

  app.afterLoad();
  if (app.changedElsewhere()) app.askOtherTab();
  syncHistory();
  app.updateScale();

  return {
    id: 'layout',
    onShow() { map.redraw(); app.updateScale(); },
    onHide() {
      app.closePreview();
      app.closeTerrain();
    },
    onLangChange() {
      const vals = {};
      for (const f of NUM_FIELDS) vals[f] = parseNum(state.inputs[f]);
      buildFormatters();
      for (const f of NUM_FIELDS) if (Number.isFinite(vals[f])) state.inputs[f] = F.plain.format(vals[f]);
      app.setMode(app.mode);
      app.renderZones();
      underlay.refresh();
      app.refreshSource();
      app.recompute();
      app.updateScale();
      app.refreshPreview();
    },
    cableDesign() {
      const { schedule, bundles, acBundles, inverterById, strings } = app.electricalSolution;
      if (!schedule || !strings.length) return null;
      const name = (id) => inverterById.get(id)?.name || `INV-${id + 1}`;
      const dc = schedule.strings.filter(({ positive, negative, modules }) => Number.isFinite(positive) && Number.isFinite(negative) && modules > 0);
      const ac = schedule.ac.filter(({ total }) => Number.isFinite(total));
      const most = (list) => (list || []).reduce((max, { count }) => Math.max(max, count), 1);
      return {
        name: state.project?.name?.trim() || '', stale: app.stale, inverters: schedule.ac.length,
        dc: dc.map(({ string, inverter, modules, total }) => ({ id: string, name: `${name(inverter)} · STR ${string + 1}`, modules, metres: total })),
        ac: ac.map(({ inverter, total }) => ({ id: inverter, name: name(inverter), kw: inverterById.get(inverter)?.kw ?? null, metres: total })),
        missing: { dc: schedule.strings.length - dc.length, ac: schedule.ac.length - ac.length },
        together: { dc: most(bundles), ac: most(acBundles) },
      };
    },
    hashParams: app.hashParams,
    applyHash: app.applyHash,
    shareNote: app.shareNote,
    print() { if (app.openPreview()) app.printSheet(); },
  };
}
