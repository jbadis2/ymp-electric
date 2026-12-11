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

  app.modes.electrical = {
    down(pt) {
      if (controls.type() !== 'string' || controls.autoWiring() || !insideAoi(pt.lon, pt.lat) || !moduleAt(pt)) return false;
      last = pt;
      return true;
    },
    drag,
    up(pt, moved) {
      if (last && moved) drag(pt);
      last = null;
    },
    cancel() { last = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const type = controls.type();
      if (type === 'string') controls.addModules([moduleAt(pt)]);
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
    cursor: (pt) => (controls.picking() && (controls.hitInverter(pt) != null || moduleAt(pt)) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
