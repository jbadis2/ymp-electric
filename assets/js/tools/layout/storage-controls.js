/**
 * PV Layout — placing and editing the battery storage and the site equipment (storage.js,
 * site-objects.js): their two sections of the side panel, the 'storage' map mode (placing several in
 * a row, moving one), dragging, nudging, the selected item and its part of the selection bar. Every
 * edit is one undo step, and none leaves an item standing on another, nor a gate off the boundary.
 */
import { STORAGE_LIMITS, STORAGE_TYPES, MAX_STORAGE, newStorageItem, nextStorageId, parseStorage, parseStorageItem, storageCorners, storageUnder } from './storage.js?v=__BUILD__';
import { newSubstation, normalAngle } from './substation.js?v=__BUILD__';
import { OBJECT_SPECS, OBJECT_TYPES, isObject, isRound } from './site-objects.js?v=__BUILD__';
import { electricalObstacles, followGates, gateBeside, ground, onRoad, placeGate, placeItem } from './object-placement.js?v=__BUILD__';
import { onObject } from './object-overlay.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { parseNum, t } from '../../i18n.js?v=__BUILD__';

const SIZES = Object.keys(STORAGE_LIMITS);
const FIELDS = [...SIZES, 'rotation'];
/** A copy stands beside the item: containers side by side with a passage, cabinets in one line, masts a few metres on. */
const BESIDE = {
  container: ['width', 1], cabinet: ['length', 0.1], pcs: ['length', 0.1], control: ['width', 1.5], tank: ['length', 1], fire: ['length', 1],
  camera: ['length', 5], light: ['length', 5], rod: ['length', 5], weather: ['length', 3],
};
const TURNS = ['camera', 'weather', 'control', 'light', 'fire'];   // the site equipment that has a front of its own choice
const ROAD_REACH = 3, ROAD_CATCH = 1.5;   // m from the edge of a road: a new gate centres itself on it, a dragged one closer by
const sizeOf = (item) => Object.fromEntries([...SIZES, ...(item.option ? ['option'] : [])].map((key) => [key, item[key]]));

/** A typed value of the bar, or null when it is no number: the field then keeps what there was. */
export function storageValue(text) {
  const value = parseNum(String(text ?? '').trim());
  return Number.isFinite(value) ? value : null;
}

const inRing = (ring, x, y) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

export function createStorageControls(app) {
  const { $, state, map, mapEl } = app;
  const sections = [[$('#ly-storage'), (item) => !isObject(item)], [$('#ly-objects'), isObject]];
  const buttons = [...STORAGE_TYPES, ...OBJECT_TYPES].map((type) => [type, $(`#ly-st-${type}`)]);
  const fields = Object.fromEntries(['name', ...FIELDS].map((key) => [key, $(`#ly-st-${key}`)]));
  // the sizes of the site equipment, in its own words: a radius or an opening, a height, how many heads, the kind of gate
  const own = { span: $('#ly-ob-span'), height: $('#ly-ob-height'), heads: $('#ly-ob-heads'), kind: $('#ly-ob-kind') };
  let action = null;   // { kind: 'place', type, turn } | { kind: 'move', id }
  let drag = null;     // { id, data, dx, dy, point } of the item on its way
  let last = {};       // type → { id, size } of the item placed or edited last
  let opening = null;  // { id, length }: the opening the user gave a gate; the next ones take it

  const byId = (id) => state.storage.find((item) => item.id === id) || null;
  const picked = () => (app.selectedStorage == null ? null : byId(app.selectedStorage));
  /** Its own name, or its type with its number among the items of that type. */
  function names() {
    const count = {}, out = new Map();
    for (const { id, type, name } of state.storage) {
      count[type] = (count[type] || 0) + 1;
      out.set(id, { name: name || t('ly.st.n', { type: t(`ly.st.${type}`), n: count[type] }), short: name || String(count[type]) });
    }
    return out;
  }
  const nameOf = ({ id }) => names().get(id)?.name || '';

  /* ── editing ── */
  /** The new list as one undo step; `on`: the item whose tables are counted in the message. */
  function commit(next, on = null) {
    const items = parseStorage(next);
    if (JSON.stringify(items) === JSON.stringify(state.storage)) return false;
    const before = new Set(app.layout?.blocked), batteries = (list) => JSON.stringify(list.filter((item) => !isObject(item)));
    const same = batteries(items) === batteries(state.storage);
    app.pushHistory();
    state.storage = items;
    app.rebuildLayout();
    // the cables pass by the site equipment: they only hear of the tables that gave way to it
    const now = app.layout?.blocked || new Set();
    if (!same || now.size !== before.size || [...now].some((id) => !before.has(id))) app.electricalControls.followBlocked();
    app.afterEdit();
    app.syncEditUi();
    const gone = [...(app.layout?.blocked || [])].filter((id) => !before.has(id)).length, item = on != null && byId(on);
    if (gone && item) app.toast(t('ly.st.blocked', { name: nameOf(item), tables: app.countOf('table', gone) }));
    return true;
  }
  const equipmentName = ({ kind, of }) => (kind === 'outlet' ? t('ly.el.outlet') : app.electricalControls.names[kind](of));
  /** Says why there is no room: the thing that stands there, or 'road', 'site' or 'noFit' (object-placement.js). */
  function noRoom(why, gate = false) {
    if (why?.point) app.toast(t('ly.st.taken', { name: why.kind ? equipmentName(why) : nameOf(why) }));
    else app.toast(t(why === 'road' ? 'ly.ob.road' : why === 'site' ? 'ly.ob.gate.site' : gate ? 'ly.ob.gate.noFit' : 'ly.st.noFit'));
  }
  const obstacles = () => electricalObstacles(state.manualElectrical, rowsAt);
  /** What an item has to mind: the others and the electrical equipment; the site equipment also the roads. */
  const around = () => ({ sites: state.sites, others: state.storage, obstacles: obstacles(), roads: app.roadShapes?.roads || [] });
  /**
   * The item in the way of an edit, or undefined. Where a saved project has two on one spot, a step
   * apart or a smaller size is taken, so that they can be sorted out.
   */
  function inTheWay(item, next) {
    const apart = (other, { point }) => Math.hypot(...localFrame(...other.point).toLocal(...point));
    const smaller = next.length <= item.length && next.width <= item.width && next.rotation === item.rotation;
    const { roads } = around(), things = [...state.storage.map(ground), ...obstacles()];
    const before = new Set(storageUnder(item, things));
    return storageUnder(next, things).find((other) => !before.has(other) || !smaller || (next.point !== item.point && apart(other, next) <= apart(other, item)))
      || (isObject(item) && onRoad(next, roads) && !onRoad(item, roads) ? 'road' : undefined);
  }
  /** `placed`: the point is where the item was already put, clear of the rest (and a gate along the boundary). */
  function update(id, patch, placed = false) {
    const item = byId(id), gate = item?.type === 'gate';
    if (!item) return;
    let next = parseStorageItem({ ...item, ...patch });
    if (!placed && ['point', 'length', 'width', 'rotation'].some((name) => name in patch) && next) {
      const { item: there, why } = gate ? placeGate(next, patch.point || item.point, around()) : { why: inTheWay(item, { ...next, point: patch.point || item.point }) };
      if (why) { noRoom(why, gate); return; }
      if (there) next = there;
    }
    if (!commit(state.storage.map((entry) => (entry === item ? next : entry)), id)) return;
    last[item.type] = { id, size: sizeOf(byId(id)) };
    // turned while placing: the next ones follow
    if (patch.rotation != null && action?.kind === 'place') action.turn = normalAngle(byId(id).rotation - rowsAt(item.point));
  }
  function add(type, point, size, rotation) {
    if (state.storage.length >= MAX_STORAGE) { app.toast(t(isObject({ type }) ? 'ly.ob.max' : 'ly.st.max', { n: MAX_STORAGE })); return; }
    const id = nextStorageId(state.storage);
    commit([...state.storage, newStorageItem(id, type, point, { ...size, rotation })], id);
    app.select({ kind: 'storage', ids: new Set([id]) });
    last[type] = { id, size: sizeOf(byId(id)) };
  }
  /** Takes the items out; what went, by type, for the message. Null when there was none. */
  function drop(ids) {
    const gone = state.storage.filter(({ id }) => ids.has(id)), count = (type) => gone.filter((item) => item.type === type).length;
    if (!gone.length) return null;
    commit(state.storage.filter(({ id }) => !ids.has(id)));
    const objects = Object.fromEntries(OBJECT_TYPES.map((type) => [type, count(type)]).filter(([, n]) => n));
    return { containers: count('container'), cabinets: count('cabinet'), pcs: count('pcs'), ...(Object.keys(objects).length && { objects }) };
  }
  /** The plots changed: the gates go along with their boundary, in the step under way. How many had none left. */
  function followBoundary() {
    const items = followGates(state.storage, state.sites, obstacles(), app.sitesBefore?.()), gone = state.storage.length - items.length;
    if (items === state.storage) return 0;
    state.storage = items;
    app.rebuildLayout();
    return gone;
  }
  function deleteSelected() {
    const item = picked(), gone = item && drop(new Set([item.id]));
    if (!gone) return;
    app.select(null);
    app.toastDeleted(gone);
  }

  /** The size used last for the type in this project, else the usual one. */
  function sizeFor(type) {
    const item = byId(last[type]?.id), known = item?.type === type ? item : state.storage.filter((entry) => entry.type === type).at(-1);
    const size = known ? sizeOf(known) : last[type]?.size || {};
    // a gate takes the opening the user gave the last one, not the one a road asked for
    return type === 'gate' ? { ...size, length: givenOpening() ?? OBJECT_SPECS.gate.size.length } : size;
  }
  function givenOpening() {
    const gate = opening && byId(opening.id);
    return opening && (!gate || gate.length === opening.length) ? opening.length : null;
  }
  const rowsAt = (point) => app.electricalControls.stationAngle(point);
  /**
   * The item with its centre at the point, or beside what stands there; a gate at the nearest place of the
   * boundary, a new one with the opening of the road it is on. { item }, or { why } when it does not fit.
   */
  function clear(item, point, fresh = false) {
    if (!item) return {};
    const gate = item.type === 'gate';
    const out = gate ? placeGate(item, point, { ...around(), reach: fresh ? ROAD_REACH : ROAD_CATCH, fit: fresh && givenOpening() == null }) : placeItem(item, point, around());
    return out.item && !app.insideAoi(...out.item.point) ? { why: 'noFit' } : out;
  }
  /** The item about to be placed or moved to the point. */
  function itemAt(point) {
    if (action.kind === 'move') return clear(byId(action.id), point);
    return clear(newStorageItem(nextStorageId(state.storage), action.type, point, { ...sizeFor(action.type), rotation: rowsAt(point) + action.turn }), point, true);
  }
  /**
   * Would the electrical equipment that is being placed, moved or changed (`kind` of the action or the drag,
   * `patch`: the new sizes or turn of a substation) stand on what is there? Then it says so, and it stays out.
   */
  function refuses(kind, id, point, patch = null) {
    const things = state.storage.map(ground), electrical = state.manualElectrical;
    if (!things.length) return false;
    const station = kind === 'substation' && id == null ? newSubstation(0, point, { rotation: rowsAt(point) })
      : ['substation', 'move-substation'].includes(kind) ? electrical.substations.find((entry) => entry.id === id) : null;
    const [thing] = station ? electricalObstacles({ substations: [{ ...station, ...patch, point }] })
      : ['inverter', 'move'].includes(kind) ? electricalObstacles({ inverters: [{ id: 0, point }] }, rowsAt)
        : kind === 'outlet' ? electricalObstacles({ acPoint: point }, rowsAt) : [];
    // where a saved project has it on an item already, its sizes can still be set
    const already = new Set(patch && station ? storageUnder(electricalObstacles({ substations: [station] })[0], things) : []);
    const other = thing && storageUnder(thing, things).find((item) => !already.has(item));
    if (other) noRoom(other);
    return Boolean(other);
  }

  /** A point `u` metres along the length and `v` across it from the centre of the item. */
  function beside({ point, rotation }, u, v) {
    const a = (rotation * Math.PI) / 180;
    return localFrame(...point).toLonLat(u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a));
  }
  /** A copy in the next free place beside the item, on the other side at the edge of the work area. */
  function duplicate() {
    const item = picked();
    if (!item) return;
    if (item.type === 'gate') {
      const copy = gateBeside(item, around());
      if (copy && app.insideAoi(...copy.point)) add('gate', copy.point, sizeOf(item), copy.rotation); else app.toast(t('ly.st.noRoom'));
      return;
    }
    const [axis, gap] = BESIDE[item.type], step = item[axis] + gap, context = around();
    const things = [...context.others.map(ground), ...(isObject(item) ? context.obstacles : [])];
    const taken = (point) => { const copy = { ...item, id: null, point }; return storageUnder(copy, things).length > 0 || (isObject(item) && onRoad(copy, context.roads)); };
    for (const side of axis === 'width' ? [-1, 1] : [1, -1]) {
      for (let k = 1; k <= MAX_STORAGE; k++) {
        const point = axis === 'width' ? beside(item, 0, side * k * step) : beside(item, side * k * step, 0);
        if (!app.insideAoi(...point)) break;
        if (!taken(point)) { add(item.type, point, sizeOf(item), item.rotation); return; }
      }
    }
    app.toast(t('ly.st.noRoom'));
  }
  const rotate = (by) => { const item = picked(); if (item) update(item.id, { rotation: item.rotation + by }); };
  /** Arrow keys: 0.1 m (Shift 1 m) along the rows or across them, as the tables. */
  function nudge(key, big) {
    const item = picked(), s = big ? 1 : 0.1;
    if (item.type === 'gate') { slide(item, key, s); return; }
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    const point = beside({ point: item.point, rotation: rowsAt(item.point) }, u, v);
    if (app.insideAoi(...point)) update(item.id, { point });
  }
  /** The arrows of a gate: along its boundary, to the side the arrow looks at on the map. */
  function slide(gate, key, step) {
    const [u, v] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[key], a = (gate.rotation * Math.PI) / 180;
    const along = u * Math.cos(a) + v * Math.sin(a);
    if (Math.abs(along) < 0.26) return;             // across the boundary: it has nowhere to go
    const point = beside(gate, Math.sign(along) * step, 0);
    if (app.insideAoi(...point)) update(gate.id, { point });
  }
  /** The keys of the selected item; true when the key was used. */
  function key(e) {
    if (!e.key.startsWith('Arrow') || e.ctrlKey || e.metaKey || e.altKey || drag || action?.kind === 'move' || !picked()) return false;
    nudge(e.key, e.shiftKey);
    return true;
  }

  /* ── under the pointer ── */
  const screenRing = (item) => storageCorners(item).map((p) => map.lonLatToScreen(...p));
  const covers = (item, pt, reach) => (isObject(item) ? onObject(map, item, [pt.sx, pt.sy], reach) : inRing(screenRing(item), pt.sx, pt.sy));
  /** The corner of a plot stays in reach where a gate ends on it. */
  const cornerAt = (pt) => app.mode === 'pan' && app.hitHandle(pt)?.kind === 'vertex';
  const under = (pt, reach) => [...state.storage.filter(isObject).reverse(), ...state.storage.filter((item) => !isObject(item)).reverse()].find((item) => covers(item, pt, reach) && !(item.type === 'gate' && cornerAt(pt)))?.id ?? null;
  /** The item under the pointer; when it is only a few pixels, also right beside it. */
  function hit(pt) {
    const inside = under(pt);
    if (inside != null) return inside;
    let best = null, near = 7;
    for (const { id, point } of state.storage) {
      const [x, y] = map.lonLatToScreen(...point), d = Math.hypot(x - pt.sx, y - pt.sy);
      if (d < near) { near = d; best = id; }
    }
    return best;
  }
  /** Ids with their centre in the screen box. */
  const inBox = ({ x0, y0, x1, y1 }) => new Set(state.storage.filter(({ point }) => {
    const [x, y] = map.lonLatToScreen(...point);
    return x >= Math.min(x0, x1) && x <= Math.max(x0, x1) && y >= Math.min(y0, y1) && y <= Math.max(y0, y1);
  }).map(({ id }) => id));

  /* ── dragging ── */
  function startDrag(pt) {
    const id = app.insideAoi(pt.lon, pt.lat) ? hit(pt) : null;
    if (id == null) return false;
    const [x, y] = map.lonLatToScreen(...byId(id).point);
    drag = { id, data: state.storage, dx: x - pt.sx, dy: y - pt.sy, point: null };
    return true;
  }
  function dragTo(pt) {
    if (drag?.data !== state.storage) return;       // an undo came in between
    const point = map.screenToLonLat(pt.sx + drag.dx, pt.sy + drag.dy);
    const item = app.insideAoi(...point) && clear(byId(drag.id), point).item;
    if (item) Object.assign(drag, { point: item.point, rotation: item.rotation });     // no room there: it waits where it last fitted
    map.redraw();
  }
  function finishDrag(pt, moved) {
    if (moved && drag) dragTo(pt);
    const done = moved && drag?.point && drag.data === state.storage ? drag : null;
    drag = null;
    if (done) {
      app.select({ kind: 'storage', ids: new Set([done.id]) });
      update(done.id, { point: done.point, rotation: done.rotation }, byId(done.id)?.type === 'gate');
    }
    map.redraw();
  }
  const cancelDrag = () => { drag = null; };

  /* ── the map mode ── */
  /** While placing, a marker covers less than it shows: the next thing may stand a little beside. */
  const taken = (pt) => under(pt, 6);
  function start(next) {
    action = next;
    app.setMode('storage');
    refresh();
    mapEl.focus();
  }
  function stop() {
    action = null;
    if (app.mode === 'storage') app.setMode('pan');
    mapEl.focus();
  }
  /** Another tool was taken. */
  function reset() { action = null; refresh(); }
  const startMove = () => { const item = picked(); if (item) start({ kind: 'move', id: item.id }); };

  app.modes.storage = {
    click(pt) {
      if (!action || !app.insideAoi(pt.lon, pt.lat)) return;
      const point = [pt.lon, pt.lat];
      if (action.kind === 'move') {
        const { id } = action, { item, why } = itemAt(point);
        if (!item) { noRoom(why, byId(id)?.type === 'gate'); return; }
        stop();
        update(id, { point: item.point, rotation: item.rotation }, item.type === 'gate');
        return;
      }
      const there = taken(pt);                      // never two on one spot
      if (there != null) { app.select({ kind: 'storage', ids: new Set([there]) }); return; }
      const { item, why } = itemAt(point);
      if (item) add(item.type, item.point, sizeOf(item), item.rotation);
      else noRoom(why, action.type === 'gate');
    },
    dblclick(pt) { app.modes.storage.click(pt); return true; },
    context: () => stop(),
    key(e) {
      if (e.key !== 'Escape' && e.key !== 'Enter') return key(e);
      stop();
      return true;
    },
    cursor: (pt) => (action?.kind === 'place' && taken(pt) != null ? 'pointer' : 'crosshair'),
    live: true,
  };

  /* ── what the map shows ── */
  function view(forExport = false) {
    const pt = app.hoverPt, free = !forExport && action && app.mode === 'storage' && pt && app.insideAoi(pt.lon, pt.lat);
    const blocked = free && action.kind === 'place' && taken(pt) != null;
    let items = state.storage;
    if (drag?.point && !forExport) items = items.map((item) => (item.id === drag.id ? { ...item, point: drag.point, rotation: drag.rotation } : item));
    // a corner of a plot on its way: its gates show where they will go
    else if (!forExport && app.dragging?.pushed && typeof app.dragging.ring === 'string') items = followGates(items, state.sites, obstacles(), app.sitesBefore?.());
    return {
      items,
      names: names(), selected: forExport ? null : picked()?.id ?? null, ghost: (free && !blocked && itemAt([pt.lon, pt.lat]).item) || null,
    };
  }

  /* ── the side panel and the bar ── */
  function refresh() {
    for (const [type, button] of buttons) button.setAttribute('aria-pressed', String(action?.kind === 'place' && action.type === type));
  }
  /** Another project: its own sizes, and each section open only when the project holds something of it. */
  function projectOpened() {
    last = {};
    action = drag = opening = null;
    for (const [section, holds] of sections) section.open = state.storage.some(holds);
    refresh();
  }
  /** The next step, while there is no item for the bar to show: its title, or null. */
  function draft() {
    if (app.mode !== 'storage' || !action) return null;
    if (action.kind === 'move') return nameOf({ id: action.id });
    return picked() ? null : t(`ly.st.${action.type}`);
  }
  const fill = (item, force = false) => {
    const set = (field, value) => { if (force || document.activeElement !== field) field.value = value; };
    set(fields.name, nameOf(item));
    for (const name of SIZES) set(fields[name], item[name]);
    set(fields.rotation, Math.round(item.rotation * 10) / 10);
    if (!isObject(item)) return;
    set(own.span, isRound(item) ? Math.round(item.length * 500) / 1000 : item.length);
    set(own.height, item.height);
    if (item.option) { own.heads.value = own.kind.value = String(item.option); }
  };
  /** Only the sizes the user may set, each with its range. */
  function showSizes({ type }) {
    const object = isObject({ type }), limits = object ? OBJECT_SPECS[type].limits : STORAGE_LIMITS, round = isRound({ type });
    const range = (field, [min, max], k = 1) => { field.min = min * k; field.max = max * k; };
    const show = (id, on) => { $(id).hidden = !on; };
    const box = Boolean(limits.width);                // length × width × height, as the batteries
    show('#ly-st-size', box);
    if (box) for (const name of SIZES) range(fields[name], limits[name]);
    show('#ly-ob-span-field', !box && Boolean(limits.length));
    show('#ly-ob-height-field', !box && Boolean(limits.height));
    if (!box && limits.length) { range(own.span, limits.length, round ? 0.5 : 1); $('#ly-ob-span-name').textContent = t(round ? 'ly.ob.radius' : 'ly.ob.opening'); }
    if (!box && limits.height) range(own.height, limits.height);
    show('#ly-ob-heads-field', type === 'camera' || type === 'light');
    if (type === 'camera' || type === 'light') $('#ly-ob-heads-name').textContent = t(type === 'camera' ? 'ly.ob.cameras' : 'ly.ob.lamps');
    show('#ly-ob-kind', type === 'gate');
    const turns = !object || TURNS.includes(type);
    show('#ly-st-rotation-field', turns);
    show('#ly-st-rotate', turns);
  }
  /** Fills the bar; its title. */
  function syncBar() {
    const item = picked();
    showSizes(item);
    fill(item);
    const placing = action?.kind === 'place';       // the bar stays small over the map
    $('#ly-st-end').hidden = !placing;
    $('#ly-st-move').hidden = $('#ly-st-copy').hidden = placing;
    return [item.name ? t(`ly.st.${item.type}`) : null];
  }

  for (const [type, button] of buttons) button.addEventListener('click', () => {
    if (action?.kind === 'place' && action.type === type) { stop(); return; }
    app.select(null);
    start({ kind: 'place', type, turn: 0 });
  });
  for (const [section, holds] of sections) section.addEventListener('toggle', () => { if (!section.open && action?.kind === 'place' && holds(action)) stop(); });
  own.span.addEventListener('change', () => {
    const item = picked(), value = storageValue(own.span.value);
    if (!item) return;
    const { length } = item;
    if (value != null) update(item.id, { length: isRound(item) ? value * 2 : value });
    const now = byId(item.id);
    if (now.type === 'gate' && value != null && (now.length !== length || value === length)) opening = { id: item.id, length: now.length };
    fill(now, true);
  });
  own.height.addEventListener('change', () => {
    const item = picked(), value = storageValue(own.height.value);
    if (!item) return;
    if (value != null) update(item.id, { height: value });
    fill(byId(item.id), true);
  });
  for (const list of [own.heads, own.kind]) list.addEventListener('change', () => {
    const item = picked();
    if (item?.option) update(item.id, { option: Number(list.value) });
    mapEl.focus();
  });
  for (const name of FIELDS) fields[name].addEventListener('change', () => {
    const item = picked(), value = storageValue(fields[name].value);
    if (!item) return;
    if (value != null) update(item.id, { [name]: value });
    fill(byId(item.id), true);                      // as it was taken: in range, or as it was
  });
  fields.name.addEventListener('change', () => {
    const item = picked();
    if (!item) return;
    const text = fields.name.value.trim();
    const own = t('ly.st.n', { type: t(`ly.st.${item.type}`), n: state.storage.filter(({ type }) => type === item.type).indexOf(item) + 1 });
    update(item.id, { name: text === own ? '' : text });
    fill(byId(item.id), true);
  });
  for (const field of [...Object.values(fields), own.span, own.height]) field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picked()) fill(picked(), true);
    if (e.key === 'Enter' || e.key === 'Escape') { field.blur(); mapEl.focus(); }
  });
  for (const [id, run] of [['rotate', () => rotate(90)], ['move', startMove], ['copy', duplicate]]) {
    $(`#ly-st-${id}`).addEventListener('click', () => { run(); mapEl.focus(); });
  }
  for (const id of ['end', 'draft-end', 'draft-cancel']) $(`#ly-st-${id}`).addEventListener('click', stop);

  return {
    picked, hit, inBox, refuses, followBoundary, drop, deleteSelected, duplicate, rotate, update, key, startMove, stop, reset, refresh, projectOpened,
    startDrag, dragTo, finishDrag, cancelDrag, dragging: () => Boolean(drag), moving: () => action?.kind === 'move', view, draft, syncBar,
  };
}
