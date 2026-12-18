/**
 * PV Layout — drawing the electrical design: a string through the panels clicked or dragged over,
 * the points of a cable or a trench, the tables to join, the place of an inverter or the AC panel.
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
      if (type === 'string') controls.addModules([moduleAt(pt)], true);
      else if (type === 'join') controls.pickTable(tableAt(pt));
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
      else if (e.key === 'Escape') controls.cancel();
      else return false;
      return true;
    },
    cursor: (pt) => (controls.joining() && tableAt(pt) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
