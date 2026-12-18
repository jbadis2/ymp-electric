import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStringPattern, bridgeFinder, groupTables, stringFromTables, stringFromTerminals } from '../assets/js/tools/layout/manual-stringing.js';

// A table: `lines` module lines × `cols` modules, 1.1 m wide, 2.3 m tall, rows along x.
function table(id, x0, y0, cols, lines = 2) {
  const modules = [];
  for (let line = 0; line < lines; line++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * 1.12, y = y0 + line * 2.32;
      modules.push({ corners: [[x, y], [x + 1.1, y], [x + 1.1, y + 2.3], [x, y + 2.3]] });
    }
  }
  const w = cols * 1.12, h = lines * 2.32 - 0.02;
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

test('create one 10-module string from two selected five-module tables in different rows', () => {
  const front = table('front', 0, 0, 5, 1);
  const back = table('back', 0, 6, 5, 1);
  const result = stringFromTables({ tables: [back, front], size: 10 });
  assert.deepEqual(result.modules, [
    ...[0, 1, 2, 3, 4].map((slot) => at('front', slot)),
    ...[4, 3, 2, 1, 0].map((slot) => at('back', slot)),
  ]);
  assert.deepEqual(result, stringFromTables({ tables: [front, back], size: 10 }));
});

test('mixed table sizes preserve a continuous sequence and skip only removed panels', () => {
  const tables = [table('A', 0, 0, 3), table('B', 0, 6, 2)];
  const live = (id, slot) => id !== 'B' || slot !== 3;
  assert.deepEqual(stringFromTables({ tables, size: 9, live }).modules, [
    ...[0, 1, 2, 5, 4, 3].map((slot) => at('A', slot)),
    ...[0, 1, 2].map((slot) => at('B', slot)),
  ]);
  assert.deepEqual(stringFromTables({ tables, size: 10, live }), { error: 'count', count: 9 });
});

test('table stringing rejects wired modules instead of stealing or skipping them', () => {
  const tables = [table('A', 0, 0, 5, 1), table('B', 0, 6, 5, 1)];
  assert.deepEqual(stringFromTables({
    tables, size: 10, free: (id, slot) => id !== 'B' || slot !== 0,
  }), { error: 'taken' });
  assert.deepEqual(stringFromTables({
    tables, size: 5, live: (id) => id === 'A',
  }), { error: 'tables' });
});

/** The joined string with its bridges and the columns of its + and −. */
function join(tables, size, wiring, rules = {}) {
  const { modules } = stringFromTables({ tables, size, wiring, ...rules });
  const find = bridgeFinder(tables);
  const bridges = modules.slice(1).map((ref, i) => find(modules[i], ref)).filter(Boolean);
  assert.equal(new Set(modules.map(({ tableId, slot }) => `${tableId}:${slot}`)).size, modules.length);
  return { modules, bridges, names: modules.map(({ tableId, slot }) => tableId + slot) };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
const column = ({ slot }, cols) => slot % cols;

test('daisy 14+14: one bridge at the far end, − back at the side of +', () => {
  const r = join([table('A', 0, 0, 14, 1), table('B', 0, 6, 14, 1)], 28, 'daisy');
  assert.deepEqual([r.names[0], r.names[13], r.names[14], r.names[27]], ['A0', 'A13', 'B13', 'B0']);
  assert.equal(r.bridges.length, 1);
  close(r.bridges[0].metres, 6);
  const double = join([table('A', 0, 0, 7), table('B', 0, 9, 7)], 28, 'daisy');
  assert.equal(double.bridges.length, 1);
});

test('leapfrog 14+14: one bridge, + and − at the same end, every line from and to that end', () => {
  const single = join([table('A', 0, 0, 14, 1), table('B', 0, 6, 14, 1)], 28, 'leapfrog');
  assert.deepEqual(single.names.slice(0, 14), ['A1', 'A3', 'A5', 'A7', 'A9', 'A11', 'A13', 'A12', 'A10', 'A8', 'A6', 'A4', 'A2', 'A0']);
  assert.deepEqual([single.names[14], single.names[15], single.names[27]], ['B0', 'B2', 'B1']);
  assert.equal(single.bridges.length, 1);
  close(single.bridges[0].metres, 6);

  const double = join([table('A', 0, 0, 7), table('B', 0, 9, 7)], 28, 'leapfrog');
  assert.equal(double.bridges.length, 1);
  close(double.bridges[0].metres, 9 - 2.32);   // from the back line of A to the front line of B
  for (const line of [0, 7, 14, 21]) {
    assert.ok(column(double.modules[line], 7) <= 1 && column(double.modules[line + 6], 7) <= 1, `line at ${line}`);
  }
});

test('leapfrog with three lines, an odd count and a removed module stays at one end', () => {
  const r = join([table('A', 0, 0, 5, 3), table('B', 0, 12, 5, 3)], 29, 'leapfrog', { live: (id, slot) => id !== 'B' || slot !== 2 });
  assert.equal(r.modules.length, 29);
  assert.equal(r.bridges.length, 1);
  assert.ok(column(r.modules[0], 5) <= 1 && column(r.modules.at(-1), 5) <= 1);
});

test('shifted tables: the bridge is at the ends that lie closest, along the aisle', () => {
  const tables = [table('A', 0, 0, 14, 1), table('B', 11.2, 6, 14, 1)];
  const leap = join(tables, 28, 'leapfrog');
  assert.equal(leap.bridges.length, 1);
  assert.ok(column(leap.modules[13], 14) >= 12 && column(leap.modules[14], 14) <= 1, 'the right end of A to the left end of B');
  const [{ points, metres }] = leap.bridges;
  for (let i = 1; i < points.length; i++) {
    assert.ok(points[i].some((value, k) => Math.abs(value - points[i - 1][k]) < 1e-9), 'square to the tables');
  }
  close(metres, 6 + 1.12);
  assert.ok(points.slice(1, -1).every(([, y]) => y > 2.3 && y < 6), 'it turns in the aisle');
  assert.equal(join(tables, 28, 'daisy').bridges.length, 1);
  // a small shift does not send + and − to opposite ends
  const slight = join([table('A', 0, 0, 7), table('B', 3.1, 9, 7)], 28, 'leapfrog');
  assert.equal(slight.bridges.length, 1);
  const ends = [slight.modules[0], slight.modules.at(-1)].map((ref) => column(ref, 7));
  assert.ok(ends.every((c) => c <= 1) || ends.every((c) => c >= 5), `columns ${ends}`);
});

test('7+21, 7+7+14 and tables side by side', () => {
  for (const wiring of ['daisy', 'leapfrog']) {
    const uneven = join([table('A', 0, 0, 21, 1), table('B', 0, 6, 7, 1)], 28, wiring);
    assert.equal(uneven.bridges.length, 1);
    close(uneven.bridges[0].metres, 6);
    const three = join([table('A', 0, 0, 7, 1), table('B', 8.3, 0, 7, 1), table('C', 0, 6, 14, 1)], 28, wiring);
    assert.equal(three.bridges.length, 1, 'A and B of one row need no bridge');
    assert.equal(join([table('A', 0, 0, 7, 1), table('B', 8.3, 0, 7, 1)], 14, wiring).bridges.length, 0);
    const road = join([table('A', 0, 0, 7, 1), table('B', 12, 0, 7, 1)], 14, wiring);
    assert.equal(road.bridges.length, 1, 'over a metre apart in the row: a cable');
  }
});

test('a bridge goes round the table in between, not across it', () => {
  const tables = [table('A', 0, 0, 7, 1), table('X', -3, 6, 14, 1), table('B', 0, 12, 7, 1)];
  const { points, metres } = bridgeFinder(tables)(at('A', 0), at('B', 0));
  assert.ok(points.every(([x, y]) => y < 6 || y > 8.3 || x < -3), 'past the end of X');
  close(metres, 12 + 2 * (3 + 0.15 + 0.55));
  assert.equal(bridgeFinder(tables)(at('A', 0), at('A', 5)), null);
});

const groupsOf = (tables, size, rules) => {
  const { groups, left } = groupTables({ tables, size, ...rules });
  return { groups: groups.map((ids) => [...ids].sort().join('+')).sort(), left };
};
const columnOf = (n, cols) => Array.from({ length: n }, (_, i) => table(`T${i + 1}`, 0, i * 6, cols, 1));

test('automatic joining: a column of four gives two strings, an odd one leaves the first row out', () => {
  assert.equal(groupsOf(columnOf(4, 14), 28).groups.length, 2);
  assert.deepEqual(groupsOf(columnOf(5, 14), 28), { groups: ['T2+T3', 'T4+T5'], left: ['T1'] });
  assert.deepEqual(groupsOf([table('A', 0, 0, 14, 1), table('B', 0, 60, 14, 1)], 28), { groups: [], left: ['A', 'B'] }, 'too far apart');
});

test('automatic joining: aligned columns first, whole and wired tables stay out', () => {
  const tables = [table('big', 0, 0, 28, 1), table('A', 0, 6, 14, 1), table('B', 20, 6, 14, 1), table('C', 0, 12, 14, 1), table('D', 20, 12, 14, 1), table('E', 0, 18, 14, 1)];
  assert.deepEqual(groupsOf(tables, 28, { free: (id) => id !== 'E' }), { groups: ['A+C', 'B+D'], left: [] });
});

test('automatic joining: 7+21 pairs, then groups of three and four', () => {
  assert.deepEqual(groupsOf([table('A', 0, 0, 7, 1), table('B', 0, 6, 21, 1), table('C', 0, 12, 14, 1)], 28), { groups: ['A+B'], left: ['C'] });
  assert.deepEqual(groupsOf([table('A', 0, 0, 7, 1), table('B', 8.3, 0, 7, 1), table('C', 0, 6, 14, 1)], 28).groups, ['A+B+C']);
  assert.deepEqual(groupsOf(columnOf(8, 7), 28).groups.length, 2);
});

test('automatic joining of 2000 tables finds every pair', () => {
  const tables = [];
  for (let row = 0; row < 40; row++) for (let k = 0; k < 50; k++) tables.push(table(`${row}-${k}`, k * 16.18, row * 6, 14, 1));
  const start = performance.now();
  const { groups, left } = groupTables({ tables, size: 28 });
  assert.equal(groups.length, 1000);
  assert.equal(left.length, 0);
  assert.ok(performance.now() - start < 5000);
});
