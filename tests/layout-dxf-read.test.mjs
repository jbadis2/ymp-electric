import { test } from 'node:test';
import assert from 'node:assert/strict';
import { landArea, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { importDxf, parseUnderlay, replaceUnderlay, systemsFor } from '../assets/js/tools/layout/dxf-import.js';
import { GRIDS } from '../assets/js/tools/layout/systems.js';

const E0 = 397100, N0 = 4335100;
const doc = (ents, { header = [], blocks = [], tables = [], objects = [] } = {}) => [
  0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', ...header, 0, 'ENDSEC',
  ...(tables.length ? [0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', ...tables, 0, 'ENDTAB', 0, 'ENDSEC'] : []),
  0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...ents, 0, 'ENDSEC',
  ...(objects.length ? [0, 'SECTION', 2, 'OBJECTS', ...objects, 0, 'ENDSEC'] : []), 0, 'EOF'].join('\n') + '\n';
const lw = (v, { closed = 1, layer = 'B', x = E0, y = N0 } = {}) => [0, 'LWPOLYLINE', 8, layer, 90, v.length, 70, closed, ...v.flatMap(([a, b, bulge]) => [10, x + a, 20, y + b, ...(bulge ? [42, bulge] : [])])];
const line = (a, b, layer = 'B', x = E0, y = N0) => [0, 'LINE', 8, layer, 10, x + a[0], 20, y + a[1], 11, x + b[0], 21, y + b[1]];
const block = (name, ents) => [0, 'BLOCK', 8, '0', 2, name, 70, 0, 10, 0, 20, 0, ...ents, 0, 'ENDBLK', 8, '0'];
const insert = (name, more = [], layer = 'B') => [0, 'INSERT', 8, layer, 2, name, 10, E0, 20, N0, ...more];
const layer = (name, flags = 0, colour = 7) => [0, 'LAYER', 2, name, 70, flags, 62, colour];
const read = (...args) => { const r = importDxf(doc(...args), 'test.dxf'); assert.equal(r.error, undefined); return r.underlay; };
const ring = (l) => { const out = []; for (let i = 0; i < l[2].length; i += 2) out.push([l[2][i], l[2][i + 1]]); return out; };
/** The lines of an underlay in metres from (E0, N0). */
const metres = (u) => u.lines.map((l) => ring(l).map((p) => { const [e, n] = wgsToEgsa(...p); return [e - E0, n - N0]; }));
const area = (p) => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const SQUARE = [[0, 0], [200, 0], [200, 150], [0, 150]];

test('no vertex is taken away and the area is right to 0.01 m²', () => {
  const v = [[0, 0], [60, 0.0009], [120, 0], [120, 90], [60, 90.002], [0, 90]];
  const u = read([...lw(v), ...lw([[0, 0], [60, 0.015], [120, 0]], { closed: 0 })]);
  assert.deepEqual(u.lines.map(([, closed, ll]) => [closed, ll.length / 2]), [[1, 6], [0, 3]]);
  metres(u)[0].forEach(([x, y], i) => { near(x, v[i][0], 1e-5); near(y, v[i][1], 1e-5); });
  near(landArea(ring(u.lines[0])), area(v), 0.001);
});

test('HATCH: polylines, lines, arcs, ellipses and a spline as boundaries, holes too', () => {
  const edges = (...list) => [92, 1, 93, list.length, ...list.flat()];
  const u = read([
    0, 'HATCH', 8, 'H', 10, 0, 20, 0, 2, 'SOLID', 70, 1, 71, 0, 91, 2,
    92, 2, 72, 1, 73, 1, 93, 2, 10, E0, 20, N0, 42, 1, 10, E0 + 20, 20, N0, 42, 1,                     // a circle from two bulges
    ...edges([72, 1, 10, E0 + 5, 20, N0, 11, E0 + 9, 21, N0], [72, 1, 10, E0 + 9, 20, N0, 11, E0 + 9, 21, N0 + 3], [72, 1, 10, E0 + 9, 20, N0 + 3, 11, E0 + 5, 21, N0]),
    97, 0, 75, 0, 76, 1, 98, 0,
    0, 'HATCH', 8, 'H', 10, 0, 20, 0, 2, 'SOLID', 70, 1, 71, 0, 91, 3,
    ...edges([72, 2, 10, E0 + 50, 20, N0, 40, 10, 50, 0, 51, 180, 73, 1], [72, 1, 10, E0 + 40, 20, N0, 11, E0 + 60, 21, N0]),
    ...edges([72, 3, 10, E0 + 100, 20, N0, 11, 10, 21, 0, 40, 0.5, 50, 0, 51, 360, 73, 1]),
    ...edges([72, 4, 94, 3, 73, 0, 74, 0, 95, 8, 96, 4, 40, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 40, 1, 10, E0 + 150, 20, N0, 10, E0 + 150, 20, N0 + 40, 10, E0 + 180, 20, N0 + 40, 10, E0 + 180, 20, N0],
      [72, 1, 10, E0 + 180, 20, N0, 11, E0 + 150, 21, N0]),
    97, 0, 75, 0, 76, 1, 98, 0,
  ]);
  assert.deepEqual(u.missing, {});
  assert.deepEqual(u.lines.map((l) => l[1]), [1, 1, 1, 1, 1]);
  const areas = metres(u).map(area);
  [Math.PI * 100, 6, Math.PI * 50, Math.PI * 50, 720].forEach((want, i) => near(areas[i], want, 0.06, `boundary ${i}`));
});

test('SOLID, 3DFACE and MLINE are drawn; what cannot be is counted by type', () => {
  const four = (type) => [0, type, 8, 'F', 10, E0, 20, N0, 11, E0 + 9, 21, N0, 12, E0 + 9, 22, N0 + 9, 13, E0, 23, N0 + 9];
  const u = read([...lw(SQUARE), ...four('3DFACE'), ...four('SOLID'),
    0, 'REGION', 8, 'R', 0, 'REGION', 8, 'R', 0, '3DSOLID', 8, 'R', ...insert('NOWHERE'), ...insert('MAP')],
  { blocks: [0, 'BLOCK', 8, '0', 2, 'MAP', 70, 4, 10, 0, 20, 0, 1, 'map.dwg', 0, 'ENDBLK', 8, '0'] });
  assert.deepEqual(u.missing, { REGION: 2, '3DSOLID': 1, BLOCK: 1, XREF: 1 });
  const [, face, solid] = metres(u);
  near(area(face), 81, 1e-3);
  assert.equal(u.lines[1][1], 2, 'a face is not offered as a boundary');
  assert.equal(solid.length, 4);
  const spot = (x) => [11, E0 + x, 21, N0, 12, 1, 22, 0, 13, 0, 23, 1, 74, 1, 41, 0.5, 75, 0, 74, 1, 41, -0.5, 75, 0];
  const wall = metres(read([0, 'MLINE', 8, 'W', 2, 'STANDARD', 40, 1, 70, 1, 71, 1, 72, 2, 73, 2, 10, E0, 20, N0, ...spot(0), ...spot(50)]));
  assert.deepEqual(wall.map((l) => l.map((p) => p.map((v) => Math.round(v * 1e4) / 1e4 + 0))), [[[0, 0.5], [50, 0.5]], [[0, -0.5], [50, -0.5]]]);
});

test('blocks that hold their own definitions are not reported as missing', () => {
  const u = read(insert('T'), { blocks: block('T', line([0, 0], [5, 5], '0', 0, 0)) });
  assert.deepEqual(u.missing, {});
  assert.equal(u.lines.length, 1);
});

test('blocks: arrays of any size, and names in any letter case', () => {
  const many = read(insert('T', [70, 150, 71, 2, 44, 3, 45, 7]), { blocks: block('T', line([0, 0], [1, 1], '0', 0, 0)) });
  assert.equal(many.lines.length, 300);
  const [x, y] = metres(many).map((l) => l[0]).reduce((a, b) => (b[0] + b[1] > a[0] + a[1] ? b : a));
  near(x, 149 * 3, 1e-4); near(y, 7, 1e-4);
  assert.equal(read(insert('tree'), { blocks: block('TREE', line([0, 0], [1, 1], '0', 0, 0)) }).lines.length, 1);
});

test('what stands in a block on a frozen layer goes with that layer, and invisible entities are left out', () => {
  const u = read([...lw(SQUARE), ...insert('T', [], 'OLD')], { tables: [...layer('OLD', 1), ...layer('IN')], blocks: block('T', line([0, 0], [5, 5], 'IN', 0, 0)) });
  assert.deepEqual(u.layers.map((l) => [l.name, l.off]).sort(), [['B', false], ['OLD', true]]);
  const hidden = read([...lw(SQUARE), 0, 'LINE', 8, 'B', 60, 1, 10, E0, 20, N0, 11, E0 + 3, 21, N0]);
  assert.equal(hidden.lines.length, 1);
});

test('a file without its end: refused when nothing is whole, otherwise without the half entity and marked', () => {
  const whole = doc([...line([0, 0], [9, 9]), ...lw([...SQUARE, [-20, 80]])]);
  const cutAt = whole.lastIndexOf(`\n10\n${E0 - 20}`);
  const { underlay } = importDxf(whole.slice(0, cutAt + 1));
  assert.equal(underlay.cut, true);
  assert.equal(underlay.lines.length, 1, 'the half plot is not there');
  assert.equal(importDxf(doc(lw([...SQUARE, [-20, 80]])).slice(0, cutAt - 60)).error, 'cut');
  assert.equal(importDxf(whole).underlay.cut, false);
});

test('a polyline with fewer vertices than it declares is left out and counted', () => {
  const short = lw([...SQUARE, [-20, 80]]);
  short.splice(-4);
  const u = read([...line([0, 0], [9, 9]), ...short]);
  assert.deepEqual([u.lines.length, u.broken], [1, 1]);
});

test('curves stay within 1 mm on the ground: circles, a scaled block, an ellipse and a spline', () => {
  const circle = (r, x = E0) => [0, 'CIRCLE', 8, 'C', 10, x, 20, N0, 40, r];
  const u = read([...circle(5000), ...circle(3, E0 + 50), ...insert('C', [41, 100, 42, 100]), 0, 'ELLIPSE', 8, 'C', 10, E0, 20, N0, 11, 80, 21, 0, 40, 0.25, 41, 0, 42, 2 * Math.PI],
    { blocks: block('C', [0, 'CIRCLE', 8, '0', 10, 0, 20, 0, 40, 1]) });
  const [big, small, scaled, ellipse] = metres(u);
  const sag = (p, r, x) => Math.max(...p.map(([a, b], i) => { const [c, d] = p[(i + 1) % p.length]; return r - Math.hypot((a + c) / 2 - x, (b + d) / 2); }));
  for (const [p, r, x] of [[big, 5000, 0], [small, 3, 50], [scaled, 100, 0]]) { const s = sag(p, r, x); assert.ok(s > 0 && s < 0.00102, `${r}: ${s}`); }
  near(area(ellipse), Math.PI * 80 * 20, 0.35);
  for (const [i, [a, b]] of ellipse.entries()) {
    const [c, d] = ellipse[(i + 1) % ellipse.length], x = (a + c) / 2, y = (b + d) / 2;
    // the distance from the ellipse, from its implicit equation
    const f = (x / 80) ** 2 + (y / 20) ** 2 - 1, g = Math.hypot((2 * x) / 6400, (2 * y) / 400);
    assert.ok(Math.abs(f) / g < 0.00105, `ellipse ${Math.abs(f) / g}`);
  }
  // a cubic Bézier as a spline, against its own formula
  const c = [[0, 0], [0, 40], [30, 40], [30, 0]];
  const s = metres(read([0, 'SPLINE', 8, 'C', 70, 8, 71, 3, 72, 8, 73, 4, 74, 0, ...[0, 0, 0, 0, 1, 1, 1, 1].flatMap((k) => [40, k]), ...c.flatMap(([x, y]) => [10, E0 + x, 20, N0 + y])]))[0];
  for (let k = 0; k <= 1000; k++) {
    const q = k / 1000, w = [(1 - q) ** 3, 3 * q * (1 - q) ** 2, 3 * q * q * (1 - q), q ** 3];
    const x = w.reduce((t, wi, i) => t + wi * c[i][0], 0), y = w.reduce((t, wi, i) => t + wi * c[i][1], 0);
    let d = Infinity;
    for (let i = 1; i < s.length; i++) {
      const [ax, ay] = s[i - 1], vx = s[i][0] - ax, vy = s[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
      d = Math.min(d, Math.hypot(ax + t * vx - x, ay + t * vy - y));
    }
    assert.ok(d < 0.00105, `spline ${d}`);
  }
});

test('old Greek code pages', () => {
  const upper = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ', name = 'ΟΡΙΟ ΓΗΠΕΔΟΥ';
  const source = doc([0, 'TEXT', 8, '0', 10, E0, 20, N0, 40, 1, 1, name], { header: [9, '$DWGCODEPAGE', 3, 'dos737'] });
  const bytes = Uint8Array.from([...source].map((c) => (upper.includes(c) ? 0x80 + upper.indexOf(c) : c.charCodeAt(0))));
  assert.equal(importDxf(bytes).underlay.texts[0][5], name);
});

test('the system is read from the drawing, and another one puts it exactly where it would have been', () => {
  const [E, N] = [646041.0033, 4465811.2628], at = (texts) => read([...lw(SQUARE, { x: E, y: N }), ...texts.flatMap((s, i) => [0, 'TEXT', 8, 'T', 10, E, 20, N + i, 40, 1, 50, 30, 1, s])]);
  const said = at(['WGS84 UTM 34N']), bare = at(['x']);
  assert.deepEqual([said.crs, said.by], ['utm34', 'text']);
  near(ring(said.lines[0])[0][0], 22.719153292, 1e-9);
  assert.deepEqual([bare.crs, bare.by], ['egsa', 'assumed']);
  assert.deepEqual(systemsFor(parseUnderlay(bare)), ['egsa', 'utm34', 'utm35']);
  const { underlay, move } = replaceUnderlay(parseUnderlay(bare), 'utm34');
  assert.deepEqual([underlay.crs, underlay.by], ['utm34', 'user']);
  underlay.lines[0][2].forEach((v, i) => near(v, said.lines[0][2][i], 5e-11, 'moved'));
  near(underlay.texts[0][4], said.texts[0][4], 0.02, 'the angle of a text');
  ring(bare.lines[0]).forEach((p, i) => assert.deepEqual(move(...p), ring(underlay.lines[0])[i]));
  const back = replaceUnderlay(underlay, 'egsa').underlay;
  back.lines[0][2].forEach((v, i) => near(v, bare.lines[0][2][i], 5e-11, 'and back'));
  // HTRS07 by its numbers alone
  const [e7, n7] = GRIDS.tm07.fromWgs(22.72, 40.33);
  assert.equal(read(lw(SQUARE, { x: Math.round(e7), y: Math.round(n7) })).crs, 'tm07');
});

test('a drawing stored by an older version opens as before, and says that its system was assumed', () => {
  const u = parseUnderlay({ v: 1, name: 'old.dxf', crs: 'egsa', layers: [{ name: 'B', off: false }], lines: [[0, 1, [23.5, 38.1, 23.51, 38.1, 23.51, 38.11]]], points: [], texts: [], hidden: [], opacity: 0.6, truncated: true });
  assert.deepEqual([u.crs, u.by, u.cut, u.opacity, u.missing, u.also], ['egsa', 'assumed', true, 0.6, {}, []]);
  assert.deepEqual(u.lines, [[0, 1, [23.5, 38.1, 23.51, 38.1, 23.51, 38.11]]]);
  assert.deepEqual(parseUnderlay(JSON.parse(JSON.stringify(u))), u);
});
