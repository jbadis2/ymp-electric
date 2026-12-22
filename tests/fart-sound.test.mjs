// The sound of a rejected login: login.js runs for real on a minimal fake page,
// with auth.js replaced by a stub and a fake AudioContext that counts sounds.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createFartPlayer, fartShape } from '../assets/js/fart-sound.js';

let contexts = [];
const played = () => contexts.reduce((n, c) => n + c.sounds, 0);
class FakeAudioContext {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000; this.sounds = 0; this.destination = {}; contexts.push(this); }
  async resume() { this.state = 'running'; }
  node() {
    const param = { value: 0, setValueCurveAtTime(curve) { assert.ok(curve.every(Number.isFinite)); } };
    return { gain: param, frequency: { ...param }, detune: { ...param }, Q: { ...param }, connect: (to) => to, disconnect() {}, start() {}, stop() {} };
  }
  createGain() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createOscillator() { return this.node(); }
  createBufferSource() { this.sounds++; return this.node(); }      // one noise source per sound
  createBuffer(_channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
}

/* ── the fake page ─────────────────────────────────────────────────────── */
const elements = new Map();
function element(sel) {
  if (!elements.has(sel)) {
    const listeners = {};
    elements.set(sel, {
      value: '', textContent: '', dataset: {}, listeners,
      classList: { add() {}, remove() {}, contains: () => false },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      setAttribute() {}, removeAttribute() {}, focus() {},
      closest: (s) => element(`${sel} ${s}`), querySelector: (s) => element(`${sel} ${s}`), querySelectorAll: () => [],
    });
  }
  return elements.get(sel);
}
const signupTab = element('signup-tab');
signupTab.dataset.authTab = 'signup';
const went = [];
const fakes = {
  document: {
    documentElement: element('html'), querySelector: element,
    querySelectorAll: (sel) => (sel === '[data-auth-tab]' ? [signupTab] : []),
  },
  localStorage: { getItem: () => 'en', setItem() {}, removeItem() {} },
  location: { replace: (url) => went.push(url) },
  window: globalThis,
};
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

const stub = `
  export const isConfigured = true, keyEnabled = true, signInOn = true, KEY_USER = 'k';
  export const checkAccessKey = (...a) => globalThis.fakeAuth.key(...a);
  export const signIn = (...a) => globalThis.fakeAuth.signIn(...a);
  export const signUp = (...a) => globalThis.fakeAuth.signUp(...a);
  export const needsVerification = () => false;
  export const watchUser = () => {}, setHint = () => {}, setAuthLang = () => {}, signInGoogle = () => {},
    resetPassword = () => {}, sendVerification = () => {}, signOutUser = () => {};`;
registerHooks({
  resolve: (specifier, context, next) => (specifier.startsWith('./auth.js')
    ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    : next(specifier, context)),
});
await import('../assets/js/login.js');

async function submit(login, password) {
  element('#f-email').value = login;
  element('#f-password').value = password;
  element('#f-password2').value = password;
  await element('#auth-form').listeners.submit({ preventDefault() {} });
  await new Promise((done) => setTimeout(done, 5));
}
const fail = (code) => async () => { throw Object.assign(new Error(code), { code }); };

beforeEach(() => {
  for (const c of contexts) { c.sounds = 0; c.currentTime += 10; }
  went.length = 0;
  globalThis.AudioContext = FakeAudioContext;
  globalThis.fakeAuth = { key: async () => false, signIn: async () => ({}), signUp: async () => ({ user: {} }) };
});

test('without audio support a wrong login behaves as before', async () => {
  delete globalThis.AudioContext;
  await submit('made-up', 'wrong');
  assert.equal(element('#auth-error').textContent, 'Wrong username or password.');
  globalThis.AudioContext = class { constructor() { throw new Error('blocked'); } };
  await submit('made-up', 'wrong');
  assert.equal(element('#auth-error').textContent, 'Wrong username or password.');
  assert.equal(played(), 0);
});

test('wrong details play the sound once', async () => {
  await submit('made-up', 'wrong');
  assert.equal(played(), 1, 'shared key');
  await submit('made-up', 'wrong');
  assert.equal(played(), 1, 'no overlap with the one still sounding');
  contexts.at(-1).currentTime += 5;
  globalThis.fakeAuth.signIn = fail('auth/invalid-credential');
  await submit('someone@example.com', 'wrong');
  assert.equal(played(), 2, 'account');
});

test('empty fields, a failed check, other errors and a good login are silent', async () => {
  await submit('', '');
  await submit('made-up', '');
  await submit('not@valid', 'x');
  globalThis.fakeAuth.key = fail('OperationError');
  await submit('made-up', 'x');
  for (const code of ['auth/network-request-failed', 'auth/too-many-requests', 'ymp/not-configured', 'x/unknown']) {
    globalThis.fakeAuth.signIn = fail(code);
    await submit('someone@example.com', 'x');
  }
  globalThis.fakeAuth.signIn = async () => ({});
  await submit('someone@example.com', 'x');
  assert.deepEqual(went, []);
  globalThis.fakeAuth.key = async () => true;
  await submit('made-up', 'x');
  assert.deepEqual(went, ['./']);
  assert.equal(played(), 0);
});

test('creating an account never plays it', async () => {
  signupTab.listeners.click();
  globalThis.fakeAuth.signUp = fail('auth/email-already-in-use');
  await submit('someone@example.com', 'long-enough');
  assert.equal(played(), 0);
});

test('audio that stays blocked is silent and does not throw', async () => {
  const player = createFartPlayer(() => class extends FakeAudioContext { async resume() { throw new Error('not allowed'); } });
  await player.play();
  player.arm();
  await player.play();
  assert.equal(played(), 0);
});

test('the sound is 0.5 to 0.9 s, falls in pitch and differs every time', () => {
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (let i = 0; i < 50; i++) {
    const { duration, pitch, gain } = fartShape();
    assert.ok(duration >= 0.5 && duration <= 0.9);
    assert.ok(pitch.every((f) => f >= 55 && f <= 115));
    assert.ok(mean(pitch.slice(0, 60)) > mean(pitch.slice(-60)) + 10);
    assert.ok(gain.every((g) => g >= 0 && g <= 1) && gain[0] === 0 && gain.at(-1) === 0);
  }
  assert.notDeepEqual(fartShape().pitch, fartShape().pitch);
});
