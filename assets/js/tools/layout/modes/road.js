/**
 * PV Layout — Road mode: draw a new road (points snap to corners and edges, or to the edge of a
 * site) or take one around a boundary, edit the width / clearance / offset of an existing one in the
 * road panel, or drag the points of the selected one (the drag itself comes from the Select tool).
 * In the data `offset` is the clearance per side and `shift` the Offset of the panel.
 */
import { MAX_SHIFT, nearestRoadEdge, parseRoad, roadCentreline } from '../roads.js?v=__BUILD__';
import { boundaryAt, grabPoint, neighbours, onNeighbour, parseShift, sideOf, withJoinedEnds } from '../road-edit.js?v=__BUILD__';
import { draggedPointLines, layoutAxes, nextPointLines, trackPoint } from '../guides.js?v=__BUILD__';
import { localFrame, planFrame } from '../geo.js?v=__BUILD__';
import { parseNum, t } from '../../../i18n.js?v=__BUILD__';

const DEFAULT_ROAD = { width: 4, offset: 0 };
const SIDES = [-1, 0, 1];

/** Does the road have room with this offset: 'all', 'part' of it or 'none'? */
function roadRoom({ points, ...road }) {
  if (!road.shift && !road.closed) return 'all';
  const frame = localFrame(...points[0]);
  const line = roadCentreline({ ...road, points: points.map((p) => frame.toLocal(...p)) });
  return line.points.length < 2 ? 'none' : line.partial ? 'part' : 'all';
}

export function createRoadMode(app) {
  const { $, F, state, mapEl, map, pushHistory, scr, snapPt, snapRoadEdge, insideAoi } = app;

  const roadPanel = $('#ly-road-panel');
  const roadWidth = $('#ly-road-width');
  const roadOffset = $('#ly-road-offset');
  const roadShift = $('#ly-road-shift');
  const sideButtons = SIDES.map((_, i) => $(`#ly-road-side-${i}`));
  const wayPoints = $('#ly-road-way-points'), wayAround = $('#ly-road-way-around');
  const roadFinish = $('#ly-road-finish');
  const roadErr = $('#ly-road-err');
  const roadButton = $('#ly-btn-road');

  roadButton.addEventListener('click', () => { if (app.mode === 'road') cancelRoad(); else beginRoad(); });

  /* ── roads ───────────────────────────────────────────────────────── */
  app.roadAround = null;     // a new road around a boundary: { ring (null: still to be clicked), kept, from }
  let shift = 0, side = 0;   // the offset, and what of the road it puts on the line (road-edit.js)
  let shown = 0;             // the last good offset: the map keeps it while another is typed
  let room = 'all';
  const roadClosed = () => (app.roadEdit < 0 ? Boolean(app.roadAround) : state.roads[app.roadEdit]?.closed === true);
  const roadSize = () => ({ width: parseNum(roadWidth.value), offset: parseNum(roadOffset.value) });
  const sizeOk = ({ width, offset }) => width > 0 && offset >= 0 && Number.isFinite(width + 2 * offset);
  const shiftOk = () => Math.abs(shift) <= MAX_SHIFT;
  const roadOfPanel = (points, at) => ({ points, ...roadSize(), ...(at && { shift: at }), ...(roadClosed() && { closed: true }) });
  /** The road of the panel through these points, for the map. */
  function roadDraft(points) {
    const road = roadOfPanel(points, shown);
    return sizeOk(road) ? road : { ...road, width: 0, offset: 0 };
  }
  function setShift(value) {
    shift = value;
    if (shiftOk()) shown = shift;
  }
  /** Put an edge or the middle of the road on the line. */
  function setSide(value) {
    const { width } = roadSize();
    side = value;
    if (value && !(width > 0)) return;
    setShift(value ? value * width / 2 : 0);
    roadShift.value = F.plain.format(shift);
  }
  function syncRoadPanel() {
    const closed = roadClosed(), enough = (app.drawing?.length || 0) >= (closed ? 3 : 2);
    const wrong = !sizeOk(roadSize()) ? 'ly.road.invalid' : !shiftOk() ? 'ly.road.shift.invalid' : '';
    room = enough && !wrong ? roadRoom(roadOfPanel(app.drawing, shift)) : 'all';
    const bad = wrong || (room === 'none' ? 'ly.road.gone' : '');
    const typing = bad === 'ly.road.shift.invalid' && /^\s*[-−–]\s*$/.test(roadShift.value);      // a sign, the number comes
    roadErr.hidden = !bad || typing;
    roadErr.textContent = roadErr.hidden ? '' : t(bad);
    roadFinish.textContent = t(app.roadEdit < 0 ? 'ly.road.finish' : 'ly.save');
    roadFinish.disabled = Boolean(bad) || !enough;
    const kind = closed ? 'loop' : 'open', at = side ?? sideOf({ width: roadSize().width, shift });
    roadShift.title = t(`ly.road.shift.${kind}`);
    sideButtons.forEach((button, i) => {
      button.textContent = t(`ly.road.side.${kind}.${i}`);
      button.setAttribute('aria-pressed', String(at === SIDES[i]));
    });
    const around = Boolean(app.roadAround), some = boundaries().length > 0;
    $('#ly-road-way').hidden = app.roadEdit >= 0;
    wayPoints.setAttribute('aria-pressed', String(!around));
    wayAround.setAttribute('aria-pressed', String(around));
    wayAround.disabled = !around && !some;
    wayAround.title = some ? '' : t('ly.road.way.none');
  }
  /** The hint of the status line for this step. */
  function roadStatus() {
    if (room === 'part') return t('ly.st.road.part');
    if (app.roadEdit >= 0) return '';
    if (!app.roadAround) return t(shown ? 'ly.st.road.line' : 'ly.st.road');
    return t(!app.roadAround.ring ? 'ly.st.road.pick' : boundaries().length > 1 ? 'ly.st.road.other' : 'ly.st.road.loop');
  }
  function syncDraft() {
    syncRoadPanel();
    app.statusMsg.textContent = roadStatus();
    map.redraw();
  }
  function beginRoad(index = -1) {
    const { points = [], width, offset, shift: placed = 0 } = state.roads[index] || DEFAULT_ROAD;
    roadWidth.value = F.plain.format(width);
    roadOffset.value = F.plain.format(offset);
    setShift(placed);
    side = sideOf({ width, shift });
    roadShift.value = F.plain.format(shift);
    app.roadEdit = index;
    app.roadAround = null;
    app.setMode('road');
    app.drawing = [...points];
    app.hoverPt = null;
    syncRoadPanel();
    mapEl.focus();
    if (roadClosed()) showBeside(points);
    else if (points.length) map.fitLonLat(points, 100, 20);
  }
  function leaveRoad() {
    app.setMode('pan');
    mapEl.focus();
  }
  function cancelRoad() {
    const from = app.roadAround?.from;
    leaveRoad();
    if (from) app.select(from);
  }

  /* ── a road around a boundary ────────────────────────────────────── */
  const boundaries = () => [...state.sites, ...state.zones];
  /** The boundary a click takes. From inside it too, until there is one: then only on its line. */
  function boundaryUnder(pt) {
    const { roadAround: around } = app;
    if (!around || !pt || !insideAoi(pt.lon, pt.lat)) return null;
    const rings = boundaries(), reach = pt.e?.pointerType === 'touch' ? 18 : 10;
    const ring = rings[boundaryAt([pt.sx, pt.sy], rings.map((r) => r.map((p) => scr(...p))), reach, Boolean(around.ring))];
    return ring && ring !== around.ring ? ring : null;
  }
  function takeBoundary(ring) {
    app.roadAround.ring = ring;
    app.drawing = ring.map((p) => [...p]);
    syncDraft();
    showBeside(ring);
  }
  /** Move the map, and zoom out if needed, so that the whole boundary shows above or beside the panel. */
  function showBeside(ring) {
    const pts = ring.map((p) => scr(...p)), xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], [w, h] = [box[2] - box[0], box[3] - box[1]];
    const tools = $('.ly-tools'), top = tools.offsetTop + tools.offsetHeight, right = map.width - 60;      // clear of the zoom buttons
    const free = [[0, top, right, roadPanel.offsetTop], [roadPanel.offsetLeft + roadPanel.offsetWidth, top, right, map.height]];
    if (free.some(([x0, y0, x1, y1]) => box[0] > x0 && box[1] > y0 && box[2] < x1 && box[3] < y1)) return;
    const PAD = 14, within = (at, low, high, size) => Math.max(low + PAD, Math.min(at, high - PAD - size));
    const views = free.map(([x0, y0, x1, y1]) => {
      const scale = Math.min(1, Math.max(PAD, x1 - x0 - 2 * PAD) / w, Math.max(PAD, y1 - y0 - 2 * PAD) / h);
      return { scale, x: within(box[0], x0, x1, w * scale), y: within(box[1], y0, y1, h * scale) };
    });
    const moved = ({ x, y }) => Math.hypot(x - box[0], y - box[1]);
    const { scale, x, y } = views.reduce((a, b) => (b.scale > a.scale || (b.scale === a.scale && moved(b) < moved(a)) ? b : a));
    const centre = map.screenToLonLat(box[0] + (map.width / 2 - x) / scale, box[1] + (map.height / 2 - y) / scale);
    if (centre.every(Number.isFinite)) map.setView(...centre, map.zoom + Math.log2(scale), true);
  }
  /** Straight around a boundary, with the road panel open; `from`: the selection Esc goes back to. */
  function beginAround(ring, from) {
    if (!ring) return;
    beginRoad();
    app.roadAround = { ring: null, kept: [], from };
    takeBoundary(ring);
  }
  /** A plot or a zone was deleted: the road that was to go around it goes too. */
  function boundaryDeleted(ring) {
    const { roadAround: around } = app;
    if (!around) return;
    if (around.ring === ring || !boundaries().length) app.setMode('pan');
    else around.from = null;                      // its number may be another plot's now
  }
  /** From drawing points to going around a boundary, and back to the points there were. */
  function setWay(around) {
    if (app.roadEdit < 0 && around !== Boolean(app.roadAround)) {
      if (around) {
        app.roadAround = { ring: null, kept: app.drawing || [] };
        app.drawing = [];
        const all = boundaries();
        if (state.sites.length === 1 || all.length === 1) takeBoundary(all[0]);
      } else {
        app.drawing = app.roadAround.kept;
        app.roadAround = null;
      }
      syncDraft();
    }
    mapEl.focus();
  }

  function finishRoad() {
    if (app.mode !== 'road' || roadFinish.disabled) return;
    const road = parseRoad(roadOfPanel(app.drawing, shift));
    if (!road) return;
    const previous = state.roads[app.roadEdit];
    if (previous?.width === road.width && previous.offset === road.offset && previous.shift === road.shift) { cancelRoad(); return; }
    if (previous) {
      const index = app.roadEdit;
      cancelRoad();
      updateRoad(index, { ...road, shift: road.shift });
      return;
    }
    const around = Boolean(app.roadAround);
    pushHistory();
    state.roads.push(road);
    leaveRoad();
    app.siteChanged();
    if (around) app.select({ kind: 'road', ids: new Set([state.roads.length - 1]) });
  }
  /** The roads with a placed one changed; those that end on it stay joined to it. */
  const roadsWith = (index, road) => withJoinedEnds(state.roads, index, road, state.sites, state.origin);
  /** Change a placed road, as one undo step. The panels stay, out of date, as when a plot changes. */
  function updateRoad(index, change) {
    const previous = state.roads[index], road = previous && parseRoad({ ...previous, ...change });
    if (!road || JSON.stringify(road) === JSON.stringify(parseRoad(previous))) return false;
    if (roadRoom(road) === 'none') { app.toast(t('ly.road.gone')); return false; }
    pushHistory();
    state.roads = roadsWith(index, road);
    app.siteChanged();
    app.syncEditUi();
    return true;
  }

  /* ── the points of a placed road ─────────────────────────────────── */
  const roadOf = (ring) => Number(ring.slice(1));
  const pickPoint = (ring, index) => app.select({ kind: 'corner', ids: new Set([0]), vertex: { ring, index } });
  /** The directions a road can keep to with nothing before it: the rows of the panels, then the map. */
  function axesAt(frame, anchor) {
    // before the first fill, the rows as the inputs will place them
    const plan = app.layout?.frame || (state.origin && planFrame(...state.origin)), o = plan?.toLocal(...anchor);
    const azimuth = app.layout ? app.layout.params.azimuth : parseNum(state.inputs?.azimuth) || 0;
    const rows = plan ? layoutAxes(azimuth).map(([x, y]) => {
      const [dx, dy] = frame.toLocal(...plan.toLonLat(o[0] + 100 * x, o[1] + 100 * y)), length = Math.hypot(dx, dy);
      return [dx / length, dy / length];
    }) : [];
    return [...rows, [1, 0], [0, 1]];
  }
  /** What the guides of the next point of a new road look at. A road that starts on another goes on from it, or square to it. */
  let drawn = {};
  function drawingTrack() {
    const { drawing: points, layout } = app, last = points?.at(-1), { roads } = state;
    if (!last) return null;
    if (drawn.last === last && drawn.count === points.length && drawn.roads === roads && drawn.layout === layout) return drawn.track;
    const frame = localFrame(...last), local = (p) => frame.toLocal(...p), axes = axesAt(frame, last);
    let beside = null;
    if (points.length === 1) for (const { points: placed, width, shift = 0, closed } of roads) {
      const line = placed.map(local), end = closed ? -1 : [0, line.length - 1].find((i) => Math.hypot(...line[i]) < 0.05) ?? -1;
      if (end >= 0) { beside = line[end ? end - 1 : 1]; break; }
      const near = nearestRoadEdge([0, 0], [closed ? line : [...line, ...line.slice(1, -1).reverse()]], width / 2 + Math.abs(shift) + 0.05);
      if (near) { const [x, y] = near.edge, length = Math.hypot(x, y); axes.unshift([x / length, y / length], [-y / length, x / length]); break; }
    }
    const line = points.map(local);
    const track = { frame, lines: nextPointLines(line, axes, beside), others: line.slice(0, -1), start: null };
    drawn = { last, count: points.length, roads, layout, track };
    return track;
  }
  function dragTrack({ points, at, road, kind }) {
    const anchor = neighbours(points, at, road.closed).find(Boolean), frame = localFrame(...anchor);
    const line = points.map((p) => frame.toLocal(...p)), start = line[at];
    const lines = draggedPointLines(line, at, { closed: road.closed, was: kind === 'dup' ? null : start, axes: axesAt(frame, anchor) });
    return { frame, lines, others: line.filter((_, i) => i !== at), start };
  }
  /**
   * Where a road point goes for this pointer position: on a corner or an edge, else held by the guides.
   * With an edge the guide settles where on it; Shift keeps the point on the nearest guide.
   * { point, hover: the snap of every tool, edge: the point on an edge, exact, lines: the guides in use }
   */
  function aimRoad(pt) {
    const hover = snapPt(pt), edge = !hover.snapped || hover.edge ? snapRoadEdge(pt) : null, strict = pt.e?.shiftKey;
    const exact = Boolean(edge || hover.snapped), point = edge?.point || [hover.lon, hover.lat];
    const aim = { point, hover, edge: edge?.point, exact, lines: [] };
    const track = app.dragging?.track || drawingTrack();
    if (!track || (exact && !edge && !strict)) return aim;
    const { frame, lines, others, start } = track, geo = (p) => frame.toLonLat(...p), q = frame.toLocal(...point);
    const held = trackPoint(q, lines, map.metresPerPixel(), { strict, start, others, edge: edge?.ends.map((p) => frame.toLocal(...p)) });
    const to = held && geo(held.point);
    if (!held || !insideAoi(...to)) return aim;
    const same = exact && !edge && Math.hypot(held.point[0] - q[0], held.point[1] - q[1]) < 1e-3;
    return {
      point: to, hover: same ? hover : { ...hover, snapped: false }, edge: held.onEdge ? to : null, exact: held.onEdge || same,
      lines: held.lines.map(({ a, b, marks, corner }) => ({ a: geo(a), b: geo(b), marks: marks.map(geo), ...(corner && { corner: geo([a[0] + corner[0], a[1] + corner[1]]) }) })),
    };
  }
  /** Ctrl + drag: does it head to the next point? From an end, away from the road or square to it makes it longer. */
  function headsToNext(line, { index, sx, sy }, pt, closed) {
    const [cx, cy] = app.scr(...line[index]);
    const cos = (p) => {
      const [x, y] = app.scr(...p), ax = x - cx, ay = y - cy, dx = pt.sx - sx, dy = pt.sy - sy;
      return (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
    };
    const [prev, next] = neighbours(line, index, closed);
    return !next ? cos(prev) <= 0.4 : !prev ? cos(next) > 0.4 : cos(next) >= cos(prev);
  }
  /** The road itself changes when the point is dropped; until then the map shows the draft. */
  function dragRoadPoint(pt) {
    const drag = app.dragging, index = roadOf(drag.ring);
    if (!state.roads[index]?.points[drag.index]) { app.dragging = null; map.redraw(); return; }      // undone before it moved
    if (!drag.points) {
      drag.road = state.roads[index];
      drag.selected = app.selected();
      drag.snapRoads = app.roadSnapsWithout(index);
      const { points, closed } = drag.road;
      Object.assign(drag, grabPoint(points, drag, drag.kind === 'dup' && headsToNext(points, drag, pt, closed)));
      drag.track = dragTrack(drag);
      pickPoint(drag.ring, drag.at);
    } else if (state.roads[index] !== drag.road) { app.dragging = null; map.redraw(); return; }      // undone meanwhile
    drag.aim = aimRoad(pt);
    const { point } = drag.aim;
    if (insideAoi(...point) && !onNeighbour(drag.points, drag.at, point, drag.road.closed)) drag.points[drag.at] = point;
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
    const road = roadOf(ring), points = state.roads[road].points.filter((_, i) => i !== index);
    if (!parseRoad({ ...state.roads[road], points })) { app.toast(t(state.roads[road].closed ? 'ly.vertex.min' : 'ly.road.min')); return false; }
    if (!updateRoad(road, { points })) return false;
    app.select({ kind: 'road', ids: new Set([road]) });
    return true;
  }
  /** Is a new road being drawn, with points already? */
  const drawingRoad = () => app.mode === 'road' && app.roadEdit < 0 && !app.roadAround && app.drawing?.length > 0;
  /** Back one point of a new road. */
  function popPoint() {
    app.drawing.pop();
    syncRoadPanel();
    map.redraw();
  }

  roadWidth.addEventListener('input', () => { if (side) setSide(side); });      // the edge stays on the line
  const findSide = () => { side = sideOf({ width: roadSize().width, shift }); };
  roadWidth.addEventListener('change', () => { if (side === null) findSide(); });          // not while a width is typed: "4" of "40"
  roadShift.addEventListener('input', () => { setShift(parseShift(roadShift.value)); findSide(); });
  for (const input of [roadWidth, roadOffset, roadShift]) input.addEventListener('input', syncDraft);
  sideButtons.forEach((button, i) => button.addEventListener('click', (e) => {
    setSide(SIDES[i]);
    syncDraft();
    if (e.detail) mapEl.focus();                  // by mouse: Enter finishes now
  }));
  wayPoints.addEventListener('click', () => setWay(false));
  wayAround.addEventListener('click', () => setWay(true));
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
      if (app.roadAround) {
        const ring = boundaryUnder(pt);
        if (ring) takeBoundary(ring);
        return;
      }
      const { point } = aimRoad(pt);
      if (!insideAoi(...point)) return;
      const last = app.drawing[app.drawing.length - 1];
      if (last?.[0] === point[0] && last[1] === point[1]) return;
      app.drawing.push(point);
      syncRoadPanel();
      map.redraw();
    },
    dblclick() {
      if (app.roadEdit < 0 && !app.roadAround) finishRoad();      // a double click on a boundary only takes it
      return true;
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (app.roadEdit < 0 && !app.roadAround) popPoint();
    },
    cursor: (pt) => (!app.roadAround ? 'crosshair' : boundaryUnder(pt) ? 'pointer' : 'default'),
    live: true,
    key(e) {
      const k = e.key;
      if (k === 'Escape') cancelRoad();
      else if (k === 'Enter') finishRoad();
      else if (k === 'Backspace' || k === 'Delete') { if (k === 'Backspace' && app.roadEdit < 0 && !app.roadAround) popPoint(); }
      else return false;
      return true;
    },
  };

  return { roadPanel, roadButton, roadDraft, roadStatus, boundaryUnder, aimRoad, syncRoadPanel, beginRoad, beginAround, boundaryDeleted, roadsWith, updateRoad, dragRoadPoint, dropRoadPoint, cancelRoadPoint, deleteRoadPoint, drawingRoad, popPoint };
}
