export function createManualElectricalMode(app) {
  const { electricalControls: controls, map, moduleAt, tableAt, tablesInBox, insideAoi } = app;
  app.modes.electrical = {
    down(pt) {
      if (controls.type() !== 'copy' || !app.layout || pt.e?.pointerType === 'touch') return false;
      app.electricalBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy };
      return true;
    },
    drag(pt) {
      if (!app.electricalBox) return;
      Object.assign(app.electricalBox, { x1: pt.sx, y1: pt.sy });
      map.redraw();
    },
    up(pt, moved) {
      const box = app.electricalBox;
      app.electricalBox = null;
      if (box && moved && app.layout) controls.pickCopy(tablesInBox({ ...box, x1: pt.sx, y1: pt.sy }));
      map.redraw();
    },
    cancel() { app.electricalBox = null; },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (controls.joining()) { controls.pickTable(tableAt(pt)); return; }
      if (controls.type() === 'string') { controls.pickPanel(moduleAt(pt)); return; }
      if (controls.type() === 'copy') {
        const id = tableAt(pt);
        if (id) controls.pickCopy([id], true);
        return;
      }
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
    cursor: (pt) => (controls.aims(pt) ? 'pointer' : 'crosshair'),
    live: true,
  };
}
