import test from 'node:test';
import assert from 'node:assert/strict';
import { besideStrings } from '../assets/js/tools/layout/string-lines.js';

const LON = 22.4, LAT = 39.6, KY = 111132, KX = 111320 * Math.cos((LAT * Math.PI) / 180);
const at = ([x, y]) => [LON + x / KX, LAT + y / KY];
const metres = ([lon, lat]) => [(lon - LON) * KX, (lat - LAT) * KY];
const turned = (degrees) => { const c = Math.cos((degrees * Math.PI) / 180), s = Math.sin((degrees * Math.PI) / 180); return ([x, y]) => [x * c - y * s, x * s + y * c]; };
/** One table 2P of 14 columns, its lower row on y = 0; the two ends of the string and their home runs. */
function park(rows, runs, degrees = 0) {
  const turn = turned(degrees), line = (points) => points.map((p) => at(turn(p)));
  return [
    ...rows.map((points, string) => ({ inverter: 0, string, kind: 'links', points: line(points) })),
    ...runs.map(({ string = 0, kind, points, room }) => ({ inverter: 0, string, kind, points: line(points), ...(room && { room }) })),
  ];
}
const row = (y, from = 0, to = 13) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => [(from + Math.sign(to - from) * i) * 1.154, y]);
const near = (a, b, text) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01, `${text || ''} ${a} for ${b}`);
const LOW = 0.8 / 1.154;

test('home runs that go straight off the table stay in line with the string: both ends on the left of a 2P table', () => {
  const dc = park([[...row(2.3), ...row(0, 13, 0)]], [
    { kind: 'positive', points: [[0, 2.3], [-1, 2.3], [-1, 9], [6, 9]] },
    { kind: 'negative', points: [[0, 0], [-1, 0], [-1, 9], [6, 9]] },
  ]);
  const drawn = besideStrings(dc);
  assert.equal(drawn.any, false);
  for (const route of dc) assert.equal(drawn.of(route), route);
});

test('a home run that goes back over its modules is drawn below the string line, at any azimuth', () => {
  for (const degrees of [0, 25, -35, 80]) {
    const dc = park([row(0)], [
      { kind: 'positive', points: [[0, 0], [16, 0], [16, 9], [20, 9]], room: [[1, 1], [2, 2], [3, 3]] },
      { kind: 'negative', points: [[15.002, 0], [16, 0], [16, 9], [20, 9]] },
    ], degrees);
    const drawn = besideStrings(dc), plus = drawn.of(dc[1]), turn = turned(-degrees);
    assert.equal(drawn.any, true);
    const points = plus.points.map((p) => turn(metres(p)));
    [[0, 0], [0, -LOW], [16, -LOW], [16, 9], [20, 9]].forEach((p, i) => near(points[i], p, `${degrees}°`));
    assert.equal(points.length, 5);
    assert.deepEqual(plus.room, [[Infinity, Infinity], [1, 1], [2, 2], [3, 3]]);
    assert.equal(drawn.of(dc[2]), dc[2]);
    near(metres(dc[1].points[1]), turned(degrees)([16, 0]), 'the measured route stays');
  }
});

test('a row drawn from the right or from the left gives the same side', () => {
  const dc = park([row(0), row(0, 13, 0).map(([x]) => [x, 20])], [
    { string: 0, kind: 'positive', points: [[0, 0], [16, 0], [16, 9]] },
    { string: 1, kind: 'positive', points: [[15.002, 20], [-1, 20], [-1, 9]] },
  ]);
  const drawn = besideStrings(dc);
  near(metres(drawn.of(dc[2]).points[1]), [0, -LOW]);
  near(metres(drawn.of(dc[3]).points[1]), [15.002, 20 - LOW]);
});

test('the rings follow the cables as drawn, one for each line that leaves the table there', () => {
  const dc = park([row(0)], [
    { kind: 'positive', points: [[0, 0], [16, 0], [16, 9]] },
    { kind: 'negative', points: [[15.002, 0], [16, 0], [16, 9]] },
  ]);
  const risers = [{ point: at([15.57, 0]) }, { point: at([16, 40]) }], rings = besideStrings(dc).rings(risers).map(metres);
  assert.equal(rings.length, 3);
  near(rings[0], [15.57, -LOW]);
  near(rings[1], [15.57, 0]);
  near(rings[2], [16, 40]);
});

test('a home run that ends on its own row comes back to the inverter', () => {
  const dc = park([row(0)], [{ kind: 'positive', points: [[0, 0], [18, 0]] }]);
  const points = besideStrings(dc).of(dc[1]).points.map(metres);
  [[0, 0], [0, -LOW], [18, -LOW], [18, 0]].forEach((p, i) => near(points[i], p));
});

test('a conductor keeps to the string line until it is off the table, then takes its lane', () => {
  const free = [Infinity, Infinity], dc = park([row(0)], [
    { kind: 'positive', points: [[0, 0], [16, 0], [16, 9]], room: [[1, 1], [2, 2]] },
    { kind: 'negative', points: [[15.002, 0], [16, 0], [16, 9]] },
  ]);
  const drawn = besideStrings(dc), plus = drawn.of(dc[1]);
  assert.deepEqual(drawn.room(dc[2]), [[0, 0], free]);
  assert.deepEqual(drawn.room(plus), [free, [1, 1], [2, 2]]);
  assert.deepEqual(drawn.room(plus, true), [[0.15, 0.15], [0.15, 0.15], [2, 2]]);
});
