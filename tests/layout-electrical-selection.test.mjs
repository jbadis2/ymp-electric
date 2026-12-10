import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planKeys, selectionInverters, updateSelection, selectionFocus, dcModeOf, applyDcMode, applyAcTrench,
  commonValue, stringsInBox, segmentDistance, shiftAlongAxis,
} from '../assets/js/tools/layout/electrical-selection.js';

const plan = { inverters: [{ strings: [10, 10] }, { strings: [12, 12, 12] }, { strings: [8] }] };
const round = (points) => points.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);

test('plan keys list the strings of the chosen inverters or of the whole plan', () => {
  assert.deepEqual(planKeys(plan, [1]), ['1:0', '1:1', '1:2']);
  assert.deepEqual(planKeys(plan), ['0:0', '0:1', '1:0', '1:1', '1:2', '2:0']);
  assert.deepEqual(planKeys(plan, [7]), []);
  assert.deepEqual(planKeys(null), []);
});

test('selection replaces, adds and toggles strings', () => {
  const base = new Set(['0:0', '1:2']);
  assert.deepEqual([...updateSelection(base, ['2:0'])], ['2:0']);
  assert.deepEqual([...updateSelection(base, ['0:0', '2:0'], 'add')].sort(), ['0:0', '1:2', '2:0']);
  assert.deepEqual([...updateSelection(base, ['0:0'], 'toggle')], ['1:2']);
  // a partly selected inverter is completed first, then a second toggle removes it
  const half = updateSelection(base, ['0:0', '0:1'], 'toggle');
  assert.deepEqual([...half].sort(), ['0:0', '0:1', '1:2']);
  assert.deepEqual([...updateSelection(half, ['0:0', '0:1'], 'toggle')], ['1:2']);
  assert.deepEqual(selectionInverters(new Set(['10:0', '2:1', '2:0'])), [2, 10]);
});

test('focus answers per string and per inverter and keeps the single-selection fields', () => {
  const one = selectionFocus(new Set(['1:2']));
  assert.equal(one.inverter, 1);
  assert.equal(one.string, 2);
  assert.equal(one.has(1, 2), true);
  assert.equal(one.has(1, 0), false);
  assert.equal(one.has(1), true);
  assert.equal(one.has(0, -1), false);
  const many = selectionFocus(new Set(['2:0', '0:1', '0:0']));
  assert.deepEqual(many.inverters, [0, 2]);
  assert.equal(many.inverter, 0);
  assert.equal(many.string, -1);
  assert.equal(many.size, 3);
  assert.equal(many.has(2, 0), true);
  const none = selectionFocus(new Set());
  assert.equal(none.inverter, -1);
  assert.equal(none.has(0), false);
});

test('DC method reads mixed and applies to every selected string as one change', () => {
  const dcModes = { '0:1': 'leapfrog', '9:0': 'leapfrog' };
  assert.equal(dcModeOf(dcModes, []), '');
  assert.equal(dcModeOf(dcModes, ['0:0', '1:0']), 'chain');
  assert.equal(dcModeOf(dcModes, ['0:1']), 'leapfrog');
  assert.equal(dcModeOf(dcModes, ['0:0', '0:1']), 'mixed');
  const keys = planKeys(plan);
  const leap = applyDcMode(dcModes, keys, 'leapfrog');
  assert.deepEqual(Object.keys(leap).sort(), [...keys, '9:0'].sort());
  assert.ok(Object.values(leap).every((mode) => mode === 'leapfrog'));
  assert.deepEqual(applyDcMode(leap, keys, 'chain'), { '9:0': 'leapfrog' });
  assert.deepEqual(dcModes, { '0:1': 'leapfrog', '9:0': 'leapfrog' }, 'the input is not changed');
});

test('AC entry trench applies to every selected inverter; automatic is not stored', () => {
  assert.deepEqual(applyAcTrench({ 0: 1, 3: 0 }, [0, 1], 2), { 0: 2, 1: 2, 3: 0 });
  assert.deepEqual(applyAcTrench({ 0: 1, 3: 0 }, [0, 3], -1), {});
  assert.equal(commonValue([0, 1], (i) => ({ 0: 1 })[i] ?? -1), 'mixed');
  assert.equal(commonValue([0, 1], () => 2), 2);
});

test('a box selects every string with a module it touches, skipping removed modules', () => {
  const quad = (x, y) => Float64Array.of(x, y, x + 1, y, x + 1, y + 2, x, y + 2);
  const mods = [{ key: 'a', m: quad(0, 0) }, { key: 'b', m: quad(2, 0) }, { key: 'c', m: quad(4, 0) }, { key: 'd', m: quad(6, 0) }];
  const assignments = new Map([['a', { inverter: 0, string: 0 }], ['b', { inverter: 0, string: 1 }],
    ['c', { inverter: 1, string: 0 }], ['d', { inverter: 1, string: 1 }]]);
  assert.deepEqual([...stringsInBox(mods, assignments, new Set(), [0.5, 1, 4.2, 1.5])], ['0:0', '0:1', '1:0']);
  assert.deepEqual([...stringsInBox(mods, assignments, new Set(['c']), [3.5, 1, 4.5, 1.5])], []);
  assert.deepEqual([...stringsInBox(null, assignments, null, [0, 0, 1, 1])], []);
});

test('segment distance measures to the closest point, end points included', () => {
  assert.equal(segmentDistance([5, 3], [0, 0], [10, 0]), 3);
  assert.equal(segmentDistance([-4, 3], [0, 0], [10, 0]), 5);
  assert.equal(segmentDistance([1, 1], [0, 0], [0, 0]), Math.SQRT2);
});

test('a group of inverters slides along the line, stays on it and keeps the spacing', () => {
  const axis = [[0, 0], [20, 0]];
  const points = [[4, 0], [6, 0]];
  // free move: the stations shift by the pointer's projection on the line; lateral offsets drop
  assert.deepEqual(round(shiftAlongAxis({ axis, points: [[4, 1], [6, 0]], spacing: 2, from: [5, 0], to: [8, 3] })), [[7, 0], [9, 0]]);
  // the ends of the line stop the group
  assert.deepEqual(round(shiftAlongAxis({ axis, points, spacing: 2, from: [5, 0], to: [30, 0] })), [[18, 0], [20, 0]]);
  assert.deepEqual(round(shiftAlongAxis({ axis, points, spacing: 2, from: [5, 0], to: [-9, 0] })), [[0, 0], [2, 0]]);
  // a fixed inverter at 11: the group stops 2 m before it, or jumps past it when the pointer is beyond
  const fixed = [[11, 0]];
  assert.deepEqual(round(shiftAlongAxis({ axis, points, fixed, spacing: 2, from: [5, 0], to: [9, 0] })), [[7, 0], [9, 0]]);
  assert.deepEqual(round(shiftAlongAxis({ axis, points, fixed, spacing: 2, from: [5, 0], to: [11.5, 0] })), [[13, 0], [15, 0]]);
  // a fixed inverter off the line blocks only its spacing circle
  const side = shiftAlongAxis({ axis, points: [[4, 0]], fixed: [[10, 1.6]], spacing: 2, from: [4, 0], to: [10, 0] });
  assert.deepEqual(round(side), [[8.8, 0]]);
  assert.equal(shiftAlongAxis({ axis: [[0, 0], [0, 0]], points, spacing: 2, from: [0, 0], to: [1, 0] }), null);
  assert.equal(shiftAlongAxis({ axis, points: [], spacing: 2, from: [0, 0], to: [1, 0] }), null);
});
