import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterOf } from '../assets/js/keys.js';

test('a shortcut works on a Greek keyboard, and a Latin one keeps its own letters', () => {
  assert.equal(letterOf({ key: 'ζ', code: 'KeyZ' }), 'z');
  assert.equal(letterOf({ key: 'Ψ', code: 'KeyC' }), 'c');
  assert.equal(letterOf({ key: 'z', code: 'KeyY' }), 'z', 'QWERTZ');
  assert.equal(letterOf({ key: 'Escape', code: 'Escape' }), 'escape');
  assert.equal(letterOf({ key: '+', code: 'Equal' }), '+');
  assert.equal(letterOf({}), '');
});
