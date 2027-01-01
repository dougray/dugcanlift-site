import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Cook mode's screen hold (screen-hold.js), driven with a fake navigator and
// document. Run from the repo root: node --test coach/*.test.mjs

const win = {};
new Function('window', readFileSync('coach/screen-hold.js', 'utf8')).call(win, win);
const { create } = win.CoachScreenHold;

function fakes({ refuse = false } = {}) {
  const log = [];
  const sentinels = [];
  const listeners = {};
  const doc = {
    visibilityState: 'visible',
    addEventListener(type, fn) { listeners[type] = fn; },
  };
  const nav = {
    wakeLock: {
      async request(type) {
        log.push(`request ${type}`);
        if (refuse) throw new Error('NotAllowedError');
        const releaseListeners = [];
        const sentinel = {
          released: false,
          addEventListener(t, fn) { if (t === 'release') releaseListeners.push(fn); },
          async release() {
            if (this.released) return;
            this.released = true;
            log.push('release');
            releaseListeners.forEach((fn) => fn());
          },
        };
        sentinels.push(sentinel);
        return sentinel;
      },
    },
  };
  const setVisible = async (state) => {
    doc.visibilityState = state;
    listeners.visibilitychange();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { nav, doc, log, sentinels, setVisible };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('opening Cook mode holds the screen and closing it lets go', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  await hold.hold();
  assert.equal(hold.held(), true);
  hold.release();
  await tick();
  assert.equal(hold.held(), false);
  assert.deepEqual(f.log, ['request screen', 'release']);
});

test('leaving the foreground lets go, and coming back asks again while Cook mode is open', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  await hold.hold();
  await f.setVisible('hidden');
  assert.equal(hold.held(), false);
  await f.setVisible('visible');
  assert.equal(hold.held(), true);
  assert.deepEqual(f.log, ['request screen', 'release', 'request screen']);
});

test('coming back after Cook mode closed asks for nothing', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  await hold.hold();
  hold.release();
  await f.setVisible('hidden');
  await f.setVisible('visible');
  assert.equal(hold.held(), false);
  assert.deepEqual(f.log, ['request screen', 'release']);
});

test('a lock that arrives after Cook mode closed is let go at once', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  const asked = hold.hold();
  hold.release();
  await asked;
  await tick();
  assert.equal(hold.held(), false);
  assert.deepEqual(f.log, ['request screen', 'release']);
});

test('holding twice asks once', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  await Promise.all([hold.hold(), hold.hold()]);
  await hold.hold();
  assert.deepEqual(f.log, ['request screen']);
});

test('a browser that refuses, or has no wake lock, still opens Cook mode', async () => {
  const refused = fakes({ refuse: true });
  const hold = create(refused.nav, refused.doc);
  await hold.hold();
  assert.equal(hold.held(), false);
  hold.release();

  const none = create({}, { visibilityState: 'visible', addEventListener() {} });
  await none.hold();
  assert.equal(none.held(), false);
  none.release();
});

test('the browser releasing the lock itself is noticed', async () => {
  const f = fakes();
  const hold = create(f.nav, f.doc);
  await hold.hold();
  // e.g. the battery saver turning on
  await f.sentinels[0].release();
  assert.equal(hold.held(), false);
  // and asked for again when the page next comes back
  await f.setVisible('hidden');
  await f.setVisible('visible');
  assert.equal(hold.held(), true);
});

test('screen-hold.js reaches for no network', () => {
  const src = readFileSync('coach/screen-hold.js', 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|https?:/.test(src));
});
