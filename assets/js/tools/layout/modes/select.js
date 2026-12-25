/**
 * PV Layout — the Tables tool (AutoCAD-like): selection by click or box, also of tables with strings,
 * drag with snap and guides, Move / Copy / Paste commands with a base point, nudge with the arrows, delete, and
 * the status line. The default tool uses the same commands on the tables it selects.
 */
import { isAdd } from '../selection-rules.js?v=__BUILD__';
import { moveTables, followRemoved, copyTables, deleteTables } from '../edit.js?v=__BUILD__';
import { boxOf, boxesOf, layoutAxes, toRows, trackTable } from '../guides.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';
import { letterOf } from '../../../keys.js?v=__BUILD__';

export function createSelectMode(app) {
  const { $, F, state, mapEl, statusMsg, map, pushHistory, scr, liveTable, tableAt, tablesInBox, localDelta, snapPt } = app;

  const setSelection = (ids) => app.select(ids.length || ids.size ? { kind: 'tables', ids: new Set(ids) } : null);

  /** One edit command: an undo step, the new edits, the removed modules following the tables. */
  function commitEdit(next, { sources, after } = {}) {
    pushHistory();
    const tables = app.layout.placed, out = new Set(app.layout.blocked);
    state.edits = next;
    app.rebuildLayout();
    state.removed = followRemoved(state.removed, tables, app.layout.placed, sources);
    after?.();                       // the strings and cables of these tables, in the same undo step
    app.afterEdit();
    const gone = [...(app.layout.blocked || [])].filter((id) => !out.has(id)).length;
    if (gone) app.toast(t('ly.sel.blocked', { tables: app.countOf('table', gone) }));
  }
  const selectedTables = () => (app.layout ? app.layout.result.tables.filter((tb) => app.selection.has(tb.id)) : []);
  function moveSelection(d) {
    if (!app.selection.size || Math.hypot(d[0], d[1]) < 1e-6) return;
    commitEdit(moveTables(state.edits, [...app.selection], d),
      { after: () => app.electricalControls.followTables([...app.selection]) });
  }
  function copySelection(d, ids = [...app.selection]) {
    if (!ids.length) return [];
    const there = new Set(app.layout.placed.map(({ id }) => id)), from = ids.filter((id) => there.has(id));
    const r = copyTables(state.edits, from, d);
    commitEdit(r.edits, { sources: new Map(r.ids.map((id, i) => [id, from[i]])), after: () => app.electricalControls.followTables(r.ids) });
    return r.ids;
  }
  function deleteSelection() {
    if (!app.selection.size) return;
    const ids = [...app.selection];
    app.select(null);
    let strings = 0;
    commitEdit(deleteTables(state.edits, ids), { after: () => { strings = app.electricalControls.dropStringsOn(ids); } });
    app.toastDeleted({ tables: ids.length, strings });
  }
  /** Arrow keys: 0.1 m (Shift 1 m) along the rows (←/→) or across them (↑/↓ towards the back). */
  function nudge(key, big) {
    const s = big ? 1 : 0.1, A = ((app.layout?.params.azimuth || 0) * Math.PI) / 180;
    const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    moveSelection([u * r[0] + v * b[0], u * r[1] + v * b[1]]);
  }
  /** A command runs in this mode; the tool it was called from comes back when it ends. */
  let before = null;
  function toTables() {
    if (app.mode === 'select') return;
    before = app.mode;
    app.setMode('select');
  }
  function startCmd(kind) {
    if (!app.layout) return;
    if (kind === 'paste') {
      if (!app.clipboard) return;
      toTables();
      app.cmd = { kind, ids: app.clipboard.ids, base: app.clipboard.base };
    } else {
      if (!app.selection.size) return;
      toTables();
      app.cmd = { kind, ids: [...app.selection], base: null };
    }
    app.tableDrag = null; app.selBox = null;
    syncEditUi();
    map.redraw();
  }
  function endCmd() {
    app.cmd = null;
    const tool = before;
    before = null;
    if (tool) app.setMode(tool); else syncEditUi();
    map.redraw();
  }
  /** A point of a move / copy command picked on the map (snapped as the ruler, then held by the guides). */
  function cmdPoint(pt) {
    const { at, d } = aimCmd(pt);
    if (!app.cmd.base) { app.cmd.base = at; syncEditUi(); map.redraw(); return; }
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
  /** What a moved table can hold to: itself where it stands, the tables that stay, the corners of plots and zones. */
  function trackOf(table, moving) {
    const { layout } = app, axes = layoutAxes(layout.params.azimuth);
    return {
      axes, own: boxOf(table.corners, axes),
      others: boxesOf(layout.result.tables.filter(({ id }, i) => !moving.has(id) && liveTable(i)), axes),
      points: [...state.sites, ...state.zones].flat().map((p) => toRows(axes, layout.frame.toLocal(...p))),
    };
  }
  /** The table of a command nearest to its base point: the guides follow that one. */
  function tableAtBase({ ids, base }) {
    const { layout } = app, axes = layoutAxes(layout.params.azimuth), at = toRows(axes, layout.frame.toLocal(...base)), moving = new Set(ids);
    let best = null, near = Infinity;
    for (const table of layout.result.tables) {
      if (!moving.has(table.id)) continue;
      const { c, h } = boxOf(table.corners, axes), out = [0, 1].map((k) => Math.max(0, Math.abs(at[k] - c[k]) - h[k]));
      const d = Math.hypot(...out) + 1e-3 * Math.hypot(at[0] - c[0], at[1] - c[1]);
      if (d < near) { near = d; best = table; }
    }
    return best;
  }
  /** Where the next point of a command goes: { at, d, snapped, lines }. */
  function aimCmd(pt) {
    const { cmd, layout } = app, { lon, lat, snapped } = snapPt(pt), at = [lon, lat];
    if (!cmd.base) return { at, d: null, snapped, lines: [] };
    if (cmd.layout !== layout) {
      const table = tableAtBase(cmd);
      Object.assign(cmd, { layout, track: table && trackOf(table, new Set(cmd.kind === 'move' ? cmd.ids : [])) });
    }
    const raw = localDelta(cmd.base, at);
    if (!cmd.track) return { at, d: raw, snapped, lines: [] };
    const { d, lines } = trackTable(cmd.track, toRows(cmd.track.axes, raw), map.metresPerPixel(), { strict: pt.e?.shiftKey, exact: snapped, corners: false });
    return { at, d, snapped: snapped && Math.hypot(d[0] - raw[0], d[1] - raw[1]) < 1e-3, lines };
  }
  /** Where a table drag goes for this pointer position. Shift held since the press only added to the selection. */
  function aimDrag(pt) {
    const drag = app.tableDrag;
    if (!pt.e.shiftKey) drag.ortho = true;
    const raw = toRows(drag.track.axes, localDelta(drag.start, [pt.lon, pt.lat]));
    return trackTable(drag.track, raw, map.metresPerPixel(), { strict: drag.ortho && pt.e.shiftKey });
  }
  /**
   * What the map shows of a drag or a command on its way, in lon / lat: the tables `ids` from → to, the
   * snapped point, the guides and the table held by the pointer; before the base point of a command only the snapped point.
   */
  function editPreview() {
    const { frame } = app.layout || {}, { cmd, tableDrag: drag } = app, geo = (p) => frame.toLonLat(...p);
    const moved = (ids, base, { d, lines }, snap) => ({
      ids, from: geo(base), to: geo([base[0] + d[0], base[1] + d[1]]), length: Math.hypot(...d), snap,
      lines: lines.map(({ a, b, marks }) => ({ a: geo(a), b: geo(b), marks: marks.map(geo) })),
    });
    if (drag?.aim) return { ...moved(app.selection, drag.middle, drag.aim, drag.aim.snap && geo(drag.aim.snap)), grabbed: drag.id };
    if (!cmd || !app.hoverPt || !frame) return null;
    const aim = aimCmd(app.hoverPt), snap = aim.snapped ? aim.at : null;
    return cmd.base ? moved(new Set(cmd.ids), frame.toLocal(...cmd.base), aim, snap) : { snap };
  }

  /** The prompt of the command on its way. */
  const cmdPrompt = () => app.cmd && t(!app.cmd.base ? 'ly.cmd.base' : app.cmd.kind === 'copy' ? 'ly.cmd.copyTo' : app.cmd.kind === 'paste' ? 'ly.cmd.paste' : 'ly.cmd.dest');

  /** The selection bar, and the status line of the tools that select. */
  function syncEditUi() {
    app.syncBar?.();
    if (!['pan', 'hand', 'select'].includes(app.mode) || app.underlay.picking) return;
    const parts = [];
    if (app.cmd) parts.push(cmdPrompt());
    else if (app.mode === 'select') parts.push(t('ly.st.select'));
    else if (app.layout) parts.push(t(app.mode === 'hand' ? 'ly.st.hand' : matchMedia('(pointer: coarse)').matches ? 'ly.st.touch' : 'ly.st.pan'));
    if (state.aoi && !app.cmd) parts.push(t('ly.aoi.locked'));
    if (app.layout?.conflicts.size) parts.push(t('ly.sel.conflicts', { n: F.int.format(app.layout.conflicts.size) }));
    statusMsg.textContent = parts.join(' · ');
  }

  /** Keys of the select mode (AutoCAD-like); true when the key was used. */
  function selectKey(e) {
    const k = e.key, letter = letterOf(e), ctrl = e.ctrlKey || e.metaKey;
    if (k === 'Escape') {
      if (app.tableDrag || app.selBox) { app.tableDrag = null; app.selBox = null; map.redraw(); }
      else if (app.cmd) endCmd();
      else if (app.selection.size) setSelection([]);
      else return false;                       // nothing to clear: Esc goes back to the default tool
      return true;
    }
    if (k === 'Enter' && app.cmd) { endCmd(); return true; }
    if (ctrl && letter === 'c') { copyToClipboard(); return true; }
    if (ctrl && letter === 'v') { startCmd('paste'); return true; }
    if (ctrl || e.altKey) return false;
    if (letter === 'm') { startCmd('move'); return true; }
    if (letter === 'c') { startCmd('copy'); return true; }
    if (k.startsWith('Arrow') && app.selection.size && !app.cmd && !app.tableDrag) { nudge(k, e.shiftKey); return true; }
    return false;
  }
  /** The table keys while the default tool or the hand has tables selected (or copied ones to paste). */
  function selectionKey(e) {
    const paste = (e.ctrlKey || e.metaKey) && letterOf(e) === 'v';
    return (app.selection.size > 0 || (paste && Boolean(app.clipboard))) && selectKey(e);
  }
  for (const [id, fn] of [['#ly-sel-move', () => startCmd('move')], ['#ly-sel-copy', () => startCmd('copy')], ['#ly-cmd-end', endCmd]]) {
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
        app.selBox = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, add: isAdd(pt.e) };
        return true;
      }
      app.tableDrag = { id, start: [pt.lon, pt.lat], track: null, aim: null, shift: isAdd(pt.e), ortho: !pt.e.shiftKey };
      return true;
    },
    drag(pt) {
      if (app.selBox) { app.selBox.x1 = pt.sx; app.selBox.y1 = pt.sy; map.redraw(); return; }
      if (app.tableDrag) {
        if (!app.tableDrag.track) {
          // the grabbed table joins the selection; the whole selection moves
          if (!app.selection.has(app.tableDrag.id)) setSelection(app.tableDrag.shift ? [...app.selection, app.tableDrag.id] : [app.tableDrag.id]);
          const { corners } = app.layout.result.tables.find(({ id }) => id === app.tableDrag.id);
          app.tableDrag.track = trackOf({ corners }, app.selection);
          app.tableDrag.middle = [0, 1].map((k) => (corners[0][k] + corners[2][k]) / 2);
        }
        app.tableDrag.aim = aimDrag(pt);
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
        if (!moved || !td.aim) {
          app.tableDrag = null;
          if (td.shift) {
            const s = new Set(app.selection);
            if (s.has(td.id)) s.delete(td.id); else s.add(td.id);
            setSelection(s);
          } else setSelection([td.id]);
          return;
        }
        app.tableDrag = null;
        moveSelection(td.aim.d);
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

  return { deleteTables: deleteSelection, selectedTables, selectionKey, cmdPrompt, editPreview, syncEditUi };
}
