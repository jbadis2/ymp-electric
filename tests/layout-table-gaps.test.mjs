import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill, tableGeom } from '../assets/js/tools/layout/fill.js';
import { assignIds, applyEdits, closeTables, emptyEdits, moveTables } from '../assets/js/tools/layout/edit.js';

const plot = [[0, 0], [80, 0], [80, 30], [0, 30]];
const notched = [[0, 0], [80, 0], [80, 30], [40.1, 30], [40.05, 0.5], [40, 30], [0, 30]];
const wall = [[40, -1], [40.2, -1], [40.2, 31], [40, 31]];
/** The least distance between neighbours of a row (azimuth 0: the row runs along x). */
function leastGap(tables) {
  let least = Infinity;
  for (const row of new Set(tables.map((tb) => tb.row))) {
    const spans = tables.filter((tb) => tb.row === row).map(({ corners }) => corners.map(([x]) => x)).map((xs) => [Math.min(...xs), Math.max(...xs)]).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++) least = Math.min(least, spans[i][0] - spans[i - 1][1]);
  }
  return least;
}

test('a thin zone or notch between two tables leaves them the gap that was asked', () => {
  for (const [site, zones] of [[notched, []], [plot, [wall]]]) for (const align of ['grid', 'free', 'opt', 'custom']) for (const gapTable of [0.5, 4]) {
    const p = { ...DEFAULTS, pitch: 8, setback: 0, keepout: 0, align, gapTable, ...(align === 'custom' && { tableSizes: [14, 28] }) };
    const { tables } = fill(site, zones, p);
    assert.ok(tables.length > 4);
    assert.ok(leastGap(tables) >= gapTable - 1e-6, `${align} ${gapTable}: ${leastGap(tables)}`);
  }
});

test('with panels along the road its clearance stays exact, also under a larger table gap', () => {
  const road = { points: [[40, -5], [40, 35]], width: 3, offset: 0.2 };
  const p = { ...DEFAULTS, pitch: 8, setback: 0, align: 'opt', gapTable: 5, roadAlign: true };
  const { tables } = fill(plot, [], p, [road]);
  assert.ok(Math.abs(leastGap(tables) - 3.4) < 1e-6);
});

test('a table moved closer than the fill allows says how much is left', () => {
  const p = { ...DEFAULTS, pitch: 8, align: 'free' }, { tables, geom } = fill(plot, [], p);
  assignIds(tables);
  const close = (edits) => { const r = applyEdits(tables, edits); return closeTables(r.tables, r.edited, p, geom.a); };
  const row = tables.filter((tb) => tb.row === tables[0].row);
  assert.deepEqual(close(emptyEdits()), { side: null, front: null });
  const beside = close(moveTables(emptyEdits(), [row[0].id], [0.4, 0]));
  assert.ok(Math.abs(beside.side - 0.1) < 1e-6 && beside.front === null, JSON.stringify(beside));
  const back = tables.find((tb) => tb.row !== tables[0].row), towards = Math.sign(tables[0].corners[0][1] - back.corners[0][1]);
  const front = close(moveTables(emptyEdits(), [back.id], [0, towards * 2]));
  assert.ok(Math.abs(front.front - (8 - tableGeom(p).a - 2)) < 1e-6, JSON.stringify(front));
  // a whole row pushed away from the others leaves nothing to report between its own tables
  assert.equal(close(moveTables(emptyEdits(), row.map(({ id }) => id), [0.3, 0])).side, null);
});

test('the tip of a road that only touches a row leaves the panels their gap', () => {
  const p = { ...DEFAULTS, pitch: 6, setback: 0, align: 'free', tableMode: 'row', gapMod: 0.5, roadAlign: true };
  for (let y = 10; y < 16; y += 0.1) {
    const { tables } = fill(plot, [], p, [{ points: [[70, 40], [30, y]], width: 3, offset: 0 }]);
    assert.ok(leastGap(tables) >= 0.5 - 1e-6, `${y.toFixed(1)}: ${leastGap(tables)}`);
  }
});
