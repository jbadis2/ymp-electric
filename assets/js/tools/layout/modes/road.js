/**
 * PV Layout — Road mode: draw a new road (points snap to corners and edges, or to the edge of a
 * site), or edit the width / offset of an existing one in the road panel.
 */
import { parseRoad } from '../roads.js?v=__BUILD__';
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
    pushHistory();
    if (app.roadEdit < 0) state.roads.push(road);
    else state.roads[app.roadEdit] = road;
    cancelRoad();
    app.roadsChanged();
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

  /* ── map events (an existing road is edited in the panel only) ───── */
  app.modes.road = {
    click(pt) {
      if (app.roadEdit >= 0) return;
      const s = snapPt(pt);
      const point = (!s.snapped || s.edge) && snapRoadPoint(pt) || [s.lon, s.lat];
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

  return { roadPanel, roadButton, roadDimensions, syncRoadPanel, beginRoad };
}
