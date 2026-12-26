import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterBox, afterClick, countDeleted, hasSmallTables, isAdd, stringsForInverter, stringsOnTables, tapAdds } from '../assets/js/tools/layout/selection-rules.js';
import { alignCablePoint, cleanCableLine, limitRunShift, sharedRun, shiftRun } from '../assets/js/tools/layout/cable-run.js';
import { designOfFill, tableSizeEntry, tableTotal } from '../assets/js/tools/layout/design-inputs.js';

const sel = (kind, ...ids) => ({ kind, ids: new Set(ids) });

test('Ctrl, Cmd and Shift add; a plain click replaces or clears', () => {
  for (const key of ['ctrlKey', 'metaKey', 'shiftKey']) assert.equal(isAdd({ [key]: true }), true);
  assert.equal(isAdd({}), false);
  assert.equal(isAdd(undefined), false);
  assert.deepEqual(afterClick(sel('strings', 1, 2), sel('strings', 3), false), sel('strings', 3));
  assert.deepEqual(afterClick(sel('strings', 1), sel('inverter', 3), false), sel('inverter', 3));
  assert.equal(afterClick(sel('site', 0), null, false), null, 'empty ground clears a plot as well');
});

test('an added click toggles objects of one kind and never mixes kinds', () => {
  assert.deepEqual(afterClick(sel('strings', 1), sel('strings', 2), true), sel('strings', 1, 2));
  assert.deepEqual(afterClick(sel('strings', 1, 2), sel('strings', 2), true), sel('strings', 1));
  assert.equal(afterClick(sel('strings', 1), sel('strings', 1), true), null);
  assert.deepEqual(afterClick(sel('strings', 1), sel('inverter', 2), true), sel('strings', 1));
  assert.deepEqual(afterClick(sel('strings', 1), null, true), sel('strings', 1), 'a missed click keeps the selection');
  assert.deepEqual(afterClick(null, sel('tables', 'a'), true), sel('tables', 'a'));
  assert.deepEqual(afterClick(sel('inverter', 1), sel('inverter', 2), true), sel('inverter', 1), 'one inverter at a time');
  assert.deepEqual(afterClick(sel('cable', 'positive:1', 'negative:1'), sel('cable', 'positive:2', 'negative:2'), true),
    sel('cable', 'positive:1', 'negative:1', 'positive:2', 'negative:2'));
});

test('a tap adds to a selection of the same kind, and starts anew otherwise', () => {
  assert.equal(tapAdds(sel('strings', 1), sel('strings', 2)), true);
  assert.equal(tapAdds(null, sel('strings', 2)), false);
  assert.equal(tapAdds(sel('strings', 1), null), false);
  assert.equal(tapAdds(sel('strings', 1), sel('inverter', 2)), false);
  assert.equal(tapAdds(sel('inverter', 1), sel('inverter', 2)), false);
});

test('a box takes strings before tables before an inverter, and adds only the same kind', () => {
  const found = { strings: [1, 2], tables: ['a', 'b'], inverters: [7] };
  assert.deepEqual(afterBox(null, found, false), sel('strings', 1, 2));
  assert.deepEqual(afterBox(sel('strings', 9), found, false), sel('strings', 1, 2));
  assert.deepEqual(afterBox(sel('strings', 9), found, true), sel('strings', 9, 1, 2));
  assert.deepEqual(afterBox(sel('tables', 'c'), found, true), sel('tables', 'c', 'a', 'b'));
  assert.deepEqual(afterBox(sel('inverter', 3), found, true), sel('inverter', 3));
  assert.deepEqual(afterBox(null, { tables: ['a'], inverters: [7] }, false), sel('tables', 'a'));
  assert.deepEqual(afterBox(null, { inverters: [7, 8] }, false), sel('inverter', 7));
  assert.deepEqual(afterBox(null, { inverters: [7], storage: [2] }, false), sel('inverter', 7));
  assert.deepEqual(afterBox(null, { storage: [2, 3] }, false), sel('storage', 2));
  assert.equal(afterBox(sel('strings', 1), {}, false), null);
});

test('a new inverter takes the free strings, and wired ones only when just those were chosen', () => {
  const strings = [{ id: 0, inverter: 4 }, { id: 1, inverter: null }, { id: 2, inverter: null }, { id: 3, inverter: 4 }];
  assert.deepEqual(stringsForInverter(strings, new Set([0, 1, 2])), { take: new Set([1, 2]), left: 1 });
  assert.deepEqual(stringsForInverter(strings, new Set([0, 3])), { take: new Set([0, 3]), left: 0 });
  assert.deepEqual(stringsForInverter(strings, new Set()), { take: new Set(), left: 0 });
});

test('joining is offered only when a table with a free panel is smaller than a string', () => {
  const table = (id, n) => ({ id, modules: Array(n).fill(0) });
  const all = { live: () => true, free: () => true };
  assert.equal(hasSmallTables([table('a', 14), table('b', 28)], 14, all), false);
  assert.equal(hasSmallTables([table('a', 14), table('b', 28)], 28, all), true);
  assert.equal(hasSmallTables([table('a', 14)], 28, { live: () => true, free: () => false }), false);
  assert.equal(hasSmallTables([table('a', 28)], 28, { live: (_, slot) => slot > 0, free: () => true }), true, 'an erased panel makes it smaller');
});

test('deleted tables take only the strings that lie wholly on them', () => {
  const on = (...ids) => ids.map((tableId) => ({ tableId, slot: 0 }));
  const strings = [{ id: 0, modules: on('a', 'a') }, { id: 1, modules: on('a', 'b') }, { id: 2, modules: on('c') }];
  assert.deepEqual(stringsOnTables(strings, ['a']), new Set([0]));
  assert.deepEqual(stringsOnTables(strings, ['a', 'b']), new Set([0, 1]));
  assert.deepEqual(countDeleted({ cables: 25, strings: 8, inverters: 1 }), [['inverter', 1], ['string', 8], ['cable', 25]]);
});

test('a run is grabbed anywhere, with every cable on it and both conductors, however many', () => {
  const lines = Array.from({ length: 12 }, (_, string) => ['positive', 'negative'].map((kind) => ({
    key: `${kind}:${string}`, string, points: [[string, 5], [string, kind === 'positive' ? 0 : 0.05], [40, kind === 'positive' ? 0 : 0.05], [40, 8]],
  }))).flat();
  const run = sharedRun(lines, lines[0], 2, [25, 0]);
  assert.equal(run.members.length, 24);
  assert.equal(new Set(run.members.map(({ string }) => string)).size, 12);
  assert.equal(sharedRun(lines, lines[0], 2, [25, 0], true).members.length, 1, 'Alt: one conductor');
  assert.deepEqual(new Set(sharedRun(lines, lines[0], 2, [2.5, 0]).members.map(({ string }) => string)), new Set([0, 1, 2]), 'only the cables that pass there');
  const other = { key: 'positive:99', string: 99, points: [[0, 3], [40, 3]] };
  assert.equal(sharedRun([...lines, other], lines[0], 2, [25, 0]).members.length, 24);
});

test('a moved run stays square and keeps its ends on the terminal and the inverter', () => {
  const normal = [0, 1];
  assert.deepEqual(shiftRun([[0, 5], [0, 0], [10, 0], [10, 8]], 2, normal, 2), [[0, 5], [0, 2], [10, 2], [10, 8]]);
  assert.deepEqual(shiftRun([[0, 0], [10, 0]], 1, normal, 2), [[0, 0], [0, 2], [10, 2], [10, 0]]);
});

test('cable drawing aligns slight slips to the rotated rows and leaves deliberate diagonals free', () => {
  const angle = Math.PI / 4;
  assert.deepEqual(alignCablePoint([0, 0], [8, 0.1], 0, 0.2), [8, 0]);
  const aligned = alignCablePoint([1, 2], [6.9, 8.05], angle, 0.2);
  assert.ok(Math.abs((aligned[0] - 1) - (aligned[1] - 2)) < 1e-10);
  assert.equal(alignCablePoint([0, 0], [8, 1], 0, 0.2), null);
});

test('dragging a cable to its next elbow leaves no zero leg or reversed approach', () => {
  const route = [[0, 0], [10, 0], [10, 5], [15, 5]], normal = [0, 1];
  const shift = limitRunShift(route, 1, normal, 12);
  assert.equal(shift, 5);
  assert.deepEqual(shiftRun(route, 1, normal, shift), [[0, 0], [0, 5], [15, 5]]);
  assert.equal(limitRunShift(route, 1, normal, -12), -12);
  assert.deepEqual(cleanCableLine([[0, 0], [0, 0], [5, 0], [9, 0], [9, 2], [11, 3]]),
    [[0, 0], [9, 0], [9, 2], [11, 3]]);
  assert.deepEqual(cleanCableLine([[0, 0], [5, 0], [4, 0]]), [[0, 0], [5, 0], [4, 0]], 'deliberate reversal remains');
});

test('one field holds one table size or several', () => {
  assert.deepEqual(tableSizeEntry('28', 2), { cols: '14' });
  assert.deepEqual(tableSizeEntry(' 28, ', 2), { cols: '14' });
  assert.deepEqual(tableSizeEntry('28, 14', 2), { tableSizes: '28, 14' });
  assert.deepEqual(tableSizeEntry('27', 2), { tableSizes: '27' });
  assert.deepEqual(tableSizeEntry('', 2), { cols: '' });
  assert.equal(tableTotal(14, 2), '28');
  assert.equal(tableTotal(NaN, 2), '');
});

test('the inputs kept for undo are those the panels on the map were made with', () => {
  const state = {
    inputs: { cols: '10', tilt: '25', tableSizes: '' }, orient: 'P', stack: 2, tableMode: 'table', align: 'grid', autoPitch: true, terrainPitch: true,
    fill: { params: { cols: 14, tilt: 20, orient: 'L', stack: 1, tableMode: 'table', align: 'custom', autoPitch: false, terrainPitch: false, tableSizes: [28, 14] } },
  };
  const design = designOfFill(state, String);
  assert.deepEqual(design, {
    inputs: { cols: '14', tilt: '20', tableSizes: '28, 14' }, orient: 'L', stack: 1, tableMode: 'table', align: 'custom', roadAlign: false, autoPitch: false, terrainPitch: false,
  });
  assert.equal(state.inputs.cols, '10');
});
