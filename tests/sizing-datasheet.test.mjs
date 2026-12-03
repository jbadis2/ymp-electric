import assert from 'node:assert/strict';
import test from 'node:test';
import { analyseDatasheet, specifications } from '../assets/js/tools/sizing/datasheet.js';

function document(rows) {
  return [{ number: 2, items: rows.flatMap((cells, row) => cells.map(([x, str, width]) => ({
    str, width: width ?? str.length * 3, transform: [7, 0, 0, 7, x, 500 - row * 10],
  }))) }];
}

const specs = (analysis, model) => Object.fromEntries(specifications(analysis, model)
  .map(spec => [spec.field, spec]));

test('uses the selected STC module column and rejects NMOT and the Pmax temperature coefficient', () => {
  const analysis = analyseDatasheet('panel', document([
    [[36, 'Electrical data | STC']],
    [[36, 'CS6R'], [148, '445T'], [177, '450T']],
    [[36, 'Nominal Max. Power (Pmax)'], [148, '445 W'], [177, '450 W']],
    [[36, 'Opt. Operating Voltage (Vmp)'], [148, '32.6 V'], [177, '32.8 V']],
    [[36, 'Electrical data | NMOT']],
    [[36, 'Nominal Max. Power (Pmax)'], [148, '337 W'], [177, '340 W']],
    [[36, 'Temperature Coefficient (Pmax)'], [148, '-0.29 %/°C']],
    [[36, 'Temperature Coefficient (Voc)'], [148, '-0.25 %/°C']],
  ]));
  const result = specs(analysis, 'CS6R-450T');
  assert.deepEqual(result.C7.options.map(({ value, certain, page }) => ({ value, certain, page })),
    [{ value: .45, certain: true, page: 2 }]);
  assert.equal(result.C9.options[0].value, 32.8);
  assert.deepEqual(result.C14.options, []);
  assert.equal(result.C13.options[0].value, -.25);
  assert.equal(result.C13.options[0].certain, false);
});

test('reads nominal AC power and the MPPT range, withholds asymmetric strings and ignores DC limits', () => {
  const analysis = analyseDatasheet('inverter', document([
    [[40, 'Technical data'], [220, 'Sunny Boy 3.0'], [290, 'Sunny Boy 4.0']],
    [[40, 'Input (DC)']],
    [[40, 'Max. input voltage'], [220, '600 V'], [290, '600 V']],
    [[40, 'MPP voltage range'], [220, '110 V to 500 V'], [290, '140 V to 500 V']],
    [[40, 'Number of independent MPP inputs / strings per MPP'], [255, '2 / A:2; B:1']],
    [[40, 'Output (AC)']],
    [[40, 'Rated power'], [220, '3000 W'], [290, '4000 W']],
    [[40, 'Type designation'], [220, 'SB3.0-1AV-41'], [290, 'SB4.0-1AV-41']],
  ]));
  const result = specs(analysis, 'Sunny Boy 4.0');
  assert.equal(result.C17.options[0].value, 'SB4.0-1AV-41');
  assert.equal(result.C18.options[0].value, 4);
  assert.equal(result.C21.options[0].value, 140);
  assert.equal(result.C22.options[0].value, 500);
  assert.equal(result.C19.options[0].value, 2);
  assert.equal(result.C19.options[0].certain, false);
  assert.deepEqual(result.C20.options, []);
  assert.equal(result.C20.note.page, 2);
});

test('leaves conflicts to the user and withholds power with ambiguous separators', () => {
  const analysis = analyseDatasheet('inverter', document([
    [[40, 'Rated AC power'], [220, '4,000 W']],
    [[40, 'MPP voltage range'], [220, '110 V to 500 V']],
    [[40, 'MPP voltage range'], [220, '120 V to 500 V']],
    [[40, 'MPP voltage range at full load'], [220, '200 V to 450 V']],
  ]));
  const result = specs(analysis);
  assert.deepEqual(result.C18.options, []);
  assert.deepEqual(result.C21.options.map(({ value }) => value), [110, 120]);
  assert.deepEqual(result.C22.options.map(({ value }) => value), [500]);
});

test('uses rated power columns when the STC heading prints an exact model template', () => {
  const analysis = analyseDatasheet('panel', document([
    [[36, 'Electrical data (STC) TSM-XXXNEG9R.28']],
    [[36, 'Peak Power Watts-Pmax (Wp)'], [180, '445'], [220, '450']],
    [[36, 'Open Circuit Voltage (Voc) (V)'], [180, '52.6'], [220, '52.9']],
  ]));
  const result = specs(analysis, 'TSM-450NEG9R.28');
  assert.equal(result.C6.options[0].value, 'TSM-450NEG9R.28');
  assert.equal(result.C7.options[0].value, .45);
  assert.equal(result.C8.options[0].value, 52.9);
});
