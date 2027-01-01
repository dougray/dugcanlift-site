/* Duplicate a recipe or a workout, to make a variation.
 *
 * A duplicate is a new record: a new id, the kit's copy name
 * (cook/copy-name.js, LiftCopyName: "Turkey chili copy", "Turkey chili copy 2"),
 * and, where the original carries a timestamp of when it was made
 * (`importedAt` or `createdAt`), now. Everything else the original stores is
 * copied deep, so the copy shares no object with it -- not an ingredient line,
 * a set, or a field another build wrote that this one does not read. Ingredient
 * rows, exercises and sets that carry an `id` of their own get new ones.
 *
 * Bookings are not copied: planned meals, shopping ticks and added lines, sent
 * plans and scheduled sessions all name the original by id, and the copy has
 * a new one. A workout's sides, supersets and circuits, and drop and rest-pause
 * sets are fields on its exercises and sets, so they come with it.
 *
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 31. Needs cook/copy-name.js loaded first. No DOM and no storage, so
 * duplicate.test.mjs drives every rule.
 */
(function (global) {
  'use strict';

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };

  function deepCopy(value) { return JSON.parse(JSON.stringify(value)); }

  function names(list) {
    return (Array.isArray(list) ? list : []).map(function (x) { return x && x.name; })
      .filter(function (n) { return typeof n === 'string'; });
  }

  function newRowIds(rows, newId) {
    (Array.isArray(rows) ? rows : []).forEach(function (row) {
      if (row && typeof row === 'object' && 'id' in row) row.id = newId();
    });
  }

  /** A copy of `recipe`, named against every recipe name in `library`. */
  function recipe(original, library, newId, now) {
    var copy = deepCopy(original);
    copy.id = newId();
    copy.name = global.LiftCopyName.next(original.name, names(library));
    if ('importedAt' in copy) copy.importedAt = now;
    if ('createdAt' in copy) copy.createdAt = now;
    newRowIds(copy.ingredients, newId);
    return copy;
  }

  /** A copy of `workout`, named against every workout name in `library`. */
  function workout(original, library, newId) {
    var copy = deepCopy(original);
    copy.id = newId();
    copy.name = global.LiftCopyName.next(original.name, names(library));
    newRowIds(copy.exercises, newId);
    (copy.exercises || []).forEach(function (exercise) {
      if (exercise) newRowIds(exercise.sets, newId);
    });
    return copy;
  }

  /** The Duplicate button's accessible name. */
  function spoken(name) { return t('Duplicate {name}', { name: name }); }

  global.CoachDuplicate = { recipe: recipe, workout: workout, spoken: spoken };
})(typeof window !== 'undefined' ? window : globalThis);
