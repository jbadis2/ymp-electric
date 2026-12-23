import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, DEFAULTS } from '../assets/js/tools/pitch/calc.js';
import { buildModel, cameraAt, fitCamera, FLOATS, homeView } from '../assets/js/tools/pitch/scene.js';
import { createView } from '../assets/js/tools/pitch/view.js';
import { drawOverlay } from '../assets/js/tools/pitch/overlay.js';

const fmt = { m: (v) => `${v.toFixed(3)} m`, len: (v) => `${v} m` };
const model = (mode, change) => {
  const input = { ...DEFAULTS[mode], ...change }, result = calculate(mode, input);
  return { input, result, m: buildModel(mode, input, result) };
};
const CASES = [];
for (const mode of ['flat', 'pitched']) {
  for (const latitude of [0, 38, 62, 66]) for (const beta of [0, 3, 30, 90]) for (const stack of [1, 10]) {
    for (const gamma of mode === 'flat' ? [0] : [5, 25, 75]) CASES.push([mode, { latitude, beta, stack, gamma }]);
  }
}

test('the model is finite, light and has the calculated distances', () => {
  for (const [mode, change] of CASES) {
    const { m, result } = model(mode, change);
    const name = `${mode} ${JSON.stringify(change)}`;
    assert.equal(m.vertices.length % FLOATS, 0, name);
    assert.ok(m.vertices.every(Number.isFinite), name);
    assert.ok(m.vertices.length / FLOATS < 60000, `${name}: ${m.vertices.length / FLOATS} vertices`);
    for (const [mine, theirs] of [[m.a, result.base], [m.d, result.pitch], [m.c, result.gap], [m.h, result.height]]) assert.equal(mine, theirs, name);
  }
});

test('the shadow of row 1 ends exactly at the foot of row 2', () => {
  for (const [mode, change] of CASES) {
    const { m, result } = model(mode, change);
    if (result.noShade) continue;
    const [, u, v] = m.sun;                               // towards the sun, in the plane of the roof
    const reach = m.h * -u / v;                           // from the top edge of row 1 down to the lower edge of the next
    assert.ok(Math.abs(m.a + reach - m.d) < 1e-6 * (1 + m.d), `${mode} ${JSON.stringify(change)}: ${m.a + reach} / ${m.d}`);
  }
});

test('the camera keeps the whole model inside the box, and turning keeps the size', () => {
  const pad = { l: 40, r: 20, t: 40, b: 18 };
  for (const [mode, change] of CASES) {
    const { m } = model(mode, change);
    const camera = fitCamera(m.solid, 1000, 380, pad, m.gamma);
    for (const p of m.solid) {
      const [x, y] = camera.project(p);
      assert.ok(x > pad.l - 0.5 && x < 1000 - pad.r + 0.5 && y > pad.t - 0.5 && y < 380 - pad.b + 0.5, `${mode} ${JSON.stringify(change)} ${x},${y}`);
    }
    const same = cameraAt(camera, homeView(m.gamma)).project(m.solid[0]);
    camera.project(m.solid[0]).forEach((v, i) => assert.ok(Math.abs(v - same[i]) < 1e-6));
  }
});

/* The view with a stand-in for WebGL: what it writes over the canvas at the default view. */
function overlayOf(mode, change, W, H) {
  const gl = new Proxy({}, { get: (_, key) => (key === 'isContextLost' ? () => false : key === 'getShaderParameter' || key === 'getProgramParameter' ? () => true : /^[A-Z_0-9]+$/.test(String(key)) ? 1 : () => ({})) });
  const canvas = { getContext: () => gl, addEventListener() {}, clientWidth: W, clientHeight: H, width: 0, height: 0 };
  const overlay = { innerHTML: '' };
  let frame = null;
  globalThis.requestAnimationFrame = (f) => { frame = f; return 1; };
  globalThis.window = { devicePixelRatio: 1 };
  const input = { ...DEFAULTS[mode], ...change };
  createView(canvas, overlay).show(mode, input, calculate(mode, input), fmt, W, H);
  frame();
  return overlay.innerHTML;
}

test('every label over the 3D view stays inside it', () => {
  const out = [];
  for (const [mode, change] of CASES) {
    for (const [W, H] of [[1000, 380], [780, 400], [348, 320]]) {
      const svg = overlayOf(mode, change, W, H);
      assert.doesNotMatch(svg, /NaN|Infinity|undefined/, `${mode} ${JSON.stringify(change)}`);
      for (const [, matrix, cls, s] of svg.matchAll(/<text transform="matrix\(([^)]*)\)"[^>]*class="([^"]*)">([^<]*)</g)) {
        const [a, b, , , x, y] = matrix.split(' ').map(Number);
        const half = s.length * (cls.includes('strong') ? 16 : 13) * 0.6 / 2;
        const dx = Math.abs(a) * half, dy = Math.abs(b) * half;
        if (x - dx < 0 || x + dx > W || y - dy < 0 || y + dy > H) out.push(`${mode} ${JSON.stringify(change)} ${W}×${H}: ${s} at ${x},${y}`);
      }
    }
  }
  assert.deepEqual(out.slice(0, 40), [], `${out.length} labels`);
});

test('while turning only the sun, its ray and the two points are shown', () => {
  const { m } = model('flat', {});
  const camera = fitCamera(m.solid, 1000, 380, { l: 40, r: 20, t: 40, b: 18 }, 0);
  assert.doesNotMatch(drawOverlay(m, camera, fmt, true), /<text/);
  assert.match(drawOverlay(m, camera, fmt, false), /<text/);
});
