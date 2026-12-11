import test from 'node:test';
import assert from 'node:assert/strict';
import { createHitTest } from '../assets/js/tools/layout/hit.js';

const module = (key, x, y = 0) => ({ key, m: [x, y, x + 1, y, x + 1, y + 1, x, y + 1] });
const rows = [
  [module('A', 0), module('B', 1.1), module('C', 2.2)],
  [module('D', 3.5), module('E', 4.6)],
  [module('F', 1.1, 3)],
];
const boxes = [[0, 0, 3.2, 1], [3.5, 0, 5.6, 1], [1.1, 3, 2.1, 4]];
const pointer = (sx) => ({ sx, sy: 0.5 });

test('a fast string drag follows the crossed live modules in travel order across tables', () => {
  const { modulesAlong } = createHitTest({
    state: { removed: new Set(['C']) },
    map: { screenToMerc: (x, y) => [x, y] },
    layout: {
      mods: rows.flat(),
      result: { tables: rows.map((modules) => ({ modules })) },
      tq: boxes.map((box) => ({ box })),
    },
  });
  assert.deepEqual(modulesAlong(pointer(0.5), pointer(5)).map(({ key }) => key), ['A', 'B', 'D', 'E']);
  assert.deepEqual(modulesAlong(pointer(5), pointer(0.5)).map(({ key }) => key), ['E', 'D', 'B', 'A']);
});
