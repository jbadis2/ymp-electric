/**
 * PV Layout — drawing the electrical design: a string through the panels clicked or dragged over,
 * the points of a cable or a trench, the tables to join, the tables that get a copy, the place of an inverter or the AC panel.
 */
export function createManualElectricalMode(app) {
  const { electricalControls: controls, map, moduleAt, tableAt, tablesInBox, modulesAlong, insideAoi } = app;
  let last = null, clicked = null;

  /** Copying: a drag boxes tables. A finger moves the map, except from a picked table. */
  function boxDown(pt) {
    if (!insideAoi(pt.lon, pt.lat) || (pt.e?.pointerType === 'touch' && !controls.isTarget(tableAt(pt)))) return false;
    app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy };
    return true;
  }
  /** The tables the box touches, whichever way it was drawn. */
  const boxed = ({ x0, y0, x1, y1 }) => tablesInBox({ x0: Math.max(x0, x1) + 0.01, x1: Math.min(x0, x1), y0, y1 });
  function boxCancel() {
    if (!app.electricalBox) return false;
    app.electricalBox = null;
    controls.boxTargets([]);
    return true;
  }

  function drag(pt) {
    if (!last) return;
    controls.addModules(modulesAlong(last, pt).filter(({ center }) => insideAoi(...center)));
    last = pt;
  }

  app.electricalBox = null;
  app.modes.electrical = {
    down(pt) {
      if (controls.copying()) return boxDown(pt);
      if (controls.type() !== 'string' || controls.autoWiring() || !insideAoi(pt.lon, pt.lat) || !moduleAt(pt)) return false;
      last = pt;
      return true;
    },
    drag(pt) {
      if (!controls.copying()) { drag(pt); return; }
      if (!app.electricalBox) return;
      Object.assign(app.electricalBox, { x1: pt.sx, y1: pt.sy });
      controls.boxTargets(boxed(app.electricalBox));
    },
    up(pt, moved) {
      const box = app.electricalBox;
      app.electricalBox = null;
      if (controls.copying()) {
        if (box && moved) controls.boxTargets(boxed({ ...box, x1: pt.sx, y1: pt.sy }), true);
        return;
      }
      if (last && moved) drag(pt);
      last = null;
    },
    cancel() { last = null; boxCancel(); },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      const type = controls.type();
      if (type === 'string') controls.addModules([moduleAt(pt)], true);
      else if (type === 'join') controls.pickTable(tableAt(pt));
      else if (type === 'copy') { clicked = tableAt(pt); controls.pickTarget(clicked); }
      else {
        const point = controls.drawingPoint(pt);
        if (point.routeEnd) controls.finish();
        else if (insideAoi(point.lon, point.lat)) controls.registerPoint([point.lon, point.lat]);
      }
    },
    dblclick(pt) {
      // two quick clicks: the next table, not the same one off again
      if (controls.copying() && tableAt(pt) !== clicked) app.modes.electrical.click(pt);
      if (controls.type() === 'route' || controls.type() === 'trench') controls.finish();
      return true;
    },
    context: () => controls.back(),
    key(e) {
      if (!controls.drawing()) return false;
      if (e.key === 'Enter') controls.finish();
      else if (e.key === 'Backspace' || e.key === 'Delete') controls.back();
      else if (e.key === 'Escape') { if (boxCancel()) map.redraw(); else controls.cancel(); }
      else return false;
      return true;
    },
    cursor: (pt) => (controls.copying() ? (!tableAt(pt) ? 'default' : controls.canTake(tableAt(pt)) ? 'pointer' : 'not-allowed') : controls.joining() && tableAt(pt) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
