/**
 * PV Layout — plots that came from outside: from a KML or GeoJSON file or typed coordinates, all in one step, with
 * the system they were read in, which can be changed; and what was taken from a drawing, when that goes to another
 * system. What is laid out on the plots goes with them; the panels have to be filled again.
 */
import { landArea, localFrame, lonLatToMerc } from './geo.js?v=__BUILD__';
import { emptyEdits } from './edit.js?v=__BUILD__';
import { pointInPolygon, selfIntersects } from './fill.js?v=__BUILD__';
import { r11 } from './dxf-import.js?v=__BUILD__';
import { CHOICES, GRIDS, permits } from './systems.js?v=__BUILD__';
import { plotsUnderlay, replacePlots } from './plots-file.js?v=__BUILD__';
import { alsoNote, renderSource, systemRead } from './source-notes.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

const MANY = 60;                        // more polygons than that are a map to choose from, not the plots of a project

/** Does a boundary in lon/lat cross itself? */
export function boundaryCrosses(ring) {
  const { toLocal } = localFrame(...ring[0]);
  return selfIntersects(ring.map((p) => toLocal(...p)));
}

export function createImported(app) {
  const { $, state, map, toast, underlay, pushHistory, siteCentre, insideAoi, fmtSurvey } = app;
  const sourceEl = $('#ly-src');
  let source = null;                    // what the panel shows: { crs, by, rings (as JSON), notes }
  let moves = [];                       // system changes in the history: { before, after, show }

  /* ── plots of a file or of typed coordinates ─────────────────────── */
  /** @param read parsePlots shape: { plots, zones, sys, by, also, turned, open, broken } */
  function addPlots(read, name = '') {
    const { sys, by, also = [], turned, open, broken } = read;
    if (read.plots.length > MANY) {
      if (underlay.active) return t('ly.file.err.many', { n: app.F.int.format(read.plots.length) });
      underlay.adopt(plotsUnderlay(read, name), { fit: true });
      toast(t('ly.toast.many', { n: app.F.int.format(read.plots.length) }));
      app.setMode('pan');
      underlay.setPicking(true);
      return '';
    }
    const exact = (ring) => ring.map((p) => p.map(r11));
    const sites = read.plots.map((p) => exact(p.outer)), zones = [...read.plots.flatMap((p) => p.holes), ...read.zones].map(exact);
    app.setMode('pan');
    pushHistory();
    const first = state.sites.length;
    state.sites.push(...sites);
    state.zones.push(...zones);
    if (!state.origin) state.origin = siteCentre(sites[0]);
    app.siteChanged();
    app.select({ kind: 'site', ids: new Set(sites.map((_, i) => first + i)) });
    map.fitLonLat(sites.flat());
    const crossed = sites.findIndex(boundaryCrosses);
    const area = fmtSurvey(sites.reduce((sum, ring) => sum + landArea(ring), 0));
    const set = sites.length + zones.length === 1 ? t('ly.toast.site', { a: area })
      : t(zones.length ? 'ly.toast.plots.zones' : 'ly.toast.plots', { n: sites.length, z: zones.length, a: area });
    const notes = [
      ...(crossed < 0 ? [] : [t('ly.err.self', { n: first + crossed + 1 })]),
      ...(turned ? [t('ly.src.turned')] : []), ...(broken ? [t('ly.src.polygons', { n: broken })] : []),
      ...(open ? [t('ly.src.open', { n: open })] : []), ...alsoNote(also),
    ];
    toast([set, systemRead({ crs: sys, by }), ...notes].join(' · '), notes.length ? 6000 : undefined);
    source = notes.length || sys !== 'wgs' ? { crs: sys, by, notes, rings: [...sites, ...zones].map((r) => JSON.stringify(r)) } : null;
    renderPlotSource();
    return '';
  }

  /** The systems in which all the plots are in Greece. */
  function choices({ crs, rings }) {
    if (!CHOICES.includes(crs)) return [];
    const points = rings.flatMap((r) => JSON.parse(r)).map((p) => GRIDS[crs].fromWgs(...p));
    return CHOICES.filter((sys) => sys === crs || points.every(([x, y]) => permits(sys, x, y)));
  }
  function renderPlotSource() {
    sourceEl.hidden = !source;
    if (!source) return;
    renderSource(sourceEl, { ...source, choices: choices(source), onSystem: changeSystem, onSeen: clearSource, closable: true });
  }
  function clearSource() {
    source = null;
    sourceEl.hidden = true;
  }
  function changeSystem(to) {
    const { crs: from, by, rings } = source, mine = new Set(rings);
    const move = (lon, lat) => replacePlots([[lon, lat]], from, to)[0].map(r11);
    const moved = rings.map((r) => JSON.stringify(JSON.parse(r).map((p) => move(...p))));
    const show = (crs, how) => {
      if (source?.rings !== rings && source?.rings !== moved) return;      // the plots of another file since then
      source = { ...source, crs, by: how, rings: crs === from ? rings : moved };
      renderPlotSource();
    };
    if (moveOnto({ from, to, by, move, lies: (ring) => mine.has(JSON.stringify(ring)), show })) { show(to, 'user'); map.fitLonLat(source.rings.flatMap((r) => JSON.parse(r))); }
    else clearSource();                 // they were edited or deleted: nothing of the file is left to move
  }

  /* ── another system for what is on the map ───────────────────────── */
  const key = () => JSON.stringify([state.sites, state.zones, state.roads, state.origin]);
  /**
   * Moves what lies on a source along with it: the rings `lies` finds, with what is inside them; when these are all the
   * plots, everything. One undo step, which `show(system, by)` follows. False when nothing lies on the source.
   */
  function moveOnto({ from, to, by, move, lies, show }) {
    const on = state.sites.map(lies), all = on.length > 0 && on.every(Boolean), plots = state.sites.filter((_, i) => on[i]);
    if (!plots.length && !state.zones.some(lies)) return false;
    const before = key();
    pushHistory();
    const goes = (points, own = false) => all || own || plots.some((ring) => pointInPolygon(...points[0], ring));
    const line = (points) => points.map((p) => move(...p));
    /** A direction on the ground at a point, degrees counter-clockwise from east, after the move. */
    const turn = (point, degrees) => {
      const a = degrees * Math.PI / 180, k = Math.cos(point[1] * Math.PI / 180);
      const [x0, y0] = lonLatToMerc(...move(...point)), [x1, y1] = lonLatToMerc(...move(point[0] + Math.cos(a) * 1e-4, point[1] + Math.sin(a) * 1e-4 * k));
      return Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
    };
    const item = (o) => (goes([o.point]) ? { ...o, point: move(...o.point), ...(Number.isFinite(o.rotation) && { rotation: turn(o.point, o.rotation) }) } : o);
    const { manualElectrical: el } = state;
    state.storage = state.storage.map(item);
    state.manualElectrical = {
      ...el, inverters: el.inverters.map(item), substations: el.substations.map(item),
      acPoint: el.acPoint && goes([el.acPoint]) ? move(...el.acPoint) : el.acPoint,
      trenches: el.trenches.map((l) => (goes(l) ? line(l) : l)),
      routes: el.routes.map((r) => (r.waypoints.length && goes(r.waypoints) ? { ...r, waypoints: line(r.waypoints) } : r)),
    };
    state.roads = state.roads.map((r) => (goes(r.points) ? { ...r, points: line(r.points) } : r));
    state.zones = state.zones.map((r) => (goes(r, lies(r)) ? line(r) : r));
    state.sites = state.sites.map((r, i) => (on[i] ? line(r) : r));
    // the panels were placed for the old directions and distances
    app.select(null);
    app.layout = null;
    state.filled = false;
    state.removed.clear();
    state.edits = emptyEdits();
    if (all) state.origin = siteCentre(state.sites[0]);
    const { aoi } = state, area = aoi && !state.sites.flat().every((p) => insideAoi(...p)) ? null : aoi;
    const setAoi = (box) => { if (state.aoi !== box) { state.aoi = box; map.setClip(app.aoiMercator()); app.setMode('pan'); } };
    setAoi(area);
    app.siteChanged();
    moves.push({ before, after: key(), show: (back) => { setAoi(back ? aoi : area); show(back ? from : to, back ? by : 'user'); } });
    app.toastUndo(t('ly.src.moved', { sys: systemRead({ crs: to, by: 'user' }) }));
    return true;
  }
  // after an undo or a redo of such a move its source follows
  const { onHistory } = app;
  app.onHistory = () => {
    onHistory?.();
    if (!moves.length) return;
    const now = key(), at = moves.findLast((m) => m.before === now || m.after === now);
    at?.show(at.before === now);
  };

  return {
    addPlots, moveOnto, clearSource,
    refreshSource: () => renderPlotSource(),
    forgetSources() { moves = []; clearSource(); },
  };
}
