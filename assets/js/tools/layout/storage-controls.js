/**
 * PV Layout — placing and editing the battery storage items (storage.js): the section of the side
 * panel, the 'storage' map mode (placing several in a row, moving one), dragging, nudging, the
 * selected item and its part of the selection bar. Every edit is one undo step, and none leaves an
 * item standing on another.
 */
import { STORAGE_LIMITS, STORAGE_TYPES, MAX_STORAGE, newStorageItem, nextStorageId, parseStorage, parseStorageItem, storageCorners, storageUnder, freeStoragePoint } from './storage.js?v=__BUILD__';
import { normalAngle } from './substation.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { parseNum, t } from '../../i18n.js?v=__BUILD__';

const SIZES = Object.keys(STORAGE_LIMITS);
const FIELDS = [...SIZES, 'rotation'];
/** A copy stands beside the item: containers side by side with a passage, cabinets in one line. */
const BESIDE = { container: ['width', 1], cabinet: ['length', 0.1], pcs: ['length', 0.1] };
const sizeOf = (item) => Object.fromEntries(SIZES.map((key) => [key, item[key]]));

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
  const section = $('#ly-storage');
  const buttons = STORAGE_TYPES.map((type) => [type, $(`#ly-st-${type}`)]);
  const fields = Object.fromEntries(['name', ...FIELDS].map((key) => [key, $(`#ly-st-${key}`)]));
  let action = null;   // { kind: 'place', type, turn } | { kind: 'move', id }
  let drag = null;     // { id, data, dx, dy, point } of the item on its way
  let last = {};       // type → { id, size } of the item placed or edited last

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
    const before = new Set(app.layout?.blocked);
    app.pushHistory();
    state.storage = items;
    app.rebuildLayout();
    app.electricalControls.followBlocked(before);
    app.afterEdit();
    app.syncEditUi();
    const gone = [...(app.layout?.blocked || [])].filter((id) => !before.has(id)).length, item = on != null && byId(on);
    if (gone && item) app.toast(t('ly.st.blocked', { name: nameOf(item), tables: app.countOf('table', gone) }));
    return true;
  }
  const noRoom = (other) => app.toast(other ? t('ly.st.taken', { name: nameOf(other) }) : t('ly.st.noFit'));
  /**
   * The item in the way of an edit, or undefined. Where a saved project has two on one spot, a step
   * apart or a smaller size is taken, so that they can be sorted out.
   */
  function inTheWay(item, next) {
    const apart = (other, { point }) => Math.hypot(...localFrame(...other.point).toLocal(...point));
    const smaller = next.length <= item.length && next.width <= item.width && next.rotation === item.rotation;
    const before = new Set(storageUnder(item, state.storage));
    return storageUnder(next, state.storage).find((other) => !before.has(other) || !smaller || (next.point !== item.point && apart(other, next) <= apart(other, item)));
  }
  function update(id, patch) {
    const item = byId(id);
    if (!item) return;
    const next = parseStorageItem({ ...item, ...patch });
    const other = ['point', 'length', 'width', 'rotation'].some((name) => name in patch) && next && inTheWay(item, { ...next, point: patch.point || item.point });
    if (other) { noRoom(other); return; }
    if (!commit(state.storage.map((entry) => (entry === item ? next : entry)), id)) return;
    last[item.type] = { id, size: sizeOf(byId(id)) };
    // turned while placing: the next ones follow
    if (patch.rotation != null && action?.kind === 'place') action.turn = normalAngle(byId(id).rotation - rowsAt(item.point));
  }
  function add(type, point, size, rotation) {
    if (state.storage.length >= MAX_STORAGE) { app.toast(t('ly.st.max', { n: MAX_STORAGE })); return; }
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
    return { containers: count('container'), cabinets: count('cabinet'), pcs: count('pcs') };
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
    return known ? sizeOf(known) : last[type]?.size || {};
  }
  const rowsAt = (point) => app.electricalControls.stationAngle(point);
  /** The item with its centre at the point, or beside what stands there; null when it does not fit. */
  function clear(item, point) {
    const free = item && freeStoragePoint({ ...item, point }, state.storage);
    return free && app.insideAoi(...free) ? { ...item, point: free } : null;
  }
  /** The item about to be placed or moved to the point. */
  function itemAt(point) {
    if (action.kind === 'move') return clear(byId(action.id), point);
    return clear(newStorageItem(nextStorageId(state.storage), action.type, point, { ...sizeFor(action.type), rotation: rowsAt(point) + action.turn }), point);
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
    const [axis, gap] = BESIDE[item.type], step = item[axis] + gap;
    const taken = (point) => storageUnder({ ...item, id: null, point }, state.storage).length > 0;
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
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    const point = beside({ point: item.point, rotation: rowsAt(item.point) }, u, v);
    if (app.insideAoi(...point)) update(item.id, { point });
  }
  /** The keys of the selected item; true when the key was used. */
  function key(e) {
    if (!e.key.startsWith('Arrow') || e.ctrlKey || e.metaKey || e.altKey || drag || action?.kind === 'move' || !picked()) return false;
    nudge(e.key, e.shiftKey);
    return true;
  }

  /* ── under the pointer ── */
  const screenRing = (item) => storageCorners(item).map((p) => map.lonLatToScreen(...p));
  const under = (pt) => [...state.storage].reverse().find((item) => inRing(screenRing(item), pt.sx, pt.sy))?.id ?? null;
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
    const item = app.insideAoi(...point) && clear(byId(drag.id), point);
    if (item) drag.point = item.point;              // no room there: it waits where it last fitted
    map.redraw();
  }
  function finishDrag(pt, moved) {
    if (moved && drag) dragTo(pt);
    const done = moved && drag?.point && drag.data === state.storage ? drag : null;
    drag = null;
    if (done) {
      app.select({ kind: 'storage', ids: new Set([done.id]) });
      update(done.id, { point: done.point });
    }
    map.redraw();
  }
  const cancelDrag = () => { drag = null; };

  /* ── the map mode ── */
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
        const { id } = action, item = itemAt(point);
        if (!item) { noRoom(); return; }
        stop();
        update(id, { point: item.point });
        return;
      }
      const there = under(pt);                      // never two on one spot
      if (there != null) { app.select({ kind: 'storage', ids: new Set([there]) }); return; }
      const item = itemAt(point);
      if (item) add(item.type, item.point, sizeOf(item), item.rotation);
      else noRoom();
    },
    dblclick(pt) { app.modes.storage.click(pt); return true; },
    context: () => stop(),
    key(e) {
      if (e.key !== 'Escape' && e.key !== 'Enter') return key(e);
      stop();
      return true;
    },
    cursor: (pt) => (action?.kind === 'place' && under(pt) != null ? 'pointer' : 'crosshair'),
    live: true,
  };

  /* ── what the map shows ── */
  function view(forExport = false) {
    const pt = app.hoverPt, free = !forExport && action && app.mode === 'storage' && pt && app.insideAoi(pt.lon, pt.lat);
    const blocked = free && action.kind === 'place' && under(pt) != null;
    return {
      items: drag?.point && !forExport ? state.storage.map((item) => (item.id === drag.id ? { ...item, point: drag.point } : item)) : state.storage,
      names: names(), selected: forExport ? null : picked()?.id ?? null, ghost: free && !blocked ? itemAt([pt.lon, pt.lat]) : null,
    };
  }

  /* ── the side panel and the bar ── */
  function refresh() {
    for (const [type, button] of buttons) button.setAttribute('aria-pressed', String(action?.kind === 'place' && action.type === type));
  }
  /** Another project: its own sizes, and the section open only when it holds something. */
  function projectOpened() {
    last = {};
    action = drag = null;
    section.open = state.storage.length > 0;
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
  };
  /** Fills the bar; its title. */
  function syncBar() {
    const item = picked();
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
  section.addEventListener('toggle', () => { if (!section.open && action?.kind === 'place') stop(); });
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
  for (const field of Object.values(fields)) field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picked()) fill(picked(), true);
    if (e.key === 'Enter' || e.key === 'Escape') { field.blur(); mapEl.focus(); }
  });
  for (const [id, run] of [['rotate', () => rotate(90)], ['move', startMove], ['copy', duplicate]]) {
    $(`#ly-st-${id}`).addEventListener('click', () => { run(); mapEl.focus(); });
  }
  for (const id of ['end', 'draft-end', 'draft-cancel']) $(`#ly-st-${id}`).addEventListener('click', stop);

  return {
    picked, hit, inBox, drop, deleteSelected, duplicate, rotate, update, key, startMove, stop, reset, refresh, projectOpened,
    startDrag, dragTo, finishDrag, cancelDrag, dragging: () => Boolean(drag), moving: () => action?.kind === 'move', view, draft, syncBar,
  };
}
