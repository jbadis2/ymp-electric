import { isAdd } from '../selection-rules.js?v=__BUILD__';
import { moveTables, followRemoved, copyTables, deleteTables } from '../edit.js?v=__BUILD__';
import { boxOf, boxesOf, layoutAxes, toRows, trackTable } from '../guides.js?v=__BUILD__';
import { t } from '../../../i18n.js?v=__BUILD__';
import { letterOf } from '../../../keys.js?v=__BUILD__';

export function createSelectMode(app) {
  const { $, F, state, mapEl, statusMsg, map, pushHistory, scr, liveTable, tableAt, tablesInBox, localDelta, snapPt } = app;

  const setSelection = (ids) => app.select(ids.length || ids.size ? { kind: 'tables', ids: new Set(ids) } : null);

  function commitEdit(next, { sources, after } = {}) {
    pushHistory();
    const tables = app.layout.placed, out = new Set(app.layout.blocked);
    state.edits = next;
    app.rebuildLayout();
    state.removed = followRemoved(state.removed, tables, app.layout.placed, sources);
    after?.();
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
  function nudge(key, big) {
    const s = big ? 1 : 0.1, A = ((app.layout?.params.azimuth || 0) * Math.PI) / 180;
    const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
    const [u, v] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[key];
    moveSelection([u * r[0] + v * b[0], u * r[1] + v * b[1]]);
  }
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
  function cmdPoint(pt) {
    const { at, d } = aimCmd(pt);
    if (!app.cmd.base) { app.cmd.base = at; syncEditUi(); map.redraw(); return; }
    if (app.cmd.kind === 'move') { moveSelection(d); endCmd(); }
    else if (app.cmd.kind === 'copy') copySelection(d, app.cmd.ids);
    else { const made = copySelection(d, app.cmd.ids); endCmd(); setSelection(made); }
  }
  function copyToClipboard() {
    const tbs = selectedTables();
    if (!tbs.length) return;
    let x = Infinity, y = Infinity;
    for (const tb of tbs) for (const [cx, cy] of tb.corners) { x = Math.min(x, cx); y = Math.min(y, cy); }
    app.clipboard = { ids: tbs.map((tb) => tb.id), base: app.layout.frame.toLonLat(x, y) };
  }
  function trackOf(table, moving) {
    const { layout } = app, axes = layoutAxes(layout.params.azimuth);
    return {
      axes, own: boxOf(table.corners, axes),
      others: boxesOf(layout.result.tables.filter(({ id }, i) => !moving.has(id) && liveTable(i)), axes),
      points: [...state.sites, ...state.zones].flat().map((p) => toRows(axes, layout.frame.toLocal(...p))),
    };
  }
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
  function aimDrag(pt) {
    const drag = app.tableDrag;
    if (!pt.e.shiftKey) drag.ortho = true;
    const raw = toRows(drag.track.axes, localDelta(drag.start, [pt.lon, pt.lat]));
    return trackTable(drag.track, raw, map.metresPerPixel(), { strict: drag.ortho && pt.e.shiftKey });
  }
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

  const cmdPrompt = () => app.cmd && t(!app.cmd.base ? 'ly.cmd.base' : app.cmd.kind === 'copy' ? 'ly.cmd.copyTo' : app.cmd.kind === 'paste' ? 'ly.cmd.paste' : 'ly.cmd.dest');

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

  function selectKey(e) {
    const k = e.key, letter = letterOf(e), ctrl = e.ctrlKey || e.metaKey;
    if (k === 'Escape') {
      if (app.tableDrag || app.selBox) { app.tableDrag = null; app.selBox = null; map.redraw(); }
      else if (app.cmd) endCmd();
      else if (app.selection.size) setSelection([]);
      else return false;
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

  app.modes.select = {
    down(pt) {
      if (app.cmd || !app.layout) return false;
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
      if (app.cmd) { cmdPoint(pt); return true; }
      return !!tableAt(pt);
    },
    context() { if (app.cmd) endCmd(); },
    cursor(pt) {
      const id = app.cmd ? null : tableAt(pt);
      return app.cmd ? 'crosshair' : id ? (app.selection.has(id) ? 'move' : 'pointer') : 'default';
    },
    live: () => !!app.cmd,
    key: selectKey,
  };

  return { deleteTables: deleteSelection, selectedTables, selectionKey, cmdPrompt, editPreview, syncEditUi };
}
