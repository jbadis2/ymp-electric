/**
 * PV Layout — tool module for the YMP Electric shell (contract: see tools/pitch/app.js).
 *
 * A satellite map (Esri World Imagery or the Greek cadastre orthophotos) where
 * the user sets a boundary (drawn, typed in WGS84 / ΕΓΣΑ87, or from a KML /
 * GeoJSON file), adds keep-out zones, and the engine in fill.js fills it with
 * tables of modules. Modules can be removed one by one or with a box.
 * Exports: PNG, DXF in ΕΓΣΑ87, KML, project file (JSON).
 *
 * This file only composes the tool; the parts are:
 *   state.js        project state, defaults, load / save, undo / redo
 *   hit.js          hit testing, snapping (snapPt), work area test
 *   guides.js       the alignment guides that hold a moved table or a road point in line
 *   results.js      recompute, fill, the layout shown, results panel, summary / sheet data
 *   overlay.js      everything drawn on the map canvas (drawOverlay), scale bar
 *   interaction.js  pointer / keyboard dispatch to the modes, setMode, toolbar
 *   modes/*.js      one handler per map mode: pan = the selection tool (the default), hand = move the map,
 *                   select = tables, draw + zone, road, erase, aoi, measure, electrical (drawing strings and cables)
 *   selection.js    what is selected, for every tool; rules in selection-rules.js
 *   selection-bar.js      the bar on the map with the actions of the selection
 *   selection-overlay.js  how the selection and the eraser's target look on the map
 *   storage-controls.js   batteries, cabinets, PCS and site equipment: placing, editing, their sections and bar fields;
 *                         object-placement.js says where the equipment may stand; storage-overlay.js and object-overlay.js draw them
 *   undo-toast.js   "240 strings deleted · Undo"
 *   sidebar.js      sites / zones / roads lists, inputs (syncControls)
 *   project.js      search, coordinates dialog, file open / import, clear, new project
 *   exports.js      DXF, KML, JSON, PNG, cable CSV downloads
 *   print.js        project sheet preview and print
 *   share.js        hashParams / applyHash / shareNote (what the link leaves out)
 *   underlay.js     the DXF topographic underlay (own module; created here and shared as app.underlay)
 */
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
  /*
   * The shared context of the modules: the shell hooks, formatters, state (state.js), DOM, map,
   * electrical controls, the session state below (app.mode, app.layout, …), app.modes (one
   * pointer / keyboard handler per mode, see interaction.js) and the functions each module returns.
   */
  const app = { root, toast: (text, shown) => { app.hideUndo?.(); toast(text, shown); }, changed, $, modes: {} };

  /* ── formatting ──────────────────────────────────────────────────── */
  const F = {};             // rebuilt in place on a language change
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
  /** To compare with a survey: "12,524.99 m² · 12.52 str." */
  const fmtSurvey = (a) => `${F.survey.format(a)} m² · ${F.m2.format(a / 1000)} ${t('ly.stremma')}`;
  Object.assign(app, { $, F, fmtLen, fmtArea, fmtSurvey });
  Object.assign(app, createStore(app));
  const { state, save, pushHistory, syncHistory } = app;

  /* ── DOM ─────────────────────────────────────────────────────────── */
  const form = $('#ly-form');
  const mapEl = $('#ly-map');
  const statusMsg = $('#ly-status-msg');
  const cursorEl = $('#ly-cursor');

  /* ── session state (not saved) ───────────────────────────────────── */
  app.mode = 'pan';
  app.drawing = null;        // [[lon, lat]] while drawing a boundary, zone or road
  app.roadEdit = -1;
  app.measure = null;        // { pts: [[lon, lat]], done } — the ruler
  app.hoverPt = null;
  app.dragging = null;       // { kind: 'vertex', ring, index } | { kind: 'mid', ring, index }
  app.eraseBox = null;       // { x0, y0, x1, y1, restore }
  app.aoiBox = null;         // { x0, y0, x1, y1 } while dragging a work area
  app.aoiDraft = null;       // work area drawn on the map, awaiting confirmation
  app.selectedZone = -1;
  app.selectedVertex = null;  // { ring: 's<i>' (site) | 'r<i>' (road) | zone index, index }
  app.selectedSite = -1;
  app.selectedStorage = null;  // id of the selected battery, cabinet, PCS or piece of site equipment
  app.selectedRoad = -1;
  app.stale = false;         // inputs changed since the last fill
  app.layout = null;         // { result, mods: [{ key, m: Float64Array(8) }], tabs: [Float64Array(8)], frame }
  app.layoutBase = null;     // the fill before the manual edits: { tables (with ids), geom, frame, params, fits }
  app.selection = new Set(); // ids of the selected tables
  app.selBox = null;         // { x0, y0, x1, y1, add } while dragging a selection box
  app.tableDrag = null;      // { id, start: [lon, lat], track, aim } while dragging tables: what the guides look at, and where they put it
  app.cmd = null;            // { kind: 'move' | 'copy' | 'paste', ids, base: [lon, lat] | null }
  app.clipboard = null;      // { ids, base: [lon, lat] } after Ctrl+C
  app.spaceDown = false;     // Space held: dragging pans
  app.electricalSolution = solveManualElectrical({ project: state.manualElectrical });
  app.electricalDrawing = manualElectricalLayers(app.electricalSolution, state.manualElectrical.visible);

  /* ── map ─────────────────────────────────────────────────────────── */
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
  // DXF underlay (topographic drawing): drawing, snapping, picking a polyline as a site / zone, its panel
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
        // the tables under the substations come and go with them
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

  /* ── modules: each adds its functions to app; app.x() calls are resolved when they run ── */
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

  /* ── boot ────────────────────────────────────────────────────────── */
  app.afterLoad();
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
    hashParams: app.hashParams,
    applyHash: app.applyHash,
    shareNote: app.shareNote,
    print() { if (app.openPreview()) app.printSheet(); },
  };
}
