import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStringPattern, bridgeFinder, groupTables, joinedTables, minusOptions, stringFromTables, stringFromTerminals, stringOnTables, stringPlan } from '../assets/js/tools/layout/manual-stringing.js';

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
  // + on the back table, right end; the extension at the left end
  assert.deepEqual(result.modules, [
    ...[4, 3, 2, 1, 0].map((slot) => at('back', slot)),
    ...[0, 1, 2, 3, 4].map((slot) => at('front', slot)),
  ]);
  assert.deepEqual(result, stringFromTables({ tables: [front, back], size: 10 }));
});

test('mixed table sizes preserve a continuous sequence and skip only removed panels', () => {
  const tables = [table('A', 0, 0, 3), table('B', 0, 6, 2)];
  const live = (id, slot) => id !== 'B' || slot !== 3;
  assert.deepEqual(stringFromTables({ tables, size: 9, live }).modules, [
    ...[2, 1, 0].map((slot) => at('B', slot)),
    ...[3, 4, 5, 2, 1, 0].map((slot) => at('A', slot)),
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

test('daisy 14+14: + on the back table, one bridge at the far end, − back at the side of +', () => {
  const r = join([table('A', 0, 0, 14, 1), table('B', 0, 6, 14, 1)], 28, 'daisy');
  assert.deepEqual([r.names[0], r.names[13], r.names[14], r.names[27]], ['B13', 'B0', 'A0', 'A13']);
  assert.equal(r.bridges.length, 1);
  close(r.bridges[0].metres, 6);
  const double = join([table('A', 0, 0, 7), table('B', 0, 9, 7)], 28, 'daisy');
  assert.equal(double.bridges.length, 1);
});

test('leapfrog 14+14: − beside + on the back table, two bridges side by side at the other end', () => {
  const single = join([table('A', 0, 0, 14, 1), table('B', 0, 6, 14, 1)], 28, 'leapfrog');
  assert.deepEqual(single.names.slice(0, 8), ['B13', 'B11', 'B9', 'B7', 'B5', 'B3', 'B1', 'A0']);
  assert.deepEqual([single.names[21], single.names[27]], ['B0', 'B12']);
  assert.equal(single.bridges.length, 2);
  for (const { metres } of single.bridges) close(metres, 6 + 1.12);

  const double = join([table('A', 0, 0, 7), table('B', 0, 9, 7)], 28, 'leapfrog');
  assert.deepEqual([double.names[0], double.names[27]], ['B13', 'B12'], '+ top right, − beside it');
  assert.equal(double.bridges.length, 2);
  for (const { points, metres } of double.bridges) {
    close(metres, 9 - 2.32 + 1.12);   // from the front line of B to the back line of A, one column over
    assert.ok(Math.min(...points.map(([x]) => x)) > 5, 'both at the right end');
  }
});

test('leapfrog with three lines, an odd count and a removed module stays at one end', () => {
  const r = join([table('A', 0, 0, 5, 3), table('B', 0, 12, 5, 3)], 29, 'leapfrog', { live: (id, slot) => id !== 'B' || slot !== 2 });
  assert.equal(r.modules.length, 29);
  assert.equal(r.bridges.length, 2);
  const ends = [r.modules[0], r.modules.at(-1)].map((ref) => column(ref, 5));
  assert.ok(ends.every((c) => c >= 3) && Math.abs(ends[0] - ends[1]) === 1, `columns ${ends}`);
});

test('shifted tables: the bridge is at the ends that lie closest, along the aisle', () => {
  const tables = [table('A', 0, 0, 14, 1), table('B', 11.2, 6, 14, 1)];
  const leap = join(tables, 28, 'leapfrog');
  assert.equal(leap.bridges.length, 2);
  for (const { points, metres } of leap.bridges) {
    for (let i = 1; i < points.length; i++) {
      assert.ok(points[i].some((value, k) => Math.abs(value - points[i - 1][k]) < 1e-9), 'square to the tables');
    }
    close(metres, 6 + 2.24);
    assert.ok(points.every(([x]) => x > 11.2 && x < 15.68), 'where the right end of A meets the left end of B');
    assert.ok(points.slice(1, -1).every(([, y]) => y > 2.3 && y < 6), 'it turns in the aisle');
  }
  assert.equal(join(tables, 28, 'daisy').bridges.length, 1);
  // a small shift does not send + and − to opposite ends
  const slight = join([table('A', 0, 0, 7), table('B', 3.1, 9, 7)], 28, 'leapfrog');
  assert.equal(slight.bridges.length, 2);
  const ends = [slight.modules[0], slight.modules.at(-1)].map((ref) => column(ref, 7));
  assert.ok(ends.every((c) => c <= 1) || ends.every((c) => c >= 5), `columns ${ends}`);
});

test('7+21, 7+7+14 and tables side by side', () => {
  for (const wiring of ['daisy', 'leapfrog']) {
    const out = wiring === 'leapfrog' ? 2 : 1;   // leapfrog goes over and comes back
    const uneven = join([table('A', 0, 0, 21, 1), table('B', 0, 6, 7, 1)], 28, wiring);
    assert.equal(uneven.bridges.length, out);
    close(uneven.bridges[0].metres, wiring === 'leapfrog' ? 6 + 1.12 : 6);
    const three = join([table('A', 0, 0, 7, 1), table('B', 8.3, 0, 7, 1), table('C', 0, 6, 14, 1)], 28, wiring);
    assert.equal(three.bridges.length, out, 'A and B of one row need no bridge');
    assert.equal(join([table('A', 0, 0, 7, 1), table('B', 8.3, 0, 7, 1)], 14, wiring).bridges.length, 0);
    const road = join([table('A', 0, 0, 7, 1), table('B', 12, 0, 7, 1)], 14, wiring);
    assert.equal(road.bridges.length, out, 'over a metre apart in the row: a cable');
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

/* ── one String tool for single and joined tables (+ and − pick the wiring) ── */

const T = (id, x0, y0, cols, lines = 2) => Object.assign(table(id, x0, y0, cols, lines), { cols });
const ref = (t, line, col) => ({ tableId: t.id, slot: line * t.cols + col });
/** "A1.13 A1.11 …": table, line, column of every module of a result. */
const named = (tables, r) => r.modules.map(({ tableId, slot }) => {
  const t = tables.find(({ id }) => id === tableId);
  return `${tableId}${Math.floor(slot / t.cols)}.${slot % t.cols}`;
});
const sorted = (refs) => refs.map(({ tableId, slot }) => `${tableId}${slot}`).sort();
const E1 = [27, 25, 23, 21, 19, 17, 15, 0, 2, 4, 6, 8, 10, 12, 13, 11, 9, 7, 5, 3, 1, 14, 16, 18, 20, 22, 24, 26];
/** Every module once, exactly the free ones of the tables. */
function whole(tables, r, size, ok = () => true) {
  assert.equal(r.modules.length, size);
  assert.equal(new Set(r.modules.map(({ tableId, slot }) => `${tableId}:${slot}`)).size, size);
  const free = tables.flatMap((t) => t.modules.flatMap((_, slot) => (ok(t.id, slot) ? [`${t.id}:${slot}`] : [])));
  assert.deepEqual(r.modules.map(({ tableId, slot }) => `${tableId}:${slot}`).sort(), free.sort());
}

test('2P×14, 28: − beside + is a leapfrog over the whole table (E1), − below + daisy U or loops', () => {
  const A = T('A', 0, 0, 14), tables = [A];
  const r = stringOnTables({ tables, plus: ref(A, 1, 13), minus: ref(A, 1, 12), size: 28 });
  assert.deepEqual(slots(r), E1);
  assert.equal(r.extensions, 0);
  assert.equal(r.wiring, 'leapfrog');
  const daisy = stringOnTables({ tables, plus: ref(A, 1, 13), minus: ref(A, 0, 13), size: 28, wiring: 'daisy' });
  assert.deepEqual(slots(daisy), [27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  const loops = stringOnTables({ tables, plus: ref(A, 1, 13), minus: ref(A, 0, 13), size: 28, wiring: 'leapfrog' });
  assert.deepEqual(slots(loops), [27, 25, 23, 21, 19, 17, 15, 14, 16, 18, 20, 22, 24, 26, 12, 10, 8, 6, 4, 2, 0, 1, 3, 5, 7, 9, 11, 13]);
  assert.equal(loops.wiring, 'loops');
});

test('2P×14: refusals and the − cells offered after +', () => {
  const A = T('A', 0, 0, 14), tables = [A];
  assert.deepEqual(stringOnTables({ tables, plus: ref(A, 1, 13), minus: ref(A, 0, 12), size: 28 }), { error: 'minus' });
  assert.deepEqual(minusOptions({ tables, plus: ref(A, 1, 5) }), []);
  assert.deepEqual(stringOnTables({ tables, plus: ref(A, 1, 5), minus: ref(A, 1, 4), size: 28 }), { error: 'plus' });
  assert.deepEqual(sorted(minusOptions({ tables, plus: ref(A, 1, 13) })), sorted([ref(A, 1, 12), ref(A, 0, 13)]));
  assert.deepEqual(sorted(minusOptions({ tables, plus: ref(A, 1, 12) })), sorted([ref(A, 1, 13), ref(A, 0, 12)]));
});

test('String tool: a 28 table with a neighbour 0.5 m away uses only its own modules', () => {
  const L = T('L', -16.18, 0, 14), A = T('A', 0, 0, 14), tables = [L, A];
  const plan = stringPlan({ tables, plus: ref(A, 1, 13), size: 28 });
  assert.equal(plan.whole, true);
  assert.deepEqual(sorted(plan.minus()), sorted([ref(A, 1, 12), ref(A, 0, 13)]));
  const r = plan.string(ref(A, 1, 12), 'leapfrog');
  assert.ok(r.modules.every(({ tableId }) => tableId === 'A'));
  assert.deepEqual(slots(r), E1);
  assert.equal(r.short, false);
  assert.deepEqual(slots(plan.string(ref(A, 0, 13), 'daisy')).slice(0, 2), [27, 26]);
  assert.equal(plan.string(ref(A, 0, 12), 'daisy').error, 'minus');
});

test('4P×7 and 3P×14: whole-table leapfrog, loops and daisy to the far end', () => {
  const A = T('A', 0, 0, 7, 4), four = [A];
  const r = stringOnTables({ tables: four, plus: ref(A, 3, 6), minus: ref(A, 3, 5), size: 28 });
  assert.deepEqual(named(four, r).join(' '), 'A3.6 A3.4 A3.2 A3.0 A2.1 A2.3 A2.5 A1.6 A1.4 A1.2 A1.0 A0.1 A0.3 A0.5 '
    + 'A0.6 A0.4 A0.2 A0.0 A1.1 A1.3 A1.5 A2.6 A2.4 A2.2 A2.0 A3.1 A3.3 A3.5');
  for (const wiring of ['daisy', 'leapfrog']) whole(four, stringOnTables({ tables: four, plus: ref(A, 3, 6), minus: ref(A, 0, 6), size: 28, wiring }), 28);
  const B = T('B', 0, 0, 14, 3), three = [B];
  const leap = stringOnTables({ tables: three, plus: ref(B, 2, 13), minus: ref(B, 2, 12), size: 42 });
  whole(three, leap, 42);
  assert.equal(leap.wiring, 'leapfrog');
  const loops = stringOnTables({ tables: three, plus: ref(B, 2, 13), minus: ref(B, 0, 12), size: 42 });
  whole(three, loops, 42);
  assert.equal(loops.wiring, 'loops');
  const far = stringOnTables({ tables: three, plus: ref(B, 2, 13), minus: ref(B, 0, 0), size: 42, wiring: 'daisy' });
  whole(three, far, 42);
  assert.equal(far.farEnd, true);
  assert.equal(leap.farEnd, false);
});

test('odd counts: 2P×13 and one removed module still wire every module, − beside +', () => {
  const A = T('A', 0, 0, 13), tables = [A];
  const r = stringOnTables({ tables, plus: ref(A, 1, 12), minus: ref(A, 1, 11), size: 26 });
  whole(tables, r, 26);
  const live = (id, slot) => slot !== 6;
  const gap = stringOnTables({ tables, plus: ref(A, 1, 12), minus: ref(A, 1, 11), size: 25, live });
  whole(tables, gap, 25, live);
});

test('two 2P×7 front/behind: E4 leapfrog, E5 loops, E6 daisy, E7 return', () => {
  const F = T('F', 0, 0, 7), B = T('B', 0, 9, 7), tables = [F, B];
  const go = (minus, wiring) => stringOnTables({ tables, plus: ref(B, 1, 6), minus, size: 28, wiring });
  const e4 = go(ref(B, 1, 5), 'leapfrog');
  whole(tables, e4, 28);
  assert.equal(named(tables, e4).slice(0, 8).join(' '), 'B1.6 B1.4 B1.2 B1.0 B0.1 B0.3 B0.5 F1.6');
  assert.equal(e4.extensions, 2);
  assert.ok(Math.abs(e4.metres - 15.6) < 0.01, `${e4.metres}`);
  assert.ok(e4.bridges.every(({ points }) => Math.min(...points.map(([x]) => x)) > 5), 'both at the right end');
  const e5 = go(ref(F, 0, 6), 'leapfrog');
  assert.equal(e5.wiring, 'loops');
  assert.equal(e5.extensions, 1);
  close(e5.metres, 6.68);
  const e6 = go(ref(F, 0, 6), 'daisy');
  assert.equal(named(tables, e6).join(' '), 'B1.6 B1.5 B1.4 B1.3 B1.2 B1.1 B1.0 B0.0 B0.1 B0.2 B0.3 B0.4 B0.5 B0.6 '
    + 'F1.6 F1.5 F1.4 F1.3 F1.2 F1.1 F1.0 F0.0 F0.1 F0.2 F0.3 F0.4 F0.5 F0.6');
  close(e6.metres, 6.68);
  const e7 = go(ref(B, 0, 6), 'daisy');
  whole(tables, e7, 28);
  assert.equal(e7.wiring, 'return');
  assert.equal(e7.extensions, 2);
  assert.ok(e7.bridges.every(({ points }) => Math.max(...points.map(([x]) => x)) < 2), 'both at the left end');
});

test('two 1P×14 front/behind: E8 leapfrog, E9 daisy, E10 loops', () => {
  const F = T('F', 0, 0, 14, 1), B = T('B', 0, 6, 14, 1), tables = [F, B];
  const go = (minus, wiring) => stringOnTables({ tables, plus: ref(B, 0, 13), minus, size: 28, wiring });
  const e8 = go(ref(B, 0, 12), 'leapfrog');
  assert.equal(e8.extensions, 2);
  assert.ok(Math.abs(e8.metres - 14.24) < 0.01, `${e8.metres}`);
  const e9 = go(ref(F, 0, 13), 'daisy');
  assert.equal(e9.extensions, 1);
  close(e9.metres, 6);
  const e10 = go(ref(F, 0, 12), 'leapfrog');
  assert.equal(e10.extensions, 1);
  assert.ok(Math.abs(e10.metres - 7.12) < 0.01, `${e10.metres}`);
});

test('side by side (0.5 m) one block without extensions; 4 m apart in the row, cables along the row', () => {
  const W = T('W', 0, 0, 7), E = T('E', 8.34, 0, 7), tables = [W, E];
  const e11 = stringOnTables({ tables, plus: ref(E, 1, 6), minus: ref(E, 1, 5), size: 28 });
  whole(tables, e11, 28);
  assert.equal(e11.extensions, 0);
  const e12 = stringOnTables({ tables, plus: ref(E, 1, 6), minus: ref(E, 0, 6), size: 28, wiring: 'daisy' });
  assert.equal(named(tables, e12).slice(6, 9).join(' '), 'E1.0 W1.6 W1.5');
  assert.equal(e12.extensions, 0);
  const R = T('R', 11.84, 0, 7), road = [W, R];
  const apart = stringOnTables({ tables: road, plus: ref(R, 1, 6), minus: ref(R, 0, 6), size: 28, wiring: 'daisy' });
  whole(road, apart, 28);
  assert.equal(apart.extensions, 2);
  const inside = ([x, y]) => road.some((t) => x > t.corners[0][0] + 1e-6 && x < t.corners[2][0] - 1e-6 && y > t.corners[0][1] + 1e-6 && y < t.corners[2][1] - 1e-6);
  assert.ok(apart.bridges.every(({ points }) => points.slice(1, -1).every((p) => !inside(p))));
});

test('shifted 3.4 m, daisy: one extension along the aisle, + and − on the same side', () => {
  const F = T('F', 0, 0, 7), B = T('B', 3.4, 9, 7), tables = [F, B];
  const r = stringOnTables({ tables, plus: ref(B, 1, 6), minus: ref(F, 0, 6), size: 28, wiring: 'daisy' });
  assert.equal(r.extensions, 1);
  assert.ok(Math.abs(r.metres - 10.08) < 0.01, `${r.metres}`);
  const [{ points }] = r.bridges;
  for (let i = 1; i < points.length; i++) assert.ok(points[i].some((value, k) => Math.abs(value - points[i - 1][k]) < 1e-9), 'square');
  assert.ok(points.slice(1, -1).every(([, y]) => y > 4.62 && y < 9), 'it turns in the aisle');
});

test('every wiring: unique modules, exactly the free ones, the reverse from − to +', () => {
  const F = T('F', 0, 0, 7), B = T('B', 0, 9, 7), tables = [F, B];
  const v = joinedTables({ tables });
  assert.equal(v.count, 28);
  for (const plus of v.plus()) for (const minus of v.minus(plus)) for (const wiring of ['daisy', 'leapfrog']) {
    const r = v.string(plus, minus, wiring);
    whole(tables, r, 28);
    const back = v.string(minus, plus, wiring);
    assert.ok(back, 'the way back exists');
    assert.deepEqual(named(tables, back).reverse(), named(tables, r), `${refKey(plus)} → ${refKey(minus)} ${wiring}`);
  }
});
const refKey = ({ tableId, slot }) => `${tableId}${slot}`;

test('automatic joining: + on the back line, right end; leapfrog with − beside +, daisy at the same side', () => {
  const F = T('F', 0, 0, 7), B = T('B', 0, 9, 7), tables = [F, B];
  const leap = stringFromTables({ tables, size: 28, wiring: 'leapfrog' });
  assert.deepEqual(named(tables, leap).slice(0, 1).concat(named(tables, leap).slice(-1)), ['B1.6', 'B1.5']);
  assert.equal(leap.extensions, 2);
  const shifted = [T('F', 0, 0, 7), T('B', 3.4, 9, 7)];
  const daisy = stringFromTables({ tables: shifted, size: 28, wiring: 'daisy' });
  const ends = named(shifted, daisy);
  assert.deepEqual([ends[0], ends.at(-1)], ['B1.6', 'F0.6'], 'Bug A: + and − on the same side');
  assert.equal(daisy.extensions, 1);
});

test('partial string: 2P×21 with 28 per string, − beside + takes the first 14 columns of both lines', () => {
  const A = T('A', 0, 0, 21), tables = [A];
  const plan = stringPlan({ tables, plus: ref(A, 1, 20), size: 28 });
  assert.equal(plan.whole, false);
  const r = plan.string(ref(A, 1, 19));
  assert.equal(r.modules.length, 28);
  assert.ok(r.modules.every(({ slot }) => slot % 21 >= 7));
  assert.equal(r.modules.at(-1).slot, ref(A, 1, 19).slot);
  assert.ok(plan.minus().some(({ slot }) => slot === ref(A, 1, 19).slot));
});

test('continuous rows: 1-column tables touching make one row; a string runs across them', () => {
  const row = Array.from({ length: 30 }, (_, c) => T(`C${String(c).padStart(2, '0')}`, c * 1.12, 0, 1));
  const plan = stringPlan({ tables: row, plus: ref(row[29], 1, 0), size: 28 });
  const leap = plan.string(ref(row[28], 1, 0));
  assert.equal(leap.modules.length, 28);
  assert.equal(leap.extensions, 0);
  const u = plan.string(ref(row[29], 0, 0), 'daisy');
  assert.equal(u.modules.length, 28);
  assert.equal(new Set(u.modules.map(({ tableId }) => tableId)).size, 14);
  // a row of exactly 28: the whole row is one virtual table
  const short = row.slice(16);
  const all = stringPlan({ tables: short, plus: ref(short[13], 1, 0), size: 28 });
  assert.equal(all.whole, true);
  whole(short, all.string(ref(short[12], 1, 0), 'leapfrog'), 28);
});
