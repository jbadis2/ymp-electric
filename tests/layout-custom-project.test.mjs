import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../assets/js/tools/layout/fill.js';
import { createStore } from '../assets/js/tools/layout/state.js';
import { createShare } from '../assets/js/tools/layout/share.js';

const boundary = [[22.5, 39], [22.51, 39], [22.51, 39.01]];
const origin = boundary[0];

function project(context) {
  for (const [name, value] of Object.entries({ window: { addEventListener() {} }, localStorage: { getItem() { return null; } } })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    context.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  const app = {
    $: () => ({ addEventListener() {} }),
    F: { plain: new Intl.NumberFormat('en') }, stale: true, clearProjectSession() {}, afterLoad() {},
  };
  return Object.assign(app, createStore(app));
}

test('a project keeps draft custom counts distinct from the sizes used for its last fill', (context) => {
  const app = project(context);
  app.loadState({
    sites: [boundary], origin, align: 'custom', filled: true, inputs: { tableSizes: '5, 10, 15' },
    fill: {
      sites: [boundary], zones: [], roads: [], origin, stale: true,
      params: { ...DEFAULTS, align: 'custom', tableSizes: [10, 5] },
    },
  });
  app.loadState(JSON.parse(JSON.stringify(app.snapshot())));
  assert.equal(app.state.inputs.tableSizes, '5, 10, 15');
  assert.equal(app.state.align, 'custom');
  assert.deepEqual(app.state.fill.params.tableSizes, [10, 5]);
  assert.equal(app.state.fill.stale, true);
});

test('a layout link carries exact total panel counts, including odd counts in 2P', (context) => {
  const app = project(context);
  const share = createShare(app);
  app.loadState({ sites: [boundary], origin, stack: 2, align: 'custom', filled: true, inputs: { tableSizes: '5, 15' } });
  const params = share.hashParams();
  Object.assign(app.state, app.projectDefaults());
  share.applyHash(params);
  assert.equal(app.state.align, 'custom');
  assert.equal(app.state.stack, 2);
  assert.equal(app.state.inputs.tableSizes, '5, 15');
  assert.equal(app.state.filled, true);
});
