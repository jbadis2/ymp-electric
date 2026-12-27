export function createManualElectricalMode(app) {
  const { electricalControls: controls, tableAt, insideAoi } = app;
  app.modes.electrical = {
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (controls.joining()) { controls.pickTable(tableAt(pt)); return; }
      const point = controls.drawingPoint(pt);
      if (point.routeEnd) controls.finish();
      else if (insideAoi(point.lon, point.lat)) controls.registerPoint([point.lon, point.lat]);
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
