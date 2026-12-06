/* Routines for the browser build: starter splits, saved templates, and the
 * two conversions between a routine and a workout.
 *
 * Kept as its own script, like backup.js, so node tests the rules rather than
 * an eye. A routine is stored in LIFT for Android's shape exactly -- `id`,
 * `name`, `folder`, `createdAt`, `exercises[]` of `id`, `name`, `equipment`,
 * `targetSets`, `targetReps`, `targetWeightLb`, `targetRpe`,
 * `targetDurationSec`, `targetDistanceMeters`, `note` -- so a backup moves
 * routines between the two with no conversion step.
 *
 * One field more, optional: `group`, a positive integer on each exercise of a
 * superset or circuit (coach/BACKUP-FORMAT.md, "Set types" in
 * coach/PLAN-FORMAT.md). Adjacent exercises sharing it are one group; the
 * rules are set-types.js. It is omitted on an exercise that is not grouped, so
 * a routine without one is the shape it always was.
 *
 * And one more: `setKinds`, the kind of each set the count lays out, by
 * position -- `[null, null, "drop"]` is two straight sets, then a drop set.
 * Index 0 is always null, it never outruns `targetSets`, and it is omitted
 * when every set is straight. The rules, and the lenient read, are
 * set-types.js; what reaches here has been through them, so it is read as
 * stored.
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

  var present = function (v) { return v !== null && v !== undefined; };
  var positiveInt = function (v) { return Number.isInteger(v) && v > 0 ? v : null; };
  var setKind = function (v) { return v === 'drop' || v === 'restPause' ? v : null; };
  var setKindAt = function (e, i) {
    return i > 0 && Array.isArray(e.setKinds) ? setKind(e.setKinds[i]) : null;
  };

  /**
   * Reads splits.json into routines. A malformed entry costs that split, not
   * the list; a split with no usable exercise is dropped. Every read mints
   * fresh ids, so a starter is never the same record as the copy someone adds.
   */
  function parseStarters(json, makeId, now) {
    var rows = json && Array.isArray(json.routines) ? json.routines : [];
    return rows.map(function (row) {
      if (!row || typeof row.name !== 'string' || !row.name) return null;
      var exercises = (Array.isArray(row.exercises) ? row.exercises : []).map(function (e) {
        if (!e || typeof e.name !== 'string' || !e.name) return null;
        return {
          id: makeId(),
          name: e.name,
          equipment: typeof e.equipment === 'string' ? e.equipment : '',
          // A missing count falls back rather than shipping a zero-set exercise.
          targetSets: positiveInt(e.sets) || 3,
          targetReps: positiveInt(e.reps),
          targetWeightLb: null,
          targetRpe: null,
          targetDurationSec: positiveInt(e.durationSec),
          targetDistanceMeters: null,
          note: '',
        };
      }).filter(Boolean);
      if (!exercises.length) return null;
      return {
        id: makeId(),
        name: row.name,
        folder: typeof row.folder === 'string' ? row.folder : '',
        createdAt: now,
        exercises: exercises,
      };
    }).filter(Boolean);
  }

  /** Matched on folder and name, case-insensitively, as on iOS and Android.
   *  Someone who renamed their copy gets the starter offered again. */
  function alreadySaved(starter, routines) {
    var name = starter.name.toLowerCase();
    var folder = (starter.folder || '').toLowerCase();
    return (routines || []).some(function (r) {
      return r && (r.name || '').toLowerCase() === name && (r.folder || '').toLowerCase() === folder;
    });
  }

  /** A copy with its own identity. From here it is the person's to change. */
  function copyOf(routine, makeId, now) {
    return {
      id: makeId(),
      name: routine.name,
      folder: routine.folder || '',
      createdAt: now,
      exercises: routine.exercises.map(function (e) {
        var copy = {};
        Object.keys(e).forEach(function (k) { copy[k] = Array.isArray(e[k]) ? e[k].slice() : e[k]; });
        copy.id = makeId();
        return copy;
      }),
    };
  }

  /** Groups in first-seen order. A blank folder reads "My Routines", as on
   *  Android. */
  function byFolder(routines) {
    var groups = [];
    (routines || []).forEach(function (r) {
      var label = (r.folder || '').trim() || t('My Routines');
      var group = groups.find(function (g) { return g.folder === label; });
      if (!group) { group = { folder: label, routines: [] }; groups.push(group); }
      group.routines.push(r);
    });
    return groups;
  }

  var setCount = function (routine) {
    return routine.exercises.reduce(function (t, e) { return t + Math.max(e.targetSets || 0, 1); }, 0);
  };

  /**
   * A workout laid out from a routine, one set per target set. Only targets
   * the routine actually has are copied: a blank weight must stay blank rather
   * than arrive as a zero to be deleted -- the same rule a coach's prescription
   * follows.
   */
  function toSession(routine, date, makeId, now) {
    return {
      id: makeId(),
      date: date,
      name: routine.name,
      note: '',
      startedAt: now,
      exercises: routine.exercises.map(function (e) {
        var sets = [];
        for (var i = 0; i < Math.max(e.targetSets || 0, 1); i++) {
          var set = { id: makeId() };
          if (present(e.targetWeightLb)) set.weightLb = e.targetWeightLb;
          if (present(e.targetReps)) set.reps = e.targetReps;
          if (present(e.targetRpe)) set.rpe = e.targetRpe;
          if (present(e.targetDurationSec)) set.durationSec = e.targetDurationSec;
          if (present(e.targetDistanceMeters)) set.distanceMeters = e.targetDistanceMeters;
          // A drop or rest-pause set is laid out as one, the way a coach's
          // prescribed kind is copied, so the row can say "drop".
          var kind = setKindAt(e, i);
          if (kind) set.kind = kind;
          sets.push(set);
        }
        var exercise = { id: makeId(), name: e.name, equipment: e.equipment || '', note: e.note || '', sets: sets };
        // A superset stays one on the day, so the session can label it.
        if (positiveInt(e.group)) exercise.group = e.group;
        return exercise;
      }),
    };
  }

  /**
   * A workout someone just did, kept as a routine. Android's rules: the most
   * common rep count (so one heavy single does not become the template), the
   * heaviest weight, and at least one set.
   */
  function fromSession(session, name, folder, makeId, now) {
    var mostCommon = function (values) {
      var counts = new Map();
      values.forEach(function (v) { counts.set(v, (counts.get(v) || 0) + 1); });
      var best = null, bestCount = 0;
      counts.forEach(function (c, v) { if (c > bestCount) { best = v; bestCount = c; } });
      return best;
    };
    var nums = function (sets, field) {
      return sets.map(function (s) { return s[field]; }).filter(function (v) { return typeof v === 'number'; });
    };
    return {
      id: makeId(),
      name: (name || '').trim() || (session.name || '').trim() || 'Routine',
      folder: (folder || '').trim(),
      createdAt: now,
      exercises: (session.exercises || []).map(function (e) {
        var sets = e.sets || [];
        var weights = nums(sets, 'weightLb');
        var durations = nums(sets, 'durationSec');
        var distances = nums(sets, 'distanceMeters');
        var exercise = {
          id: makeId(),
          name: e.name,
          equipment: e.equipment || '',
          targetSets: Math.max(sets.length, 1),
          targetReps: mostCommon(nums(sets, 'reps')),
          targetWeightLb: weights.length ? Math.max.apply(null, weights) : null,
          targetRpe: null,
          targetDurationSec: mostCommon(durations),
          targetDistanceMeters: distances.length ? Math.max.apply(null, distances) : null,
          note: e.note || '',
        };
        // A superset done today is kept as one, and so are its sets' kinds,
        // by position. Not for a lift logged a side at a time: two sides are
        // two sets at each position, so a position would mean nothing.
        if (positiveInt(e.group)) exercise.group = e.group;
        var sided = sets.some(function (s) {
          var v = s && typeof s.side === 'string' ? s.side.trim().toLowerCase() : '';
          return v === 'left' || v === 'right';
        });
        var kinds = sided ? [] : sets.map(function (s, i) { return i > 0 && s ? setKind(s.kind) : null; });
        while (kinds.length && kinds[kinds.length - 1] == null) kinds.pop();
        if (kinds.length) exercise.setKinds = kinds;
        return exercise;
      }),
    };
  }

  /* ---------------- the routine editor and Arrange ----------------
   *
   * LIFT superproject spec 2026-12-02-train-from-alpha-progression-design.md,
   * item 28: a plan is a folder (a rotation) and a day is a routine in it.
   * These edit routines in place; app.js saves and draws. Groups go through
   * set-types.js's regroup, so no superset of one is ever left behind. */

  var regroup = function (exercises) {
    return global.LiftSetTypes ? global.LiftSetTypes.regroup(exercises) : exercises;
  };

  /** A blank name keeps the old one: a routine is found by its name. */
  function rename(routine, name) {
    var n = String(name == null ? '' : name).trim();
    if (n) routine.name = n;
    return routine;
  }

  /** A new exercise from the picker, three sets and no targets yet: blank
   *  stays blank, never 0. */
  function newExercise(name, equipment, makeId) {
    return {
      id: makeId(), name: String(name || '').trim(), equipment: String(equipment || '').trim(),
      targetSets: 3, targetReps: null, targetWeightLb: null, targetRpe: null,
      targetDurationSec: null, targetDistanceMeters: null, note: '',
    };
  }

  function removeExercise(routine, index) {
    if (index < 0 || index >= routine.exercises.length) return routine;
    routine.exercises.splice(index, 1);
    regroup(routine.exercises);
    return routine;
  }

  /**
   * Moves exercise `index` of `from` to position `toIndex` of `to` (the same
   * routine to reorder). A moved exercise leaves its superset; its set kinds
   * and sides are fields on it and go with it. Both routines are regrouped.
   * `toIndex` is where it lands in `to` once it has left `from`.
   */
  function moveExercise(from, index, to, toIndex) {
    if (index < 0 || index >= from.exercises.length) return false;
    var moved = from.exercises.splice(index, 1)[0];
    delete moved.group;
    var at = Math.max(0, Math.min(toIndex, to.exercises.length));
    to.exercises.splice(at, 0, moved);
    regroup(from.exercises);
    if (to !== from) regroup(to.exercises);
    return true;
  }

  /** The name a routine copied into `folder` takes: its own when no routine
   *  in that folder has it, otherwise the kit's copy name against them
   *  ("Push copy", "Push copy 2"). */
  function copyNameIn(name, folder, routines) {
    var f = String(folder || '').trim().toLowerCase();
    var names = (routines || []).filter(function (r) {
      return r && String(r.folder || '').trim().toLowerCase() === f;
    }).map(function (r) { return r.name; });
    var own = String(name == null ? '' : name).trim();
    var taken = names.some(function (n) { return String(n || '').trim().toLowerCase() === own.toLowerCase(); });
    return own && !taken ? own : global.LiftCopyName.next(name, names);
  }

  /** "Copy a routine in": a copy of `routine` in `folder`, exercises, sets,
   *  set types and sides included, with new ids. The copy is the lifter's. */
  function copyInto(routine, folder, routines, makeId, now) {
    var copy = copyOf(JSON.parse(JSON.stringify(routine)), makeId, now);
    copy.name = copyNameIn(routine.name, folder, routines);
    copy.folder = String(folder || '').trim();
    return copy;
  }

  global.LiftRoutines = {
    rename: rename,
    newExercise: newExercise,
    removeExercise: removeExercise,
    moveExercise: moveExercise,
    copyNameIn: copyNameIn,
    copyInto: copyInto,
    parseStarters: parseStarters,
    alreadySaved: alreadySaved,
    copyOf: copyOf,
    byFolder: byFolder,
    setCount: setCount,
    toSession: toSession,
    fromSession: fromSession,
  };
})(typeof window !== 'undefined' ? window : globalThis);
