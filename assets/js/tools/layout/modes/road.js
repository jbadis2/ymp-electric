/**
 * PV Layout — Road mode: draw a new road (points snap to corners and edges, or to the edge of a
 * site), edit the width / offset of an existing one in the road panel, or drag the points of the
 * selected one (the drag itself comes from the Select tool).
 */
import { parseRoad } from '../roads.js?v=__BUILD__';
import { grabPoint, onNeighbour } from '../road-edit.js?v=__BUILD__';
import { parseNum, t } from '../../../i18n.js?v=__BUILD__';

const DEFAULT_ROAD = { width: 4, offset: 0 };

export function createRoadMode(app) {
  const { $, F, state, mapEl, map, pushHistory, snapPt, snapRoadPoint, insideAoi } = app;

  const roadPanel = $('#ly-road-panel');
  const roadWidth = $('#ly-road-width');
  const roadOffset = $('#ly-road-offset');
  const roadFinish = $('#ly-road-finish');
  const roadErr = $('#ly-road-err');
  const roadButton = $('#ly-btn-road');

  roadButton.addEventListener('click', () => { if (app.mode === 'road') cancelRoad(); else beginRoad(); });

  /* ── roads ───────────────────────────────────────────────────────── */
  const roadDimensions = () => ({ width: parseNum(roadWidth.value), offset: parseNum(roadOffset.value) });
  function syncRoadPanel() {
    const { width, offset } = roadDimensions();
    const valid = width > 0 && offset >= 0 && Number.isFinite(width + 2 * offset);
    roadErr.hidden = valid;
    roadErr.textContent = valid ? '' : t('ly.road.invalid');
    roadFinish.textContent = t(app.roadEdit < 0 ? 'ly.road.finish' : 'ly.save');
    roadFinish.disabled = !valid || (app.drawing?.length || 0) < 2;
  }
  function beginRoad(index = -1) {
    const { points = [], width, offset } = state.roads[index] || DEFAULT_ROAD;
    roadWidth.value = F.plain.format(width);
    roadOffset.value = F.plain.format(offset);
    app.roadEdit = index;
    app.setMode('road');
    app.drawing = [...points];
    app.hoverPt = null;
    syncRoadPanel();
    mapEl.focus();
    if (points.length) map.fitLonLat(points, 100, 20);
  }
  function cancelRoad() {
    app.setMode('pan');
    mapEl.focus();
  }
  function finishRoad() {
    if (app.mode !== 'road' || roadFinish.disabled) return;
    const road = parseRoad({ points: app.drawing, ...roadDimensions() });
    if (!road) return;
    const previous = state.roads[app.roadEdit];
    if (previous?.width === road.width && previous.offset === road.offset) { cancelRoad(); return; }
    if (previous) {
      const index = app.roadEdit;
      cancelRoad();
      updateRoad(index, road);
      return;
    }
    pushHistory();
    state.roads.push(road);
    cancelRoad();
    app.roadsChanged();
  }
  /** Change a placed road, as one undo step. The panels stay, out of date, as when a plot changes. */
  function updateRoad(index, change) {
    const previous = state.roads[index], road = previous && parseRoad({ ...previous, ...change });
    if (!road || JSON.stringify(road) === JSON.stringify(parseRoad(previous))) return false;
    pushHistory();
    state.roads[index] = road;
    app.siteChanged();
    app.syncEditUi();
    return true;
  }

  /* ── the points of a placed road ─────────────────────────────────── */
  const roadOf = (ring) => Number(ring.slice(1));
  const pickPoint = (ring, index) => app.select({ kind: 'corner', ids: new Set([0]), vertex: { ring, index } });
  /** Where a road point goes for this pointer position, after snapping. */
  function roadPoint(pt) {
    const s = snapPt(pt);
    return (!s.snapped || s.edge) && snapRoadPoint(pt) || [s.lon, s.lat];
  }
  /** Ctrl + drag: does it head to the next point? From an end, away from the road makes it longer. */
  function headsToNext(line, { index, sx, sy }, pt) {
    const [cx, cy] = app.scr(...line[index]);
    const cos = (p) => {
      const [x, y] = app.scr(...p), ax = x - cx, ay = y - cy, dx = pt.sx - sx, dy = pt.sy - sy;
      return (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
    };
    const prev = line[index - 1], next = line[index + 1];
    return !next ? cos(prev) <= 0 : !prev ? cos(next) > 0 : cos(next) >= cos(prev);
  }
  /** The road itself changes when the point is dropped; until then the map shows the draft. */
  function dragRoadPoint(pt) {
    const drag = app.dragging, index = roadOf(drag.ring);
    if (!state.roads[index]?.points[drag.index]) { app.dragging = null; map.redraw(); return; }      // undone before it moved
    if (!drag.points) {
      drag.road = state.roads[index];
      drag.selected = app.selected();
      drag.snapRoads = app.roadSnapsWithout(index);
      const { points } = drag.road;
      Object.assign(drag, grabPoint(points, drag, drag.kind === 'dup' && headsToNext(points, drag, pt)));
      pickPoint(drag.ring, drag.at);
    } else if (state.roads[index] !== drag.road) { app.dragging = null; map.redraw(); return; }      // undone meanwhile
    drag.pt = pt;
    const point = roadPoint(pt);
    if (insideAoi(...point) && !onNeighbour(drag.points, drag.at, point)) drag.points[drag.at] = point;
    map.redraw();
  }
  function dropRoadPoint() {
    const { ring, road, points, at } = app.dragging;
    app.dragging = null;
    const index = roadOf(ring);
    map.redraw();
    if (!points || state.roads[index] !== road) return;      // only a click, or undone meanwhile
    if (!updateRoad(index, { points })) app.select({ kind: 'road', ids: new Set([index]) });
    else pickPoint(ring, at);
  }
  function cancelRoadPoint() {
    const { points, selected } = app.dragging;
    app.dragging = null;
    if (points) app.select(selected);
  }
  function deleteRoadPoint({ ring, index }) {
    const road = roadOf(ring);
    if (!updateRoad(road, { points: state.roads[road].points.filter((_, i) => i !== index) })) { app.toast(t('ly.road.min')); return false; }
    app.select({ kind: 'road', ids: new Set([road]) });
    return true;
  }
  /** Back one point of a new road. */
  function popPoint() {
    app.drawing.pop();
    syncRoadPanel();
    map.redraw();
  }

  for (const input of [roadWidth, roadOffset]) input.addEventListener('input', () => { syncRoadPanel(); map.redraw(); });
  $('#ly-road-cancel').addEventListener('click', cancelRoad);
  roadFinish.addEventListener('click', finishRoad);
  roadPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cancelRoad(); }
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); finishRoad(); }
  });

  /* ── map events (while the panel edits an existing road, none) ───── */
  app.modes.road = {
    click(pt) {
      if (app.roadEdit >= 0) return;
      const point = roadPoint(pt);
      if (!insideAoi(...point)) return;
      const last = app.drawing[app.drawing.length - 1];
      if (last?.[0] === point[0] && last[1] === point[1]) return;
      app.drawing.push(point);
      syncRoadPanel();
      map.redraw();
    },
    dblclick() {
      if (app.roadEdit < 0) finishRoad();
      return true;
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (app.roadEdit < 0) popPoint();
    },
    live: true,
    key(e) {
      const k = e.key;
      if (k === 'Escape') cancelRoad();
      else if (k === 'Enter') finishRoad();
      else if (k === 'Backspace' || k === 'Delete') { if (k === 'Backspace' && app.roadEdit < 0) popPoint(); }
      else return false;
      return true;
    },
  };

  return { roadPanel, roadButton, roadDimensions, syncRoadPanel, beginRoad, updateRoad, dragRoadPoint, dropRoadPoint, cancelRoadPoint, deleteRoadPoint };
}
