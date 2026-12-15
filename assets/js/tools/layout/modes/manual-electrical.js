/**
 * Draw a string through the explicitly selected modules, or collect the clicked
 * vertices of a cable or a guide, or the tables to join into one string. In selection mode, drag an inverter to move it.
 */
export function createManualElectricalMode(app) {
  const { electricalControls: controls, moduleAt, tableAt, modulesAlong, snapDraw, insideAoi } = app;
  let last = null;
  const pointFor = (pt) => controls.snapRoute() && !pt.e.altKey ? snapDraw(pt) : pt;

  function drag(pt) {
    if (!last) return;
    controls.addModules(modulesAlong(last, pt).filter(({ center }) => insideAoi(...center)));
    last = pt;
  }

  app.electricalBox = null;
  app.modes.electrical = {
    down(pt) {
      if (controls.type() === 'pick') {
        if (controls.startInverterDrag(pt)) return true;
        if (controls.hitInverter(pt) != null || pt.e.altKey) return false;
        app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey };
        return true;
      }
      if (controls.type() !== 'string' || controls.autoWiring() || !insideAoi(pt.lon, pt.lat) || !moduleAt(pt)) return false;
      last = pt;
      return true;
    },
    drag(pt) {
      if (controls.dragInverter(pt)) return;
      if (app.electricalBox) { app.electricalBox.x1 = pt.sx; app.electricalBox.y1 = pt.sy; app.map.redraw(); return; }
      drag(pt);
    },
    up(pt, moved) {
      if (controls.finishInverterDrag(pt, moved)) return;
      const box = app.electricalBox;
      app.electricalBox = null;
      if (box) {
        if (moved && Math.hypot(pt.sx - box.x0, pt.sy - box.y0) > 4) controls.pickBox(box.x0, box.y0, pt.sx, pt.sy, box.add);
        else app.map.redraw();
        return;
      }
      if (last && moved) drag(pt);
      last = null;
    },
    cancel() { controls.cancelInverterDrag(); last = null; app.electricalBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const type = controls.type();
      if (type === 'string') controls.addModules([moduleAt(pt)]);
      else if (type === 'pick') controls.pick(pt, moduleAt(pt));
      else if (type === 'join') controls.pickTable(tableAt(pt));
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
      if (e.key === 'Escape' && controls.cancelInverterDrag()) return true;
      if (e.key === 'Enter' && controls.drawing()) { controls.finish(); return true; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && controls.drawing()) { controls.back(); return true; }
      if (e.key === 'Escape' && controls.drawing()) { controls.cancel(); return true; }
      return false;
    },
    cursor(pt) {
      if (controls.inverterDragTarget(pt) != null) return 'move';
      if (controls.joining()) return tableAt(pt) ? 'pointer' : 'crosshair';
      return controls.picking() && (controls.hitInverter(pt) != null || moduleAt(pt)) ? 'pointer' : 'crosshair';
    },
    live: true,
  };
}
