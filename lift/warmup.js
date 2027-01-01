/* Warm-ups worked out from the working weight. A port of dugcanlift-kit's
 * data/warmup-reference.mjs (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, rule 1 and item 21),
 * checked case for case against lift/fixtures/warmup-cases.json -- the plate
 * cases through this build's own plates.js, which cross-checks it too.
 *
 * 1. A bar lift with W at or under the bar gets no ramp.
 * 2. A bar lift starts with the bar for 10.
 * 3. Then 40% x 5, 60% x 3, 80% x 2, each roundDown(W x n / 10): multiplied
 *    first, so 225 x 6 / 10 is exactly 135.
 * 4. A step is kept only above 0, above the last kept step and below W, so a
 *    light weight gets fewer steps and never a repeat.
 *
 * roundDown(x) is the heaviest load the current gym makes at or under x: its
 * plates and bar for a bar lift, its dumbbells for a dumbbell lift, otherwise
 * whole steps of 5 lb.
 *
 * On an exercise card, under the next-weight line, when the exercise has a
 * working weight, no warm-up yet, and "Suggest warmups" is on:
 *   Warmups for 225 lb: 45 x 10 · 90 x 5 · 135 x 3 · 180 x 2      [Add]
 * W is the heaviest of the exercise's straight working sets. Not for a lift
 * logged a side at a time, a bodyweight lift or an empty ramp. Add puts the
 * sets before the first working set, each `warmup: true`.
 *
 * Plain script: sets window.LiftWarmup. Reads window.LiftTrainNumbers and
 * window.LiftPlates.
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

  var PERCENTS = [[4, 5], [6, 3], [8, 2]]; // tenths of W, reps
  var ENABLED_KEY = 'lift.suggestsWarmups';
  var STEP_LB = 5;

  /** The ramp, [{weight, reps}]. barWeight null for a lift with no bar. */
  function sets(working, barWeight, roundDown) {
    if (!(working > 0)) return [];
    var out = [];
    if (barWeight != null) {
      if (working <= barWeight) return [];
      out.push({ weight: barWeight, reps: 10 });
    }
    PERCENTS.forEach(function (p) {
      var weight = roundDown((working * p[0]) / 10);
      var last = out.length ? out[out.length - 1].weight : 0;
      if (weight > 0 && weight > last && weight < working) out.push({ weight: weight, reps: p[1] });
    });
    return out;
  }

  function line(steps, working, unit) {
    if (!steps.length) return null;
    var num = global.LiftTrainNumbers.text;
    return t('Warmups for {weight} {unit}: ', { weight: num(working), unit: unit })
      + steps.map(function (s) { return num(s.weight) + ' x ' + s.reps; }).join(' · ');
  }

  /* ---------------- roundDown, from a gym ---------------- */

  function byStep(step) {
    return function (x) { return Math.max(0, Math.floor(x / step) * step); };
  }

  function byDumbbells(owned) {
    return function (x) {
      return (owned || []).filter(function (d) { return d <= x; })
        .reduce(function (a, b) { return Math.max(a, b); }, 0);
    };
  }

  /** The heaviest load at or under x on `bar`, from the pound rack `setup`
   *  (plates.js's loadFor, which never goes over). */
  function byPlates(bar, setup) {
    var Plates = global.LiftPlates;
    return function (x) {
      var load = Plates.loadFor(x, bar, setup);
      if (load.kind === 'plates') return load.total;
      if (load.kind === 'justTheBar') return Plates.barWeight(setup, bar);
      return 0;
    };
  }

  var isDumbbell = function (equipment) {
    return String(equipment || '').trim().toLowerCase() === 'dumbbell';
  };

  /** How this lift rounds, and its bar weight (null for none), from the
   *  current gym: `{ plates: setup, dumbbells: [..] }`. */
  function forLift(name, equipment, gym) {
    var bar = global.LiftPlates.barOf(name, equipment);
    if (bar) {
      return { barWeight: global.LiftPlates.barWeight(gym.plates, bar), roundDown: byPlates(bar, gym.plates) };
    }
    if (isDumbbell(equipment)) return { barWeight: null, roundDown: byDumbbells(gym.dumbbells) };
    return { barWeight: null, roundDown: byStep(STEP_LB) };
  }

  /* ---------------- an exercise on the day ---------------- */

  var kinded = function (v) {
    var k = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return k === 'drop' || k === 'restpause';
  };

  /** W: the heaviest of the straight working sets, or null. */
  function workingWeight(exercise) {
    var ws = (exercise.sets || [])
      .filter(function (s) { return s && !s.warmup && !kinded(s.kind) && s.weightLb > 0; })
      .map(function (s) { return s.weightLb; });
    return ws.length ? Math.max.apply(null, ws) : null;
  }

  /** The suggestion for an exercise, `{ working, steps, line }`, or null.
   *  `perSide` is whether this exercise shows L / R. */
  function suggestion(exercise, gym, opts) {
    if (!opts || !opts.enabled || opts.perSide) return null;
    var sets0 = exercise.sets || [];
    if (sets0.some(function (s) { return s && s.warmup; })) return null;
    var w = workingWeight(exercise);
    if (w == null) return null;
    var how = forLift(exercise.name, exercise.equipment, gym);
    var steps = sets(w, how.barWeight, how.roundDown);
    var text = line(steps, w, opts.unit || 'lb');
    return text ? { working: w, steps: steps, line: text } : null;
  }

  /** The exercise's sets with the ramp put in before the first working set
   *  (the first one not a warm-up), each a warm-up. A new array; ids from
   *  `makeId`. */
  function withRamp(exercise, steps, makeId) {
    var list = (exercise.sets || []).slice();
    var at = list.findIndex(function (s) { return !(s && s.warmup); });
    if (at < 0) at = list.length;
    var ramp = steps.map(function (s) { return { id: makeId(), weightLb: s.weight, reps: s.reps, warmup: true }; });
    return list.slice(0, at).concat(ramp, list.slice(at));
  }

  function enabled(storage) {
    try { return storage.getItem(ENABLED_KEY) !== 'false'; } catch (e) { return true; }
  }

  /** On is no key at all, as "Suggest the next weight" stores it. */
  function setEnabled(on, storage) {
    if (on) storage.removeItem(ENABLED_KEY);
    else storage.setItem(ENABLED_KEY, 'false');
  }

  global.LiftWarmup = {
    ENABLED_KEY: ENABLED_KEY,
    sets: sets,
    line: line,
    byStep: byStep,
    byDumbbells: byDumbbells,
    byPlates: byPlates,
    forLift: forLift,
    workingWeight: workingWeight,
    suggestion: suggestion,
    withRamp: withRamp,
    enabled: enabled,
    setEnabled: setEnabled,
  };
})(typeof window !== 'undefined' ? window : globalThis);
