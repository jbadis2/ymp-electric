import assert from 'node:assert/strict';
import test from 'node:test';
import { balanceStrings, buildSizingInverterPlan, calculate, DEFAULTS, DIVIDE_BY_ZERO, INVALID_VALUE, inverterRows, sizingInverterGroups, validate } from '../assets/js/tools/sizing/calc.js';

// The expected sizing values were obtained from the supplied workbook in Excel.
const input = {
  C3: 8.65, C7: .45, C8: 45, C9: 38, C13: -.25, C14: -.3,
  C18: 4, C19: 2, C20: 2, C21: 180, C22: 1000, H6: 4,
};

test('matches the workbook sizing, temperature corrections and inverter rows', () => {
  const totals = calculate(input);
  const { F18, ...exact } = totals;
  assert.ok(Math.abs(F18 - 48.9375) < 1e-12);
  assert.deepEqual(exact, {
    F3: 8.55, F6: 19, F7: 2, F8: 6, F9: 21, F12: 9, F13: 4,
    F14: 18, F15: 1, F19: 33.44, F22: 1.06875,
  });
  assert.deepEqual(inverterRows(totals, input.H6, 0, 100), [
    { J: 1, K: 10, L: 2, M: 2 },
    { J: 2, K: 9, L: 2, M: 1 },
  ]);
});

test('computes inverter rows beyond the 40-row workbook layout', () => {
  const large = calculate({ ...input, C3: 404 });
  assert.equal(large.F7, 101);
  const firstBatch = inverterRows(large, 4, 0, 100);
  const secondBatch = inverterRows(large, 4, 100, 200);
  assert.equal(firstBatch.length, 100);
  assert.deepEqual(secondBatch, [{ J: 101, K: 8, L: 2, M: 0 }]);
  assert.equal([...firstBatch, ...secondBatch].reduce((sum, row) => sum + row.K, 0), large.F6);
});

test('preserves both branches of the workbook inverter calculation', () => {
  const roundedUp = calculate({ ...input, C18: 6 });
  assert.equal(roundedUp.F7, 2);
  assert.equal(roundedUp.F22, .7125);
  const zeroCandidate = calculate({ ...input, C18: 10 });
  assert.equal(zeroCandidate.F7, DIVIDE_BY_ZERO);
  assert.deepEqual(inverterRows(zeroCandidate, 4, 0, 100), []);
});

test('selects the same exact and balanced strings for display and export groups', () => {
  const project = { ...input, C3: 39, C7: 0.58, C18: 12, H6: 11 };
  const totals = calculate(project);
  const groups = sizingInverterGroups(totals, project.H6);
  assert.equal(totals.F6, 67);
  assert.deepEqual(groups.map(({ from, to, exact, selected }) => [from, to, exact, selected.plan]), [
    [1, 1, false, [{ count: 1, panels: 11 }, { count: 1, panels: 12 }]],
    [2, 3, true, [{ count: 2, panels: 11 }]],
  ]);
  assert.deepEqual(buildSizingInverterPlan(580, groups, totals.F13), {
    ymp: 'pv-inverter-plan', v: 1, moduleWp: 580, inverters: [{ strings: [11, 12] }, { strings: [11, 11] }, { strings: [11, 11] }],
  });
  assert.equal(buildSizingInverterPlan(580, groups, 1), null);
  assert.equal(buildSizingInverterPlan(2001, groups, totals.F13), null);
});

test('preserves workbook results for blank inputs', () => {
  const saved = calculate({ C3: 8.65 });
  assert.equal(saved.F3, DIVIDE_BY_ZERO);
  assert.equal(saved.F8, '');
  assert.deepEqual(inverterRows(saved, null, 0, 100), []);
  const [noString] = inverterRows(calculate(input), null, 0, 100);
  assert.deepEqual(noString, { J: 1, K: 10, L: DIVIDE_BY_ZERO, M: DIVIDE_BY_ZERO });
  const noTarget = calculate({ ...input, C3: null });
  assert.equal(noTarget.F6, '');
  assert.equal(noTarget.F22, INVALID_VALUE);
  assert.deepEqual(inverterRows(noTarget, 4, 0, 100), []);
  assert.equal(calculate({ ...input, C9: null }).F8, INVALID_VALUE);
});

test('balances each inverter independently and respects the displayed string limits', () => {
  const result = calculate({ ...input, C21: 130 });
  const rows = inverterRows(result, input.H6, 0, 100);
  assert.equal(result.F8, 4);
  assert.deepEqual(balanceStrings(rows[0], result), [{ count: 2, panels: 5 }]);
  assert.deepEqual(balanceStrings(rows[1], result), [
    { count: 1, panels: 4 }, { count: 1, panels: 5 },
  ]);
  assert.equal(rows[1].M, 1);
  assert.equal(balanceStrings(rows[1], { F8: 4, F9: 4 }), null);
  assert.equal(balanceStrings({ K: 3, L: 0 }, result), null);
});

test('validation accepts the saved defaults and identifies invalid filled fields', () => {
  assert.deepEqual(validate(DEFAULTS), []);
  assert.deepEqual(validate(input), []);
  assert.deepEqual(validate({ C7: 0, C13: .25, H6: 2.5, C22: NaN }).map(error => error.field),
    ['C7', 'C13', 'C22', 'H6']);
});

test('bestStringLayout finds a valid layout for every string count', async () => {
  const { bestStringLayout } = await import('../assets/js/tools/sizing/calc.js');
  const limits = { F8: 6, F9: 21, F13: 4 };
  // 18 modules with 21 per string: no full string in the workbook, but one string of 18 fits.
  assert.deepEqual(bestStringLayout(18, 21, limits), { strings: 1, plan: [{ count: 1, panels: 18 }], fitsInputs: true });
  assert.deepEqual(bestStringLayout(18, 9, limits).plan, [{ count: 2, panels: 9 }]);
  // 22 modules with 16 per string → 1 × 16 + 6 left; best is 2 × 11 (or 1 × 22 is above the max).
  assert.deepEqual(bestStringLayout(22, 16, { F8: 5, F9: 18, F13: 2 }).plan, [{ count: 2, panels: 11 }]);
  // sizes never differ by more than one and always stay within the limits
  for (let panels = 1; panels <= 200; panels++) {
    for (const preferred of [null, 6, 12, 21, 30]) {
      const layout = bestStringLayout(panels, preferred, limits);
      if (!layout) continue;
      const sizes = layout.plan.map(p => p.panels);
      assert.equal(layout.plan.reduce((s, p) => s + p.count * p.panels, 0), panels);
      assert.equal(layout.plan.reduce((s, p) => s + p.count, 0), layout.strings);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
      assert.ok(Math.min(...sizes) >= 6 && Math.max(...sizes) <= 21);
    }
  }
  // nothing fits: 5 modules with a 6-module minimum
  assert.equal(bestStringLayout(5, 6, limits), null);
  // prefers layouts that fit the inverter inputs
  assert.equal(bestStringLayout(84, 7, { F8: 6, F9: 21, F13: 4 }).strings, 4);
});
