import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, boxFits, fill } from '../assets/js/tools/layout/fill.js';
import { roadExclusions } from '../assets/js/tools/layout/road-junctions.js';
import { fromRoad } from '../assets/js/tools/layout/road-align.js';
import { createTerrain } from '../assets/js/tools/layout/terrain.js';

const SITE = [[-130, -110], [125, -118], [140, 60], [95, 120], [-120, 112]], CLEAR = 1.5;
const ROADS = {
  across: [[[5, -130], [5, 130]]], slanted: [[[-18, -130], [28, 130]]], diagonal: [[[-75, -130], [75, 130]]],
  bends: [[[-20, -130], [-20, -30], [25, 30], [25, 130]]], along: [[[-150, 3], [150, 3]]],
  crossing: [[[5, -130], [5, 130]], [[-150, 3], [150, 3]]], two: [[[-25, -130], [-25, 130]], [[35, -130], [35, 130]]],
  deadEnd: [[[-150, 3], [10, 3]]], bothWays: [[[-150, 0], [0, 0], [0, 130]]],
};
const ALIGNMENTS = { grid: { align: 'grid' }, free: { align: 'free' }, opt: { align: 'opt' }, custom: { align: 'custom', tableSizes: [28, 20, 12] }, rows: { tableMode: 'row' } };
const params = (more) => ({ ...DEFAULTS, pitch: 8.5, tilt: 25, setback: 4, roadAlign: true, ...more });
const roadsOf = (lines) => lines.map((points) => ({ points, width: 5, offset: CLEAR }));
const place = (p, lines, ground = null, zones = []) => fill(SITE, zones, p, roadsOf(lines), [SITE], true, ground);
const panels = ({ tables }) => tables.reduce((sum, { modules }) => sum + modules.length, 0);

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const meet = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
const toSegment = (p, a, b) => {
  const d = [b[0] - a[0], b[1] - a[1]], s = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
  return Math.hypot(p[0] - a[0] - s * d[0], p[1] - a[1] - s * d[1]);
};
/** Metres between a table and the asphalt. */
function distance(corners, asphalt) {
  let least = Infinity;
  for (const ring of asphalt) ring.forEach((a, i) => corners.forEach((c, k) => {
    const b = ring[(i + 1) % ring.length], d = corners[(k + 1) % 4];
    least = Math.min(least, meet(a, b, c, d) ? 0 : Math.min(toSegment(a, c, d), toSegment(c, a, b)));
  }));
  return least;
}
const box = ({ corners }) => [corners[0][0], corners[0][1], corners[2][0], corners[2][1]];

/** The tables that have room to stand nearer to the road: `by` metres, and all the way to its clearance. */
const farther = (tables, asphalt, wide, setback, by = 0.02) => besideCrossing(tables, asphalt).filter(({ corners }) => distance(corners, asphalt) > CLEAR + by
  && [-by, by].some((d) => {
    const all = Math.sign(d) * (distance(corners, asphalt) - CLEAR), [a0, b0, a1, b1] = box({ corners });
    if (!boxFits([a0 + all, b0, a1 + all, b1], SITE, setback, [], 0, [])) return false;
    const moved = corners.map(([x, y]) => [x + d, y]), others = tables.filter((other) => other.corners !== corners).map(box), [u0, v0, u1, v1] = box({ corners: moved });
    return distance(moved, asphalt) < distance(corners, asphalt) - by / 2 && boxFits([u0, v0, u1, v1], SITE, setback, [], 0, wide)
      && !others.some(([a, b, c, e]) => a < u1 && c > u0 && b < v1 && e > v0);
  }));
/** The tables that have the road next to them along their row, with no other table between. */
function besideCrossing(tables, asphalt, reach = 12) {
  const boxes = tables.map(box);
  return tables.filter((_, i) => [-1, 1].some((dir) => {
    const [u0, v0, u1, v1] = boxes[i], next = (from) => boxes.reduce((least, [a, b, c, d]) => {
      const gap = dir > 0 ? a - from : from - c;
      return d > v0 + 1e-6 && b < v1 - 1e-6 && gap > -1e-6 ? Math.min(least, gap) : least;
    }, reach);
    const from = dir > 0 ? u1 : u0, end = from + dir * next(from), [a, b] = dir > 0 ? [from, end] : [end, from];
    return b - a > 0.01 && distance([[a, v0], [b, v0], [b, v1], [a, v1]], asphalt) === 0;
  }));
}

/** The roads with their clearance, as boxFits takes them. */
const boxesOf = (roads) => roadExclusions(roads, [SITE], true).map((ring) => {
  const us = ring.map(([u]) => u), vs = ring.map(([, v]) => v);
  return { ring, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
});

for (const [name, lines] of Object.entries(ROADS)) test(`panels stand at the clearance of the road: ${name}`, () => {
  const roads = roadsOf(lines), asphalt = roadExclusions(roads.map((road) => ({ ...road, offset: 0 })), [SITE], true);
  const wide = boxesOf(roads);
  for (const [kind, options] of Object.entries(ALIGNMENTS)) {
    const p = params(options), layout = place(p, lines), beside = besideCrossing(layout.tables, asphalt), plain = panels(place({ ...p, roadAlign: false }, lines));
    if (!['along', 'deadEnd'].includes(name)) assert.ok(beside.length >= 20, `${kind}: ${beside.length} beside the road`);
    const off = [...farther(layout.tables, asphalt, wide, p.setback), ...beside.filter(({ corners }) => distance(corners, asphalt) < CLEAR - 0.01)];
    assert.equal(off.length, 0, `${kind}: ${off.map(({ corners }) => `${distance(corners, asphalt).toFixed(3)} at ${corners[0].map((x) => x.toFixed(1))}`)}`);
    if (!['along', 'deadEnd'].includes(name)) assert.ok(beside.filter(({ corners }) => Math.abs(distance(corners, asphalt) - CLEAR) < 0.02).length >= beside.length * 0.9, kind);
    for (const { corners } of layout.tables) assert.ok(boxFits(box({ corners }), SITE, p.setback, [], 0, wide), `${kind} ${corners}`);
    // rows stay whole: nothing overlaps, one front line for each row
    const lineOf = new Map();
    for (const { row, corners } of layout.tables) assert.ok(Math.abs((lineOf.get(row) ?? lineOf.set(row, corners[0][1]).get(row)) - corners[0][1]) < 1e-3);
    const sorted = layout.tables.map(box).sort((s, t) => s[1] - t[1]);
    sorted.forEach((s, i) => { for (let k = i + 1; k < sorted.length && sorted[k][1] < s[3] - 1e-6; k++) assert.ok(sorted[k][0] >= s[2] - 1e-6 || sorted[k][2] <= s[0] + 1e-6, `${kind}: overlap`); });
    assert.ok(panels(layout) > plain * 0.95, `${kind}: ${panels(layout)} instead of ${plain}`);
  }
});

test('a road along the rows has the first row of both sides at its clearance', () => {
  for (const options of Object.values(ALIGNMENTS)) {
    const { tables } = place(params(options), ROADS.along), fronts = tables.map(({ corners }) => corners[0][1]), backs = tables.map(({ corners }) => corners[2][1]);
    assert.ok(Math.abs(Math.min(...fronts.filter((v) => v > 3)) - (3 + 2.5 + CLEAR)) < 1e-5);
    assert.ok(Math.abs(Math.max(...backs.filter((v) => v < 3)) - (3 - 2.5 - CLEAR)) < 1e-5);
  }
});

test('past the end of a road the rows of both sides stay in one line with one pitch', () => {
  const { tables } = place(params(), ROADS.deadEnd), fronts = [...new Set(tables.map(({ corners }) => corners[0][1].toFixed(4)))].map(Number).sort((a, b) => a - b);
  for (let i = 1; i < fronts.length; i++) assert.ok(Math.abs(fronts[i] - fronts[i - 1] - 8.5) < 1e-3, String(fronts));
});

test('a row keeps one line on both sides of a road that cuts it, however the other roads lie', () => {
  const crossings = [ROADS.crossing, ROADS.bothWays, ROADS.slanted, ROADS.bends, [ROADS.slanted[0], [[-150, 0], [150, 7]]], [[[-150, -2], [0, 2], [8, 130]]]];
  for (const lines of crossings) for (const options of Object.values(ALIGNMENTS)) {
    const p = params(options), { tables, geom } = place(p, lines), fronts = [...new Set(tables.map(({ corners }) => corners[0][1].toFixed(4)))].map(Number).sort((a, b) => a - b);
    for (let i = 1; i < fronts.length; i++) {
      const step = fronts[i] - fronts[i - 1];
      // only where a road along the rows separates two groups of rows may the step be another one
      assert.ok(step > geom.a, `rows ${step.toFixed(2)} m apart`);
    }
  }
});

test('a road that only grazes the end of a row leaves no hole inside the row', () => {
  const lines = [[[-60, -130], [-60, 130]], [[-150, 0], [150, 7]]];
  for (const options of Object.values(ALIGNMENTS)) {
    const p = params(options), { tables } = place(p, lines), rows = new Map(), own = p.tableMode === 'row' ? p.gapMod : p.gapTable;
    for (const table of tables) if (box(table)[0] > -60) rows.set(table.row, [...(rows.get(table.row) || []), box(table)]);
    for (const row of rows.values()) {
      row.sort((s, t) => s[0] - t[0]);
      for (let i = 1; i < row.length; i++) assert.ok(row[i][0] - row[i - 1][2] < own + 1e-6, `${row[i][0] - row[i - 1][2]} m at ${row[i]}`);
    }
  }
});

test('without a road, or with the option off, nothing changes', () => {
  for (const options of Object.values(ALIGNMENTS)) {
    const same = (a, b) => assert.deepEqual([a.tables, a.rows], [b.tables, b.rows]);
    same(place(params(options), []), place({ ...params(options), roadAlign: false }, []));
    const { roadAlign, ...before } = params(options);
    same(place(before, ROADS.slanted), place({ ...params(options), roadAlign: false }, ROADS.slanted));
  }
});

test('by slope too, and with a turned layout', () => {
  const z = Array.from({ length: 31 * 31 }, (_, i) => 5 * Math.sin((i % 31) / 4) + 0.3 * Math.floor(i / 31));
  const ground = { terrain: createTerrain([-160, -160, 160, 160], 30, 30, z), latitude: 40 };
  const asphalt = roadExclusions(roadsOf(ROADS.slanted).map((road) => ({ ...road, offset: 0 })), [SITE], true), wide = boxesOf(roadsOf(ROADS.slanted));
  for (const options of Object.values(ALIGNMENTS)) {
    const p = params({ ...options, autoPitch: true, terrainPitch: true }), { tables } = place(p, ROADS.slanted, ground), beside = besideCrossing(tables, asphalt);
    assert.equal(farther(tables, asphalt, wide, p.setback).length, 0);
    assert.ok(beside.filter(({ corners }) => Math.abs(distance(corners, asphalt) - CLEAR) < 1e-3).length >= beside.length * 0.95 && beside.length > 10);
  }
  const turned = place(params({ azimuth: 20 }), ROADS.across), plain = roadExclusions(roadsOf(ROADS.across).map((road) => ({ ...road, offset: 0 })), [SITE], true);
  assert.ok(turned.tables.filter(({ corners }) => Math.abs(distance(corners, plain) - CLEAR) < 1e-3).length >= 40);
});

test('between two roads both sides are at the road and the rest is in the middle', () => {
  const at = (sizes, more) => fromRoad({ a: 0, b: 25, left: true, right: true }, sizes, { width: (s) => s, gap: 1, fits: () => true, ...more });
  assert.deepEqual(at([5, 5, 5, 3]), [{ u: 0, size: 5 }, { u: 6, size: 5 }, { u: 16, size: 3 }, { u: 20, size: 5 }]);
  assert.deepEqual(at([5]), [{ u: 0, size: 5 }]);
  const fits = (u1, u2) => u2 <= 9.5;
  assert.deepEqual(fromRoad({ a: 0, b: 25, left: true, right: false }, [5, 5], { width: (s) => s, gap: 1, fits, shorter: (s) => (s > 3 ? [4, 3] : []) }), [{ u: 0, size: 5 }, { u: 6, size: 3 }]);
});

test('across a road narrower than the space between rows the pitch still holds', () => {
  const site = [[0, 0], [120, 0], [120, 90], [0, 90]], road = { points: [[-5, 40], [125, 40]], width: 3, offset: 0 };
  for (const align of ['grid', 'free', 'opt']) for (const pitch of [9, 12, 20]) {
    const p = { ...DEFAULTS, align, pitch, roadAlign: true }, { tables } = fill(site, [], p, [road]);
    const boxes = tables.map(({ corners }) => [Math.min(...corners.map(([x]) => x)), Math.max(...corners.map(([x]) => x)), Math.min(...corners.map(([, y]) => y))]);
    let least = Infinity;
    for (const a of boxes) for (const b of boxes) if (b[2] > a[2] + 1e-6 && Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.02) least = Math.min(least, b[2] - a[2]);
    assert.ok(least >= pitch - 1e-6, `${align} ${pitch}: ${least}`);
  }
});
