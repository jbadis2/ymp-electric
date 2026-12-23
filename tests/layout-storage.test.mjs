import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newStorageItem, nextStorageId, parseStorage, STORAGE_TYPES, storageCorners, storageNumber, tablesOnStorage } from '../assets/js/tools/layout/storage.js';
import { localFrame, planFrame } from '../assets/js/tools/layout/geo.js';

const at = [23.9, 38.4];

test('an item keeps its own length, width and height, turned about its centre', () => {
  for (const type of STORAGE_TYPES) {
    const item = newStorageItem(3, type, at, { length: 7, width: 2, height: 3.1, rotation: 90 }), frame = localFrame(...at);
    assert.deepEqual([item.length, item.width, item.height], [7, 2, 3.1]);
    const xy = storageCorners(item).map((p) => frame.toLocal(...p));
    assert.ok(Math.abs(Math.hypot(xy[1][0] - xy[0][0], xy[1][1] - xy[0][1]) - 7) < 1e-6);
    assert.ok(Math.abs(xy[1][0] - xy[0][0]) < 1e-6);
    assert.deepEqual(parseStorage(JSON.parse(JSON.stringify([item]))), [item]);
  }
});

test('malformed items and repeated ids are dropped, sizes come into range', () => {
  const good = newStorageItem(0, 'pcs', at);
  const items = parseStorage([good, good, { ...good, id: 1, type: 'x' }, { ...good, id: 2, point: [1] }, null, { ...good, id: 7, length: -4 }]);
  assert.deepEqual(items.map(({ id, length }) => [id, length]), [[0, good.length], [7, 0.3]]);
  assert.equal(nextStorageId(items), 8);
  assert.equal(storageNumber(items, items[1]), 2);
  assert.deepEqual(parseStorage(undefined), []);
});

test('only the tables on the footprint go; one that touches it stays', () => {
  const frame = planFrame(...at), item = newStorageItem(0, 'container', frame.toLonLat(0, 0), { length: 6, width: 2, rotation: 0 });
  const [x0, x1] = [Math.min(...storageCorners(item).map((p) => frame.toLocal(...p)[0])), Math.max(...storageCorners(item).map((p) => frame.toLocal(...p)[0]))];
  const table = (id, a, b) => ({ id, corners: [[a, -1], [b, -1], [b, 1], [a, 1]] });
  const on = tablesOnStorage([table('on', x1 - 0.05, x1 + 5), table('beside', x1, x1 + 5), table('around', x0 - 9, x1 + 9), table('far', 50, 60)], [item], frame);
  assert.deepEqual([...on], ['on', 'around']);
});
