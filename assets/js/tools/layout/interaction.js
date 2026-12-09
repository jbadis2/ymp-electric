/**
 * PV Layout — map interaction: pointer and keyboard handling for every mode, the toolbar and setMode.
 */
import { wgsToEgsa } from './geo.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createInteraction(app) {
  const {
    root, $, F, state, mapEl, statusMsg, cursorEl, map, electricalControls, pushHistory, undo, redo, ringRef, scr,
    hitHandle, moduleAt, liveTable, tableAt, tablesInBox, localDelta, zoneAt, siteAt, snapPt, snapDraw,
    snapRoadPoint, allPoints, insideAoi, aoiMercator,
  } = app;

  /* ── pointer handling ────────────────────────────────────────────── */
  function onDown(pt) {
    mapEl.focus({ preventScroll: true });
    if (app.spaceDown) return false;               // Space + drag pans in every mode
    if (app.mode === 'select') {
      if (app.cmd || !app.layout) return false;          // during Move / Copy a drag pans, a click picks a point
      const id = tableAt(pt);
      if (!id) {
        if (pt.e.pointerType === 'touch') return false;
        app.selBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: pt.e.shiftKey };
        return true;
      }
      const tq = app.layout.tq.find((x) => x.id === id);
      const grab = [];
      for (let k = 0; k < 4; k++) grab.push(...map.mercToScreen(tq.q[k * 2], tq.q[k * 2 + 1]));
      app.tableDrag = { id, sx: pt.sx, sy: pt.sy, start: [pt.lon, pt.lat], grab, targets: null, sd: [0, 0], shift: pt.e.shiftKey };
      return true;
    }
    if (!insideAoi(pt.lon, pt.lat)) return false;
    if (app.mode === 'erase') { app.eraseBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, restore: pt.e.shiftKey }; return true; }
    if (app.mode === 'aoi') { app.aoiBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy }; return true; }
    if (app.mode === 'pan') {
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
    }
    return false;
  }
  function onDrag(pt) {
    if (app.electricalDrag) {
      const point = [pt.lon, pt.lat];
      app.electricalDrag.point = insideAoi(...point) ? point : null;
      map.redraw();
      return;
    }
    if (app.selBox) { app.selBox.x1 = pt.sx; app.selBox.y1 = pt.sy; map.redraw(); return; }
    if (app.tableDrag) {
      if (!app.tableDrag.targets) {
        // the grabbed table joins the selection; the whole selection moves
        if (!app.selection.has(app.tableDrag.id)) app.setSelection(app.tableDrag.shift ? [...app.selection, app.tableDrag.id] : [app.tableDrag.id]);
        app.tableDrag.targets = app.dragTargets();
      }
      const s = app.snapDrag(pt.sx - app.tableDrag.sx, pt.sy - app.tableDrag.sy);
      app.tableDrag.sd = s.d;
      app.tableDrag.snapped = s.snapped;
      map.redraw();
      return;
    }
    if (app.eraseBox) { app.eraseBox.x1 = pt.sx; app.eraseBox.y1 = pt.sy; map.redraw(); return; }
    if (app.aoiBox) { app.aoiBox.x1 = pt.sx; app.aoiBox.y1 = pt.sy; map.redraw(); return; }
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
  }
  function onCancel() {
    app.electricalDrag = null;
    app.eraseBox = null;
    app.aoiBox = null;
    app.selBox = null;
    app.tableDrag = null;
    if (app.dragging?.pushed) app.siteChanged();
    app.dragging = null;
    map.redraw();
  }
  function deleteVertex(v) {
    const ring = v && ringRef(v.ring);
    if (!ring || ring.length <= 3) return false;
    pushHistory();
    ring.splice(v.index, 1);
    app.selectedVertex = null;
    app.siteChanged();
    return true;
  }

  function onUp(pt, moved) {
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
    if (app.selBox) {
      const b = app.selBox;
      app.selBox = null;
      if (moved && app.layout) {
        const ids = tablesInBox(b);
        app.setSelection(b.add ? [...app.selection, ...ids] : ids);
      } else if (!b.add) app.setSelection([]);
      map.redraw();
      return;
    }
    if (app.tableDrag) {
      const td = app.tableDrag;
      if (!moved || !td.targets) {
        app.tableDrag = null;
        if (td.shift) {
          const s = new Set(app.selection);
          if (s.has(td.id)) s.delete(td.id); else s.add(td.id);
          app.setSelection(s);
        } else app.setSelection([td.id]);
        return;
      }
      const to = app.dragEnd();
      app.tableDrag = null;
      app.moveSelection(localDelta(td.start, to));
      map.redraw();
      return;
    }
    if (app.aoiBox) {
      const { x0, y0 } = app.aoiBox;
      app.aoiBox = null;
      const x1 = Math.max(0, Math.min(map.width, pt.sx)), y1 = Math.max(0, Math.min(map.height, pt.sy));
      if (moved && Math.abs(x1 - x0) > 30 && Math.abs(y1 - y0) > 30) {
        const [w, n] = map.screenToLonLat(Math.min(x0, x1), Math.min(y0, y1));
        const [e, s] = map.screenToLonLat(Math.max(x0, x1), Math.max(y0, y1));
        app.aoiDraft = [w, s, e, n];
        app.aoiConfirm.disabled = false;
      }
      map.redraw();
      return;
    }
    if (app.eraseBox) {
      if (moved && app.layout) {
        pushHistory();
        const x0 = Math.min(app.eraseBox.x0, app.eraseBox.x1), x1 = Math.max(app.eraseBox.x0, app.eraseBox.x1);
        const y0 = Math.min(app.eraseBox.y0, app.eraseBox.y1), y1 = Math.max(app.eraseBox.y0, app.eraseBox.y1);
        for (const md of app.layout.mods) {
          const [sx, sy] = map.mercToScreen((md.m[0] + md.m[4]) / 2, (md.m[1] + md.m[5]) / 2);
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) {
            if (app.eraseBox.restore) state.removed.delete(md.key); else state.removed.add(md.key);
          }
        }
        app.afterEdit();
      }
      app.eraseBox = null;
      map.redraw();
      return;
    }
    if (app.dragging) {
      app.dragging = null;
      if (moved) app.siteChanged();
    }
  }

  function onClick(pt) {
    if (app.mode === 'electrical') { electricalControls.click(snapDraw(pt), insideAoi); return; }
    if (app.mode === 'road') {
      if (app.roadEdit < 0) {
        const s = snapPt(pt);
        const point = (!s.snapped || s.edge) && snapRoadPoint(pt) || [s.lon, s.lat];
        if (!insideAoi(...point)) return;
        const last = app.drawing[app.drawing.length - 1];
        if (last?.[0] === point[0] && last[1] === point[1]) return;
        app.drawing.push(point);
        app.syncRoadPanel();
        map.redraw();
      }
      return;
    }
    if (app.mode === 'select') { if (app.cmd) app.cmdPoint(pt); return; }
    if (app.mode === 'aoi' || !insideAoi(pt.lon, pt.lat)) return;
    if (app.mode === 'pan' && state.inverterPlan) {
      const inverter = electricalControls.hitInverter(pt);
      if (inverter >= 0) { electricalControls.setSelection(inverter); return; }
    }
    if (app.mode === 'measure') {
      const s = snapPt(pt);
      if (!app.measure || app.measure.done) app.measure = { pts: [], done: false };
      app.measure.pts.push([s.lon, s.lat]);
      map.redraw();
      return;
    }
    if (app.mode === 'draw' || app.mode === 'zone') {
      if (!app.drawing) app.drawing = [];
      if (app.drawing.length >= 3) {
        const [fx, fy] = scr(...app.drawing[0]);
        if (Math.hypot(fx - pt.sx, fy - pt.sy) < 10) { finishDrawing(); return; }
      }
      const s = snapPt(pt);
      app.drawing.push([s.lon, s.lat]);
      map.redraw();
      return;
    }
    if (app.mode === 'erase') {
      const md = moduleAt(pt);
      if (md) {
        pushHistory();
        if (state.removed.has(md.key)) state.removed.delete(md.key); else state.removed.add(md.key);
        app.afterEdit();
      }
      return;
    }
    const h = hitHandle(pt);
    app.selectedVertex = h?.kind === 'vertex' ? { ring: h.ring, index: h.index } : null;
    const z = app.selectedVertex ? (typeof app.selectedVertex.ring === 'number' ? app.selectedVertex.ring : -1) : zoneAt(pt);
    const st = app.selectedVertex ? (typeof app.selectedVertex.ring === 'string' ? Number(app.selectedVertex.ring.slice(1)) : -1) : (z < 0 ? siteAt(pt) : -1);
    if (z !== app.selectedZone || st !== app.selectedSite) { app.selectedZone = z; app.selectedSite = st; app.renderZones(); }
    map.redraw();
  }
  function onDblClick(pt) {
    if (app.mode === 'electrical') { electricalControls.finishTrench(); return true; }
    if (app.mode === 'road') { if (app.roadEdit < 0) app.finishRoad(); return true; }
    if (app.mode === 'select') {
      if (app.cmd) { app.cmdPoint(pt); return true; }      // quick clicks of Copy are points, not a zoom
      return !!tableAt(pt);
    }
    if (app.mode === 'aoi' || !insideAoi(pt.lon, pt.lat)) return true;
    if (app.mode === 'measure') { if (app.measure) app.measure.done = true; map.redraw(); return true; }
    if (app.mode === 'erase') { onClick(pt); return true; }   // a quick second click toggles, it does not zoom
    if ((app.mode === 'draw' || app.mode === 'zone') && app.drawing) {
      if (app.drawing.length >= 3) finishDrawing();
      return true;
    }
    if (app.mode === 'pan') {
      const h = hitHandle(pt);
      if (h?.kind === 'vertex') { deleteVertex(h); return true; }
    }
    return false;
  }
  function onContext(pt) {
    if (app.mode === 'electrical') { electricalControls.back(); return; }
    if (app.mode === 'aoi') { setMode('pan'); return; }
    if (app.mode === 'select') { if (app.cmd) app.endCmd(); return; }   // right click ends Move / Copy, as Enter
    if (!insideAoi(pt.lon, pt.lat)) return;
    if (app.mode === 'road') {
      if (app.roadEdit < 0) { app.drawing.pop(); app.syncRoadPanel(); map.redraw(); }
      return;
    }
    if (app.mode === 'measure' && app.measure?.pts.length) { app.measure.pts.pop(); app.measure.done = false; if (!app.measure.pts.length) app.measure = null; map.redraw(); return; }
    if (app.drawing?.length) { app.drawing.pop(); map.redraw(); return; }
    const h = app.mode === 'pan' ? hitHandle(pt) : null;
    if (h?.kind === 'vertex') deleteVertex(h);
  }
  function onHover(pt) {
    app.hoverPt = pt;
    const [E, N] = wgsToEgsa(pt.lon, pt.lat);
    cursorEl.textContent = `${F.deg.format(pt.lat)}, ${F.deg.format(pt.lon)}  ·  ΕΓΣΑ87 ${F.egsa.format(E)} ${F.egsa.format(N)}`;
    let cur = '';
    if (app.spaceDown) cur = '';
    else if (app.mode === 'select') {
      const id = app.cmd ? null : tableAt(pt);
      cur = app.cmd ? 'crosshair' : id ? (app.selection.has(id) ? 'move' : 'pointer') : 'default';
    } else if (app.mode === 'pan') cur = state.inverterPlan && electricalControls.hitInverter(pt) >= 0 ? 'pointer' : hitHandle(pt) ? 'move' : '';
    else if (app.mode === 'erase') cur = moduleAt(pt) ? 'pointer' : 'crosshair';
    else cur = 'crosshair';
    mapEl.dataset.cursor = cur;
    if (app.mode === 'draw' || app.mode === 'zone' || app.mode === 'road' || app.mode === 'erase' || app.mode === 'measure' || app.mode === 'electrical' || (app.mode === 'select' && app.cmd)) map.redraw();
  }

  function finishDrawing() {
    const ring = app.drawing;
    app.drawing = null;
    if (!ring || ring.length < 3) { map.redraw(); return; }
    pushHistory();
    if (app.mode === 'draw') app.addSite(ring);
    else { state.zones.push(ring); app.selectedZone = state.zones.length - 1; app.renderZones(); app.siteChanged(); }
    setMode('pan');
  }

  /* ── modes ───────────────────────────────────────────────────────── */
  function setMode(m) {
    app.electricalDrag = null;
    if (m === 'aoi' && state.aoi) m = 'pan';
    if (app.mode !== m || !['draw', 'zone', 'road'].includes(m)) app.drawing = null;
    if (m !== 'road') app.roadEdit = -1;
    if (m !== 'electrical') electricalControls.reset();
    if (m !== 'measure') app.measure = null;
    if (m !== 'aoi') { app.aoiDraft = null; app.aoiBox = null; }
    if (m !== 'select') { app.selection = new Set(); app.cmd = null; app.selBox = null; app.tableDrag = null; }
    app.mode = m;
    for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    $('#ly-btn-draw').classList.toggle('on', m === 'draw');
    $('#ly-btn-zone').classList.toggle('on', m === 'zone');
    app.roadButton.classList.toggle('on', m === 'road');
    app.roadButton.setAttribute('aria-pressed', String(m === 'road'));
    app.roadPanel.hidden = m !== 'road';
    if (m === 'road') app.syncRoadPanel();
    mapEl.dataset.mode = m;
    app.aoiActions.hidden = m !== 'aoi';
    app.aoiConfirm.disabled = !app.aoiDraft;
    app.aoiTool.disabled = !!state.aoi;
    app.aoiTool.title = t(state.aoi ? 'ly.aoi.locked' : 'ly.t.aoi');
    app.aoiTool.setAttribute('aria-label', app.aoiTool.title);
    statusMsg.textContent = m === 'road' && app.roadEdit < 0 ? t('ly.st.road') : m === 'draw' || m === 'zone' ? t('ly.st.draw') : m === 'erase' ? t('ly.st.erase') : m === 'measure' ? t('ly.st.measure') : m === 'aoi' ? t('ly.st.aoi') : state.aoi ? t('ly.aoi.locked') : '';
    app.syncEditUi();
    electricalControls.refresh();
    map.redraw();
  }

  for (const b of root.querySelectorAll('.ly-tool[data-mode]')) b.addEventListener('click', () => { setMode(b.dataset.mode); mapEl.focus(); });
  $('#ly-btn-draw').addEventListener('click', () => { setMode(app.mode === 'draw' ? 'pan' : 'draw'); mapEl.focus(); });
  $('#ly-btn-zone').addEventListener('click', () => { setMode(app.mode === 'zone' ? 'pan' : 'zone'); mapEl.focus(); });

  $('#ly-zoom-in').addEventListener('click', () => map.zoomBy(1));
  $('#ly-zoom-out').addEventListener('click', () => map.zoomBy(-1));
  $('#ly-fit').addEventListener('click', () => {
    if (state.sites.length || state.roads.length) map.fitLonLat(allPoints());
    else if (state.aoi) map.setClip(aoiMercator(), { fit: true });
    else if (state.pin) map.setView(state.pin[0], state.pin[1], 18, true);
  });

  mapEl.addEventListener('keydown', (e) => {
    if (e.target !== mapEl) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) redo();
    else if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) {
      if (!app.layout) return;
      if (app.mode !== 'select') setMode('select');
      app.cmd = null;
      app.setSelection(app.layout.tq.filter((x, i) => liveTable(i)).map((x) => x.id));
    }
    else if (k === ' ') { if (!app.spaceDown) { app.spaceDown = true; mapEl.dataset.cursor = ''; } }
    else if (app.mode === 'select' && app.selectKey(e)) { /* handled */ }
    else if (app.mode === 'electrical' && k === 'Escape') setMode('pan');
    else if (app.mode === 'electrical' && k === 'Enter') electricalControls.finishTrench();
    else if (app.mode === 'electrical' && k === 'Backspace') electricalControls.back();
    else if (k === 'Escape' && app.mode === 'road') app.cancelRoad();
    else if (k === 'Enter' && app.mode === 'road') app.finishRoad();
    else if ((k === 'Backspace' || k === 'Delete') && app.mode === 'road') {
      if (k === 'Backspace' && app.roadEdit < 0) { app.drawing.pop(); app.syncRoadPanel(); map.redraw(); }
    }
    else if (k === 'Escape' && app.measure) { app.measure = null; map.redraw(); }
    else if (k === 'Escape') { if (app.drawing) { app.drawing = null; map.redraw(); } else { app.selectedVertex = null; setMode('pan'); } }
    else if (k === 'Enter' && app.drawing && app.drawing.length >= 3) finishDrawing();
    else if (k === 'Backspace' && app.drawing?.length) { app.drawing.pop(); map.redraw(); }
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedVertex) deleteVertex(app.selectedVertex);
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedZone >= 0) app.deleteZone(app.selectedZone);
    else if ((k === 'Delete' || k === 'Backspace') && app.selectedSite >= 0) app.deleteSite(app.selectedSite);
    else if (k === '+' || k === '=') map.zoomBy(1);
    else if (k === '-') map.zoomBy(-1);
    else if (k === 'ArrowLeft') map.panBy(-80, 0);
    else if (k === 'ArrowRight') map.panBy(80, 0);
    else if (k === 'ArrowUp') map.panBy(0, -80);
    else if (k === 'ArrowDown') map.panBy(0, 80);
    else return;
    e.preventDefault();
  });
  mapEl.addEventListener('keyup', (e) => { if (e.key === ' ') app.spaceDown = false; });
  mapEl.addEventListener('blur', () => { app.spaceDown = false; });

  return { onDown, onDrag, onCancel, onUp, onClick, onDblClick, onContext, onHover, setMode };
}
