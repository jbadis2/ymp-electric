import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStringPattern, autoHomeRuns, stringFromTerminals } from '../assets/js/tools/layout/manual-stringing.js';

// A 2P table: 2 module lines × `cols` modules, 1.1 m wide, 2.3 m tall, rows along x.
function table(id, x0, y0, cols) {
  const modules = [];
  for (let line = 0; line < 2; line++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * 1.12, y = y0 + line * 2.32;
      modules.push({ corners: [[x, y], [x + 1.1, y], [x + 1.1, y + 2.3], [x, y + 2.3]] });
    }
  }
  const w = cols * 1.12, h = 4.62;
  return { id, corners: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]], modules };
}
const slots = (r) => r.modules.map(({ slot }) => slot);

const at = (tableId, slot) => ({ tableId, slot });
const make = (tables, plus, minus, size, free) => stringFromTerminals({ tables, plus, minus, size, free });

test('− beside +: leapfrog of the set size, away from + toward −', () => {
  const tables = [table('A', 0, 0, 14)];              // line 0: slots 0–13, line 1: 14–27
  const r = make(tables, at('A', 0), at('A', 1), 6);
  assert.equal(r.wiring, 'leapfrog');
  assert.deepEqual(slots(r), [0, 2, 4, 5, 3, 1]);
  const back = make(tables, at('A', 13), at('A', 12), 6);
  assert.deepEqual(slots(back), [13, 11, 9, 8, 10, 12]);
  // no room toward −: the string goes the other way, + and − still at its end
  const end = make(tables, at('A', 12), at('A', 13), 6);
  assert.equal(slots(end)[0], 12); assert.equal(slots(end).at(-1), 13); assert.equal(end.modules.length, 6);
});

test('− further along the line: daisy chain; longer than the string is refused', () => {
  const tables = [table('A', 0, 0, 14)];
  const r = make(tables, at('A', 2), at('A', 7), 6);
  assert.equal(r.wiring, 'daisy');
  assert.deepEqual(slots(r), [2, 3, 4, 5, 6, 7]);
  assert.equal(r.short, false);
  assert.equal(make(tables, at('A', 0), at('A', 9), 6).error, 'long');
  assert.equal(make(tables, at('A', 0), at('A', 3), 6).short, true, 'leftovers make a shorter string');
});

test('+ and − one above the other: a U, away from what is beside them', () => {
  const tables = [table('A', 0, 0, 14)];
  const r = make(tables, at('A', 0), at('A', 14), 8);
  assert.equal(r.wiring, 'u');
  assert.deepEqual(slots(r), [0, 1, 2, 3, 17, 16, 15, 14]);
  const right = make(tables, at('A', 13), at('A', 27), 8);
  assert.deepEqual(slots(right), [13, 12, 11, 10, 24, 25, 26, 27]);
  assert.equal(make(tables, at('A', 0), at('A', 15), 8).error, 'shape');
  assert.equal(make(tables, at('A', 0), at('A', 14), 7).error, 'odd');
});

test('lines run on into the next table of the row; wired and erased modules are not used', () => {
  const tables = [table('A', 0, 0, 4), table('B', 4.6, 0, 4), table('Far', 30, 0, 4)];
  const r = make(tables, at('A', 2), at('A', 3), 6);
  assert.deepEqual(r.modules.map(({ tableId, slot }) => `${tableId}${slot}`), ['A2', 'B0', 'B2', 'B3', 'B1', 'A3']);
  const daisy = make(tables, at('A', 1), at('B', 2), 8);
  assert.equal(daisy.modules.length, 6);
  const u = make(tables, at('A', 3), at('A', 7), 8);
  assert.ok(u.modules.every(({ tableId }) => tableId === 'A'), 'a U from the end of a table stays on it');
  assert.equal(make(tables, at('B', 3), at('Far', 0), 8).error, 'row', 'a road gap ends the row');
  const busy = make(tables, at('A', 0), at('A', 1), 6, (id, slot) => !(id === 'B' && slot === 1));
  assert.ok(busy.modules.every(({ tableId, slot }) => !(tableId === 'B' && slot === 1)));
  assert.equal(make(tables, at('A', 0), at('A', 1), 6, (id, slot) => slot !== 0).error, 'taken');
});

test('pattern: the strings of one table copied onto every table of the same size', () => {
  const tables = [table('A', 0, 0, 4), table('B', 6, 0, 4), table('C', 0, 8, 4), table('D', 12, 0, 3)];
  const strings = [[0, 1, 2, 3].map((slot) => ({ tableId: 'A', slot })), [4, 5, 6, 7].map((slot) => ({ tableId: 'A', slot }))];
  const copies = applyStringPattern({ tables, source: 'A', strings });
  assert.equal(copies.length, 4, 'B and C, two strings each; D has another size');
  assert.deepEqual(copies[0], [0, 1, 2, 3].map((slot) => ({ tableId: 'B', slot })));
  const mirrored = applyStringPattern({ tables, source: 'A', strings, mirror: true });
  assert.deepEqual(mirrored[0].map(({ slot }) => slot), [3, 2, 1, 0]);
  const taken = applyStringPattern({ tables, source: 'A', strings, taken: (id, slot) => id === 'B' && slot === 5 });
  assert.equal(taken.length, 3, 'a copy over a wired module is left out');
});

test('home runs: out to the aisle, along it, into the inverter; lanes side by side', () => {
  // two table rows, aisle between y = 4.62 and 8; inverter east of the rows, in that aisle
  const tables = [table('A', 0, 0, 6), table('C', 0, 8, 6)];
  const ends = [
    { key: 'p', tableId: 'A', point: [0.55, 3.47] },
    { key: 'n', tableId: 'A', point: [1.67, 3.47] },
    { key: 'q', tableId: 'C', point: [0.55, 9.15] },
  ];
  const runs = autoHomeRuns({ tables, ends, inverter: [9, 6.3] });
  for (const [key, pts] of runs) {
    assert.ok(pts.length >= 1, key);
    // every leg is axis-parallel
    const all = [ends.find((e) => e.key === key).point, ...pts, [9, 6.3]];
    for (let i = 1; i < all.length - 1; i++) {
      const [a, b] = [all[i - 1], all[i]];
      assert.ok(Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6, `${key} leg ${i}`);
    }
    // the aisle leg lies between the rows
    assert.ok(pts[0][1] > 4.62 && pts[0][1] < 8, `${key} in the aisle`);
  }
  const lanes = new Set([...runs.values()].map((pts) => pts[0][1].toFixed(3)));
  assert.equal(lanes.size, 3, 'each conductor on its own lane');
});
