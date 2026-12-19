/* Keeping the screen on while Cook mode is open.
 *
 * A coach reading a recipe aloud to a client, or cooking from it, should not
 * have to tap the screen every thirty seconds. The Screen Wake Lock API does
 * that, and this is Coach web's one owner of it: Cook mode is the only thing
 * in Coach that holds the screen, so there is no second writer to agree with
 * (LIFT web has three -- a recording, a live session and Cook mode -- and
 * syncScreenHold decides for all of them).
 *
 * The rule, the same in all six Cook builds (LIFT superproject
 * docs/superpowers/plans/2026-11-30-recime-features.md, "Cook mode"): held
 * while Cook mode is open; released on close and when the app leaves the
 * foreground. A browser drops a wake lock by itself when the page is hidden;
 * this lets it go on purpose too, and asks again when the page comes back,
 * only if Cook mode is still open.
 *
 * Nothing is stored and nothing is sent. A browser without the API, or one
 * that refuses (low battery, a page not in focus), just leaves the screen to
 * its own timeout: Cook mode works the same either way.
 *
 * No DOM of its own: `create` takes the navigator and document it uses, so
 * screen-hold.test.mjs can drive it with fakes.
 */
(function (global) {
  'use strict';

  function create(nav, doc) {
    var wanted = false;
    var lock = null;
    var asking = null;

    function supported() {
      return !!(nav && nav.wakeLock && typeof nav.wakeLock.request === 'function');
    }

    function visible() {
      return !doc || doc.visibilityState !== 'hidden';
    }

    function drop() {
      var held = lock;
      lock = null;
      if (held) {
        try {
          var done = held.release();
          if (done && typeof done.catch === 'function') done.catch(function () {});
        } catch (e) { /* already released */ }
      }
    }

    // One request at a time. A lock that arrives after Cook mode closed, or
    // after the page was hidden, is let go at once rather than kept.
    function ask() {
      if (!wanted || lock || asking || !supported() || !visible()) return asking;
      asking = Promise.resolve()
        .then(function () { return nav.wakeLock.request('screen'); })
        .then(function (sentinel) {
          asking = null;
          if (!sentinel) return;
          if (!wanted || !visible()) {
            try { sentinel.release(); } catch (e) { /* nothing to do */ }
            return;
          }
          lock = sentinel;
          if (typeof sentinel.addEventListener === 'function') {
            sentinel.addEventListener('release', function () {
              if (lock === sentinel) lock = null;
            });
          }
        }, function () {
          // Refused: the screen keeps its own timeout. Cook mode still works.
          asking = null;
        });
      return asking;
    }

    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', function () {
        if (!visible()) drop();
        else ask();
      });
    }

    return {
      /** Cook mode opened: keep the screen on. */
      hold: function () { wanted = true; return ask() || Promise.resolve(); },
      /** Cook mode closed: let it sleep again. */
      release: function () { wanted = false; drop(); },
      /** Whether a lock is held right now (for the tests and the page). */
      held: function () { return !!lock; },
      wanted: function () { return wanted; },
    };
  }

  global.CoachScreenHold = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
