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

function render(options = {}) {
  const strokes = [], labels = [];
  const noop = () => {};
  const ctx = {
    save: noop, restore: noop, beginPath: noop, moveTo: noop, lineTo: noop, setLineDash: noop,
    arc: noop, fill: noop, fillRect: noop, strokeRect: noop, strokeText: noop,
    stroke() { strokes.push(this.strokeStyle); },
    fillText(label) { labels.push(label); },
  };
  drawElectricalOverlay(ctx, map, { data, ...options });
  return { strokes, labels };
}

test('the overview shows shared routes and inverter labels, with details for the selected string only', () => {
  const overview = render();
  assert.ok(overview.strokes.includes('#ffc768'));
  assert.equal(overview.strokes.filter((color) => color === '#ceadf3').length, 1);
  assert.ok(!overview.strokes.includes('#c8102e'));
  assert.ok(!overview.strokes.includes('#14213d'));
  assert.deepEqual(overview.labels, ['INV-1', 'INV-2']);

  const selected = render({ focus: selectionFocus(new Set(['0:0'])) });
  assert.ok(selected.strokes.includes('#c8102e'));
  assert.ok(!selected.strokes.includes('#14213d'));
  assert.ok(selected.labels.includes('+'));
  assert.ok(!selected.labels.includes('−'));

  const exported = render({ detail: true });
  assert.ok(!exported.strokes.includes('#ffc768'));
  assert.ok(exported.strokes.includes('#c8102e'));
  assert.ok(exported.strokes.includes('#14213d'));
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
