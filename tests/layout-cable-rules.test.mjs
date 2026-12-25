import test from 'node:test';
import assert from 'node:assert/strict';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';
import { foreignMetres, tableIndex } from '../assets/js/tools/layout/cable-clearance.js';

/* The rules of the automatic DC cables: never under the table of another string, straight with
   right angles, + and − together, around zones and buildings, no cable without a proper way. */

const box = (id, x, y, w, h) => ({ id, corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
const turn = (deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return ([x, y]) => [x * c - y * s, x * s + y * c]; };
const size = (line) => line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
const inside = (ring, [x, y]) => ring.reduce((c, a, i) => { const b = ring[(i + 1) % ring.length]; return (a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
const along = (line, step = 0.1) => line.slice(1).flatMap((b, i) => { const a = line[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * (k + 0.5) / n, a[1] + (b[1] - a[1]) * (k + 0.5) / n]); });

/** Rows of tables 16 × 4 m, 0.5 m apart, two strings each; leapfrog ends both at the same side. */
function park({ rows = 5, cols = 4, gap = 0.5, pitch = 8, leap = false, skip = () => false, place = (p) => p } = {}) {
  const tables = [], strings = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (skip(r, c)) continue;
    const id = `${r}-${c}`, x = c * (16 + gap), y = r * pitch, table = box(id, x, y, 16, 4);
    tables.push({ ...table, corners: table.corners.map(place) });
    for (const v of [1, 3]) strings.push({
      key: `${id}/${v}`, inverter: 0, tables: [id],
      positive: { tableId: id, point: place([x + 0.6, y + v]) }, negative: { tableId: id, point: place([x + (leap ? 1.7 : 15.4), y + v]) },
    });
  }
  return { tables, strings };
}
function check({ tables, strings }, options, { back = (p) => p, slants = false } = {}) {
  const inverters = options.inverters, runs = routeStringCables({ tables, strings, ...options }), index = tableIndex(tables, options), lines = [];
  for (const string of strings) for (const kind of ['positive', 'negative']) {
    assert.ok(runs.has(string.key), `${string.key} has a way`);
    const line = [string[kind].point, ...runs.get(string.key)[kind], inverters.get(string.inverter)], flat = line.map(back);
    assert.ok(foreignMetres(line, index, new Set(string.tables)) < 0.01, `${string.key} ${kind} under another table: ${JSON.stringify(flat)}`);
    if (!slants) flat.slice(1).forEach((p, i) => assert.ok(Math.min(Math.abs(p[0] - flat[i][0]), Math.abs(p[1] - flat[i][1])) < 1e-5, `${string.key} ${kind} square to the rows`));
    flat.slice(2, -1).forEach((p, i) => {                       // no step: a short piece between two runs the same way
      const [a, b, c] = [flat[i], flat[i + 1], p], d = flat[i + 3];
      if (Math.hypot(c[0] - b[0], c[1] - b[1]) < 1) assert.ok((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) <= 1e-6, `${string.key} ${kind} zigzags`);
    });
    lines.push({ string, kind, line, flat });
  }
  return lines;
}

test('no automatic cable under the table of another string, no zigzag: daisy chain and leapfrog, any inverter place, turned rows', () => {
  for (const leap of [false, true]) for (const degrees of [0, 23]) for (const at of [[67, 13], [33, 14.5], [-3, 30], [40, 6], [24, 10]]) {
    const place = turn(degrees), back = turn(-degrees);
    check(park({ leap, place }), { inverters: new Map([[0, place(at)]]) }, { back });
  }
});

test('gaps too narrow for a cable are passed round the row ends', () => {
  const field = park({ gap: 0.05, rows: 4 });
  for (const { line, string } of check(field, { inverters: new Map([[0, [28, 35]]]) })) for (const [x, y] of along(line)) {
    const row = Math.floor(y / 8), between = x > 0 && x < 64.15 && y - 8 * row < 4 && row >= 0 && row < 4;
    assert.ok(!between || row === Number(string.tables[0][0]), `${string.key} crosses a row at ${x}, ${y}`);
  }
});

test('+ and − of a string share the way outside their table', () => {
  for (const leap of [false, true]) {
    const lines = check(park({ leap }), { inverters: new Map([[0, [67, 14]]]) });
    for (let i = 0; i < lines.length; i += 2) {
      const [plus, minus] = [lines[i], lines[i + 1]], table = [plus.string.positive.point[0] - 0.6, plus.string.positive.point[0] + 15.4];
      const out = (line) => along(line).filter(([x, y]) => x < table[0] || x > table[1] || Math.abs(y - plus.string.positive.point[1]) > 4);
      const near = (p, line) => line.slice(1).some((b, k) => { const a = line[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)); return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1])) < 1e-6; });
      assert.ok(out(plus.line).every((p) => near(p, minus.line)), `${plus.string.key}: one pair`);
      assert.ok(Math.abs(size(plus.line) - size(minus.line)) <= 15);
    }
  }
});

test('cables go round zones, substations and batteries', () => {
  const zone = [[30, 6], [44, 6], [44, 18], [30, 18]], battery = [[67, 20], [70, 20], [70, 26], [67, 26]];
  const lines = check(park({ skip: (r, c) => (r === 1 || r === 2) && (c === 1 || c === 2) }), { inverters: new Map([[0, [68.5, 30]]]), blocks: [zone, battery] });
  for (const { line, string } of lines) for (const p of along(line)) assert.ok(!inside(zone, p) && !inside(battery, p), `${string.key} at ${p}`);
});

test('an inverter inside a zone or under a table is still reached', () => {
  check(park(), { inverters: new Map([[0, [70, 14]]]), blocks: [[[68, 10], [72, 10], [72, 18], [68, 18]]] });
  const field = park(), lines = check(field, { inverters: new Map([[0, [40, 19.5]]]) });    // under table 2-2, near its upper edge
  for (const { line, string } of lines) if (string.tables[0] !== '2-2') assert.ok(line.at(-2)[1] > 20, `${string.key} comes in by the nearest side`);
});

test('a string closed in on every side is left without a cable, never sent under others', () => {
  const tables = [box('in', 0, 0, 10, 4), box('n', -2, 4.1, 14, 4), box('s', -2, -4.1, 14, 4), box('w', -4.2, -4.1, 4.1, 12.2), box('e', 10.1, -4.1, 4.1, 12.2)];
  const runs = routeStringCables({ tables, inverters: new Map([[0, [30, 2]]]), strings: [{ key: 's', inverter: 0, positive: { tableId: 'in', point: [1, 2] }, negative: { tableId: 'in', point: [9, 2] } }] });
  assert.equal(runs.has('s'), false);
});

test('the modules of a continuous row are one structure', () => {
  const tables = [0, 1, 2].flatMap((r) => Array.from({ length: 40 }, (_, i) => box(`${r}-${i}`, i * 1.02, r * 8, 1, 4)));
  const strings = [0, 1, 2].flatMap((r) => [0, 20].map((i) => ({
    key: `${r}-${i}`, inverter: 0, tables: Array.from({ length: 20 }, (_, k) => `${r}-${i + k}`),
    positive: { tableId: `${r}-${i}`, point: [i * 1.02 + 0.5, r * 8 + 1] }, negative: { tableId: `${r}-${i + 19}`, point: [(i + 19) * 1.02 + 0.5, r * 8 + 1] },
  })));
  for (const { flat } of check({ tables, strings }, { continuous: true, inverters: new Map([[0, [44, 10]]]) })) assert.ok(flat.length <= 5, 'along the row, out at its end');
});

test('the strings of a table leave it by the same end and share an aisle, also in the open', () => {
  // the last row stops 30 m short of the inverter: into the aisle at the end of the table, not on in two lines
  const field = park({ rows: 3, skip: (r, c) => r === 0 && c > 1 });
  for (const inverter of [[67, 13], [67, 6]]) for (const { flat, string } of check(field, { inverters: new Map([[0, inverter]]) })) {
    if (!string.key.startsWith('0-1')) continue;
    const open = flat.slice(1).filter((p, i) => Math.abs(p[1] - flat[i][1]) < 1e-6 && Math.min(p[1], flat[i][1]) < 4).map((p) => Math.max(p[0]));
    assert.ok(open.every((x) => x < 32.5 + 3), `${string.key} runs on in the open to ${open}`);
  }
  const leap = check(park({ leap: true, rows: 3, cols: 1 }), { inverters: new Map([[0, [8, 30]]]) });
  const side = new Map();
  for (const { flat, string } of leap) for (const [x] of flat) {
    const out = x < 0 ? 'west' : x > 16 ? 'east' : null;
    if (out) assert.equal(side.get(string.tables[0]) ?? out, out, `${string.key} by the other end`), side.set(string.tables[0], out);
  }
});

test('beside a slanted site edge the cables stay square to the rows while that is not much longer', () => {
  const field = park({ rows: 4, cols: 2 }), site = [[-6, -6], [44, -6], [52, 34], [-6, 34]];
  check(field, { inverters: new Map([[0, [35, 14]]]), sites: [site] });       // check() fails on any oblique run
});

test('an inverter under a long continuous row is reached from both sides, not round the row', () => {
  const tables = [0, 1, 2].flatMap((r) => Array.from({ length: 120 }, (_, i) => box(`${r}-${i}`, i * 1.02, r * 8, 1, 4)));
  const strings = [0, 2].map((r) => ({ key: `${r}`, inverter: 0, tables: Array.from({ length: 14 }, (_, k) => `${r}-${53 + k}`),
    positive: { tableId: `${r}-53`, point: [53 * 1.02 + 0.5, r * 8 + 1] }, negative: { tableId: `${r}-66`, point: [66 * 1.02 + 0.5, r * 8 + 1] } }));
  for (const { line, string } of check({ tables, strings }, { continuous: true, inverters: new Map([[0, [61, 9.5]]]) })) assert.ok(size(line) < 25, `${string.key}: ${size(line).toFixed(0)} m`);
});

test('on a plot with a notch no cable leaves the plot while there is a way on it', () => {
  const site = [[0, 0], [40, 0], [40, 90], [0, 90], [0, 34], [12, 34], [12, 20], [0, 20]];   // the notch lies off the middle of the long way down
  const tables = [box('a', 4, 70, 20, 4), box('b', 4, 78, 20, 4), box('c', 4, 6, 20, 4)];
  const strings = ['a', 'b'].map((id, k) => ({ key: id, inverter: 0, tables: [id], positive: { tableId: id, point: [4.6, 72 + 8 * k] }, negative: { tableId: id, point: [5.7, 72 + 8 * k] } }));
  for (const { line, string } of check({ tables, strings }, { sites: [site], inverters: new Map([[0, [3, 12]]]) })) for (const p of along(line)) assert.ok(inside(site, p), `${string.key} at ${p}`);
});

test('a cable goes down in the column of the gap it passes, without a step beside it', () => {
  // the gap of the next row lies 1 m beside the column of the inverter
  const tables = [box('a', 0, 16, 16, 4), box('b', -8.25, 8, 16, 4), box('c', 8.25, 8, 16, 4)];
  const strings = [{ key: 'a', inverter: 0, tables: ['a'], positive: { tableId: 'a', point: [0.6, 18] }, negative: { tableId: 'a', point: [15.4, 18] } }];
  for (const { flat } of check({ tables, strings }, { inverters: new Map([[0, [7, 4]]]) })) assert.ok(flat.length <= 5, JSON.stringify(flat));
});

test('roads that bend back are crossed more than once before a cable leaves the plot', () => {
  const site = [[40.8, 48.8], [116.3, -1], [53.1, -96.7], [-22.4, -46.9]];
  const roads = [{ points: [[111.1, 4.7], [-14.2, 32.3]], width: 4 }, { points: [[101.4, -89.2], [59.6, 51.4]], width: 6 }, { points: [[94.1, 22], [-11.9, -20.6], [10.3, -19.2], [20, -90.3]], width: 3 }];
  const rows = [22.3, 24.8, 27.3, ...Array.from({ length: 12 }, (_, i) => -8 - 2.5 * i)], tables = rows.map((y, i) => box(`${i}`, 31.7, y, 32, 2.1));
  const strings = [0, 1, 2].map((i) => ({ key: `${i}`, inverter: 0, tables: [`${i}`], positive: { tableId: `${i}`, point: [32.2, rows[i] + 1] }, negative: { tableId: `${i}`, point: [63.2, rows[i] + 1] } }));
  for (const { line, string } of check({ tables, strings }, { sites: [site], roads, inverters: new Map([[0, [60.2, rows[9] + 1]]]) }, { slants: true })) for (const p of along(line)) assert.ok(inside(site, p), `${string.key} at ${p}`);
});
