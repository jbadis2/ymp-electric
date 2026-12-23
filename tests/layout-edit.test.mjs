// PV Layout: manual table edits (select / move / copy / delete) on top of a fill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill, summary, DEFAULTS } from '../assets/js/tools/layout/fill.js';
import {
  emptyEdits, hasEdits, parseEdits, assignIds, applyEdits, moveTables, copyTables, deleteTables,
  followRemoved, findConflicts, fitChecker, quadsOverlap, quadInBox, quadHitsBox, modKey,
} from '../assets/js/tools/layout/edit.js';

const SITE = [[0, 0], [120, 0], [120, 80], [0, 80]];
const P = { ...DEFAULTS, pitch: 8, autoPitch: false };
const GEOM = fill(SITE, [], P).geom;
const base = () => assignIds(fill(SITE, [], P).tables.map((tb) => ({ ...tb, row: `0:${tb.row}` })));
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const modulesOf = (tables) => tables.reduce((n, tb) => n + tb.modules.length, 0);

test('table ids are unique and stable across fills', () => {
  const a = base(), b = base();
  assert.ok(a.length > 10);
  assert.equal(new Set(a.map((tb) => tb.id)).size, a.length);
  assert.deepEqual(a.map((tb) => tb.id), b.map((tb) => tb.id));
});

test('no edits: the same tables, the same objects', () => {
  const tables = base();
  const r = applyEdits(tables, emptyEdits());
  assert.equal(r.tables.length, tables.length);
  r.tables.forEach((tb, i) => assert.equal(tb, tables[i]));
  assert.equal(r.edited.size, 0);
  assert.equal(hasEdits(emptyEdits()), false);
});

test('delete: the table and all its modules are gone', () => {
  const tables = base();
  const victim = tables[3];
  const e = deleteTables(emptyEdits(), [victim.id]);
  assert.ok(hasEdits(e));
  const r = applyEdits(tables, e);
  assert.equal(r.tables.length, tables.length - 1);
  assert.ok(!r.tables.some((tb) => tb.id === victim.id));
  const keys = new Set(r.tables.flatMap((tb) => tb.modules.map((md) => md.key)));
  for (const md of victim.modules) assert.ok(!keys.has(md.key));
  const s = summary({ tables: r.tables, geom: GEOM }, P);
  assert.equal(s.modules, modulesOf(tables) - victim.modules.length);
  assert.equal(s.tables, tables.length - 1);
});

test('copy adds the same number of modules, shifted, with unique keys', () => {
  const tables = base();
  const src = tables[0];
  const d = [0, -30];          // into the empty strip? (only geometry is checked here)
  const { edits, ids } = copyTables(emptyEdits(), [src.id], d);
  assert.equal(ids.length, 1);
  const r = applyEdits(tables, edits);
  assert.equal(r.tables.length, tables.length + 1);
  assert.equal(modulesOf(r.tables), modulesOf(tables) + src.modules.length);
  const copy = r.tables.find((tb) => tb.id === ids[0]);
  assert.equal(copy.modules.length, src.modules.length);
  assert.equal(copy.row, src.row);
  copy.corners.forEach(([x, y], i) => { assert.ok(near(x, src.corners[i][0] + d[0])); assert.ok(near(y, src.corners[i][1] + d[1])); });
  const keys = r.tables.flatMap((tb) => tb.modules.map((md) => md.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(r.edited.has(ids[0]));
});

test('copy dropped on top of another table keeps keys unique', () => {
  const tables = base();
  const { edits } = copyTables(emptyEdits(), [tables[1].id], [0, 0]);
  const r = applyEdits(tables, edits);
  const keys = r.tables.flatMap((tb) => tb.modules.map((md) => md.key));
  assert.equal(new Set(keys).size, keys.length);
  // the fill table keeps its own keys
  assert.deepEqual(r.tables[1].modules.map((md) => md.key), tables[1].modules.map((md) => md.key));
});

test('move keeps the geometry exactly (size, rotation, modules)', () => {
  const p = { ...P, azimuth: 25 };
  const tables = assignIds(fill(SITE, [], p).tables);
  const tb = tables[5], d = [1.234, -0.567];
  const r = applyEdits(tables, moveTables(emptyEdits(), [tb.id], d));
  const moved = r.tables.find((x) => x.id === tb.id);
  assert.equal(r.tables.length, tables.length);
  assert.equal(moved.modules.length, tb.modules.length);
  const side = (c, i, j) => Math.hypot(c[j][0] - c[i][0], c[j][1] - c[i][1]);
  for (const [i, j] of [[0, 1], [1, 2]]) assert.ok(near(side(moved.corners, i, j), side(tb.corners, i, j), 1e-9));
  moved.modules.forEach((md, k) => md.corners.forEach(([x, y], i) => {
    assert.ok(near(x - tb.modules[k].corners[i][0], d[0], 1e-9));
    assert.ok(near(y - tb.modules[k].corners[i][1], d[1], 1e-9));
  }));
  assert.equal(moved.modules[0].key, modKey(moved.modules[0].corners));
  // moving back cancels the edit
  const back = moveTables(moveTables(emptyEdits(), [tb.id], d), [tb.id], [-d[0], -d[1]]);
  assert.equal(hasEdits(back), false);
});

test('move and copy compose: copy of a moved table, move of a copy, delete of a copy', () => {
  const tables = base();
  const id = tables[2].id;
  let e = moveTables(emptyEdits(), [id], [1, 0]);
  const c = copyTables(e, [id], [0, 2]);
  e = c.edits;
  assert.deepEqual(e.add[0].d, [1, 2]);
  e = moveTables(e, c.ids, [3, 0]);
  assert.deepEqual(e.add[0].d, [4, 2]);
  const cc = copyTables(e, c.ids, [0, 1]);
  assert.equal(cc.edits.add[1].src, id);
  assert.deepEqual(cc.edits.add[1].d, [4, 3]);
  e = deleteTables(cc.edits, c.ids);
  assert.equal(e.add.length, 1);
  assert.equal(e.del.length, 0);
  const r = applyEdits(tables, e);
  assert.equal(r.tables.length, tables.length + 1);
});

test('edits survive JSON (project file, storage) and bad input is dropped', () => {
  const tables = base();
  let e = deleteTables(emptyEdits(), [tables[0].id]);
  e = moveTables(e, [tables[1].id], [0.1, 0.2]);
  e = copyTables(e, [tables[2].id], [5, 5]).edits;
  const back = parseEdits(JSON.parse(JSON.stringify(e)));
  assert.deepEqual(back, e);
  assert.deepEqual(parseEdits(null), emptyEdits());
  const bad = parseEdits({ del: [1, 'a'], move: { x: [1], y: [1, 2] }, add: [{ id: 'c9', src: 's', d: [0, 0] }, { id: 'c9', src: 's', d: [0, 0] }, {}] });
  assert.deepEqual(bad.del, ['a']);
  assert.deepEqual(bad.move, { y: [1, 2] });
  assert.equal(bad.add.length, 1);
  assert.equal(bad.n, 10);
  // edits of tables that no longer exist are skipped
  const r = applyEdits(tables, { del: ['nope'], move: { nope: [1, 1] }, add: [{ id: 'c1', src: 'nope', d: [0, 0] }], n: 2 });
  assert.equal(r.tables.length, tables.length);
});

test('undo / redo of edits as JSON snapshots (one step per command)', () => {
  const tables = base();
  const undo = [], redo = [];
  let e = emptyEdits();
  const run = (next) => { undo.push(JSON.stringify(e)); redo.length = 0; e = next; };
  run(moveTables(e, [tables[0].id], [0.1, 0]));
  run(copyTables(e, [tables[1].id], [0, 3]).edits);
  run(deleteTables(e, [tables[2].id]));
  const count = () => applyEdits(tables, e).tables.length;
  assert.equal(count(), tables.length);          // +1 copy −1 delete
  redo.push(JSON.stringify(e)); e = JSON.parse(undo.pop());
  assert.equal(count(), tables.length + 1);
  redo.push(JSON.stringify(e)); e = JSON.parse(undo.pop());
  assert.equal(count(), tables.length);
  undo.push(JSON.stringify(e)); e = JSON.parse(redo.pop());
  assert.equal(count(), tables.length + 1);
});

test('removed modules follow a moved or copied table', () => {
  const tables = base();
  const tb = tables[0];
  const removed = new Set([tb.modules[0].key]);
  const r = applyEdits(tables, moveTables(emptyEdits(), [tb.id], [0.5, 0]));
  const moved = followRemoved(removed, tables, r.tables);
  const now = r.tables.find((x) => x.id === tb.id);
  assert.deepEqual([...moved], [now.modules[0].key]);
  assert.equal(summary({ tables: r.tables, geom: GEOM }, P, moved).modules, modulesOf(tables) - 1);
  const copy = copyTables(emptyEdits(), [tb.id], [0.5, 0]), c = applyEdits(tables, copy.edits);
  assert.equal(followRemoved(removed, tables, c.tables, new Map([[copy.ids[0], tb.id]])).size, 2);
});

test('a removed module stays with its own table when that table crosses another one', () => {
  const tables = base(), [tb, other] = tables;
  const step = [other.corners[0][0] - tb.corners[0][0], other.corners[0][1] - tb.corners[0][1]];
  let removed = new Set([tb.modules[0].key]), edits = emptyEdits(), now = tables;
  const holes = () => now.flatMap((x) => x.modules.flatMap(({ key }, slot) => (removed.has(key) ? [[x.id, slot]] : [])));
  for (const d of [step, [0, -200], [-step[0], 200 - step[1]]]) {
    edits = moveTables(edits, [tb.id], d);
    const next = applyEdits(tables, edits).tables;
    removed = followRemoved(removed, now, next);
    now = next;
    assert.deepEqual(holes(), [[tb.id, 0]]);
  }
});

test('conflicts: overlap, outside the setback, in a zone; a free spot is fine', () => {
  const zone = [[50, 30], [70, 30], [70, 50], [50, 50]];
  const tables = assignIds(fill(SITE, [zone], P).tables);
  const fits = fitChecker([SITE], [zone], P);
  for (const tb of tables) assert.ok(fits(tb.corners), 'every fill table fits');
  const [a, b] = tables;
  const check = (e) => { const r = applyEdits(tables, e); return findConflicts(r.tables, r.edited, fits); };
  // onto the next table
  const dx = b.corners[0][0] - a.corners[0][0], dy = b.corners[0][1] - a.corners[0][1];
  assert.ok(check(moveTables(emptyEdits(), [a.id], [dx * 0.5, dy * 0.5])).has(a.id));
  // out of the site
  assert.ok(check(moveTables(emptyEdits(), [a.id], [-10, 0])).has(a.id));
  // into the zone
  const zc = copyTables(emptyEdits(), [a.id], [60 - a.corners[0][0], 40 - a.corners[0][1]]);
  assert.ok(check(zc.edits).has(zc.ids[0]));
  // removing a table and moving its neighbour into the gap is fine
  let e = deleteTables(emptyEdits(), [b.id]);
  e = moveTables(e, [a.id], [dx, dy]);
  assert.equal(check(e).size, 0);
});

test('quad helpers: overlap, window and crossing boxes', () => {
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  assert.ok(quadsOverlap(sq(0, 0, 2), sq(1, 1, 2)));
  assert.ok(!quadsOverlap(sq(0, 0, 2), sq(2, 0, 2)));    // touching
  const q = [0, 0, 2, 0, 2, 2, 0, 2];
  assert.ok(quadInBox(q, [-1, -1, 3, 3]));
  assert.ok(!quadInBox(q, [1, -1, 3, 3]));
  assert.ok(quadHitsBox(q, [1, 1, 5, 5]));
  assert.ok(!quadHitsBox(q, [3, 3, 5, 5]));
  // a diamond whose bounding box meets the box but the shape does not
  const dia = [2, 0, 4, 2, 2, 4, 0, 2];
  assert.ok(!quadHitsBox(dia, [3.2, 3.2, 5, 5]));
  assert.ok(quadHitsBox(dia, [2.5, 2.5, 5, 5]));
});
