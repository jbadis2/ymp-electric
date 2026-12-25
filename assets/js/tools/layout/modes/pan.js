/**
 * PV Layout — the Select tool, the default one: a click selects what is under the pointer, a drag
 * moves an object or draws a selection box. Also the hand tool ('hand'), where a drag always moves
 * the map and a click still selects.
 */
import { isAdd } from '../selection-rules.js?v=__BUILD__';
import { isRoad, onNeighbour } from '../road-edit.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';

const SHAKE = 8;     // px a press on a corner may slip and still be a click
const HANDLE = 6;    // px: the handle of a corner as drawn

export function createPanMode(app) {
  const { state, map, pushHistory, ringRef, scr, hitHandle, snapPt, moduleAt, tableAt, insideAoi } = app;
  const controls = () => app.electricalControls;
  const storage = () => app.storageControls;
  let press = null;   // what took the press: 'object' | 'storage' | 'corner' | 'tables' | 'box'

  function deleteVertex(v) {
    const ring = v && ringRef(v.ring);
    if (!ring) return false;
    if (isRoad(v.ring)) return app.deleteRoadPoint(v) && deleted('point');
    if (ring.length <= 3) { app.toast(t('ly.vertex.min')); return false; }
    pushHistory();
    ring.splice(v.index, 1);
    app.selectedVertex = null;
    app.siteChanged();
    return deleted('corner');
  }
  function deleted(kind) {
    app.toastUndo(t('ly.deleted.one', { what: app.countOf(kind, 1) }));
    return true;
  }
  /** The corner to delete: only with the pointer on its handle, which is smaller than the reach of a drag. */
  function vertexOn(pt) {
    const h = hitHandle(pt);
    if (h?.kind !== 'vertex') return null;
    const [x, y] = scr(...ringRef(h.ring)[h.index]);
    return pt.e?.pointerType === 'touch' || Math.hypot(x - pt.sx, y - pt.sy) < HANDLE ? h : null;
  }
  /** Where a corner of `ring` goes: it catches on what the drawing tools do, not on its own boundary; with Alt on nothing. */
  function snapCorner(pt, ring) {
    if (pt.e?.altKey) return pt;
    const { sites, zones } = state, others = (rings) => rings.filter((r) => r !== ring);
    state.sites = others(sites); state.zones = others(zones);
    try { return snapPt(pt); } finally { state.sites = sites; state.zones = zones; }
  }

  /** A cable or trench to drag: not through a string's panel, unless that cable is the selected one. */
  function lineToDrag(pt) {
    const module = moduleAt(pt), taken = module && app.layout.manualAssignments?.has(module.key);
    if (!taken) return true;
    const now = app.selected(), line = now?.kind === 'cable' && controls().lineAt(pt);
    return line?.kind === 'cable' && [...line.ids].some((id) => now.ids.has(id));
  }
  const onSelectedTable = (pt) => app.selection.size > 0 && app.selection.has(tableAt(pt));

  function onSelectedString(pt) {
    const module = moduleAt(pt), owner = module && app.layout.manualAssignments?.get(module.key), now = app.selected();
    return Boolean(owner) && now?.kind === 'strings' && now.ids.has(owner.string);
  }

  app.modes.pan = {
    down(pt) {
      press = null;
      if (!insideAoi(pt.lon, pt.lat)) return false;
      const add = isAdd(pt.e);
      if (!add && controls().startDrag(pt)) { press = 'object'; return true; }
      if (!add && !app.hitOwnHandle(pt) && storage()?.startDrag(pt)) { press = 'storage'; return true; }
      const h = hitHandle(pt);
      if (h && !pt.e.shiftKey) {
        // Ctrl (⌘) + drag on a corner: a new corner comes out of it
        app.dragging = { ...h, from: pt, sx: pt.sx, sy: pt.sy, ...(h.kind === 'vertex' && (pt.e.ctrlKey || pt.e.metaKey) && { kind: 'dup' }) };
        press = 'corner';
        return true;
      }
      if (!add && onSelectedTable(pt) && app.modes.select.down(pt)) { press = 'tables'; return true; }
      if (!add && lineToDrag(pt) && controls().startDrag(pt, true)) { press = 'object'; return true; }
      // a finger moves the map, except from a selected string: there it draws a box that adds;
      // the mouse moves it while there is nothing to box
      const finger = pt.e.pointerType === 'touch';
      if (finger ? !onSelectedString(pt) : (!app.layout && !state.manualElectrical.inverters.length)) return false;
      app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: add || finger };
      press = 'box';
      return true;
    },
    drag(pt) {
      if (press === 'object') { controls().dragTo(pt); return; }
      if (press === 'storage') { storage()?.dragTo(pt); return; }
      if (press === 'tables') { app.modes.select.drag(pt); return; }
      if (press === 'box') { app.electricalBox.x1 = pt.sx; app.electricalBox.y1 = pt.sy; map.redraw(); return; }
      const drag = app.dragging;
      if (!drag) return;
      if (!drag.begun && Math.hypot(pt.sx - drag.sx, pt.sy - drag.sy) <= SHAKE) return;
      drag.begun = true;
      if (isRoad(drag.ring)) { app.dragRoadPoint(pt); return; }
      const ring = ringRef(drag.ring), snap = snapCorner(pt, ring), to = [snap.lon, snap.lat];
      if (!insideAoi(...to)) return;
      if (!drag.pushed) { app.select(null); pushHistory(); drag.pushed = true; drag.before = [...ring]; }
      if (drag.kind === 'mid') {
        drag.index++;
        ring.splice(drag.index, 0, to);
      } else if (drag.kind === 'dup') {
        // insert on the side the drag heads to: towards the next or the previous corner
        const i = drag.index, n = ring.length;
        const [cx, cy] = scr(...ring[i]), [nx, ny] = scr(...ring[(i + 1) % n]), [px, py] = scr(...ring[(i - 1 + n) % n]);
        const dx = pt.sx - drag.sx, dy = pt.sy - drag.sy;
        const cos = (ax, ay) => (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
        if (cos(nx - cx, ny - cy) >= cos(px - cx, py - cy)) drag.index++;
        ring.splice(drag.index, 0, to);
      } else if (!onNeighbour(ring, drag.index, to, true)) ring[drag.index] = to;
      drag.kind = 'vertex';
      drag.snap = snap;
      app.selectedVertex = { ring: drag.ring, index: drag.index };
      map.redraw();
    },
    up(pt, moved) {
      const held = press, drag = app.dragging;
      press = null;
      if (held === 'object') controls().finishDrag(pt, moved);
      else if (held === 'storage') storage()?.finishDrag(pt, moved);
      else if (held === 'tables') { if (moved) app.modes.select.up(pt, true); else app.tableDrag = null; }
      else if (held === 'box') {
        const box = app.electricalBox;
        app.electricalBox = null;
        if (moved) app.pickBox(box); else map.redraw();
      } else if (drag && moved && !drag.begun) {      // it only shook: a click
        app.dragging = null;
        app.modes.pan.click(drag.from);
      } else if (isRoad(drag?.ring)) app.dropRoadPoint();
      else if (drag) {
        app.dragging = null;
        if (drag.pushed) { app.siteChanged(); app.syncEditUi(); }
      }
    },
    cancel() {
      press = null;
      controls().cancelDrag();
      storage()?.cancelDrag();
      app.tableDrag = null;
      app.electricalBox = null;
      if (isRoad(app.dragging?.ring)) app.cancelRoadPoint();
      const drag = app.dragging;
      app.dragging = null;
      if (!drag?.pushed) return;
      const ring = ringRef(drag.ring);         // the corner goes back to where it was
      ring?.splice(0, ring.length, ...drag.before);
      app.selectedVertex = null;
      app.dropHistory();
      app.siteChanged();
      app.syncEditUi();
    },
    click(pt) { if (insideAoi(pt.lon, pt.lat)) app.pickAt(pt, true); },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      if (isAdd(pt.e)) { app.pickAt(pt, true); return true; }   // two quick clicks of a multiple selection
      const corner = vertexOn(pt);
      if (corner) { deleteVertex(corner); return true; }
      const hit = app.objectAt(pt);
      return Boolean(hit) && hit.kind !== 'site' && hit.kind !== 'zone';   // empty ground zooms in
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const corner = vertexOn(pt);
      if (corner) deleteVertex(corner);
    },
    cursor(pt) {
      if (controls().dragTarget(pt) || storage()?.hit(pt) != null || hitHandle(pt) || onSelectedTable(pt)) return 'move';
      if (lineToDrag(pt) && controls().dragTarget(pt, true)) return 'move';
      return moduleAt(pt) || app.roadAt(pt) >= 0 ? 'pointer' : app.layout ? 'default' : '';
    },
    key(e) {
      if (e.key === 'Escape' && (controls().dragging() || storage()?.dragging() || app.electricalBox || app.tableDrag || app.dragging)) { app.modes.pan.cancel(); map.redraw(); return true; }
      return storage()?.key(e) || app.selectionKey(e);
    },
  };

  app.modes.hand = {
    click(pt) { if (insideAoi(pt.lon, pt.lat)) app.pickAt(pt); },
    dblclick: (pt) => isAdd(pt.e) && (app.modes.hand.click(pt), true),
    cursor: () => '',
    key: (e) => storage()?.key(e) || app.selectionKey(e),
  };

  return { deleteVertex };
}
