// Run with:  node --test tests/
// Expected values are the cached results stored in the original Excel workbook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, validate, DEFAULTS } from '../assets/js/tools/pitch/calc.js';

const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} ≠ ${expected}`);

test('flat roof matches the "Ebene Dächer" sheet', () => {
  const r = calculate('flat', DEFAULTS.flat);
  close(r.alpha, 28.5, 'alpha');
  close(r.base, 2.2335439838316877, 'a');
  close(r.height, 0.39383406694859796, 'h');
  close(r.gap, 0.7253521184340795, 'c');
  close(r.pitch, 2.958896102265767, 'd');
  close(r.gcr, 2.268 / 2.958896102265767, 'gcr');
});

test('pitched roof matches the "Geneigte Dächer" sheet', () => {
  const r = calculate('pitched', DEFAULTS.pitched);
  close(r.alpha, 18.5, 'alpha');
  close(r.base, 1.0507898724640259, 'a');
  close(r.height, 0.18528260557061466, 'h');
  close(r.gap, 0.19524712731058544, 'c');
  close(r.pitch, 1.2460369997746112, 'd');
});

test('facade matches the "Senkrechte Fassaden" sheet', () => {
  const r = calculate('facade', DEFAULTS.facade);
  close(r.alpha, 65.5, 'alpha');
  close(r.base, 0.8660254037844387, 'a');
  close(r.height, 0.49999999999999994, 'b');
  close(r.gap, 1.9003193107062875, 'c');
  close(r.pitch, 2.4003193107062875, 'd');
  assert.equal(r.gcr, null);
});

test('pitched roof: sun ray steeper than the roof normal gives no shadow', () => {
  const r = calculate('pitched', { ...DEFAULTS.pitched, latitude: 20, gamma: 70 });
  assert.equal(r.gap, 0);
  assert.equal(r.noShade, true);
});

test('validation rejects bad inputs', () => {
  assert.equal(validate('flat', DEFAULTS.flat).length, 0);
  assert.equal(validate('pitched', DEFAULTS.pitched).length, 0);
  assert.equal(validate('facade', DEFAULTS.facade).length, 0);
  assert.ok(validate('flat', { ...DEFAULTS.flat, stack: 2.5 }).some((e) => e.field === 'stack'));
  assert.ok(validate('flat', { ...DEFAULTS.flat, latitude: NaN }).some((e) => e.field === 'latitude'));
  assert.ok(validate('facade', { ...DEFAULTS.facade, latitude: 20 }).some((e) => e.field === 'latitude'));
  assert.ok(validate('pitched', { ...DEFAULTS.pitched, gamma: 80 }).some((e) => e.field === 'gamma'));
  const [range] = validate('flat', { ...DEFAULTS.flat, beta: 120 });
  assert.deepEqual(range, { field: 'beta', code: 'range', params: { min: 0, max: 90 } });
  assert.equal(validate('facade', { ...DEFAULTS.facade, latitude: 20 })[0].code, 'facadeLatitude');
});
