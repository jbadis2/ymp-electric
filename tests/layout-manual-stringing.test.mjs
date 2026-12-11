import test from 'node:test';
import assert from 'node:assert/strict';
import { autoStringModules } from '../assets/js/tools/layout/manual-stringing.js';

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
