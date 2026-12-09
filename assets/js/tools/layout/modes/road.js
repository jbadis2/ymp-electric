/**
 * PV Layout — road drawing and editing: the road panel (width, offset), begin / finish / cancel.
 */
import { parseRoad } from '../roads.js?v=__BUILD__';
import { parseNum, t } from '../../../i18n.js?v=__BUILD__';

const DEFAULT_ROAD = { width: 4, offset: 0 };

export function createRoadTools(app) {
  const { $, F, state, mapEl, map, pushHistory } = app;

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

  for (const input of [roadWidth, roadOffset]) input.addEventListener('input', () => { syncRoadPanel(); map.redraw(); });
  $('#ly-road-cancel').addEventListener('click', cancelRoad);
  roadFinish.addEventListener('click', finishRoad);
  roadPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cancelRoad(); }
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); finishRoad(); }
  });

  return { roadPanel, roadButton, roadDimensions, syncRoadPanel, beginRoad, cancelRoad, finishRoad };
}
