import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseElectrical, placeInverters, snapInverterToAxis } from '../assets/js/tools/layout/electrical.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';

const frame = localFrame(22.5, 39.6);
const ll = (x, y = 0) => frame.toLonLat(x, y);
const axis = (length) => [ll(0), ll(length)];
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const station = (point) => point && frame.toLocal(...point).map((value) => Math.round(value * 1e5) / 1e5)[0];

test('electrical data round-trips with independent coordinates and validates individual fields', () => {
  const points = [ll(0), ll(6)];
  const data = parseElectrical({
    axis: points, spacing: 3, placements: { 0: ll(2), bad: ll(1), 10000: ll(4) },
    trenches: [[points[0], points[0], points[1]], [[0, 100], points[0]], [points[0]]],
    acPoint: points[0], acTrenches: { 0: 0, 1: 1 }, dcModes: { '0:2': 'leapfrog', '1:0': 'chain', '1:2': 'invalid', '1:2:3': 'chain' },
    moduleLead: 1.1, visible: { dc: false },
  });
  assert.deepEqual(data, {
    axis: points, spacing: 3, placements: { 0: ll(2) }, trenches: [points],
    acPoint: points[0], acTrenches: { 0: 0 }, dcModes: { '0:2': 'leapfrog', '1:0': 'chain' }, dcEnds: {}, moduleLead: 1.1,
    visible: { inverters: true, dc: false, ac: true },
  });
  assert.deepEqual(parseElectrical(JSON.parse(JSON.stringify(data))), data);
  assert.notStrictEqual(data.axis[0], points[0]);
  assert.notStrictEqual(data.trenches[0][0], points[0]);
  assert.equal(parseElectrical(null).spacing, 2);
  // String ends: a point or a compass side, optionally swapped; anything else is dropped.
  assert.deepEqual(parseElectrical({ dcEnds: {
    '0:1': { at: points[1], swap: true }, '1:0': { side: 'W' }, '1:1': { side: 'E', swap: 'yes' },
    '2:0': { side: 'X' }, '2:1': { at: points[0], side: 'N' }, '2:2': { at: [500, 0] }, '0:1:2': { side: 'N' }, bad: { side: 'S' },
    '3:0': null, '3:1': { swap: true }, '3:2': {}, '3:3': { swap: false },
  } }).dcEnds, { '0:1': { at: points[1], swap: true }, '1:0': { side: 'W' }, '1:1': { side: 'E' }, '3:1': { swap: true } });
  assert.equal(parseElectrical({ axis: [points[0], points[0]], spacing: -1 }).axis, null);
});

test('automatic inverters are centered in local metres and respect capacity', () => {
  const regular = placeInverters(3, axis(14), 3, {}, frame);
  assert.deepEqual(regular.map(({ inverter, point }) => [inverter, station(point)]), [[0, 4], [1, 7], [2, 10]]);
  assert.ok(regular.every(({ tight }) => !tight));
  assert.equal(placeInverters(1, null, 2, {}, frame)[0].reason, 'axis');
});

test('an axis too short for the spacing spreads every inverter evenly along it, marked tight', () => {
  const narrow = placeInverters(4, axis(6), 3, {}, frame);
  assert.deepEqual(narrow.map(({ point }) => station(point)), [0, 2, 4, 6]);
  assert.ok(narrow.every(({ tight, reason }) => tight && !reason));
  // A 0.7 m line still shows both inverters, at its two ends.
  assert.deepEqual(placeInverters(2, axis(0.7), 2, {}, frame).map(({ point }) => station(point)), [0, 0.7]);
  // One inverter, or a line that exactly fits, keeps the chosen spacing.
  assert.equal(placeInverters(1, axis(0.5), 2, {}, frame)[0].tight, undefined);
  assert.deepEqual(placeInverters(3, axis(4), 2, {}, frame).map(({ point, tight }) => [station(point), !!tight]), [[0, false], [2, false], [4, false]]);
  // Pinned inverters stay; the others share what is left of the line.
  const pinned = placeInverters(3, axis(4), 3, { 1: ll(4) }, frame);
  assert.equal(station(pinned[1].point), 4);
  assert.equal(pinned[1].tight, undefined);
  const [a, b] = [station(pinned[0].point), station(pinned[2].point)];
  assert.ok(pinned[0].tight && pinned[2].tight);
  assert.ok(a >= 0 && b > a && b < 4);
  const gap = Math.min(b - a, 4 - b);
  assert.ok(gap > 1.3 && gap < 3, `spacing ${gap}`);
  near(b - a, 4 - b, 1e-6);
});

test('manual positions are kept and automatic positions respect spacing around them', () => {
  const locked = { 1: ll(7), 3: ll(9), 4: ll(13) };
  const layout = placeInverters(5, axis(16), 3, locked, frame);
  assert.deepEqual(layout.map(({ point }) => station(point)), [2, 7, 16, 9, 13]);
  const offAxis = ll(6, 8);
  assert.deepEqual(placeInverters(1, null, 2, { 0: offAxis }, frame)[0].point, offAxis);
  assert.deepEqual(placeInverters(1, axis(9), 2, { 0: offAxis }, frame)[0].point, offAxis);
});

test('trench snapping projects clicks in the local plane and clamps along a segment', () => {
  const line = [ll(0), ll(10, 10)];
  const projected = frame.toLocal(...snapInverterToAxis(ll(2, 6), line, frame));
  assert.ok(Math.abs(projected[0] - 4) < 1e-5);
  assert.ok(Math.abs(projected[1] - 4) < 1e-5);
  assert.deepEqual(snapInverterToAxis(ll(-1, -3), line, frame), line[0]);
  assert.deepEqual(snapInverterToAxis(ll(13, 12), line, frame), line[1]);
  assert.equal(snapInverterToAxis(ll(1), [], frame), null);
});

test('the print sheet draws electrical layers as vector geometry and keeps the selected map scale', () => {
  const data = {
    size: 'A4', orient: 'portrait',
    sites: [[ll(0), ll(100), ll(100, 100), ll(0, 100)]], zones: [], pv: [],
    tx: {
      sub: 'PV layout', dataHead: 'Data', rows: [], legendHead: 'Legend', legend: ['Site', 'Zone', 'Panels'],
      sourcesHead: 'Sources', sources: [], sourceNote: '', block: [['Project', 'Routing']],
      scaleLbl: 'Scale', stamp: 'Signature',
      inverter: 'Inverters', outlet: 'AC collector', trench: 'Trenches', dc: 'DC cable', ac: 'AC cable',
    },
  };
  const arc = [ll(12, 12), ll(30, 12), ll(30, 120)];
  const electrical = {
    inverters: [{ inverter: 0, point: arc[0], color: '#3878dc' }], outlet: arc.at(-1),
    trenches: [arc], dc: [{ inverter: 0, string: 0, kind: 'links', points: [ll(14, 17), ll(15, 17)] }],
    ac: [{ inverter: 0, points: arc }, { inverter: 1, points: [ll(10, 12), ...arc] }],
  };
  const sheet = renderSheet({ ...data, electrical });
  assert.equal(sheet.ratio, renderSheet(data).ratio);
  assert.doesNotMatch(sheet.svg, /<(?:image|canvas)\b/);
  for (const [layer, color] of [['trenches', '#993f16'], ['dc', '#865b15'], ['ac', '#7545aa']]) {
    const svg = sheet.svg.match(new RegExp(`<g data-layer="electrical-${layer}">(.+?)</g>`))?.[1];
    assert.ok(svg?.includes(`stroke="${color}"`));
    assert.match(svg, /<path d="M[^"]+L[^"]+" fill="none"/);
  }
  const circuits = [...sheet.svg.matchAll(/<g data-inverter="INV-([12])"><path d="([^"]+)"/g)];
  assert.deepEqual(circuits.map((match) => match[1]), ['1', '2']);
  assert.notEqual(circuits[0][2], circuits[1][2]);
  for (const text of ['INV-1', 'AC', 'Inverters', 'AC collector', 'Trenches', 'DC cable', 'AC cable']) {
    assert.ok(sheet.svg.includes(`>${text}</text>`), text);
  }
  const hidden = renderSheet({ ...data, electrical: { inverters: electrical.inverters } });
  assert.doesNotMatch(hidden.svg, /data-layer="electrical-|>AC cable<|>AC collector<|>Trenches</);
});
