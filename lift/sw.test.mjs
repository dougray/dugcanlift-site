import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// LIFT's service worker and the caches it deletes on activate. Run from the
// repo root: node --test lift/*.test.mjs

const swSource = readFileSync('lift/sw.js', 'utf8');
const sw = (() => {
  const context = { self: { addEventListener() {}, location: { origin: 'https://www.dugcanlift.com' } } };
  vm.createContext(context);
  vm.runInContext(swSource + '\n;this.cachesToDelete = cachesToDelete; this.CACHE = CACHE; this.SHELL = SHELL;', context);
  return context;
})();
const deleted = (keys, current = sw.CACHE) => [...sw.cachesToDelete(keys, current)];

// Cache Storage is per origin, and www.dugcanlift.com serves Coach at /coach/
// beside LIFT at /lift/. Updating LIFT must never empty Coach's caches.
test("an update deletes LIFT's own old shells and never Coach's caches", () => {
  const coach = ['coach-v51', 'coach-v52', 'coach-map-tiles', 'coach-map-assets-45a9b07a'];
  assert.deepEqual(deleted(['lift-v69', 'lift-v70', sw.CACHE, ...coach]), ['lift-v69', 'lift-v70']);
  assert.deepEqual(deleted(coach), [], 'every coach-* cache survives');
});

test('the current shell and caches that are no one we know are kept', () => {
  assert.deepEqual(deleted([sw.CACHE]), []);
  assert.deepEqual(deleted(['other', 'workbox-precache', 'lift-map-tiles', 'lift-v']), []);
});

test('activate deletes through cachesToDelete, never "everything but the shell"', () => {
  assert.match(swSource, /cachesToDelete\(keys, CACHE\)\.map\(\(k\) => caches\.delete\(k\)\)/);
  assert.ok(!/keys\.filter\(\(k\) => k !== CACHE\)/.test(swSource));
});

// The shell is what opens with no connection, so every script the page loads
// has to be in it: a file left out works online and is missing offline.
test('every script index.html loads is in the shell', () => {
  const html = readFileSync('lift/index.html', 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1])
    .filter((src) => !/^(https?:)?\/\//.test(src))
    .map((src) => (src.startsWith('/') ? src : `/lift/${src}`));
  assert.ok(scripts.length > 30);
  const missing = scripts.filter((src) => !sw.SHELL.includes(src));
  assert.deepEqual(missing, []);
});

test('the Cook week tools reach the shell', () => {
  ['/lift/fill-input.js', '/lift/plan-move.js', '/lift/duplicate.js', '/lift/cook/fill-week.js', '/lift/cook/copy-name.js']
    .forEach((f) => assert.ok(sw.SHELL.includes(f), f));
});
