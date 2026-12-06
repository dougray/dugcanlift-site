/* New bests after a workout. A port of dugcanlift-kit's
 * data/personal-bests-reference.mjs (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, rule 3 and item 24),
 * checked case for case against lift/fixtures/personal-bests-cases.json.
 *
 * Per lift -- name, equipment and side, so left and right are apart -- the
 * day's sets not flagged warm-up with at least one rep (drop and rest-pause
 * sets count: they were lifted), weights read to the nearest 0.25, against
 * every day before this one:
 *
 * - First-ever session: no earlier day, no records, nothing said.
 * - Heaviest: "Heaviest: 225 lb (was 215 lb)", above every earlier weight
 *   when an earlier weight above 0 exists.
 * - Most reps at a weight lifted today and before, the heaviest such weight
 *   only: "Most reps at 185 lb: 8 (was 6)"; at weight 0, "Most reps: 12 (was 10)".
 * - Most volume, sum of weight x reps, a whole number: "Most volume: 4,050 lb
 *   (was 3,600 lb)", above every earlier day's when one was above 0.
 *
 * Ties are not records. Worked out when shown and never stored, so editing a
 * set or an earlier day changes it. No badge, no sound, no count, no streak,
 * nothing sent.
 *
 * Plain script: sets window.LiftPersonalBests. Reads window.LiftTrainNumbers.
 */
(function (global) {
  'use strict';

  // Words on screen go through i18n.js; without it (node tests), English.
  var t = function (s, v) {
    return global.LiftI18n ? global.LiftI18n.t(s, v)
      : String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? String(v[k]) : m; });
  };
  var tn = function (one, other, n, v) {
    return global.LiftI18n ? global.LiftI18n.tn(one, other, n, v) : t(n === 1 ? one : other, Object.assign({ count: n }, v));
  };

  var N = function () { return global.LiftTrainNumbers; };
  var quarter = function (w) { return Math.sign(w) * Math.round(Math.abs(w) * 4) / 4; };
  var whole = function (v) { return Math.sign(v) * Math.round(Math.abs(v)); };
  var read = function (sets) {
    return sets.filter(function (s) { return !s.warmup && s.reps >= 1; })
      .map(function (s) { return { weight: quarter(s.weight), reps: s.reps }; });
  };
  var volume = function (sets) {
    return whole(sets.filter(function (s) { return s.weight > 0; })
      .reduce(function (total, s) { return total + s.weight * s.reps; }, 0));
  };
  var most = function (sets, w) {
    return Math.max.apply(null, [0].concat(sets.filter(function (s) { return s.weight === w; })
      .map(function (s) { return s.reps; })));
  };

  /** `lifts`: [{title, today: [{weight, reps, warmup?}], earlierDays: [[..]]}]
   *  -> [{title, lines}] for the lifts with a record, in the order given. */
  function results(lifts, unit) {
    var num = N().text;
    var g = N().grouped;
    var out = [];
    lifts.forEach(function (lift) {
      var today = read(lift.today);
      var days = lift.earlierDays.map(read);
      var earlier = [].concat.apply([], days);
      if (!today.length || !days.length) return;
      var lines = [];
      var top = Math.max.apply(null, today.map(function (s) { return s.weight; }));
      var before = Math.max.apply(null, [-Infinity].concat(earlier.map(function (s) { return s.weight; })));
      if (before > 0 && top > before) lines.push(t('Heaviest: {now} {unit} (was {was} {unit})', { now: num(top), was: num(before), unit: unit }));
      var seen = [];
      today.forEach(function (s) { if (seen.indexOf(s.weight) < 0) seen.push(s.weight); });
      var shared = seen.filter(function (w) { return earlier.some(function (s) { return s.weight === w; }); })
        .sort(function (a, b) { return b - a; });
      for (var i = 0; i < shared.length; i++) {
        var w = shared[i];
        var now = most(today, w), was = most(earlier, w);
        if (now > was) {
          lines.push(w === 0 ? t('Most reps: {now} (was {was})', { now: now, was: was })
            : t('Most reps at {weight} {unit}: {now} (was {was})', { weight: num(w), unit: unit, now: now, was: was }));
          break;
        }
      }
      var v = volume(today);
      var vBefore = Math.max.apply(null, days.map(volume));
      if (vBefore > 0 && v > vBefore) {
        lines.push(t('Most volume: {now} {unit} (was {was} {unit})', { now: g(String(v)), was: g(String(vBefore)), unit: unit }));
      }
      if (lines.length) out.push({ title: lift.title, lines: lines });
    });
    return out;
  }

  /* ---------------- from the log ---------------- */

  var sideOf = function (s) {
    var v = s && typeof s.side === 'string' ? s.side.trim().toLowerCase() : '';
    return v === 'left' || v === 'right' ? v : '';
  };
  var keyOf = function (e, side) {
    return (String(e.name || '').trim() + '|' + String(e.equipment || '').trim() + '|' + side).toLowerCase();
  };
  var asSet = function (s) {
    return { weight: typeof s.weightLb === 'number' && isFinite(s.weightLb) ? s.weightLb : 0,
      reps: typeof s.reps === 'number' ? s.reps : 0, warmup: !!s.warmup };
  };
  var title = function (e, side) {
    var n = String(e.name || '').trim();
    var eq = String(e.equipment || '').trim();
    var base = eq ? n + ' (' + eq + ')' : n;
    return base + (side === 'left' ? ' · ' + t('Left') : side === 'right' ? ' · ' + t('Right') : '');
  };

  /** The lifts of the day `date` in `workouts`, as `results` reads them: the
   *  day's sessions pooled in the order they started, lifts in the order they
   *  were done, each side its own lift, against every earlier day. */
  function liftsOn(date, workouts) {
    var order = [];
    var byKey = new Map();
    var earlierByDay = new Map();
    var byStart = function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); };
    (workouts || []).filter(function (w) { return w && w.date === date; }).sort(byStart).forEach(function (w) {
      (w.exercises || []).forEach(function (e) {
        (e.sets || []).forEach(function (s) {
          if (!s) return;
          var side = sideOf(s);
          var key = keyOf(e, side);
          if (!byKey.has(key)) { byKey.set(key, { title: title(e, side), today: [] }); order.push(key); }
          byKey.get(key).today.push(asSet(s));
        });
      });
    });
    (workouts || []).filter(function (w) { return w && typeof w.date === 'string' && w.date < date; }).forEach(function (w) {
      (w.exercises || []).forEach(function (e) {
        (e.sets || []).forEach(function (s) {
          if (!s) return;
          var key = keyOf(e, sideOf(s));
          if (!byKey.has(key)) return;
          if (!earlierByDay.has(key)) earlierByDay.set(key, new Map());
          var days = earlierByDay.get(key);
          if (!days.has(w.date)) days.set(w.date, []);
          days.get(w.date).push(asSet(s));
        });
      });
    });
    return order.map(function (key) {
      var lift = byKey.get(key);
      var days = earlierByDay.get(key);
      var earlierDays = days ? Array.from(days.keys()).sort().map(function (k) { return days.get(k); }) : [];
      return { title: lift.title, today: lift.today, earlierDays: earlierDays };
    });
  }

  global.LiftPersonalBests = {
    TITLE: t('New bests'),
    results: results,
    liftsOn: liftsOn,
  };
})(typeof window !== 'undefined' ? window : globalThis);
