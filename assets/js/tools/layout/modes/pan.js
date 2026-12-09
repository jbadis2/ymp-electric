/**
 * PV Layout — Pan mode: drag the map, edit the corners of sites and zones (drag, Ctrl + drag for a
 * new corner, double / right click to delete), select a site or zone, pick and drag an inverter.
 */
export function createPanMode(app) {
  const { state, map, electricalControls, pushHistory, ringRef, scr, hitHandle, zoneAt, siteAt, insideAoi } = app;

  function deleteVertex(v) {
    const ring = v && ringRef(v.ring);
    if (!ring || ring.length <= 3) return false;
    pushHistory();
    ring.splice(v.index, 1);
    app.selectedVertex = null;
    app.siteChanged();
    return true;
  }

  app.modes.pan = {
    down(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return false;
      if (state.inverterPlan) {
        const inverter = electricalControls.hitInverter(pt);
        if (inverter >= 0) { app.electricalDrag = { inverter, point: null }; return true; }
      }
      const h = hitHandle(pt);
      if (h) {
        // Ctrl (⌘) + drag on a corner: a new corner comes out of it
        app.dragging = h.kind === 'vertex' && (pt.e.ctrlKey || pt.e.metaKey) ? { ...h, kind: 'dup', sx: pt.sx, sy: pt.sy } : h;
        return true;
      }
      return false;
    },
    drag(pt) {
      if (app.electricalDrag) {
        const point = [pt.lon, pt.lat];
        app.electricalDrag.point = insideAoi(...point) ? point : null;
        map.redraw();
        return;
      }
      if (!app.dragging) return;
      const ring = ringRef(app.dragging.ring);
      if (!app.dragging.pushed) { pushHistory(); app.dragging.pushed = true; }
      if (app.dragging.kind === 'mid') {
        ring.splice(app.dragging.index + 1, 0, [pt.lon, pt.lat]);
        app.dragging = { kind: 'vertex', ring: app.dragging.ring, index: app.dragging.index + 1, pushed: true };
      } else if (app.dragging.kind === 'dup') {
        // insert on the side the drag heads to: towards the next or the previous corner
        const i = app.dragging.index, n = ring.length;
        const [cx, cy] = scr(...ring[i]), [nx, ny] = scr(...ring[(i + 1) % n]), [px, py] = scr(...ring[(i - 1 + n) % n]);
        const dx = pt.sx - app.dragging.sx, dy = pt.sy - app.dragging.sy;
        const cos = (ax, ay) => (ax * dx + ay * dy) / (Math.hypot(ax, ay) * Math.hypot(dx, dy) || 1);
        const at = cos(nx - cx, ny - cy) >= cos(px - cx, py - cy) ? i + 1 : i;
        ring.splice(at, 0, [pt.lon, pt.lat]);
        app.dragging = { kind: 'vertex', ring: app.dragging.ring, index: at, pushed: true };
      } else if (insideAoi(pt.lon, pt.lat)) ring[app.dragging.index] = [pt.lon, pt.lat];
      app.selectedVertex = { ring: app.dragging.ring, index: app.dragging.index };
      map.redraw();
    },
    up(pt, moved) {
      if (app.electricalDrag) {
        const { inverter } = app.electricalDrag;
        app.electricalDrag = null;
        if (moved) {
          const point = [pt.lon, pt.lat];
          if (insideAoi(...point)) electricalControls.lockPosition(point, inverter);
          electricalControls.setSelection(inverter);
        }
        map.redraw();
        return;
      }
      if (app.dragging) {
        app.dragging = null;
        if (moved) app.siteChanged();
      }
    },
    cancel() {
      app.electricalDrag = null;
      if (app.dragging?.pushed) app.siteChanged();
      app.dragging = null;
    },
    click(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (state.inverterPlan) {
        const inverter = electricalControls.hitInverter(pt);
        if (inverter >= 0) { electricalControls.setSelection(inverter); return; }
      }
      const h = hitHandle(pt);
      app.selectedVertex = h?.kind === 'vertex' ? { ring: h.ring, index: h.index } : null;
      const z = app.selectedVertex ? (typeof app.selectedVertex.ring === 'number' ? app.selectedVertex.ring : -1) : zoneAt(pt);
      const st = app.selectedVertex ? (typeof app.selectedVertex.ring === 'string' ? Number(app.selectedVertex.ring.slice(1)) : -1) : (z < 0 ? siteAt(pt) : -1);
      if (z !== app.selectedZone || st !== app.selectedSite) { app.selectedZone = z; app.selectedSite = st; app.renderZones(); }
      map.redraw();
    },
    dblclick(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return true;
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') { deleteVertex(h); return true; }
      return false;
    },
    context(pt) {
      if (!insideAoi(pt.lon, pt.lat)) return;
      if (app.drawing?.length) { app.drawing.pop(); map.redraw(); return; }
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') deleteVertex(h);
    },
    cursor: (pt) => (state.inverterPlan && electricalControls.hitInverter(pt) >= 0 ? 'pointer' : hitHandle(pt) ? 'move' : ''),
  };

  return { deleteVertex };
}
