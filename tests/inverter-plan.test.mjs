import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAN_INVERTERS, MAX_PLAN_MODULES, assignInverterPlan, inverterColor, inverterPlanPanelCount, parseInverterPlan } from '../assets/js/tools/inverter-plan.js';

const plan = {
  ymp: 'pv-inverter-plan', v: 1, moduleWp: 580,
  inverters: [{ strings: [2, 3] }, { strings: [1] }, { strings: [1] }],
};

const table = (row, keys) => ({
  row,
  corners: [[0, 0], [3, 0], [3, 1], [0, 1]],
  modules: keys.map((key) => ({ key, corners: [[0, 0], [1, 0], [1, 1], [0, 1]] })),
});

test('inverter plan accepts only the versioned file data and makes an independent copy', () => {
  const input = {
    ...plan, ignored: true, inverters: plan.inverters.map(({ strings }) => ({ strings, ignored: true })),
  };
  const parsed = parseInverterPlan(input);
  assert.deepEqual(parsed, plan);
  assert.notStrictEqual(parsed.inverters[0].strings, input.inverters[0].strings);
  assert.equal(inverterPlanPanelCount(parsed), 7);
});

test('inverter plan rejects invalid or oversized plans and accepts supported wattage bounds', () => {
  for (const invalid of [
    null, { ...plan, ymp: 'layout' }, { ...plan, v: 2 },
    { ...plan, moduleWp: '580' }, { ...plan, moduleWp: NaN }, { ...plan, moduleWp: 9.99 }, { ...plan, moduleWp: 2000.01 },
    { ...plan, inverters: [] }, { ...plan, inverters: [{ strings: [] }] },
    { ...plan, inverters: [{ strings: ['1'] }] }, { ...plan, inverters: [{ strings: [0] }] },
    { ...plan, inverters: [{ strings: [2.5] }] }, { ...plan, inverters: [{ strings: [1, , 2] }] },
    { ...plan, inverters: [{ strings: [MAX_PLAN_MODULES, 1] }] },
    { ...plan, inverters: Array(MAX_PLAN_INVERTERS + 1).fill({ strings: [1] }) },
  ]) assert.equal(parseInverterPlan(invalid), null);
  assert.ok(parseInverterPlan({ ...plan, moduleWp: 10 }));
  assert.ok(parseInverterPlan({ ...plan, moduleWp: 2000 }));
});

test('inverter plan assigns exact string groups across tables and leaves spare slots unplaced', () => {
  const candidates = [table('0:1', ['a', 'b', 'c']), table('0:2', ['d', 'e', 'f']), table('1:1', ['g', 'h'])];
  const output = assignInverterPlan(candidates, plan);
  assert.deepEqual([output.target, output.placed], [7, 7]);
  assert.deepEqual(output.tables.map((t) => t.modules.map((m) => m.key)), [['a', 'b', 'c'], ['d', 'e', 'f'], ['g']]);
  assert.deepEqual([...output.assignments], [
    ['a', { inverter: 0, string: 0 }],
    ['b', { inverter: 0, string: 0 }],
    ['c', { inverter: 0, string: 1 }],
    ['d', { inverter: 0, string: 1 }],
    ['e', { inverter: 0, string: 1 }],
    ['f', { inverter: 1, string: 0 }],
    ['g', { inverter: 2, string: 0 }],
  ]);
  assert.equal(output.tables[2].row, '1:1');
  assert.strictEqual(output.tables[2].corners, candidates[2].corners);
  assert.strictEqual(output.tables[2].modules[0], candidates[2].modules[0]);
  assert.equal(candidates[2].modules.length, 2);
});

test('inverter plan retains partial placement and reports how many panels did not fit', () => {
  const output = assignInverterPlan([table('0:1', ['a', 'b', 'c'])], plan);
  assert.deepEqual([output.target, output.placed], [7, 3]);
  assert.deepEqual(output.assignments.get('c'), { inverter: 0, string: 1 });
  assert.equal(output.assignments.size, 3);
  assert.equal(assignInverterPlan([], plan).placed, 0);
});

test('inverter colours remain distinct and deterministic when assignments exceed the initial palette', () => {
  const colors = Array.from({ length: 20 }, (_, index) => inverterColor(index));
  assert.equal(new Set(colors).size, colors.length);
  assert.equal(inverterColor(12), colors[12]);
});
