/**
 * PV Layout — the Select tool, the default one: a click selects what is under the pointer, a drag
 * moves an object or draws a selection box. Also the hand tool ('hand'), where a drag always moves
 * the map and a click still selects.
 */
import { isAdd } from '../selection-rules.js?v=__BUILD__';
import { isRoad } from '../road-edit.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';

export function createPanMode(app) {
  const { state, map, pushHistory, ringRef, scr, hitHandle, moduleAt, tableAt, insideAoi } = app;
  const controls = () => app.electricalControls;
  const storage = () => app.storageControls;
  let press = null;   // what took the press: 'object' | 'storage' | 'corner' | 'tables' | 'box'

  function deleteVertex(v) {
    const ring = v && ringRef(v.ring);
    if (!ring) return false;
    if (isRoad(v.ring)) return app.deleteRoadPoint(v);
    if (ring.length <= 3) { app.toast(t('ly.vertex.min')); return false; }
    pushHistory();
    ring.splice(v.index, 1);
    app.selectedVertex = null;
    app.siteChanged();
    return true;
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
        app.dragging = h.kind === 'vertex' && (pt.e.ctrlKey || pt.e.metaKey) ? { ...h, kind: 'dup', sx: pt.sx, sy: pt.sy } : h;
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
      if (!app.dragging) return;
      if (isRoad(app.dragging.ring)) { app.dragRoadPoint(pt); return; }
      const ring = ringRef(app.dragging.ring);
      if (!app.dragging.pushed) { app.select(null); pushHistory(); app.dragging.pushed = true; }
      if (app.dragging.kind === 'mid') {
        ring.splice(app.dragging.index + 1, 0, [pt.lon, pt.lat]);
        app.dragging = { kind: 'vertex', ring: app.dragging.ring, index: app.dragging.index + 1, pushed: true };
      } else if (app.dragging.kind === 'dup') {
        // insert on the side the drag heads to: towards the next or the previous corner
        const i = app.dragging.index, n = ring.length;
        const [cx, cy] = scr(...ring[i]), [nx, ny] = scr(...ring[(i + 1) % n]), [px, py] = scr(...ring[(i - 1 + n) % n]);
        const dx = pt.sx - app.dragging.sx, dy = pt.sy - app.dragging.sy;
        const cos = (ax, ay) => (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
        const at = cos(nx - cx, ny - cy) >= cos(px - cx, py - cy) ? i + 1 : i;
        ring.splice(at, 0, [pt.lon, pt.lat]);
        app.dragging = { kind: 'vertex', ring: app.dragging.ring, index: at, pushed: true };
      } else if (insideAoi(pt.lon, pt.lat)) ring[app.dragging.index] = [pt.lon, pt.lat];
      app.selectedVertex = { ring: app.dragging.ring, index: app.dragging.index };
      map.redraw();
    },
    up(pt, moved) {
      const held = press;
      press = null;
      if (held === 'object') controls().finishDrag(pt, moved);
      else if (held === 'storage') storage()?.finishDrag(pt, moved);
      else if (held === 'tables') { if (moved) app.modes.select.up(pt, true); else app.tableDrag = null; }
      else if (held === 'box') {
        const box = app.electricalBox;
        app.electricalBox = null;
        if (moved) app.pickBox(box); else map.redraw();
      } else if (isRoad(app.dragging?.ring)) app.dropRoadPoint();
      else if (app.dragging) {
        app.dragging = null;
        if (moved) { app.siteChanged(); app.syncEditUi(); }
      }
    },
    cancel() {
      press = null;
      controls().cancelDrag();
      storage()?.cancelDrag();
      app.tableDrag = null;
      app.electricalBox = null;
      if (isRoad(app.dragging?.ring)) app.cancelRoadPoint();
      if (app.dragging?.pushed) app.siteChanged();
      app.dragging = null;
    },
    click(pt) { if (insideAoi(pt.lon, pt.lat)) app.pickAt(pt, true); },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      if (isAdd(pt.e)) { app.pickAt(pt, true); return true; }   // two quick clicks of a multiple selection
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') { deleteVertex(h); return true; }
      const hit = app.objectAt(pt, true);
      return Boolean(hit) && hit.kind !== 'site' && hit.kind !== 'zone';   // empty ground zooms in
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') deleteVertex(h);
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
