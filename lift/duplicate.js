/* Duplicate a recipe or a routine, to make a variation. Spec: LIFT
 * superproject,
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 31.
 *
 * - The name is the kit's LiftCopyName (cook/copy-name.js): "Turkey chili
 *   copy", then "copy 2", against every recipe name for a recipe and every
 *   routine name, all folders, for a routine.
 * - A duplicate is a new record: a new id, `importedAt` (a recipe) or
 *   `createdAt` (a routine, and a recipe that carries one) now, and the copy
 *   name. Everything else the original stores is copied, deep, fields this
 *   build has no screen for included, so the two share no object: changing or
 *   deleting one never reaches the other. Sources and tags stay with a
 *   variation.
 * - A routine's exercises are copied by LiftRoutines.copyOf, each with a new
 *   id, carrying its superset (`group`), set kinds (`setKinds`), each side and
 *   named sides as the fields they are. The copy keeps its folder, so in a
 *   named folder it takes a turn in that rotation.
 * - Nothing that points at the original comes along: planned meals, shopping
 *   lines and logged workouts name it by id, and keep naming it.
 *
 * Plain script: sets window.LiftDuplicate. Reads window.LiftCopyName and
 * window.LiftRoutines, which load first. Pure; app.js saves and draws.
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

  var ROUTINE_TITLE = t('Duplicate routine');

  /** A deep copy of stored data: everything here came out of JSON. */
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  var names = function (list) { return (list || []).map(function (x) { return x && x.name; }); };

  function recipeName(recipe, recipes) { return global.LiftCopyName.next(recipe.name, names(recipes)); }

  function routineName(routine, routines) { return global.LiftCopyName.next(routine.name, names(routines)); }

  /** The copy of `recipe`, named against `recipes`. */
  function recipe(original, recipes, makeId, now) {
    var copy = clone(original);
    copy.id = makeId();
    copy.name = recipeName(original, recipes);
    copy.importedAt = now;
    if ('createdAt' in copy) copy.createdAt = now;
    return copy;
  }

  /** The copy of `routine`, under the name the panel holds (trimmed). */
  function routine(original, name, makeId, now) {
    var copy = clone(original);
    var made = global.LiftRoutines.copyOf(copy, makeId, now);
    Object.keys(made).forEach(function (k) { copy[k] = made[k]; });
    copy.name = String(name == null ? '' : name).trim();
    return copy;
  }

  function routineNameOk(name) { return String(name == null ? '' : name).trim() !== ''; }

  /** Said under the name only when the folder is a named one, a rotation. */
  function folderSentence(r) {
    var folder = String((r && r.folder) || '').trim();
    return folder ? t('The copy joins the {folder} folder, so it takes a turn in its rotation.', { folder: folder }) : null;
  }

  function actionName(name) { return t('Duplicate {name}', { name: name }); }

  global.LiftDuplicate = {
    ROUTINE_TITLE: ROUTINE_TITLE,
    recipeName: recipeName,
    routineName: routineName,
    recipe: recipe,
    routine: routine,
    routineNameOk: routineNameOk,
    folderSentence: folderSentence,
    actionName: actionName,
  };
})(typeof window !== 'undefined' ? window : globalThis);
