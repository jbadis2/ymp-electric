/**
 * Draw a string through the explicitly selected modules, or collect the clicked
 * vertices of a cable or a guide. Space-drag and middle-drag remain map pans.
 */
export function createManualElectricalMode(app) {
  const { electricalControls: controls, moduleAt, modulesAlong, snapDraw, insideAoi } = app;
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
      if ((controls.type() === 'pick' && controls.hitInverter(pt) == null || controls.type() === 'tables') && !pt.e.altKey) {
        app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey };
        return true;
      }
      if (controls.type() !== 'string' || controls.autoWiring() || !insideAoi(pt.lon, pt.lat) || !moduleAt(pt)) return false;
      last = pt;
      return true;
    },
    drag(pt) {
      if (app.electricalBox) { app.electricalBox.x1 = pt.sx; app.electricalBox.y1 = pt.sy; app.map.redraw(); return; }
      drag(pt);
    },
    up(pt, moved) {
      const box = app.electricalBox;
      app.electricalBox = null;
      if (box) {
        const far = moved && Math.hypot(pt.sx - box.x0, pt.sy - box.y0) > 4;
        if (far && controls.type() === 'tables') controls.tablesBox(box.x0, box.y0, pt.sx, pt.sy);
        else if (far) controls.pickBox(box.x0, box.y0, pt.sx, pt.sy, box.add);
        else app.map.redraw();
        return;
      }
      if (last && moved) drag(pt);
      last = null;
    },
    cancel() { last = null; app.electricalBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const type = controls.type();
      if (type === 'string') controls.addModules([moduleAt(pt)]);
      else if (type === 'tables') controls.tableClick(moduleAt(pt));
      else if (type === 'terminals') controls.terminalClick(moduleAt(pt));
      else if (type === 'pick') controls.pick(pt, moduleAt(pt));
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
      if (e.key === 'Enter' && controls.drawing()) { controls.finish(); return true; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && controls.drawing()) { controls.back(); return true; }
      if (e.key === 'Escape' && controls.drawing()) { controls.cancel(); return true; }
      return false;
    },
    cursor: (pt) => ((controls.picking() && controls.hitInverter(pt) != null) || (['pick', 'tables', 'terminals'].includes(controls.type()) && moduleAt(pt)) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
