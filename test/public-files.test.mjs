// Public files must not carry machine paths or private host names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT } from './helpers.mjs';

const SKIP = new Set(['.git', 'node_modules', 'audio', 'voices', 'screenshots']);
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    if (SKIP.has(f)) return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test('no home-directory paths or private host names in public files', () => {
  const bad = [];
  const patterns = [/\/home\/[a-z]/, /\.ts\.net\b/, /tail[0-9a-f]{6}/, /\bkaylee\b/i];
  for (const f of walk(ROOT)) {
    if (!/\.(js|mjs|json|md|html|css|py|txt)$/.test(f) || f.endsWith('public-files.test.mjs')) continue;
    const text = readFileSync(f, 'utf8');
    for (const re of patterns) if (re.test(text)) bad.push(`${relative(ROOT, f)}: ${re}`);
  }
  assert.deepEqual(bad, []);
});
