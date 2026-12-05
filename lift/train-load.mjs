// Loads LIFT web's plain scripts into one shim window, the way the browser
// loads them, for the Train tools' tests. Not a test itself.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export function load(...files) {
  const window = {};
  for (const f of files) new Function('window', readFileSync(`lift/${f}`, 'utf8'))(window);
  return window;
}

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  };
}

/** A kit fixture, after checking its bytes against the .sha256 copied with it. */
export function kitFixture(path, shaPath) {
  const bytes = readFileSync(`lift/${path}`);
  const pinned = readFileSync(`lift/${shaPath}`, 'utf8').trim().split(/\s+/)[0];
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== pinned) throw new Error(`${path} is not the kit's bytes: ${actual} != ${pinned}`);
  return JSON.parse(bytes);
}
