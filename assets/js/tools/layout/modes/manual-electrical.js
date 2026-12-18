/**
 * PV Layout — drawing the electrical design: a string through the panels clicked or dragged over,
 * the points of a cable or a trench, the tables to join, the place of an inverter or the AC panel.
 */
export function createManualElectricalMode(app) {
  const { electricalControls: controls, moduleAt, tableAt, tablesInBox, modulesAlong, snapDraw, insideAoi, map } = app;
  let last = null;
  let box = false;      // Shift or Ctrl + drag while joining: a box over the tables
  const pointFor = (pt) => controls.snapRoute() && !pt.e.altKey ? snapDraw(pt) : pt;

  function drag(pt) {
    if (!last) return;
    controls.addModules(modulesAlong(last, pt).filter(({ center }) => insideAoi(...center)));
    last = pt;
  }

  app.electricalBox = null;
  app.modes.electrical = {
    down(pt) {
      if (controls.collecting() && (pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey)) {
        app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy };
        box = true;
        return true;
      }
      if (controls.type() !== 'string' || controls.autoWiring() || !insideAoi(pt.lon, pt.lat) || !moduleAt(pt)) return false;
      last = pt;
      return true;
    },
    drag(pt) {
      if (box) { app.electricalBox.x1 = pt.sx; app.electricalBox.y1 = pt.sy; map.redraw(); return; }
      drag(pt);
    },
    up(pt, moved) {
      if (box) {
        const area = app.electricalBox;
        box = false;
        app.electricalBox = null;
        if (moved) controls.pickJoinBox(tablesInBox(area)); else map.redraw();
        return;
      }
      if (last && moved) drag(pt);
      last = null;
    },
    cancel() { last = null; box = false; app.electricalBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const type = controls.type();
      if (type === 'string') controls.addModules([moduleAt(pt)], true);
      else if (type === 'join') controls.pickJoin(moduleAt(pt), tableAt(pt));
      else if (type === 'route' && controls.atRouteEnd(pt)) controls.finish();
      else {
        const point = pointFor(pt);
        if (insideAoi(point.lon, point.lat)) controls.registerPoint([point.lon, point.lat]);
      }
    },
    dblclick() {
      if (controls.type() === 'route' || controls.type() === 'trench') controls.finish();
      return true;
    },
    context: () => controls.back(),
    key(e) {
      if (!controls.drawing()) return false;
      if (e.key === 'Enter') controls.finish();
      else if (e.key === 'Backspace' || e.key === 'Delete') controls.back();
      else if (e.key === 'Escape') controls.escape();
      else return false;
      return true;
    },
    cursor: (pt) => (controls.collecting() && tableAt(pt) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
