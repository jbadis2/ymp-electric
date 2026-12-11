import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAN_INVERTERS, MAX_PLAN_MODULES, assignEditedInverterPlan, assignInverterPlan, inverterColor, inverterPlanPanelCount, parseInverterPlan } from '../assets/js/tools/inverter-plan.js';
import { applyEdits, assignIds, copyTables, deleteTables, emptyEdits, moveTables } from '../assets/js/tools/layout/edit.js';

const plan = {
  ymp: 'pv-inverter-plan', v: 1, moduleWp: 580,
  inverters: [{ strings: [2, 3] }, { strings: [1] }, { strings: [1] }],
};
const planOf = (...inverters) => ({ ymp: 'pv-inverter-plan', v: 1, moduleWp: 580, inverters: inverters.map((strings) => ({ strings })) });
const repeat = (n, value) => Array.from({ length: n }, () => value);

/* Fill-like tables: rows along x, PITCH apart; modules level by level (front first), each level along +x. */
const MW = 1.14, ML = 2.28, PITCH = 8, GAP = 0.5;
const box = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
const keyOf = (c) => `${Math.round(((c[0][0] + c[2][0]) / 2) * 20)}:${Math.round(((c[0][1] + c[2][1]) / 2) * 20)}`;
function makeTable(x, y, cols, stack, row = 0) {
  const modules = [];
  for (let s = 0; s < stack; s++) {
    for (let c = 0; c < cols; c++) {
      const corners = box(x + c * MW, y + s * ML, x + (c + 1) * MW, y + (s + 1) * ML);
      modules.push({ key: keyOf(corners), corners });
    }
  }
  return { row, cols, corners: box(x, y, x + cols * MW, y + stack * ML), modules };
}
/** rows: per row, the module columns of each table from left to right. */
function field(rows, stack = 2, gap = GAP) {
  const tables = [];
  rows.forEach((sizes, r) => {
    let x = 0;
    for (const cols of sizes) {
      tables.push(makeTable(x, r * PITCH, cols, stack, r));
      x += cols * MW + gap;
    }
  });
  return assignIds(tables);
}
const fullField = (rows, perRow, cols = 14, stack = 2) => field(repeat(rows, repeat(perRow, cols)), stack);

/** Per string: the tables holding it and its modules; per inverter: its tables. */
function analyse(output) {
  const strings = new Map(), inverters = new Map();
  output.tables.forEach((table, t) => {
    for (const module of table.modules) {
      const { inverter, string } = output.assignments.get(module.key);
      const id = `${inverter}:${string}`;
      if (!strings.has(id)) strings.set(id, { tables: new Set(), modules: [] });
      strings.get(id).tables.add(t);
      strings.get(id).modules.push(module);
      if (!inverters.has(inverter)) inverters.set(inverter, new Set());
      inverters.get(inverter).add(table);
    }
  });
  return { strings, inverters };
}
const centre = (c) => [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];
const levelsOf = (modules) => new Set(modules.map(({ corners }) => Math.round(centre(corners)[1] * 100)));
const mean = (tables, axis) => [...tables].reduce((sum, { corners }) => sum + centre(corners)[axis], 0) / tables.size;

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

test('strings stay within one table when the sizes divide, along one level where they fit', () => {
  // 2P × 14 tables with 28-module strings: one string per table, out along the front and back along the rear.
  const small = fullField(3, 4);
  const output = assignInverterPlan(small, planOf(...repeat(3, repeat(4, 28))));
  assert.deepEqual([output.target, output.placed], [336, 336]);
  for (const { tables, modules } of analyse(output).strings.values()) {
    assert.equal(tables.size, 1);
    assert.equal(levelsOf(modules).size, 2);
  }
  // 2P × 28 tables with 28- and 14-module strings: every string on one level of one table.
  const long = fullField(2, 3, 28);
  const mixed = assignInverterPlan(long, planOf([28, 14, 14, 28, 28, 28], [28, 28, 14, 14, 28, 28]));
  assert.equal(mixed.placed, 280);
  for (const { tables, modules } of analyse(mixed).strings.values()) {
    assert.equal(tables.size, 1);
    assert.equal(levelsOf(modules).size, 1);
  }
});

test('the string turns at the table end instead of zig-zagging between the levels', () => {
  const output = assignInverterPlan([makeTable(0, 0, 10, 2)], planOf([6, 14]));
  const order = output.tables[0].modules.map(({ key }) => output.assignments.get(key).string);
  // front level left to right: 6 × string 0, then string 1 to the end and back along the rear
  assert.deepEqual(order, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, ...repeat(10, 1)]);
  const levels = levelsOf(analyse(output).strings.get('0:0').modules);
  assert.equal(levels.size, 1);
});

test('odd tables pair up instead of shifting every later string across two tables', () => {
  // A staggered row: full 28-module tables with two 14-module tables among them.
  const tables = field([[14, 14, 7, 14, 14, 7, 14]]);
  const output = assignInverterPlan(tables, planOf(repeat(6, 28)));
  assert.equal(output.placed, 168);
  const spans = [...analyse(output).strings.values()].map(({ tables: t }) => [...t].sort());
  const split = spans.filter((t) => t.length > 1);
  assert.deepEqual(split, [[2, 5]]);
});

test('strings that cannot fit whole tables run on into the neighbouring table', () => {
  const tables = fullField(2, 4);
  const output = assignInverterPlan(tables, planOf([11, 12, 11, 12, 11, 12, 11, 12], [11, 12, 11, 12, 11, 12, 11, 12]));
  assert.equal(output.placed, 184);
  for (const { tables: held } of analyse(output).strings.values()) {
    const [a, b] = [...held].map((t) => output.tables[t]);
    assert.ok(held.size <= 2);
    if (b) assert.ok(Math.abs(centre(a.corners)[1] - centre(b.corners)[1]) < PITCH + 1e-9);
  }
});

test('each inverter gets one compact block, next to the previous inverter', () => {
  const tables = fullField(8, 8);
  const output = assignInverterPlan(tables, planOf(...repeat(8, repeat(8, 28))));
  const { inverters } = analyse(output);
  assert.equal(inverters.size, 8);
  const blocks = [...inverters.keys()].sort((a, b) => a - b).map((i) => inverters.get(i));
  const extents = blocks.map((block) => {
    const xs = [...block].map(({ corners }) => centre(corners)[0]), ys = [...block].map(({ corners }) => centre(corners)[1]);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), x: mean(block, 0), y: mean(block, 1) };
  });
  for (const { w, h } of extents) {
    // A row-long strip would be ~110 m by 0 m; a block stays within a few tables each way.
    assert.ok(w < 40 && h < 40, `block ${w.toFixed(1)} × ${h.toFixed(1)} m`);
  }
  for (let i = 1; i < extents.length; i++) {
    const a = extents[i - 1], b = extents[i];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 40, `inverters ${i} and ${i + 1} are apart`);
  }
});

test('an inverter line orders the blocks along the line, in its direction', () => {
  const tables = fullField(8, 6);
  const plan6 = planOf(...repeat(6, repeat(8, 28)));
  const across = assignInverterPlan(tables, plan6, { axis: [[30, -5], [30, 70]] });
  const ys = [...analyse(across).inverters].sort((a, b) => a[0] - b[0]).map(([, block]) => mean(block, 1));
  assert.ok(ys.every((y, i) => !i || y > ys[i - 1]), `rows along the line: ${ys}`);
  const reversed = assignInverterPlan(tables, plan6, { axis: [[30, 70], [30, -5]] });
  const back = [...analyse(reversed).inverters].sort((a, b) => a[0] - b[0]).map(([, block]) => mean(block, 1));
  assert.ok(back.every((y, i) => !i || y < back[i - 1]));

  const along = assignInverterPlan(tables, plan6, { axis: [[100, 30], [-5, 30]] });
  const xs = [...analyse(along).inverters].sort((a, b) => a[0] - b[0]).map(([, block]) => mean(block, 0));
  assert.ok(xs.every((x, i) => !i || x < xs[i - 1]), `columns along the line: ${xs}`);
  for (const { tables: held } of analyse(along).strings.values()) assert.equal(held.size, 1);
  // An unusable line falls back to the default sweep.
  assert.deepEqual(assignInverterPlan(tables, plan6, { axis: [[1, 1], [1, 1]] }), assignInverterPlan(tables, plan6));
});

test('an inverter line with a corner orders the blocks by station along it', () => {
  const tables = fullField(8, 6);
  const plan6 = planOf(...repeat(6, repeat(8, 28)));
  // L: along the front of the rows, then up the right-hand side
  const axis = [[-5, -5], [100, -5], [100, 70]];
  const nearest = ([x, y]) => (Math.abs(y + 5) <= Math.abs(x - 100) ? x + 5 : 105 + (y + 5));
  const { inverters, strings } = analyse(assignInverterPlan(tables, plan6, { axis }));
  assert.equal(inverters.size, 6);
  const stations = [...inverters].sort((a, b) => a[0] - b[0])
    .map(([, block]) => [...block].reduce((sum, { corners }) => sum + nearest(centre(corners)), 0) / block.size);
  assert.ok(stations.every((s, i) => !i || s > stations[i - 1]), `blocks along the line: ${stations.map(Math.round)}`);
  for (const { tables: held } of strings.values()) assert.ok(held.size <= 2);
});

/** Distance from a point to the segment a–b. */
function segmentDistance([x, y], [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

for (const [name, axis] of [
  ['drawn down the site', [[39, 20], [39, 5]]],
  ['drawn up the site', [[39, 5], [39, 20]]],
  ['drawn along the rows', [[10, 18], [70, 18]]],
]) {
  test(`a plan smaller than the layout takes the tables nearest the inverter line (${name})`, () => {
    // 5 rows of six 2P × 11 tables (about 78 × 37 m); 2 inverters × 4 × 22 modules fill 8 tables.
    const tables = fullField(5, 6, 11);
    const output = assignInverterPlan(tables, planOf(repeat(4, 22), repeat(4, 22)), { axis });
    assert.deepEqual([output.target, output.placed], [176, 176]);
    const kept = new Set(output.tables.map(({ id }) => id));
    const distance = ({ corners }) => segmentDistance(centre(corners), axis);
    const farthestKept = Math.max(...tables.filter(({ id }) => kept.has(id)).map(distance));
    const nearestDropped = Math.min(...tables.filter(({ id }) => !kept.has(id)).map(distance));
    assert.ok(farthestKept <= nearestDropped + 1e-9, `kept up to ${farthestKept.toFixed(1)} m, dropped from ${nearestDropped.toFixed(1)} m`);
    for (const { tables: held } of analyse(output).strings.values()) assert.equal(held.size, 1);
    // Inverter 1 is the block at the start of the line, inverter 2 follows along it.
    const { inverters } = analyse(output);
    const fromStart = (block) => [...block].reduce((sum, { corners }) => sum + Math.hypot(centre(corners)[0] - axis[0][0], centre(corners)[1] - axis[0][1]), 0) / block.size;
    assert.ok(fromStart(inverters.get(0)) < fromStart(inverters.get(1)));
  });

  test(`a plan larger than the layout still places every panel that fits with an inverter line (${name})`, () => {
    const tables = fullField(2, 3, 11);
    const output = assignInverterPlan(tables, planOf(repeat(4, 22), repeat(4, 22)), { axis });
    assert.deepEqual([output.target, output.placed], [176, 132]);
    assert.equal(output.tables.length, 6);
  });
}

test('continuous rows lay each string along one level of the row', () => {
  // Row mode: one-column tables of two modules each, touching along the row.
  const columns = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 30; c++) columns.push(makeTable(c * (MW + 0.02), r * PITCH, 1, 2, r));
  const output = assignInverterPlan(columns, planOf(repeat(6, 10), repeat(6, 10)));
  assert.equal(output.placed, 120);
  for (const { modules } of analyse(output).strings.values()) {
    assert.equal(levelsOf(modules).size, 1);
    const xs = modules.map(({ corners }) => centre(corners)[0]).sort((a, b) => a - b);
    assert.ok(xs.at(-1) - xs[0] < 10 * (MW + 0.02));
  }
});

test('a plan larger than the layout keeps the panels that fit, with one incomplete string', () => {
  const tables = fullField(1, 3);
  const output = assignInverterPlan(tables, planOf([28, 28], [28, 28]));
  assert.deepEqual([output.target, output.placed], [112, 84]);
  const counts = [...analyse(output).strings.values()].map(({ modules }) => modules.length).sort((a, b) => a - b);
  assert.deepEqual(counts, [28, 28, 28]);
  const short = assignInverterPlan(tables, planOf([20, 30, 40]));
  assert.equal(short.placed, 84);
  const sizes = { '0:0': 20, '0:1': 30, '0:2': 40 };
  const incomplete = [...analyse(short).strings].filter(([id, { modules }]) => modules.length < sizes[id]);
  assert.equal(incomplete.length, 1);
  assert.equal(assignInverterPlan([], plan).placed, 0);
});

test('a layout larger than the plan leaves whole tables at the end of the sweep, not holes in tables', () => {
  const tables = fullField(4, 4);
  const output = assignInverterPlan(tables, planOf(repeat(5, 28), repeat(5, 28)));
  assert.deepEqual([output.target, output.placed], [280, 280]);
  assert.equal(output.tables.length, 10);
  for (const table of output.tables) assert.equal(table.modules.length, 28);
  const kept = output.tables.find(({ id }) => id === tables[0].id) || output.tables[0];
  const source = tables.find(({ id }) => id === kept.id);
  assert.strictEqual(kept.corners, source.corners);
  assert.strictEqual(kept.modules[0], source.modules[0]);
  assert.equal(source.modules.length, 28);
});

test('allocation is deterministic and fast for a large plant', () => {
  const tables = fullField(40, 27);                                   // 1080 tables, 30 240 modules
  const big = planOf(...repeat(54, repeat(20, 28)));
  const first = assignInverterPlan(tables, big);
  const start = performance.now();
  const again = assignInverterPlan(tables, big);
  const elapsed = performance.now() - start;
  assert.deepEqual([...again.assignments], [...first.assignments]);
  assert.equal(again.placed, 30_240);
  assert.ok(elapsed < 250, `${elapsed.toFixed(1)} ms`);
});

/* ── edits ───────────────────────────────────────────────────────────── */

const editPlan = planOf([28, 28], [28, 28]);

test('manual moves retain per-module electrical membership when the geometry keys change', () => {
  const base = fullField(1, 4);
  const id = base[1].id;
  const { tables } = applyEdits(base, moveTables(emptyEdits(), [id], [7, 9]));
  const original = assignInverterPlan(base, editPlan);
  const output = assignEditedInverterPlan(base, tables, editPlan);
  assert.equal(output.placed, 112);
  const shifted = output.tables.find((table) => table.id === id);
  assert.deepEqual(shifted.corners, tables[1].corners);
  assert.notDeepEqual(shifted.modules.map(({ key }) => key), base[1].modules.map(({ key }) => key));
  assert.deepEqual(shifted.modules.map(({ key }) => output.assignments.get(key)),
    base[1].modules.map(({ key }) => original.assignments.get(key)));
});

test('deleting a table leaves its strings vacant without moving assignments to other tables', () => {
  const base = fullField(1, 4);
  const original = assignInverterPlan(base, editPlan);
  const { tables } = applyEdits(base, deleteTables(emptyEdits(), [base[0].id]));
  const output = assignEditedInverterPlan(base, tables, editPlan);
  assert.deepEqual([output.target, output.placed], [112, 84]);
  for (const [key, membership] of output.assignments) assert.deepEqual(membership, original.assignments.get(key));
  assert.equal(output.tables.length, 3);
});

test('copies fill only vacant strings, whole and nearest first', () => {
  const base = fullField(2, 4);
  const big = planOf(repeat(4, 28), repeat(4, 28));
  const { edits: withCopy } = copyTables(emptyEdits(), [base[7].id], [0, 20]);
  assert.deepEqual(assignEditedInverterPlan(base, applyEdits(base, withCopy).tables, big), assignInverterPlan(base, big));

  const original = assignInverterPlan(base, big);
  const membershipOf = (table) => original.assignments.get(table.modules[0].key);
  // Delete a table from each row, then copy one table next to the second row.
  const removed = [base[0], base[7]];
  const { tables } = applyEdits(base, deleteTables(withCopy, removed.map(({ id }) => id)));
  const output = assignEditedInverterPlan(base, tables, big);
  assert.deepEqual([output.target, output.placed], [224, 224 - 28]);
  const copy = output.tables.at(-1);
  assert.equal(copy.modules.length, 28);
  const memberships = new Set(copy.modules.map(({ key }) => output.assignments.get(key)));
  assert.equal(memberships.size, 1);
  assert.deepEqual([...memberships][0], membershipOf(removed[1]));
});

test('copies split vacant strings only when no whole string fits', () => {
  const base = fullField(1, 3);
  const { tables } = applyEdits(base, deleteTables(copyTables(emptyEdits(), [base[2].id], [0, 20]).edits, [base[0].id]));
  const halves = planOf([14, 14, 14, 14, 14, 14]);
  const output = assignEditedInverterPlan(base, tables, halves);
  assert.equal(output.placed, 84);
  const odd = planOf([20, 20, 20, 24]);
  const partial = assignEditedInverterPlan(base, tables, odd);
  assert.equal(partial.placed, inverterPlanPanelCount(odd));
});

test('inverter colours remain distinct and deterministic when assignments exceed the initial palette', () => {
  const colors = Array.from({ length: 20 }, (_, index) => inverterColor(index));
  assert.equal(new Set(colors).size, colors.length);
  assert.equal(inverterColor(12), colors[12]);
});
