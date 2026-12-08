// Sign-in (Firebase): texts in both languages, the pages allow Firebase in
// their CSP, the gate runs before the intro, and the deploy ships login.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

test('login texts exist in Greek and English', async () => {
  const { AUTH_STRINGS, errorKey } = await import('../assets/js/auth-strings.js');
  assert.deepEqual(Object.keys(AUTH_STRINGS.el).sort(), Object.keys(AUTH_STRINGS.en).sort());
  for (const code of ['auth/invalid-credential', 'auth/email-already-in-use', 'auth/too-many-requests', 'x/unknown']) {
    assert.ok(errorKey(code) in AUTH_STRINGS.el, code);
  }
});

test('every data-i18n key of login.html has a text', async () => {
  const { AUTH_STRINGS } = await import('../assets/js/auth-strings.js');
  const shared = read('assets/js/i18n.js');
  for (const [, key] of read('login.html').matchAll(/data-i18n(?:-aria|-title)?="([^"]+)"/g)) {
    assert.ok(key in AUTH_STRINGS.el || shared.includes(`'${key}'`), key);
  }
});

test('both pages allow Firebase sign-in in their CSP', () => {
  for (const page of ['index.html', 'login.html']) {
    const csp = read(page).match(/Content-Security-Policy" content="([^"]+)"/)[1];
    for (const host of ['https://www.gstatic.com', 'https://apis.google.com', 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com']) {
      assert.ok(csp.includes(host), `${page}: ${host}`);
    }
    assert.match(csp, /frame-src [^;]*firebaseapp\.com/, page);
  }
});

test('the sign-in gate runs after its settings and before the intro', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('firebase-config.js') < html.indexOf('auth-gate.js'));
  assert.ok(html.indexOf('access-key.js') < html.indexOf('auth-gate.js'));
  assert.ok(html.indexOf('auth-gate.js') < html.indexOf('intro-gate.js'));
});

test('sign-in opens the main menu even when the visitor came from a tool link', () => {
  const login = read('assets/js/login.js');
  assert.match(login, /function goToApp\(kind = true\) \{\s*setHint\(kind\);\s*location\.replace\('\.\/'\);\s*\}/);
  for (const file of ['auth-gate.js', 'auth-guard.js', 'login.js']) {
    assert.doesNotMatch(read(`assets/js/${file}`), /ymp:next|NEXT_KEY/, file);
  }
});

test('the deploy ships login.html', () => {
  assert.match(read('.github/workflows/deploy.yml'), /cp -r [^\n]*login\.html/);
});

test('the shared access key is stored only as a hash', () => {
  const src = read('assets/js/access-key.js');
  const hash = src.match(/hash: '([0-9a-f]*)'/)[1];
  const salt = src.match(/salt: '([0-9a-f]*)'/)[1];
  assert.equal(hash.length, 64);
  assert.equal(salt.length, 32);
  assert.match(src, /iterations: \d{6,}/);
});
