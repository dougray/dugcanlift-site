/* A recipe's tags in Coach web: where they are stored, and what a restore
 * does with them.
 *
 * The rules themselves -- trimmed, blank dropped, the case first typed kept,
 * equal ignoring case is one tag, the chips, the union -- are the kit's
 * (cook/tags.js, LiftRecipeTags), the same in all six Cook builds. This file
 * is only Coach web's side of them: a recipe object carries `tags`, an array
 * of strings, and carries no key at all when it has none, so an untagged
 * recipe is stored and backed up exactly as it was before tags existed.
 *
 * Tags are a coach's own way of finding a recipe. They never reach a plan
 * link (recipe-nutrition.js planRecipe names the fields it sends), a total, an
 * amount or a shopping list.
 *
 * Needs cook/tags.js loaded first. No DOM and no storage, so
 * recipe-tags.test.mjs can drive every rule.
 */
(function (global) {
  'use strict';

  function rules() { return global.LiftRecipeTags; }

  /** A recipe's tags, read leniently: a recipe from before tags, or a junk
   *  value written into a file by hand, has none rather than failing. */
  function of(recipe) {
    return rules().lenient(recipe && recipe.tags);
  }

  /** A copy of the recipe carrying exactly these tags: the key when there
   *  are some, no key when there are none. */
  function withTags(recipe, tags) {
    var next = {};
    Object.keys(recipe || {}).forEach(function (k) { next[k] = recipe[k]; });
    var clean = rules().normalize(tags || []);
    if (clean.length) next.tags = clean;
    else delete next.tags;
    return next;
  }

  /** A backup's recipes against this device's, before the library merge
   *  adds the ones it lacks. A recipe already here keeps its own tags and
   *  gains the file's it does not have, compared ignoring case, its own
   *  spelling winning, ids compared ignoring case; a recipe the device
   *  lacks takes the file's, read leniently. Nothing is ever removed, and a
   *  file from before tags changes nothing. Changes `local` recipes and `incoming` entries in place, as the
   *  merge after it expects; returns how many local recipes gained a tag. */
  function restore(local, incoming) {
    var gained = 0;
    (Array.isArray(incoming) ? incoming : []).forEach(function (item) {
      if (!item || typeof item !== 'object' || !item.id) return;
      var theirs = rules().lenient(item.tags);
      if (theirs.length) item.tags = theirs;
      else delete item.tags;
      // Ids compared ignoring case, as BACKUP-FORMAT.md "Restoring" says.
      var id = String(item.id).toLowerCase();
      var mine = (local || []).find(function (r) {
        return r && r.id != null && String(r.id).toLowerCase() === id;
      });
      if (!mine) return;
      var before = of(mine);
      var both = rules().union(before, theirs);
      if (both.length) mine.tags = both;
      if (both.length !== before.length) gained += 1;
    });
    return gained;
  }

  /** Every tag in use, as the chip row shows them. */
  function chips(recipes) {
    return rules().chips((recipes || []).map(of));
  }

  /** The recipes the list shows for a search and a chip: both must match. */
  function shown(recipes, chip, matchesSearch) {
    return (recipes || []).filter(function (r) {
      return matchesSearch(r) && rules().matches(of(r), chip);
    });
  }

  global.CoachRecipeTags = {
    of: of,
    withTags: withTags,
    restore: restore,
    chips: chips,
    shown: shown,
  };
})(typeof window !== 'undefined' ? window : globalThis);
