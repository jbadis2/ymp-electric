import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { assignIds } from '../assets/js/tools/layout/edit.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { parseElectrical } from '../assets/js/tools/layout/electrical.js';
import { solveElectrical } from '../assets/js/tools/layout/electrical-layout.js';
import { assignInverterPlan } from '../assets/js/tools/inverter-plan.js';

const frame = localFrame(22.5, 39.6);
const plan = { inverters: [0, 1].map(() => ({ strings: [22, 22, 22, 22] })) };

/** Two adjacent sites, an optimal fill of 2P tables and the plan grouped along the axis (local metres). */
function project(height, axis, width = 60) {
  const sites = [
    [[0, 0], [width, 0], [width, height], [0, height]],
    [[width, 0], [2 * width, 0], [2 * width, height], [width, height]],
  ];
  const p = { ...DEFAULTS, align: 'opt', wp: 570, stack: 2 };
  const candidates = [];
  sites.forEach((site, si) => {
    for (const table of fill(site, [], p, [], sites).tables) candidates.push({ ...table, row: `${si}:${table.row}` });
  });
  assignIds(candidates);
  const allocation = assignInverterPlan(candidates, plan, { axis });
  const layout = { frame, allocation, result: { tables: allocation.tables } };
  const electrical = parseElectrical({ axis: axis.map(([x, y]) => frame.toLonLat(x, y)), spacing: 2 });
  return { layout, solution: solveElectrical({ project: electrical, plan, layout }) };
}

const local = (points) => points.map((point) => frame.toLocal(...point));
const boxOf = ({ corners }) => [
  Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])),
  Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1])),
];

/** Whether a polyline enters a box (beyond 1 cm), sampled every 5 cm. */
function entersBox(points, [x0, y0, x1, y1]) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.05));
    for (let k = 0; k <= steps; k++) {
      const x = ax + ((bx - ax) * k) / steps, y = ay + ((by - ay) * k) / steps;
      if (x > x0 + 0.01 && x < x1 - 0.01 && y > y0 + 0.01 && y < y1 - 0.01) return true;
    }
  }
  return false;
}

function assertRouted({ layout, solution }, label) {
  const tables = layout.result.tables.map((table) => ({ box: boxOf(table), keys: new Set(table.modules.map(({ key }) => key)) }));
  const inverters = solution.inverters.map(({ point }) => frame.toLocal(...point));
  assert.equal(solution.dc.length, 8, label);
  for (const route of solution.dc) {
    const name = `${label} INV-${route.inverter + 1} S${route.string + 1}`;
    assert.deepEqual(route.issues, [], name);
    assert.deepEqual(route.drawing.map(({ kind }) => kind).filter((kind) => kind !== 'return'), ['links', 'positive', 'negative'], name);
    for (const { kind, points, centre } of route.drawing) {
      const line = local(centre || points);
      // Square in the row frame, the stub into the inverter included.
      for (let i = 1; i < line.length; i++) {
        const du = Math.abs(line[i][0] - line[i - 1][0]), dv = Math.abs(line[i][1] - line[i - 1][1]);
        assert.ok(du < 0.01 || dv < 0.01, `${name}: ${kind} segment ${i} is diagonal`);
      }
      if (kind === 'positive' || kind === 'negative') {
        // Every conductor terminates at the inverter's centre.
        const [hx, hy] = local(points).at(-1), inverter = inverters[route.inverter];
        assert.ok(Math.hypot(hx - inverter[0], hy - inverter[1]) < 1e-3, `${name}: the ${kind} conductor ends at the inverter centre`);
        const end = line.at(-1);
        assert.ok(Math.hypot(end[0] - inverter[0], end[1] - inverter[1]) < 2.5, `${name}: the ${kind} conductor ends at its inverter`);
      } else {
        // Interconnections and returns stay at the tables, away from the inverters.
        for (const inverter of inverters) {
          assert.ok(line.every(([x, y]) => Math.hypot(x - inverter[0], y - inverter[1]) > 0.5), `${name}: ${kind} runs to an inverter`);
        }
      }
    }
    // The wiring runs under the string's own tables; nothing passes under another table,
    // and the home run leaves its own table straight out to the nearer edge.
    const own = tables.filter(({ keys }) => route.order.some((key) => keys.has(key)));
    for (const { kind, points, centre } of route.drawing) {
      for (const { box } of tables) {
        if (own.some((table) => table.box === box)) continue;
        assert.equal(entersBox(local(centre || points), box), false, `${name}: ${kind} enters another table`);
      }
    }
    for (const kind of ['positive', 'negative']) {
      const line = local(route.drawing.find((item) => item.kind === kind).centre);
      const out = line.findIndex((point) => !own.some(({ box }) => entersBox([point, point], box)));
      const inside = line.slice(out + 1).some((point, i) => own.some(({ box }) => entersBox([line[out + i], point], box)));
      assert.equal(inside, false, `${name}: the ${kind} home run runs on under its table`);
    }
  }
  assertLanes(solution);
  assertNoCrossings(solution, inverters);
  return inverters;
}

/** Whether segments p1–p2 and q1–q2 cross at a point inside both (touching ends do not count). */
function crossing(p1, p2, q1, q2) {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(q1, q2, p1), d2 = d(q1, q2, p2), d3 = d(p1, p2, q1), d4 = d(p1, p2, q2);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

/** Within 10 m of an inverter, no two of its DC conductors cross. */
export function assertNoCrossings(solution, inverters) {
  inverters.forEach((station, inverter) => {
    const segments = [];
    for (const route of solution.dc.filter((item) => item.inverter === inverter)) {
      for (const item of route.drawing) {
        const { kind, points, under = 0 } = item;
        if (kind !== 'positive' && kind !== 'negative') continue;
        // On the corridors: the return under the modules runs on the tables, above the ground.
        const line = local(points.slice(0, -1));
        for (let i = Math.max(1, under); i < line.length; i++) {
          const a = line[i - 1], b = line[i];
          if (Math.min(Math.hypot(a[0] - station[0], a[1] - station[1]), Math.hypot(b[0] - station[0], b[1] - station[1])) < 10) {
            segments.push({ a, b, item, name: `S${route.string + 1} ${kind}` });
          }
        }
      }
    }
    for (let i = 0; i < segments.length; i++) {
      for (let k = i + 1; k < segments.length; k++) {
        const p = segments[i], q = segments[k];
        assert.ok(p.item === q.item || !crossing(p.a, p.b, q.a, q.b), `INV-${inverter + 1}: ${p.name} crosses ${q.name}`);
      }
    }
  });
}

/** No two drawn home-run conductors share a stretch: each one keeps its own lane. */
function assertLanes(solution) {
  const segments = [];
  for (const route of solution.dc) {
    for (const { kind, points } of route.drawing) {
      if (kind !== 'positive' && kind !== 'negative') continue;
      // Up to the inverter's edge: inside it the conductors fan into its centre.
      const line = local(points.slice(0, -1));
      for (let i = 1; i < line.length; i++) segments.push({ a: line[i - 1], b: line[i], name: `INV-${route.inverter + 1} S${route.string + 1} ${kind}` });
    }
  }
  for (let i = 0; i < segments.length; i++) {
    const { a, b } = segments[i];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.05) continue;
    const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
    for (let k = i + 1; k < segments.length; k++) {
      const { a: c, b: d } = segments[k];
      const off = (p) => (p[0] - a[0]) * -uy + (p[1] - a[1]) * ux, at = (p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
      if (Math.abs(off(c)) > 0.02 || Math.abs(off(d)) > 0.02) continue;
      const shared = Math.min(length, Math.max(at(c), at(d))) - Math.max(0, Math.min(at(c), at(d)));
      assert.ok(shared < 0.05, `${segments[i].name} runs on top of ${segments[k].name} for ${shared.toFixed(2)} m`);
    }
  }
}

test('a single row with an inverter axis through the gap between two sites: both inverters at the row, all routes square', () => {
  for (const x of [57, 60, 63]) {
    for (const axis of [[[x, 30], [x, -5]], [[x, 30], [x, 10]], [[x, -12], [x, 0]]]) {
      const label = `axis ${JSON.stringify(axis)}`;
      const result = project(14, axis);
      const ys = result.layout.result.tables.flatMap(({ corners }) => corners.map((c) => c[1]));
      assert.ok(Math.max(...ys) - Math.min(...ys) < 6, `${label}: one row`);
      const inverters = assertRouted(result, label);
      // Each inverter sits on the axis where it comes closest to the row, not at its far end.
      const [a, b] = axis;
      const row = [Math.min(...ys), Math.max(...ys)];
      const closest = Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), (row[0] + row[1]) / 2));
      for (const [ix, iy] of inverters) {
        assert.ok(Math.abs(ix - x) < 1e-6, `${label}: on the axis`);
        assert.ok(Math.abs(iy - closest) <= 8, `${label}: inverter at ${iy.toFixed(1)}, row ${row.map((v) => v.toFixed(1))}`);
      }
      assert.ok(Math.abs(inverters[0][1] - inverters[1][1]) >= 2 - 1e-6, `${label}: inverters apart`);
    }
  }
});

test('an axis that stops short of the rows is joined to the corridors, and strings across rows keep their links', () => {
  for (const [height, axis, width] of [[40, [[57, 20], [57, 5]]], [40, [[63, 20], [63, 2]]], [20, [[40, 10], [40, 0]], 40]]) {
    const label = `site ${height} m, axis ${JSON.stringify(axis)}`;
    const result = project(height, axis, width);
    assertRouted(result, label);
  }
});
