/**
 * PV Layout — Electrical mode: the map clicks of the electrical tools (inverter line, trenches,
 * AC panel, inverter moves), handled by electrical-controls.js. Dragging an inverter is part of
 * the Pan mode (modes/pan.js).
 */
export function createElectricalMode(app) {
  const { electricalControls, snapDraw, insideAoi } = app;

  app.modes.electrical = {
    click(pt) { electricalControls.click(snapDraw(pt), insideAoi); },
    dblclick() { electricalControls.finishTrench(); return true; },
    context() { electricalControls.back(); },
    live: true,
    key(e) {
      if (e.key === 'Escape') { app.setMode('pan'); return true; }
      if (e.key === 'Enter') { electricalControls.finishTrench(); return true; }
      if (e.key === 'Backspace') { electricalControls.back(); return true; }
      return false;
    },
  };

  return {};
}
