/**
 * PV Layout — Select mode (table editing, AutoCAD-like): selection by click or box, drag with snap,
 * Move / Copy / Paste commands with a base point, nudge with the arrows, delete, and the edit
 * status line.
 */
import { moveTables, shiftRemoved, copyTables, deleteTables } from '../edit.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';

export function createSelectMode(app) {
  const { $, F, state, mapEl, statusMsg, map, pushHistory, scr, liveTable, tableAt, tablesInBox, localDelta, snapPt } = app;

  function setSelection(ids) {
    app.selection = new Set(ids);
    syncEditUi();
    map.redraw();
  }

  /** One edit command: an undo step, the new edits, the removed modules following the tables. */
  function commitEdit(next, removed = state.removed) {
    pushHistory();
    state.edits = next;
    state.removed = removed;
    app.rebuildLayout();
    app.afterEdit();
  }
  const selectedTables = () => (app.layout ? app.layout.result.tables.filter((tb) => app.selection.has(tb.id)) : []);
  function moveSelection(d) {
    if (!app.selection.size || Math.hypot(d[0], d[1]) < 1e-6) return;
    commitEdit(moveTables(state.edits, [...app.selection], d), shiftRemoved(state.removed, selectedTables(), d));
  }
  function copySelection(d, ids = [...app.selection]) {
    if (!ids.length) return [];
    const want = new Set(ids), src = app.layout.result.tables.filter((tb) => want.has(tb.id));
    const r = copyTables(state.edits, ids, d);
    commitEdit(r.edits, shiftRemoved(state.removed, src, d, true));
    return r.ids;
  }
  function deleteSelection() {
    if (!app.selection.size) return;
    // the removed modules of deleted tables go too: nothing of them is left
    const removed = new Set(state.removed);
    for (const tb of selectedTables()) for (const md of tb.modules) removed.delete(md.key);
    const ids = [...app.selection];
    app.selection = new Set();
    commitEdit(deleteTables(state.edits, ids), removed);
  }
  /** Arrow keys: 0.1 m (Shift 1 m) along the rows (←/→) or across them (↑/↓ towards the back). */
  function nudge(key, big) {
    const s = big ? 1 : 0.1, A = ((app.layout?.params.azimuth || 0) * Math.PI) / 180;
    const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    moveSelection([u * r[0] + v * b[0], u * r[1] + v * b[1]]);
  }
  function startCmd(kind) {
    if (!app.layout) return;
    if (kind === 'paste') {
      if (!app.clipboard) return;
      if (app.mode !== 'select') app.setMode('select');
      app.cmd = { kind, ids: app.clipboard.ids, base: app.clipboard.base };
    } else {
      if (!app.selection.size) return;
      app.cmd = { kind, ids: [...app.selection], base: null };
    }
    app.tableDrag = null; app.selBox = null;
    syncEditUi();
    map.redraw();
  }
  function endCmd() {
    app.cmd = null;
    syncEditUi();
    map.redraw();
  }
  /** A point of a move / copy command picked on the map (snapped as the ruler). */
  function cmdPoint(pt) {
    const s = snapPt(pt);
    const ll = [s.lon, s.lat];
    if (!app.cmd.base) { app.cmd.base = ll; syncEditUi(); map.redraw(); return; }
    const d = localDelta(app.cmd.base, ll);
    if (app.cmd.kind === 'move') { moveSelection(d); endCmd(); }
    else if (app.cmd.kind === 'copy') copySelection(d, app.cmd.ids);         // more copies until Esc
    else { const made = copySelection(d, app.cmd.ids); endCmd(); setSelection(made); }
  }
  function copyToClipboard() {
    const tbs = selectedTables();
    if (!tbs.length) return;
    // base point: the lower-left corner of the selection, as AutoCAD
    let x = Infinity, y = Infinity;
    for (const tb of tbs) for (const [cx, cy] of tb.corners) { x = Math.min(x, cx); y = Math.min(y, cy); }
    app.clipboard = { ids: tbs.map((tb) => tb.id), base: app.layout.frame.toLonLat(x, y) };
  }
  /** Snap targets for dragging tables: corners and edges of the other tables, site and zone corners (screen px). */
  function dragTargets() {
    const pts = [], segs = [];
    const W = map.width, H = map.height;
    const on = (x, y) => x > -50 && x < W + 50 && y > -50 && y < H + 50;
    for (const ring of [...state.sites, ...state.zones]) for (const [lon, lat] of ring) { const [x, y] = scr(lon, lat); if (on(x, y)) pts.push(x, y); }
    if (app.layout) {
      app.layout.tq.forEach(({ id, q }, i) => {
        if (app.selection.has(id)) return;
        const s = [];
        for (let k = 0; k < 4; k++) s.push(...map.mercToScreen(q[k * 2], q[k * 2 + 1]));
        if (!s.some((v, k) => (k % 2 ? v > -50 && v < H + 50 : v > -50 && v < W + 50)) || !liveTable(i)) return;
        pts.push(...s);
        segs.push(s);
      });
    }
    return { pts, segs };
  }
  /** Screen offset of a table drag, snapped: a corner of the grabbed table onto a corner, or else onto an edge. */
  function snapDrag(dx, dy) {
    const { grab, targets } = app.tableDrag;
    let best = null, bd = 10;
    for (let k = 0; k < 8; k += 2) {
      const x = grab[k] + dx, y = grab[k + 1] + dy;
      for (let i = 0; i < targets.pts.length; i += 2) {
        const d = Math.hypot(targets.pts[i] - x, targets.pts[i + 1] - y);
        if (d < bd) { bd = d; best = [dx + targets.pts[i] - x, dy + targets.pts[i + 1] - y]; }
      }
    }
    if (best) return { d: best, snapped: true };
    bd = 7;
    for (let k = 0; k < 8; k += 2) {
      const x = grab[k] + dx, y = grab[k + 1] + dy;
      for (const s of targets.segs) {
        for (let e = 0; e < 8; e += 2) {
          const ax = s[e], ay = s[e + 1], bx = s[(e + 2) % 8], by = s[(e + 3) % 8];
          const ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy;
          if (!L2) continue;
          const tt = ((x - ax) * ux + (y - ay) * uy) / L2;
          if (tt < 0 || tt > 1) continue;
          const px = ax + tt * ux, py = ay + tt * uy, d = Math.hypot(px - x, py - y);
          if (d < bd) { bd = d; best = [dx + px - x, dy + py - y]; }
        }
      }
    }
    return best ? { d: best, snapped: true } : { d: [dx, dy], snapped: false };
  }

  /** End of a table drag: the destination of the grabbed point → one move. */
  const dragEnd = () => map.screenToLonLat(app.tableDrag.sx + app.tableDrag.sd[0], app.tableDrag.sy + app.tableDrag.sd[1]);

  /** Table editing: action buttons and the status line (selection count, command prompt, conflicts). */
  function syncEditUi() {
    const has = app.mode === 'select' && app.selection.size > 0 && !!app.layout;
    for (const id of ['#ly-sel-move', '#ly-sel-copy', '#ly-sel-del']) $(id).disabled = !has;
    $('#ly-sel-string').disabled = !has || app.selection.size < 2 || !!app.cmd;
    for (const [id, kind] of [['#ly-sel-move', 'move'], ['#ly-sel-copy', 'copy']]) $(id).setAttribute('aria-pressed', String(app.cmd?.kind === kind));
    if (app.mode !== 'select') return;
    const parts = [];
    if (app.cmd) parts.push(t(!app.cmd.base ? 'ly.cmd.base' : app.cmd.kind === 'copy' ? 'ly.cmd.copyTo' : app.cmd.kind === 'paste' ? 'ly.cmd.paste' : 'ly.cmd.dest'));
    else parts.push(t('ly.st.select'));
    if (app.selection.size) parts.push(t('ly.sel.n', { n: F.int.format(app.selection.size) }));
    if (app.layout?.conflicts.size) parts.push(t('ly.sel.conflicts', { n: F.int.format(app.layout.conflicts.size) }));
    statusMsg.textContent = parts.join(' · ');
  }

  /** Keys of the select mode (AutoCAD-like); true when the key was used. */
  function selectKey(e) {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === 'Escape') {
      if (app.tableDrag || app.selBox) { app.tableDrag = null; app.selBox = null; map.redraw(); }
      else if (app.cmd) endCmd();
      else if (app.selection.size) setSelection([]);
      else return false;                       // nothing to clear: Esc goes back to Pan
      return true;
    }
    if (k === 'Enter' && app.cmd) { endCmd(); return true; }
    if (ctrl && (k === 'c' || k === 'C')) { copyToClipboard(); return true; }
    if (ctrl && (k === 'v' || k === 'V')) { startCmd('paste'); return true; }
    if (ctrl || e.altKey) return false;
    if (k === 'm' || k === 'M') { startCmd('move'); return true; }
    if (k === 'c' || k === 'C') { startCmd('copy'); return true; }
    if ((k === 'Delete' || k === 'Backspace') && app.selection.size && !app.cmd) { deleteSelection(); return true; }
    if (k.startsWith('Arrow') && app.selection.size && !app.cmd && !app.tableDrag) { nudge(k, e.shiftKey); return true; }
    return false;
  }
  for (const [id, fn] of [['#ly-sel-move', () => (app.cmd?.kind === 'move' ? endCmd() : startCmd('move'))],
    ['#ly-sel-copy', () => (app.cmd?.kind === 'copy' ? endCmd() : startCmd('copy'))], ['#ly-sel-del', deleteSelection]]) {
    $(id).addEventListener('click', () => { fn(); mapEl.focus(); });
  }
  $('#ly-sel-string').addEventListener('click', () => {
    app.electricalControls.createTableString(selectedTables());
    mapEl.focus();
  });

  /* ── map events: a box selects, a table is dragged; during Move / Copy a click picks a point ── */
  app.modes.select = {
    down(pt) {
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
    },
    drag(pt) {
      if (app.selBox) { app.selBox.x1 = pt.sx; app.selBox.y1 = pt.sy; map.redraw(); return; }
      if (app.tableDrag) {
        if (!app.tableDrag.targets) {
          // the grabbed table joins the selection; the whole selection moves
          if (!app.selection.has(app.tableDrag.id)) setSelection(app.tableDrag.shift ? [...app.selection, app.tableDrag.id] : [app.tableDrag.id]);
          app.tableDrag.targets = dragTargets();
        }
        const s = snapDrag(pt.sx - app.tableDrag.sx, pt.sy - app.tableDrag.sy);
        app.tableDrag.sd = s.d;
        app.tableDrag.snapped = s.snapped;
        map.redraw();
      }
    },
    up(pt, moved) {
      if (app.selBox) {
        const b = app.selBox;
        app.selBox = null;
        if (moved && app.layout) {
          const ids = tablesInBox(b);
          setSelection(b.add ? [...app.selection, ...ids] : ids);
        } else if (!b.add) setSelection([]);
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
            setSelection(s);
          } else setSelection([td.id]);
          return;
        }
        const to = dragEnd();
        app.tableDrag = null;
        moveSelection(localDelta(td.start, to));
        map.redraw();
      }
    },
    cancel() { app.selBox = null; app.tableDrag = null; },
    click(pt) { if (app.cmd) cmdPoint(pt); },
    dblclick(pt) {
      if (app.cmd) { cmdPoint(pt); return true; }      // quick clicks of Copy are points, not a zoom
      return !!tableAt(pt);
    },
    context() { if (app.cmd) endCmd(); },              // right click ends Move / Copy, as Enter
    cursor(pt) {
      const id = app.cmd ? null : tableAt(pt);
      return app.cmd ? 'crosshair' : id ? (app.selection.has(id) ? 'move' : 'pointer') : 'default';
    },
    live: () => !!app.cmd,
    key: selectKey,
  };

  return { setSelection, dragEnd, syncEditUi };
}
