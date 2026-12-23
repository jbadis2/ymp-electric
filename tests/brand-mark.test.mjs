// The brand symbol is one continuous line ("String"), drawn from the same path everywhere.
// The striped sun it replaced must not come back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');

// the line from its top end to the bottom one, and the same line from the bottom up (the opening animation)
const DOWN = 'M-12.5 -22.8H12.5A26 26 0 0 1 23.37 -11.4H-23.37A26 26 0 0 0 -26 0H26A26 26 0 0 1 23.37 11.4H-23.37A26 26 0 0 0 -12.5 22.8H12.5';
const UP = 'M12.5 22.8H-12.5A26 26 0 0 1 -23.37 11.4H23.37A26 26 0 0 0 26 0H-26A26 26 0 0 1 -23.37 -11.4H23.37A26 26 0 0 0 12.5 -22.8H-12.5';

const OLD = {
  'gradient or mask id': /ympSunGrad|ympIntroSunGrad|ympMarkHead|ympIntroMark\b|lySheetSun|lySheetMask/,
  'class of the sun': /\bmark-sun\b/,
  'stripes of the mask': /x="-6" y="(?:16\.4|20|24\.1)" width="44"/,
  'disc of the sun': /cx="16" cy="16" r="11\.5"/,
};

function files(dir) {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(root, dir, name);
    if (statSync(path).isDirectory()) return files(relative(root, path));
    return /\.(?:js|css|svg)$/.test(name) ? [relative(root, path)] : [];
  });
}

test('the old sun symbol is gone from pages, scripts, styles and the icon', () => {
  const pages = readdirSync(root).filter((name) => name.endsWith('.html'));
  const found = [];
  for (const file of [...pages, ...files('assets')]) {
    const src = read(file);
    for (const [what, pattern] of Object.entries(OLD)) if (pattern.test(src)) found.push(`${file}: ${what}`);
  }
  assert.deepEqual(found, []);
});

for (const file of ['index.html', 'login.html', 'assets/img/icon.svg', 'assets/js/tools/layout/sheet.js']) {
  test(`${file} draws the brand symbol from the shared path`, () => {
    const paths = [...read(file).matchAll(/<path\b[^>]*?\sd="([^"]*A26 26 [^"]*)"/g)];
    assert.ok(paths.some(([, d]) => d === DOWN), 'the symbol is missing');
    for (const [tag, d] of paths) {
      assert.ok(d === DOWN || d === UP, `another path: ${d}`);
      // the opening draws the line bottom up inside a rotated group; elsewhere the path itself is rotated
      if (d === UP) assert.match(read(file), /class="ymp-intro-line" transform="[^"]*rotate\(-20\)"/);
      else assert.match(tag, /transform="[^"]*rotate\(-20\)"/);
    }
  });
}
