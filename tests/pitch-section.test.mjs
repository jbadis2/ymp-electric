import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, DEFAULTS } from '../assets/js/tools/pitch/calc.js';
import { renderSection } from '../assets/js/tools/pitch/diagrams.js';

const fmt = { m: (v) => `${v.toFixed(3)} m`, len: (v) => `${v} m` };

function draw(mode, change, box = [1120, 540], opts = {}) {
  const input = { ...DEFAULTS[mode], ...change };
  const el = { clientWidth: box[0], clientHeight: box[1], innerHTML: '' };
  const result = calculate(mode, input);
  renderSection(el, mode, input, result, fmt, opts);
  return { svg: el.innerHTML, result, input };
}

/** Pixel length of a dimension: the distance between the middles of its two ticks. */
function dimension(svg, key) {
  const group = svg.split(`data-k="${key}">`)[1].split('</g>')[0];
  const ticks = [...group.matchAll(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" class="d-tick/g)]
    .map((m) => m.slice(1).map(Number))
    .map(([x1, y1, x2, y2]) => [(x1 + x2) / 2, (y1 + y2) / 2]);
  return ticks.length === 2 ? Math.hypot(ticks[1][0] - ticks[0][0], ticks[1][1] - ticks[0][1]) : 0;
}

const CASES = [
  ['flat', {}], ['flat', { beta: 45, stack: 4 }], ['flat', { latitude: 60, beta: 30 }], ['flat', { latitude: 0, beta: 60 }],
  ['pitched', {}], ['pitched', { gamma: 50, latitude: 40, beta: 20 }], ['pitched', { gamma: 5, latitude: 60, beta: 45, stack: 3 }],
];

test('every dimension of the section is drawn at one scale', () => {
  for (const [mode, change] of CASES) {
    for (const box of [[1120, 540], [348, 330], [1600, 760]]) {
      const { svg, result } = draw(mode, change, box);
      const scale = dimension(svg, 'd') / result.pitch;
      for (const [key, metres] of [['a', result.base], ['c', result.gap], ['L', result.L], ['h', result.height]]) {
        assert.ok(Math.abs(dimension(svg, key) - metres * scale) < 0.5, `${mode} ${JSON.stringify(change)} ${box} ${key}`);
      }
    }
  }
});

test('the design ray meets the foot of row 2 at the angle α', () => {
  for (const [mode, change] of CASES) {
    const { svg, result } = draw(mode, change);
    if (result.noShade) continue;
    const [x1, y1, x2, y2] = svg.match(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)" class="d-raycore"/).slice(1).map(Number);
    assert.ok(Math.abs(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI - result.alpha) < 0.15, `${mode} ${JSON.stringify(change)}`);
  }
});

test('extreme inputs draw without broken numbers, on screen and on the sheet', () => {
  for (const mode of ['flat', 'pitched']) {
    for (const latitude of [0, 38, 66]) for (const beta of [0, 1, 45, 90]) for (const stack of [1, 10]) for (const gamma of mode === 'flat' ? [0] : [0, 30, 75]) {
      for (const opts of [{}, { sheet: true }]) {
        const { svg } = draw(mode, { latitude, beta, stack, gamma }, [1120, 540], opts);
        assert.doesNotMatch(svg, /NaN|Infinity|undefined/, `${mode} φ${latitude} β${beta} ×${stack} γ${gamma}`);
        assert.ok(svg.length < 80000, 'drawing stays light');
      }
    }
  }
});

test('no label leaves the drawing', () => {
  const out = [];
  for (const mode of ['flat', 'pitched']) {
    for (const latitude of [0, 38, 50, 62, 66]) for (const beta of [0, 3, 10, 30, 60, 90]) for (const stack of [1, 2, 4]) for (const gamma of mode === 'flat' ? [0] : [5, 25, 50]) {
      for (const [box, opts] of [[[1120, 540], {}], [[780, 400], {}], [[348, 330], {}], [[1600, 760], {}], [[0, 0], { sheet: true }]]) {
        const { svg } = draw(mode, { latitude, beta, stack, gamma }, box, opts);
        const [W, H] = svg.match(/viewBox="0 0 (\S+) (\S+)"/).slice(1).map(Number);
        for (const m of svg.matchAll(/<text ([^>]*)>([^<]*)</g)) {
          if (!m[1].includes('d-dimtext')) continue;
          const num = (re) => Number(m[1].match(re)?.[1] ?? 0);
          const half = m[2].length * (m[1].includes('strong') ? 16 : 13) * 0.6 / 2;
          const turn = num(/rotate\(([-\d.]+)/) * Math.PI / 180;
          const x = num(/\bx="([-\d.]+)"/), y = num(/\by="([-\d.]+)"/);
          const dx = Math.abs(Math.cos(turn)) * half, dy = Math.abs(Math.sin(turn)) * half;
          if (x - dx < 0 || x + dx > W || y - dy < 0 || y + dy > H) out.push(`${mode} φ${latitude} β${beta} ×${stack} γ${gamma} ${W}×${H}: ${m[2]} at ${x},${y}`);
        }
      }
    }
  }
  assert.deepEqual(out, []);
});
