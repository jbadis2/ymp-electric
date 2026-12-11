/**
 * PV Layout — Electrical mode: the map clicks of the electrical tools (inverter line, trenches,
 * AC panel, inverter moves), handled by electrical-controls.js, and the selection tool ("pick"):
 * click a module or an inverter, Shift / Ctrl + click to add or remove, drag a box over strings,
 * drag inverters (a selection of several moves together along the line), the inverter line or one
 * of its corners (double click on it: a new corner; right click on a corner: delete it); and the
 * connection point tool ("end"): a click on a module sets where its string's DC home run connects.
 * The inverter press / drag / click handlers here are shared with the Pan mode (modes/pan.js).
 */
import { planKeys, stringKey, stringsInBox, nearestStringEnd } from '../electrical-selection.js?v=__BUILD__';
import { mercToLonLat } from '../geo.js?v=__BUILD__';
import { resolveStringEnd } from '../electrical-layout.js?v=__BUILD__';

export function createElectricalMode(app) {
  const { state, map, electricalControls: controls, snapDraw, insideAoi, moduleAt } = app;
  app.axisDrag = null;          // { vertex: -1 (whole line) | index, start: [lon, lat], axis, ghosts } while dragging the inverter line
  app.electricalBox = null;     // { x0, y0, x1, y1, how } while dragging a selection box

  const how = (e) => (e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace');
  const picking = () => controls.picking();
  const placingEnd = () => controls.tool() === 'end';

  /* ── inverters: press, drag, click (Pan mode and the selection tool) ── */
  /** A press on an inverter: it is dragged alone, or with the selection when it is one of several selected. */
  function inverterDown(pt) {
    if (!state.inverterPlan) return false;
    const inverter = controls.hitInverter(pt);
    if (inverter < 0) return false;
    const focus = controls.focus();
    const group = focus.has(inverter) && focus.inverters.length > 1 ? focus.inverters : null;
    app.electricalDrag = { inverter, group, start: [pt.lon, pt.lat], point: null, points: null };
    return true;
  }
  function inverterDrag(pt) {
    const drag = app.electricalDrag;
    const point = [pt.lon, pt.lat];
    if (drag.group) drag.points = controls.moveGroup(drag.group, drag.start, point);
    else drag.point = insideAoi(...point) ? point : null;
    map.redraw();
  }
  function inverterUp(pt, moved) {
    const drag = app.electricalDrag;
    app.electricalDrag = null;
    if (moved && drag.group) {
      if (drag.points?.every(([, point]) => insideAoi(...point))) controls.lockPositions(drag.points);
    } else if (moved) {
      const point = [pt.lon, pt.lat];
      if (insideAoi(...point)) controls.lockPosition(point, drag.inverter);
      if (!controls.focus().has(drag.inverter)) controls.selectInverters([drag.inverter]);
    }
    map.redraw();
  }
  function inverterClick(pt) {
    if (!state.inverterPlan) return false;
    const inverter = controls.hitInverter(pt);
    if (inverter < 0) return false;
    controls.selectInverters([inverter], how(pt.e));
    return true;
  }

  /* ── strings under the pointer / a box ───────────────────────────── */
  function stringAt(pt) {
    const assignments = app.layout?.allocation?.assignments;
    const module = assignments && moduleAt(pt);
    const assignment = module && assignments.get(module.key);
    return assignment ? stringKey(assignment.inverter, assignment.string) : null;
  }
  /**
   * The connection point under the pointer: the module (Mercator quad), its string and centre
   * [lon, lat], the end module the routing will connect (null when none is close enough) and
   * whether + and − are swapped there. Without a routed string, the nearest end of the string.
   */
  function connectionAt(pt) {
    const assignments = app.layout?.allocation?.assignments;
    const module = assignments && moduleAt(pt);
    const assignment = module && assignments.get(module.key);
    if (!assignment) return null;
    const centre = (q) => [(q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4];
    const string = (app.layout.inverterGroups.get(assignment.inverter) || [])
      .filter(({ key }) => !state.removed.has(key) && assignments.get(key)?.string === assignment.string);
    const key = stringKey(assignment.inverter, assignment.string);
    const at = mercToLonLat(...centre(module.m));
    const swap = state.electrical.dcEnds?.[key]?.swap === true;
    const route = app.electricalSolution.dc.find((r) => r.inverter === assignment.inverter && r.string === assignment.string);
    let end;
    if (route?.ends?.length) end = resolveStringEnd(route, { at, swap });
    else {
      const centres = string.map(({ m }) => centre(m));
      const nearest = string[nearestStringEnd(centres, centre(module.m))];
      end = nearest ? mercToLonLat(...centre(nearest.m)) : null;
    }
    return { key, quad: module.m, at, end, swap };
  }

  /** Every string touched by the box, and every string of an inverter marker inside it. */
  function boxKeys(b) {
    const left = Math.min(b.x0, b.x1), right = Math.max(b.x0, b.x1), top = Math.min(b.y0, b.y1), bottom = Math.max(b.y0, b.y1);
    const [x0, y1] = map.screenToMerc(left, top), [x1, y0] = map.screenToMerc(right, bottom);
    const keys = stringsInBox(app.layout?.mods, app.layout?.allocation?.assignments, state.removed, [x0, y0, x1, y1]);
    if (state.electrical.visible.inverters) {
      for (const { inverter, point } of app.electricalSolution.inverters) {
        if (!point) continue;
        const [x, y] = map.lonLatToScreen(...point);
        if (x >= left && x <= right && y >= top && y <= bottom) for (const key of planKeys(state.inverterPlan, [inverter])) keys.add(key);
      }
    }
    return keys;
  }

  function cancelGesture() {
    const busy = !!(app.electricalDrag || app.axisDrag || app.electricalBox);
    app.electricalDrag = app.axisDrag = app.electricalBox = null;
    return busy;
  }

  app.modes.electrical = {
    down(pt) {
      if (!picking()) return false;
      if (inverterDown(pt)) return true;
      const axis = controls.hitAxis(pt);
      if (axis) { app.axisDrag = { vertex: axis.vertex, start: [pt.lon, pt.lat], axis: null, ghosts: [] }; return true; }
      if (pt.e.pointerType === 'touch') return false;
      app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, how: pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey ? 'add' : 'replace' };
      return true;
    },
    drag(pt) {
      if (app.electricalDrag) { inverterDrag(pt); return; }
      if (app.axisDrag) {
        const point = app.axisDrag.vertex >= 0 ? snapDraw(pt) : pt;
        Object.assign(app.axisDrag, controls.movedAxis(app.axisDrag.vertex, app.axisDrag.start, [point.lon, point.lat]));
        map.redraw();
        return;
      }
      if (app.electricalBox) { app.electricalBox.x1 = pt.sx; app.electricalBox.y1 = pt.sy; map.redraw(); }
    },
    up(pt, moved) {
      if (app.electricalDrag) { inverterUp(pt, moved); return; }
      if (app.axisDrag) {
        const { axis } = app.axisDrag;
        app.axisDrag = null;
        if (moved && axis?.every((point) => insideAoi(...point))) controls.setAxis(axis);
        map.redraw();
        return;
      }
      if (app.electricalBox) {
        const box = app.electricalBox;
        app.electricalBox = null;
        if (moved) controls.select(boxKeys(box), box.how);
        map.redraw();
      }
    },
    cancel: cancelGesture,
    click(pt) {
      if (placingEnd()) {
        const hit = connectionAt(pt);
        if (hit) controls.setConnection(hit.key, hit.at, how(pt.e) !== 'replace');
        return;
      }
      if (!picking()) { controls.click(snapDraw(pt), insideAoi); return; }
      if (inverterClick(pt)) return;
      const key = stringAt(pt);
      if (key) controls.select([key], how(pt.e));
      else if (how(pt.e) === 'replace') controls.clearSelection();
    },
    dblclick(pt) {
      if (picking()) {
        const axis = controls.hitAxis(pt);
        if (axis?.vertex !== -1) return !!axis;
        controls.insertAxisVertex(axis.segment, [pt.lon, pt.lat]);
        return true;
      }
      controls.finishLine();
      return true;
    },
    context(pt) {
      if (controls.drawing()) { controls.back(); return; }
      const axis = picking() && controls.hitAxis(pt);
      if (axis?.vertex >= 0) controls.removeAxisVertex(axis.vertex);
    },
    cursor(pt) {
      if (placingEnd()) return connectionAt(pt) ? 'pointer' : 'default';
      if (!picking()) return 'crosshair';
      if ((state.inverterPlan && controls.hitInverter(pt) >= 0) || controls.hitAxis(pt)) return 'move';
      return stringAt(pt) ? 'pointer' : 'default';
    },
    live: () => !picking(),
    key(e) {
      if (e.key === 'Escape') {
        if (cancelGesture()) map.redraw();
        else if (!picking() || !controls.clearSelection()) app.setMode('pan');
        return true;
      }
      if (e.key === 'Enter') { controls.finishLine(); return true; }
      if (e.key === 'Backspace') { if (controls.drawing()) controls.back(); return true; }
      return false;
    },
  };

  return { inverterDown, inverterDrag, inverterUp, inverterClick, connectionAt };
}
