import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('dashboard and purchase sheet load shared UI rules after their themes', () => {
  for (const path of ['index.html', 'hardware/index.html']) {
    const links = read(path).match(/<link\b[^>]*rel="stylesheet"[^>]*>/gi);
    assert.match(links.at(-1), /href="(?:\.\.\/)?assets\/ui-system\.css[?"]/);
  }
});

test('UI spacing and responsive controls retain the documented scale', () => {
  const css = read('assets/ui-system.css');
  for (const step of [1, 2, 3]) {
    assert.ok(css.includes(`--ui-space-${step}: ${step * 8}px;`));
  }
  for (const [role,size] of Object.entries({body:14,caption:13,section:18,title:20,'card-radius':12})) {
    assert.ok(css.includes(`--ui-${role}: ${size}px;`));
  }
  assert.match(css, /--ui-control:\s*40px;[\s\S]*@media \(max-width: 760px\)\s*\{\s*:root\s*\{[^}]*--ui-control:\s*36px;/);
});
