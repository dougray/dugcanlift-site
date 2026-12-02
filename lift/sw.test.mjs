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
  vm.runInContext(swSource + '\n;this.cachesToDelete = cachesToDelete; this.CACHE = CACHE;', context);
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
