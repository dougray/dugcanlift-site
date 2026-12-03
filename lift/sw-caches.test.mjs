import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';

// sw.js is a worker script: run it with a stand-in `self` and read back what
// it defines, the way the browser would load it.
const source = readFileSync('lift/sw.js', 'utf8');
const sw = new Function('self', 'caches', 'fetch', `${source}\nreturn { CACHE, SHELL, cachesToDelete };`)(
  { addEventListener() {}, location: { origin: 'https://www.dugcanlift.com' } }, {}, () => {});

test('an update deletes LIFT\'s old shells and never a Coach cache', () => {
  const keys = ['lift-v74', sw.CACHE, 'coach-v40', 'coach-maps', 'lift-v3', 'something-else'];
  assert.deepEqual(sw.cachesToDelete(keys, sw.CACHE), ['lift-v74', 'lift-v3']);
});

test('every script index.html loads is in the shell, and every shell file exists', () => {
  const html = readFileSync('lift/index.html', 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => `/lift/${m[1]}`);
  for (const s of scripts) assert.ok(sw.SHELL.includes(s), `${s} is not in SHELL`);
  for (const f of sw.SHELL) {
    if (f === '/lift/') continue;
    assert.ok(existsSync(f.slice(1)), `${f} does not exist`);
  }
});
