import test from 'node:test';
import assert from 'node:assert/strict';
import { routeStringCables } from '../assets/js/tools/layout/cable-router.js';

// A table w × h metres at (x0, y0); rows along x.
const table = (id, x0, y0, w = 10, h = 4) => ({ id, corners: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]] });
const length = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const overTable = (tables, [x, y]) => tables.some(({ corners: c }) => x > c[0][0] + 0.05 && x < c[1][0] - 0.05 && y > c[0][1] + 0.05 && y < c[2][1] - 0.05);
const orthogonal = (points) => points.slice(1).every((p, i) => Math.abs(p[0] - points[i][0]) < 1e-6 || Math.abs(p[1] - points[i][1]) < 1e-6);

// three rows of two tables, 6 m pitch (2 m aisles), a 1 m gap between the two tables of a row
const field = () => [0, 6, 12].flatMap((y, r) => [table(`a${r}`, 0, y), table(`b${r}`, 11, y)]);

test('the shortest way: through the gap between tables, not around the field', () => {
  const tables = field();
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'b0', point: [11.5, 3.5] }, negative: { tableId: 'b0', point: [12.5, 3.5] } }];
  const inverter = [10.5, 20];                     // above the field, in line with the gap
  const runs = routeStringCables({ tables, strings, inverters: new Map([[0, inverter]]) }).get('s');
  const plus = [[11.5, 3.5], ...runs.positive, inverter];
  assert.ok(orthogonal(plus), 'square corners only');
  assert.ok(length(plus) < 20, `goes through the gap (${length(plus).toFixed(1)} m)`);
  for (let k = 1; k < plus.length; k++) {
    const a = plus[k - 1], b = plus[k];
    for (let t = 0.1; t < 1; t += 0.1) {
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (k > 1) assert.ok(!overTable(tables, p), `segment ${k} runs over a table at ${p}`);
    }
  }
});

test('+ and − share the route once both reach the aisle', () => {
  const tables = field();
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'a1', point: [0.5, 9.5] }, negative: { tableId: 'a1', point: [1.5, 9.5] } }];
  const runs = routeStringCables({ tables, strings, inverters: new Map([[0, [-3, 20]]]) }).get('s');
  assert.deepEqual(runs.positive.at(-1), runs.negative.at(-1));
  assert.ok(runs.negative.length <= runs.positive.length, 'the − runs on the line of the +');
  assert.equal(runs.positive[0][1], runs.negative[0][1], 'both stubs to the same aisle');
});

test('the cable stays inside the site when it can', () => {
  const tables = field();
  // the site leaves no room to the left of the field
  const site = [[-0.2, -3], [30, -3], [30, 25], [-0.2, 25]];
  const strings = [{ key: 's', inverter: 0, positive: { tableId: 'a0', point: [0.5, 0.5] }, negative: { tableId: 'a0', point: [1.5, 0.5] } }];
  const inverter = [25, 20];
  const runs = routeStringCables({ tables, sites: [site], strings, inverters: new Map([[0, inverter]]) }).get('s');
  assert.ok(runs.positive.every(([x]) => x > -0.2), 'never left of the site edge');
});

test('every route is about as short as the straight-corner distance', () => {
  const tables = field();
  const strings = ['a0', 'a1', 'a2'].map((id, r) => ({
    key: id, inverter: 0, positive: { tableId: id, point: [8.5, r * 6 + 3.5] }, negative: { tableId: id, point: [9.5, r * 6 + 3.5] },
  }));
  const result = routeStringCables({ tables, strings, inverters: new Map([[0, [10.5, 22]]]) });
  strings.forEach(({ key, positive: { point } }) => {
    const line = [point, ...result.get(key).positive, [10.5, 22]];
    const manhattan = Math.abs(10.5 - point[0]) + Math.abs(22 - point[1]);
    assert.ok(length(line) <= manhattan + 1.5, `${key}: ${length(line).toFixed(1)} m against ${manhattan} m`);
  });
});

test('a string exits through the facing table end when the inverter is beside it', () => {
  const positive = [9, 2], negative = [9.5, 2], inverter = [11, 2];
  const run = routeStringCables({
    tables: [table('a', 0, 0)],
    strings: [{ key: 's', inverter: 0, positive: { tableId: 'a', point: positive }, negative: { tableId: 'a', point: negative } }],
    inverters: new Map([[0, inverter]]),
  }).get('s');
  assert.equal(length([positive, ...run.positive, inverter]), 2);
  assert.equal(length([negative, ...run.negative, inverter]), 1.5);
});

test('equal-length routes follow the table edge before crossing the open aisle', () => {
  const positive = [2, 3.5], negative = [3, 3.5], inverter = [8, 7];
  const run = routeStringCables({
    tables: [table('a', 0, 0)],
    strings: [{ key: 's', inverter: 0, positive: { tableId: 'a', point: positive }, negative: { tableId: 'a', point: negative } }],
    inverters: new Map([[0, inverter]]),
  }).get('s');
  for (const [kind, start] of Object.entries({ positive, negative })) {
    const points = [start, ...run[kind], inverter];
    assert.ok(orthogonal(points));
    assert.equal(length(points), inverter[0] - start[0] + inverter[1] - start[1]);
    assert.ok(run[kind][0][1] > 4 && run[kind][0][1] < 4.2, 'run starts beside the table');
    assert.ok(run[kind][1][1] === run[kind][0][1], 'run stays beside the table until it lines up with the inverter');
  }
});

test('a cable in a gap follows the edge of the tables instead of the centre of the gap', () => {
  const tables = field();
  const positive = [9.5, 2], negative = [9, 2], inverter = [10.5, 20];
  const run = routeStringCables({
    tables,
    strings: [{ key: 's', inverter: 0, positive: { tableId: 'a0', point: positive }, negative: { tableId: 'a0', point: negative } }],
    inverters: new Map([[0, inverter]]),
  }).get('s');
  const points = [positive, ...run.positive, inverter];
  assert.equal(length(points), 19);
  assert.ok(points.some(([x, y], i) => {
    const next = points[i + 1];
    return x > 10 && x < 10.2 && next?.[0] === x && next[1] - y >= 12;
  }), 'long run beside the left row ends');
});

const signedRoadOffset = ([x, y], slope) => x - slope * y;
const pathFor = (runs, string, kind, inverters) => [string[kind].point, ...runs.get(string.key)[kind], inverters.get(string.inverter)];

function diagonalRoadField(slope) {
  const width = 5, halfWidthAtRow = width / 2 * Math.hypot(1, slope);
  const edge = halfWidthAtRow + Math.abs(slope) + 0.085;
  const tables = [], strings = [];
  for (let row = 0; row < 6; row++) {
    const y = row * 6;
    for (const [bank, x] of [['west', slope * y - edge - 22], ['east', slope * y + edge]]) {
      const id = `${bank}-${row}`;
      tables.push(table(id, x, y - 1, 22, 2));
      strings.push({
        key: id, inverter: row < 3 ? 0 : 1,
        positive: { tableId: id, point: [x + 0.54, y] },
        negative: { tableId: id, point: [x + 21.44, y] },
      });
    }
  }
  const inverters = new Map([13.6, 25.6].map((y, id) => [id, [slope * y + 4.4, y]]));
  const roads = [{ points: [[-6 * slope, -6], [36 * slope, 36]], width }];
  const parcel = [[-50, -6], [50, -6], [50, 36], [-50, 36]];
  const gap = halfWidthAtRow + 0.04;
  const split = [
    [[-50, -6], [-6 * slope - gap, -6], [36 * slope - gap, 36], [-50, 36]],
    [[-6 * slope + gap, -6], [50, -6], [50, 36], [36 * slope + gap, 36]],
  ];
  return { tables, strings, inverters, roads, parcel, split, halfWidthAtRow };
}

function runsAcrossRoad(points, slope, halfWidth) {
  const crossings = [];
  for (let i = 1; i < points.length; i++) {
    const a = signedRoadOffset(points[i - 1], slope), b = signedRoadOffset(points[i], slope);
    if (Math.min(a, b) >= halfWidth - 1e-6 || Math.max(a, b) <= -halfWidth + 1e-6) continue;
    assert.ok(Math.min(a, b) <= -halfWidth + 1e-6 && Math.max(a, b) >= halfWidth - 1e-6,
      'any passage into the pavement crosses straight from one bank to the other');
    assert.equal(points[i][1], points[i - 1][1], 'crosses along the more transverse grid direction');
    crossings.push(points[i][1]);
  }
  return crossings;
}

function crossesTable(a, b, { corners: [low, , high] }) {
  return low.every((min, axis) => Math.max(a[axis], b[axis]) > min + 1e-6
    && Math.min(a[axis], b[axis]) < high[axis] - 1e-6);
}

test('staggered tables share one crossing per inverter, including across split sites and tight verges', () => {
  for (const slope of [0.3, -0.56]) {
    const { tables, strings, inverters, roads, parcel, split, halfWidthAtRow } = diagonalRoadField(slope);
    const args = { tables, strings, inverters };
    const unconstrained = routeStringCables({ ...args, sites: [parcel] });
    for (const sites of [[parcel], split]) {
      const runs = routeStringCables({ ...args, sites, roads });
      assert.equal(runs.size, strings.length);
      const stations = [new Set(), new Set()];
      let total = 0, unconstrainedTotal = 0;
      for (const string of strings) for (const kind of ['positive', 'negative']) {
        const points = pathFor(runs, string, kind, inverters);
        assert.ok(orthogonal(points));
        const crossings = runsAcrossRoad(points, slope, halfWidthAtRow);
        assert.equal(crossings.length, string.key.startsWith('west') ? 1 : 0, `${string.key} ${kind}`);
        crossings.forEach((y) => stations[string.inverter].add(y));
        const unrelated = tables.filter(({ id }) => id !== string[kind].tableId);
        for (let i = 1; i < points.length; i++) {
          assert.ok(!unrelated.some((box) => crossesTable(points[i - 1], points[i], box)), `${string.key} ${kind} avoids other tables`);
        }
        total += length(points);
        unconstrainedTotal += length(pathFor(unconstrained, string, kind, inverters));
      }
      assert.deepEqual(stations.map((values) => values.size), [1, 1]);
      assert.notEqual([...stations[0]][0], [...stations[1]][0]);
      // The more oblique road adds some distance, but no trips around the far ends of the rows.
      // (Cables leave by the table ends, under the modules, so the steep stagger costs a little more.)
      const lengthLimit = slope === 0.3 ? 1.03 : 1.12;
      assert.ok(total <= unconstrainedTotal * lengthLimit, `${slope}: ${total.toFixed(2)} m vs ${unconstrainedTotal.toFixed(2)} m`);
    }
  }
});

test('a short route beyond the end of a road need not cross its pavement', () => {
  const tables = [table('west', -9, 5, 6, 2)];
  const string = { key: 's', inverter: 0, positive: { tableId: 'west', point: [-4, 6] }, negative: { tableId: 'west', point: [-5, 6] } };
  const inverters = new Map([[0, [4, 6]]]);
  const roads = [{ points: [[0, -20], [0, 4]], width: 3 }];
  const runs = routeStringCables({ tables, strings: [string], inverters, roads });
  assert.equal(length(pathFor(runs, string, 'positive', inverters)), 8);
  assert.equal(length(pathFor(runs, string, 'negative', inverters)), 9);
});

test('an inverter in the road is approached directly from each bank', () => {
  const tables = [table('west', -8, -1, 6, 2), table('east', 2, -1, 6, 2)];
  const strings = ['west', 'east'].map((key, i) => ({
    key, inverter: 0,
    positive: { tableId: key, point: [3 * (i ? 1 : -1), 0] },
    negative: { tableId: key, point: [4 * (i ? 1 : -1), 0] },
  }));
  const inverters = new Map([[0, [0, 5]]]);
  const roads = [{ points: [[0, -10], [0, 15]], width: 3 }];
  const runs = routeStringCables({ tables, strings, inverters, roads });
  for (const string of strings) for (const kind of ['positive', 'negative']) {
    const points = pathFor(runs, string, kind, inverters);
    const bank = points.at(-2);
    assert.equal(bank[1], 5);
    assert.ok(Math.abs(bank[0]) >= 1.5, 'the final approach begins outside the pavement');
    assert.ok(points.slice(0, -1).every(([x]) => Math.sign(x) === Math.sign(bank[0])));
  }
});
