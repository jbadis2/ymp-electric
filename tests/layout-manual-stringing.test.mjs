import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStringPattern, autoHomeRuns, autoStringModules, copyTerminals, orderStringFromTerminals, stringTables } from '../assets/js/tools/layout/manual-stringing.js';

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

test('daisy chain: every module between first and last on one line, in order', () => {
  const tables = [table('A', 0, 0, 10)];
  const r = autoStringModules({ tables, start: { tableId: 'A', slot: 2 }, end: { tableId: 'A', slot: 7 }, mode: 'daisy' });
  assert.deepEqual(slots(r), [2, 3, 4, 5, 6, 7]);
  const back = autoStringModules({ tables, start: { tableId: 'A', slot: 7 }, end: { tableId: 'A', slot: 2 }, mode: 'daisy' });
  assert.deepEqual(slots(back), [7, 6, 5, 4, 3, 2]);
});

test('leapfrog: out on every other module, back on the rest; + and − neighbours', () => {
  const tables = [table('A', 0, 0, 10)];
  const r = autoStringModules({ tables, start: { tableId: 'A', slot: 0 }, end: { tableId: 'A', slot: 9 }, mode: 'leapfrog' });
  assert.deepEqual(slots(r), [0, 2, 4, 6, 8, 9, 7, 5, 3, 1]);
  assert.equal(new Set(slots(r)).size, 10);
});

test('a line continues across the tables of the same row', () => {
  const tables = [table('A', 0, 0, 4), table('B', 4 * 1.12 + 0.5, 0, 4)];
  const r = autoStringModules({ tables, start: { tableId: 'A', slot: 1 }, end: { tableId: 'B', slot: 2 }, mode: 'daisy' });
  assert.deepEqual(r.modules, [
    { tableId: 'A', slot: 1 }, { tableId: 'A', slot: 2 }, { tableId: 'A', slot: 3 },
    { tableId: 'B', slot: 0 }, { tableId: 'B', slot: 1 }, { tableId: 'B', slot: 2 },
  ]);
});

test('first and last on the two lines of one table: a U to the far end', () => {
  const tables = [table('A', 0, 0, 5)];
  // top line slots 0–4, bottom line 5–9; first top-left, last bottom-left
  const r = autoStringModules({ tables, start: { tableId: 'A', slot: 0 }, end: { tableId: 'A', slot: 5 }, mode: 'daisy' });
  assert.deepEqual(slots(r), [0, 1, 2, 3, 4, 9, 8, 7, 6, 5]);
});

test('different lines on different tables are refused; erased modules are skipped', () => {
  const tables = [table('A', 0, 0, 4), table('B', 0, 10, 4)];
  const r = autoStringModules({ tables, start: { tableId: 'A', slot: 0 }, end: { tableId: 'B', slot: 2 } });
  assert.equal(r.error, 'lines');
  const skipped = autoStringModules({
    tables, start: { tableId: 'A', slot: 0 }, end: { tableId: 'A', slot: 3 }, skip: (id, slot) => id === 'A' && slot === 1,
  });
  assert.deepEqual(slots(skipped), [0, 2, 3]);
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

const cells = (id, list) => list.map((slot) => ({ tableId: id, slot }));

test('+ and − decide the wiring: leapfrog, daisy chain, U, also from the middle', () => {
  const tables = [table('A', 0, 0, 6)];       // line 0: slots 0–5, line 1: 6–11
  const line = cells('A', [0, 1, 2, 3, 4, 5]);
  const order = (plus, minus, modules = line) => orderStringFromTerminals({ tables, modules, plus: { tableId: 'A', slot: plus }, minus: { tableId: 'A', slot: minus } });
  assert.deepEqual(slots(order(0, 1)), [0, 2, 4, 5, 3, 1]);
  assert.equal(order(0, 1).wiring, 'leapfrog');
  assert.deepEqual(slots(order(5, 0)), [5, 4, 3, 2, 1, 0]);
  assert.equal(order(5, 0).wiring, 'daisy');
  const middle = slots(order(2, 3));
  assert.equal(middle[0], 2); assert.equal(middle.at(-1), 3); assert.equal(new Set(middle).size, 6);
  assert.ok(order(0, 3).error, '− neither beside + nor at the far end');
  const both = cells('A', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(slots(order(0, 6, both)), [0, 1, 2, 3, 4, 5, 11, 10, 9, 8, 7, 6]);
  const mid = slots(order(2, 8, both));
  assert.equal(mid[0], 2); assert.equal(mid.at(-1), 8); assert.equal(new Set(mid).size, 12);
});

test('copy + and − onto strings of the same shape, mirrored on request', () => {
  const tables = [table('A', 0, 0, 6), table('B', 8, 0, 6)];
  const source = cells('A', [0, 2, 4, 5, 3, 1]);
  const [copy] = copyTerminals({ tables, source, targets: [cells('B', [0, 1, 2, 3, 4, 5])] });
  assert.deepEqual(copy.modules.map(({ slot }) => slot), [0, 2, 4, 5, 3, 1]);
  const [mirrored] = copyTerminals({ tables, source, targets: [cells('B', [0, 1, 2, 3, 4, 5])], mirror: true });
  assert.deepEqual(mirrored.modules.map(({ slot }) => slot), [5, 3, 1, 0, 2, 4]);
});

test('stringing tables: single row, leapfrog, U and the leftovers', () => {
  const tables = [table('A', 0, 0, 7), table('B', 8, 0, 7)];   // 7 modules per line
  const leap = stringTables({ tables: [tables[0]], size: 3, type: 'leapfrog' });
  assert.equal(leap.length, 4, 'two strings per line, one module left over on each');
  assert.deepEqual(leap[0].map(({ slot }) => slot), [0, 2, 1]);
  const single = stringTables({ tables: [tables[0]], size: 3, type: 'single', mirror: true });
  assert.deepEqual(single[0].map(({ slot }) => slot), [6, 5, 4]);
  const u = stringTables({ tables: [tables[0]], size: 6, type: 'u' });
  assert.equal(u.length, 2);
  assert.deepEqual(u[0].map(({ slot }) => slot), [0, 1, 2, 9, 8, 7]);
  const restU = stringTables({ tables: [tables[0]], size: 2, type: 'single', leftover: 'u' });
  assert.equal(restU.length, 7, 'three per line and the two last modules as one U');
  const frame = stringTables({ tables, size: 7, type: 'single', leftover: 'frame' });
  assert.equal(frame.length, 4);
  const jump = stringTables({ tables: [tables[0]], size: 5, type: 'single', leftover: 'row' });
  assert.equal(jump.length, 2);
  assert.deepEqual(jump[1].map(({ slot }) => slot), [5, 6, 13, 12, 11], 'the rest of line 0 jumps to line 1');
  const busy = stringTables({ tables: [tables[0]], size: 3, type: 'single', free: (id, slot) => slot !== 1 });
  assert.ok(busy.every((s) => !s.some(({ slot }) => slot === 1)));
});
