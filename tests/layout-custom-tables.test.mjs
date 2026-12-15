import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill, parseTableSizes, tableGeom, validate } from '../assets/js/tools/layout/fill.js';

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const params = {
  ...DEFAULTS, align: 'custom', stack: 1, modLen: 1, modWid: 1, tilt: 0,
  gapMod: 0, gapTable: 1, setback: 0, keepout: 0, pitch: 3, autoPitch: false,
};
const sizes = (result) => result.tables.map(({ modules }) => modules.length).sort((a, b) => b - a);

test('custom size inputs store unique totals, including odd counts for 2P', () => {
  assert.deepEqual(parseTableSizes(' 10, 5; 15 10 ', 2), [15, 10, 5]);
  assert.deepEqual(parseTableSizes([1, 400, 5], 2), [400, 5, 1]);
  for (const raw of ['', '0,5', '-5', '12.5', '5, nope', [401], [null]]) {
    assert.equal(parseTableSizes(raw, 2), null);
  }
  assert.deepEqual(validate({ ...params, cols: NaN, tableSizes: [10, 5] }), []);
  assert.deepEqual(validate({ ...params, tableSizes: null }), [{ field: 'tableSizes', code: 'tableSizes' }]);
});

test('a single exact custom count never produces a smaller leftover table', () => {
  const layout = fill(box(0, 0, 27, 1.5), [], { ...params, tableSizes: [10] });
  assert.deepEqual(sizes(layout), [10, 10]);
  assert.deepEqual(sizes(fill(box(0, 0, 9.5, 1.5), [], { ...params, tableSizes: [10] })), []);
  assert.deepEqual(sizes(fill(box(0, 0, 27, 1.5), [], { ...params, tableSizes: null })), []);
});

test('combining exact sizes can fit more panels than starting with the largest table', () => {
  const result = fill(box(0, 0, 17.5, 1.5), [], { ...params, tableSizes: [11, 8, 4] });
  assert.deepEqual(sizes(result), [8, 8]);
});

test('packing uses the table gap rather than a module gap between tables', () => {
  const result = fill(box(0, 0, 11.7, 1.5), [], {
    ...params, gapTable: 0, gapMod: 0.2, tableSizes: [10, 5],
  });
  assert.deepEqual(sizes(result), [5, 5]);
});

test('odd totals in 2P reserve the rectangular footprint and use a prefix of panel slots', () => {
  const p = { ...params, stack: 2, tableSizes: [5, 15] };
  const result = fill(box(0, 0, 12.5, 2.5), [], p);
  assert.deepEqual(sizes(result), [15, 5]);
  assert.equal(tableGeom(p).W, 8);
  for (const table of result.tables) {
    const n = table.modules.length;
    assert.equal(table.cols, Math.ceil(n / 2));
    assert.equal(table.corners[1][0] - table.corners[0][0], table.cols);
    const frontY = table.modules[0].corners[0][1];
    assert.equal(table.modules.filter(({ corners }) => corners[0][1] === frontY).length, table.cols);
    assert.equal(table.modules.filter(({ corners }) => corners[0][1] !== frontY).length, table.cols - 1);
  }
});

test('custom table footprints stay outside excluded strips with their exact sizes', () => {
  const site = box(0, 0, 40, 6);
  const zone = box(12, -1, 15, 7);
  const road = { points: [[27, 0], [27, 6]], width: 4, offset: 1 };
  const result = fill(site, [zone], { ...params, stack: 2, tableSizes: [10, 5, 15] }, [road]);
  assert.ok(result.tables.length > 0);
  for (const table of result.tables) {
    assert.ok([5, 10, 15].includes(table.modules.length));
    const west = table.corners[0][0], east = table.corners[1][0];
    assert.ok(east <= 12 + 1e-8 || west >= 15 - 1e-8);
    assert.ok(east <= 24 + 1e-8 || west >= 30 - 1e-8);
  }
});
