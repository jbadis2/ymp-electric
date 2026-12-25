import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePoint, parsePointList } from '../assets/js/tools/layout/coord-text.js';
import { GRIDS } from '../assets/js/tools/layout/systems.js';

const list = (lines) => parsePointList(lines.join('\n'));
const lonLat = (r) => r.points.map((p) => [p.lon, p.lat]);
const E = 397100.12, N = 4335100.45;

test('a corner number is never read as a coordinate', () => {
  // 19 to 28 can be a longitude in Greece: "24 38.1 23.7"
  const at = Array.from({ length: 30 }, (_, i) => [23.7 + i / 1e4, 38.1 + (i % 7) / 1e4]);
  assert.deepEqual(lonLat(list(at.map(([lon, lat], i) => `${i + 1} ${lat} ${lon}`))), at);
  assert.deepEqual(lonLat(list(at.map(([lon, lat], i) => `${i + 1}\t${lon}\t${lat}`))), at);
});

test('the columns are chosen for the whole list, and a line that disagrees is named', () => {
  const lines = [`1 ${E} ${N}`, `2 ${N} ${E}`, `3 ${E} 335100.45`, `4 ${E + 9} ${N}`, `5 ${E + 9} ${N + 9}`, '6 38.1 23.7'];
  const r = list(lines);
  assert.equal(r.points.length, 3);
  assert.deepEqual(r.broken.map((b) => b.n), [2, 3, 6]);
  assert.equal(r.broken[0].text, lines[1]);
});

test('labels, numbering, brackets, heights and notes', () => {
  for (const line of [`X=${E} Y=${N}`, `X: ${E}, Y: ${N}`, `Κ1: ${E}, ${N}`, `Κ1 (${E}, ${N})`, `1. ${E} ${N}`, `E ${E} N ${N}`, `7 ${E} ${N} 125.30 πάσσαλος`, `${E} ${N} όριο 12.5`,
    '397100,12 4335100,45', '397100,12; 4335100,45', '397100,12, 4335100,45', `${N} ${E}`]) {
    const p = parsePoint(line);
    assert.ok(p, line);
    assert.deepEqual([p.lon, p.lat, p.sys], [...GRIDS.egsa.toWgs(E, N), 'egsa'], line);
  }
  for (const line of ['397.100,12 4.335.100,45', '397,100.12 4,335,100.45']) assert.equal(parsePoint(line), null, line);
});

test('the system: HTRS07 by its numbers, UTM by the heading, ΕΓΣΑ87 otherwise and marked as assumed', () => {
  const rows = [`${E} ${N}`, `${E + 9} ${N}`, `${E + 9} ${N + 9}`];
  assert.deepEqual([list(rows).sys, list(rows).by], ['egsa', 'assumed']);
  assert.deepEqual([list(['ΕΓΣΑ87', ...rows]).sys, list(['ΕΓΣΑ87', ...rows]).by], ['egsa', 'text']);
  const utm = list(['WGS84 / UTM zone 34N', ...rows]);
  assert.deepEqual([utm.sys, utm.by, utm.broken], ['utm34', 'text', []]);
  assert.deepEqual(lonLat(utm)[0], GRIDS.utm34.toWgs(E, N));
  const tm = parsePoint('470000.00 2222100.00');
  assert.deepEqual([tm.sys, tm.lon, tm.lat], ['tm07', ...GRIDS.tm07.toWgs(470000, 2222100)]);
});

test('degrees in every usual writing', () => {
  for (const line of ['38°07\'24.2"N 23°45\'12.5"E', 'N38°07\'24.2" E23°45\'12.5"', '38 07 24.2, 23 45 12.5', '38 07 24.2 23 45 12.5', '38.12338888889, 23.75347222222']) {
    const p = parsePoint(line);
    assert.ok(p && Math.abs(p.lat - 38.1233888889) < 1e-9 && Math.abs(p.lon - 23.7534722222) < 1e-9, `${line} ${JSON.stringify(p)}`);
  }
});
