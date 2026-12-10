import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDCRoutes } from '../assets/js/tools/layout/dc-routes.js';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const length = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const path = (route, kind) => route.paths.find((item) => item.kind === kind)?.points;
const drawn = (route, kind) => route.drawing.find((item) => item.kind === kind);

/** n modules of 1 m along x (0.02 m gaps), `stack` rows of 1 m deep, from (x0, y0). */
const table = (n, { x0 = 0.51, y0 = 0, stack = 1, string = 0, inverter = 0, prefix = '' } = {}) =>
  Array.from({ length: n * stack }, (_, i) => {
    const x = x0 + (i % n) * 1.02, y = y0 + Math.floor(i / n) * 1.02;
    return {
      inverter, string, key: `${prefix}${i + 1}`, point: [x + 0.49, y + 0.49],
      corners: [[x, y], [x + 0.98, y], [x + 0.98, y + 0.98], [x, y + 0.98]],
    };
  });

/** Whether a polyline enters a box (beyond 1 mm), sampled every 5 cm. */
function entersBox(points, [x0, y0, x1, y1]) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.05));
    for (let k = 0; k <= steps; k++) {
      const x = ax + ((bx - ax) * k) / steps, y = ay + ((by - ay) * k) / steps;
      if (x > x0 + 1e-3 && x < x1 - 1e-3 && y > y0 + 1e-3 && y < y1 - 1e-3) return true;
    }
  }
  return false;
}

// Cables under a module row run on its centreline; a leapfrog way back and the return
// conductor run on lines beside it, 8 % of the module row depth apart.
const SPREAD = 0.08 * 0.98;

/** Whether a polyline, after its first segment, enters a box. */
const leavesThenEnters = (points, box) => points.slice(2).some((point, i) => entersBox([points[i + 1], point], box));

test('a row string runs under the modules and both home runs leave together from the near end', () => {
  const modules = table(6);
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] }, modules, inverters: [{ inverter: 0, point: [0, -3] }], moduleLead: 1.5,
  });
  const box = [0.51, 0, 6.6, 0.98];
  const links = path(route, 'links');
  // Jumpers on the row centreline, one module pitch each.
  assert.deepEqual(new Set(links.map(([, y]) => +y.toFixed(6))), new Set([0.49]));
  near(route.lengths.links, 5 * 1.02);
  assert.equal(entersBox(links, box), true);
  // The pair starts under the module nearest the inverter, leaves straight out of the
  // nearer long edge and squares off to the inverter, never back under the table.
  const pair = path(route, route.exit);
  near(pair[0][0], 1);
  near(pair[0][1], 0.49);
  near(pair[1][0], 1);
  assert.ok(pair[1][1] < 0);
  assert.equal(leavesThenEnters(pair, box), false);
  for (let i = 1; i < pair.length; i++) {
    assert.ok(Math.abs(pair[i][0] - pair[i - 1][0]) < 1e-9 || Math.abs(pair[i][1] - pair[i - 1][1]) < 1e-9, 'orthogonal');
  }
  // The other conductor returns under the table on its own line, then shares the pair route.
  const back = drawn(route, 'return').points;
  assert.ok(back.slice(1).every(([, y]) => Math.abs(y - (0.49 - SPREAD)) < 1e-9));
  const other = path(route, route.exit === 'negative' ? 'positive' : 'negative');
  near(length(other) - length(pair), 5 * 1.02);
  assert.deepEqual(other.slice(-2), pair.slice(-2));
  // To buy: the return conductor and both home runs; the module leads span the jumpers.
  const { lengths } = route;
  near(lengths.links, length(links));
  near(lengths.extension, 0);
  near(lengths[route.exit], length(pair));
  near(lengths.return, length(back));
  near(lengths.return + lengths[route.exit === 'negative' ? 'positive' : 'negative'], length(other));
  near(route.purchased, lengths.extension + lengths.return + lengths.positive + lengths.negative);
  near(route.metres, route.purchased);
  near(route.longestLink, 1.02);
  assert.deepEqual(route.issues, []);
});

test('leapfrog goes out and back on two close lines under the row and reports a short declared lead', () => {
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] }, modules: table(6), inverters: [{ inverter: 0, point: [0, -3] }],
    modes: { '0:0': 'leapfrog' }, moduleLead: 1.5,
  });
  assert.deepEqual(route.order, ['1', '3', '5', '6', '4', '2']);
  const lines = new Set(path(route, 'links').map(([, y]) => +y.toFixed(6)));
  assert.deepEqual(lines, new Set([0.49, +(0.49 + SPREAD).toFixed(6)]));
  // Jumpers of two module pitches out and back, one pitch at the far end.
  near(route.lengths.links, 4 * 2.04 + 1.02 + SPREAD);
  near(route.longestLink, 2.04);
  assert.deepEqual(route.issues, ['lead-too-short']);
  // The 1.5 m leads reach one module but not two: each of the four long jumpers needs 0.54 m
  // of extension. Both home runs leave from adjacent end modules: no return conductor.
  near(route.lengths.extension, 4 * (2.04 - 1.5));
  near(route.lengths.return, 0);
  near(route.metres, route.lengths.extension + route.lengths.positive + route.lengths.negative);
  // Both string ends sit at the first two modules: the return is about one module long.
  const back = drawn(route, 'return').points;
  assert.ok(length(back) >= 1.02 && length(back) <= 1.02 + 2 * SPREAD + 1e-9);
  assert.equal(entersBox(back, [0.51, 0, 6.6, 0.98]), true);
});

test('a two-high table wires a U under both module rows and changes level inside the table end', () => {
  const modules = table(4, { stack: 2 });
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [8] }] }, modules, inverters: [{ inverter: 0, point: [-3, 4] }],
  });
  const box = [0.51, 0, 4.57, 2];
  const links = path(route, 'links');
  // Each module row on its centreline; the level change is a jumper inside the table at an end module.
  const ys = new Set(links.map(([, y]) => +y.toFixed(6)));
  assert.deepEqual(ys, new Set([0.49, 1.51]));
  assert.ok(links.every(([x, y]) => x > 0.51 && x < 4.57 && y > 0 && y < 2));
  const level = links.filter((point, i) => i && Math.abs(point[0] - links[i - 1][0]) < 1e-9);
  assert.equal(level.length, 1);
  near(Math.min(Math.abs(level[0][0] - 1), Math.abs(level[0][0] - 4.06)), 0);
  near(route.lengths.links, 6 * 1.02 + 1.02);
  // Both ends are at the other table end, so the two home runs leave together there,
  // straight out of the nearer edge and never back under the table.
  near(links[0][0], links.at(-1)[0]);
  assert.ok(Math.abs(links[0][0] - level[0][0]) > 3);
  assert.equal(leavesThenEnters(path(route, route.exit), box), false);
  assert.ok(drawn(route, 'return').points.every(([x, y]) => x >= 0.51 && x <= 4.57 && y >= 0 && y <= 2));
});

test('home runs follow the aisles and row ends around the tables to the inverter', () => {
  for (const azimuth of [0, 25]) {
    const p = { ...DEFAULTS, cols: 6, pitch: 6, azimuth };
    const { tables } = fill([[0, 0], [60, 0], [60, 40], [0, 40]], [], p);
    tables.forEach((item, i) => { item.id = `t${i}`; });
    const modules = [];
    const strings = [];
    tables.slice(0, 6).forEach((item, string) => {
      strings.push(item.modules.length);
      for (const module of item.modules) {
        const [a, , b] = module.corners;
        modules.push({ ...module, inverter: 0, string, table: item.id, point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
      }
    });
    const routes = buildDCRoutes({
      plan: { inverters: [{ strings }] }, modules, tables, inverters: [{ inverter: 0, point: [55, 20] }],
    });
    const [r0, r1] = [Math.cos(azimuth * Math.PI / 180), -Math.sin(azimuth * Math.PI / 180)];
    const toUV = ([x, y]) => [x * r0 + y * r1, y * r0 - x * r1];
    const boxes = tables.map(({ corners }) => {
      const uv = corners.map(toUV);
      return [Math.min(...uv.map((q) => q[0])), Math.min(...uv.map((q) => q[1])), Math.max(...uv.map((q) => q[0])), Math.max(...uv.map((q) => q[1]))];
    });
    for (const route of routes) {
      assert.deepEqual(route.issues, []);
      // Under its own table only: nothing passes under another table, and the home run
      // does not run on under its own table once it has left it.
      const own = boxes[route.string];
      for (const kind of ['positive', 'negative', 'links']) {
        const uv = path(route, kind).map(toUV);
        boxes.forEach((box, i) => {
          if (i !== route.string) assert.equal(entersBox(uv, box), false, `${kind} of ${route.string} enters another table`);
        });
      }
      const pair = drawn(route, 'pair').centre.map(toUV);
      assert.equal(leavesThenEnters(pair, own), false, `the home run of ${route.string} runs on under its table`);
      // Orthogonal in the row frame up to the stub to the inverter.
      for (let i = 1; i < pair.length - 1; i++) {
        const du = Math.abs(pair[i][0] - pair[i - 1][0]), dv = Math.abs(pair[i][1] - pair[i - 1][1]);
        assert.ok(du < 1e-6 || dv < 1e-6, `segment ${i} of string ${route.string} is not orthogonal`);
      }
      near(route.metres, route.lengths.extension + route.lengths.return + route.lengths.positive + route.lengths.negative);
    }
    // Two strings of the same row share the aisle in separate lanes.
    const shared = routes.flatMap((route) => drawn(route, 'pair').lanes).filter(({ count }) => count > 1);
    assert.ok(shared.length > 0);
    assert.ok(shared.every(({ offset, count }) => Math.abs(offset) <= (count - 1) / 2 + 1e-9));
  }
});

test('without a declared lead, jumpers within a table and to the next table across a small gap are not bought', () => {
  const trace = (modules) => buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] }, modules, inverters: [{ inverter: 0, point: [0, -3] }],
  })[0];
  const near1 = trace([...table(3), ...table(3, { x0: 0.51 + 3 * 1.02 + 0.5, prefix: 's' })]);
  near(near1.lengths.extension, 0);
  // Across a 2 m gap the jumper leaves the tables: all of it is extension cable.
  const far = trace([...table(3), ...table(3, { x0: 0.51 + 3 * 1.02 + 2, prefix: 's' })]);
  near(far.lengths.extension, 3.02);
  // A string on two table rows: the jumper between them goes through the corridors, all bought.
  const rows = trace([...table(3), ...table(3, { y0: 5, prefix: 's' })]);
  assert.ok(rows.lengths.extension > 5);
  near(rows.lengths.extension, rows.lengths.links - 4 * 1.02);
  assert.deepEqual([near1, far, rows].map(({ issues }) => issues), [[], [], []]);
});

test('strings keep their wiring groups, and incomplete strings have no drawn route', () => {
  const [complete, incomplete, unplaced] = buildDCRoutes({
    plan: { inverters: [{ strings: [2, 2] }, { strings: [1] }] },
    modules: [
      ...table(2), ...table(1, { y0: 3, string: 1, prefix: 's' }),
      ...table(1, { y0: 6, inverter: 1, prefix: 'u' }),
    ],
    inverters: [{ inverter: 0, point: [0, -2] }],
  });
  assert.deepEqual(complete.issues, []);
  assert.deepEqual([...complete.order].sort(), ['1', '2']);
  assert.equal(incomplete.expected, 2);
  assert.equal(incomplete.placed, 1);
  assert.deepEqual(incomplete.paths, []);
  assert.deepEqual(incomplete.drawing, []);
  assert.deepEqual(incomplete.issues, ['incomplete']);
  assert.deepEqual(unplaced.issues, ['no-inverter']);
  assert.deepEqual(unplaced.order, ['u1']);
  assert.deepEqual(unplaced.paths, []);
});

test('a single-module string runs both conductors from the module and an unconnected inverter still gets a route', () => {
  const [single] = buildDCRoutes({
    plan: { inverters: [{ strings: [1] }] }, modules: table(1), inverters: [{ inverter: 0, point: [1, -3] }],
  });
  assert.equal(single.lengths.links, 0);
  assert.deepEqual(path(single, 'positive'), path(single, 'negative'));
  near(single.metres, 2 * length(path(single, 'positive')));
  // Far beyond the reach of every corridor: a square stub from the nearest corridor.
  const [far] = buildDCRoutes({
    plan: { inverters: [{ strings: [3] }] }, modules: table(3), inverters: [{ inverter: 0, point: [400, -300] }],
  });
  assert.deepEqual(far.issues, []);
  assert.deepEqual(path(far, far.exit).at(-1), [400, -300]);
  assert.ok(Math.min(far.lengths.negative, far.lengths.positive) > Math.hypot(396, 300));
});

test('a chosen string end puts the + there and the home runs leave from it; swap, leapfrog and resets', () => {
  const run = (ends, extra = {}) => buildDCRoutes({
    plan: { inverters: [{ strings: [6] }] }, modules: table(6), inverters: [{ inverter: 0, point: [0, -3] }], ends, ...extra,
  })[0];
  const auto = run({});
  assert.equal(auto.endSource, 'auto');
  // Automatic: the pair leaves from the module nearest the inverter.
  near(path(auto, auto.exit)[0][0], 1);
  // East end: + under module 6, − at the far end brought back by the return conductor.
  const east = run({ '0:0': { side: 'E' } });
  assert.equal(east.endSource, 'user');
  assert.equal(east.exit, 'positive');
  assert.deepEqual(east.terminals, { positive: [6.1, 0.49], negative: [1, 0.49] });
  near(path(east, 'positive')[0][0], 6.1);
  near(east.lengths.return, 5.1 + SPREAD);
  // Leaving from the far end costs 2 × 5.1 m more home run.
  near(east.metres - auto.metres, 2 * 5.1);
  // Swapped: the − is at the chosen end and the + comes back on the return.
  const swapped = run({ '0:0': { side: 'E', swap: true } });
  assert.equal(swapped.exit, 'negative');
  assert.deepEqual(swapped.terminals, { positive: [1, 0.49], negative: [6.1, 0.49] });
  near(path(swapped, 'negative')[0][0], 6.1);
  // A clicked point picks the nearest valid end.
  const clicked = run({ '0:0': { at: [0.7, 2] } });
  assert.deepEqual(clicked.terminals, { positive: [1, 0.49], negative: [6.1, 0.49] });
  assert.equal(clicked.exit, 'positive');
  assert.deepEqual(clicked.ends.map(([x]) => x).sort((a, b) => a - b), [1, 6.1]);
  // Leapfrog: the − is the adjacent module at the same end, no return conductor.
  const leap = run({ '0:0': { side: 'E' } }, { modes: { '0:0': 'leapfrog' } });
  assert.deepEqual(leap.terminals, { positive: [6.1, 0.49], negative: [5.08, 0.49] });
  near(leap.lengths.return, 0);
  // Swap alone: the automatic end, with + and − exchanged; same cable, no reset.
  const flipped = run({ '0:0': { swap: true } });
  assert.equal(flipped.endSource, 'auto');
  assert.deepEqual(flipped.issues, []);
  assert.equal(flipped.exit, auto.exit === 'positive' ? 'negative' : 'positive');
  assert.deepEqual(flipped.terminals, { positive: auto.terminals.negative, negative: auto.terminals.positive });
  assert.deepEqual(path(flipped, flipped.exit), path(auto, auto.exit));
  near(flipped.metres, auto.metres);
  // A saved point far from the string no longer maps: automatic end, flagged.
  const reset = run({ '0:0': { at: [100, 100] } });
  assert.equal(reset.endSource, 'auto');
  assert.deepEqual(reset.issues, ['end-reset']);
  near(reset.metres, auto.metres);
});

test('on a two-high table the chosen side picks among the outer level ends', () => {
  const [route] = buildDCRoutes({
    plan: { inverters: [{ strings: [8] }] }, modules: table(4, { stack: 2 }), inverters: [{ inverter: 0, point: [-3, 4] }],
    ends: { '0:0': { side: 'N' } },
  });
  // Both back corners are as far north; the one nearer the inverter wins.
  assert.equal(route.endSource, 'user');
  assert.deepEqual(route.terminals.positive, [1, 1.51]);
  assert.equal(route.ends.length, 4);
  assert.deepEqual(route.issues, []);
});
