import test from 'node:test';
import assert from 'node:assert/strict';
import { drawElectricalOverlay } from '../assets/js/tools/layout/electrical-overlay.js';
import { selectionFocus } from '../assets/js/tools/layout/electrical-selection.js';

const map = {
  width: 120, height: 100,
  lonLatToScreen: (x, y) => [x, y],
  metresPerPixel: () => 0.1,
};
const points = [[10, 20], [30, 20]];
const data = {
  inverters: [{ inverter: 0, point: [30, 20] }, { inverter: 1, point: [55, 60] }],
  bundles: [{ points, count: 2 }],
  dc: [
    { inverter: 0, string: 0, kind: 'positive', points },
    { inverter: 1, string: 0, kind: 'negative', points: [[40, 60], [55, 60]] },
  ],
  ac: [
    { inverter: 0, points: [[30, 20], [55, 20], [55, 60], [90, 60]] },
    { inverter: 1, points: [[55, 60], [90, 60]] },
  ],
  terminals: [
    { inverter: 0, string: 0, polarity: 'positive', point: [10, 20] },
    { inverter: 1, string: 0, polarity: 'negative', point: [40, 60] },
  ],
};

function render({ view = map, ...options } = {}) {
  const strokes = [], labels = [], lines = [], boxes = [];
  const noop = () => {};
  let path = [];
  const ctx = {
    save: noop, restore: noop, setLineDash: noop, quadraticCurveTo: noop, arc: noop, fillRect: noop, strokeRect: noop, strokeText: noop,
    beginPath() { path = []; },
    moveTo(x, y) { path.push([[x, y]]); },
    lineTo(x, y) { path.at(-1).push([x, y]); },
    rect(x, y, w, h) { path.box = [x, y, x + w, y + h]; },
    fill() { if (path.box) boxes.push(path.box); },
    stroke() { strokes.push(this.strokeStyle); lines.push({ color: this.strokeStyle, alpha: this.globalAlpha, width: this.lineWidth, path }); },
    fillText(label) { labels.push(label); },
  };
  drawElectricalOverlay(ctx, view, { data, ...options });
  return { strokes, labels, lines, boxes };
}
const DC = '#f4f8f6', AC = '#ceadf3', AC_ON = '#8b3ff0', PLUS = '#f5324a', MINUS = '#16181b', ALERT = '#ff4d4d';

test('the overview shows shared routes and inverter labels, with details for the selected string only', () => {
  const overview = render();
  assert.ok(overview.strokes.includes(DC));
  assert.equal(overview.strokes.filter((color) => color === AC).length, 1);
  assert.ok(!overview.strokes.includes(PLUS));
  assert.ok(!overview.strokes.includes(MINUS));
  assert.deepEqual(overview.labels, ['INV-1', 'INV-2']);

  const selected = render({ focus: selectionFocus(new Set(['0:0'])) });
  assert.ok(selected.strokes.includes(PLUS));
  assert.ok(!selected.strokes.includes(MINUS));
  assert.ok(selected.labels.includes('+'));
  assert.ok(!selected.labels.includes('−'));

  const exported = render({ detail: true });
  assert.ok(!exported.strokes.includes(DC));
  assert.ok(exported.strokes.includes(PLUS));
  assert.ok(exported.strokes.includes(MINUS));
  assert.ok(exported.labels.includes('+') && exported.labels.includes('−'));
});

test('a selected manual string exposes its terminals before being assigned to an inverter', () => {
  const drawing = {
    manual: true, inverters: [], ac: [], bundles: [],
    dc: [{ inverter: null, string: 0, kind: 'links', points }],
    terminals: [{ inverter: null, string: 0, polarity: 'positive', point: points[0] }],
  };
  const overview = render({ data: drawing });
  assert.deepEqual(overview.labels, []);
  const selected = render({ data: drawing, focus: { size: 1, has: (inverter, string) => string === 0 } });
  assert.deepEqual(selected.labels, ['+']);
});

test('an inverter without an AC route has a loose end beside it, never a line toward the panel', () => {
  const drawing = { ...data, dc: [], bundles: [], ac: [], terminals: [], acMissing: [{ inverter: 0, points: [[30, 20], [90, 90]] }] };
  const { lines } = render({ data: drawing });
  const loose = lines.filter(({ color }) => color === AC);
  assert.equal(loose.length, 1);
  for (const [x, y] of loose[0].path.flat()) assert.ok(Math.hypot(x - 30, y - 20) < 25);
});

test('a selected string leaves the AC of its inverter at rest; the inverter itself lights it up', () => {
  const has = (inverter) => inverter === 0;
  assert.ok(!render({ focus: { size: 1, strings: true, has } }).strokes.includes(AC_ON));
  assert.ok(render({ focus: { size: 1, inverter: 0, has } }).strokes.includes(AC_ON));
});

test('+ and − of a selected string run side by side, from their terminals to the inverter', () => {
  const route = [[10, 50], [60, 50], [60, 80]];
  const drawing = {
    manual: true, bundles: [], ac: [], inverters: [{ inverter: 0, point: [60, 80] }],
    dc: [
      { inverter: 0, string: 0, kind: 'positive', points: route, lane: -0.05, spread: 0.05, room: 3 },
      { inverter: 0, string: 0, kind: 'negative', points: route, lane: 0.05, spread: 0.05, room: 3 },
    ],
    terminals: [],
  };
  const { lines } = render({ data: drawing, focus: { size: 1, strings: true, has: () => true } });
  const at = (color) => lines.find((line) => line.color === color).path[0];
  const middle = (line) => line.find(([x]) => x > 20 && x < 70)[1];
  const gap = Math.abs(middle(at(PLUS)) - middle(at(MINUS))), { width } = lines.find(({ color }) => color === PLUS);
  assert.ok(gap >= width, `${gap} px apart, ${width} px wide`);
  for (const color of [PLUS, MINUS]) assert.ok(Math.hypot(at(color).at(-1)[0] - 60, at(color).at(-1)[1] - 80) < 8);
});

test('a route outside the site keeps its full warning whatever is selected', () => {
  const drawing = { ...data, dc: [{ ...data.dc[0], issue: 'outside-site' }, data.dc[1]] };
  for (const focus of [undefined, { size: 1, has: (inverter) => inverter === 1 }, { size: 1, strings: true, has: (inverter) => inverter === 0 }]) {
    const { lines } = render({ data: drawing, focus });
    const warning = lines.findLast(({ color }) => color === ALERT);
    assert.equal(warning?.alpha, 1);
    // when the string itself is selected the warning stays wider than its conductor
    const conductor = lines.find(({ color, path }) => color === PLUS && path.length);
    if (conductor) assert.ok(warning.width > conductor.width);
  }
});

test('string names wait for a close view and never cover one another', () => {
  const stringLabels = Array.from({ length: 12 }, (_, string) => ({ inverter: 0, string, point: [20 + string * 6, 80] }));
  const drawing = { ...data, stringLabels };
  assert.deepEqual(render({ data: drawing, view: { ...map, metresPerPixel: () => 0.25 } }).labels, ['INV-1', 'INV-2']);
  const { labels, boxes } = render({ data: drawing });
  const names = labels.filter((label) => label.startsWith('STR'));
  assert.ok(names.length > 1 && names.length < 12);
  const pills = boxes.slice(-names.length);
  pills.forEach((a, i) => pills.slice(i + 1).forEach((b) => assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])));
});

test('an AC cable is still seen where a thick DC run takes the same way', () => {
  for (const mpp of [0.02, 0.1, 0.25, 0.6]) {
    const { lines } = render({ view: { ...map, metresPerPixel: () => mpp }, data: { ...data, bundles: [{ points: data.ac[0].points, count: 30 }] } });
    const dc = lines.findLastIndex(({ color }) => color === DC), core = lines[dc + 1];
    assert.equal(core.color, '#7a34d6');
    assert.ok(core.path.length && core.width >= 1 && core.width < lines[dc].width, `${mpp}: ${core.width} on ${lines[dc].width}`);
  }
});
