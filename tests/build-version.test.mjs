// Every page asset and relative module import must carry ?v=__BUILD__.
// The deploy workflow replaces it with the commit id, so browsers always load
// one consistent version (GitHub Pages caches each file for 10 minutes).
// A missing tag would also load a second copy of shared modules (i18n.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'vendor' ? [] : jsFiles(path);
    return path.endsWith('.js') ? [path] : [];
  });
}

test('relative module imports are versioned', () => {
  const missing = [];
  for (const file of jsFiles(join(root, 'assets/js'))) {
    const src = readFileSync(file, 'utf8');
    for (const [, spec] of src.matchAll(/(?:from|import)\s+'(\.{1,2}\/[^']+)'/g)) {
      if (spec.endsWith('.js') || spec.includes('.js?')) {
        if (!spec.endsWith('.js?v=__BUILD__')) missing.push(`${file}: ${spec}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('page assets are versioned', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  for (const asset of ['assets/css/styles.css', 'assets/js/firebase-config.js', 'assets/js/access-key.js', 'assets/js/auth-gate.js', 'assets/js/intro-gate.js', 'assets/js/intro.js', 'assets/js/shell.js', 'assets/js/auth-guard.js']) {
    assert.ok(html.includes(`"${asset}?v=__BUILD__"`), asset);
  }
  const login = readFileSync(join(root, 'login.html'), 'utf8');
  for (const asset of ['assets/css/styles.css', 'assets/css/auth.css', 'assets/js/login-theme.js', 'assets/js/firebase-config.js', 'assets/js/access-key.js', 'assets/js/login.js', 'assets/js/login-film.js']) {
    assert.ok(login.includes(`"${asset}?v=__BUILD__"`), `login.html: ${asset}`);
  }
});
