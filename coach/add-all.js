/* "Add all to the list": every recipe the list shows under a tag chip, onto
 * one client's shopping list.
 *
 * A collection is a tag (ReciMe's tags already group, filter and compose with
 * search), so nothing new is stored. This adds the one thing tags did not
 * give: the shown recipes -- the chip and any search text both apply -- each at
 * the servings the coach picks (starting at the recipe's own, by 0.5, never
 * below 0.5), aggregated into one set of lines through the same aggregate the
 * plan's list and "Add ingredients to the list" use (parser.js
 * aggregateShopping), and added as added items exactly as "Add ingredients"
 * adds them: added lines never merge with what is already on the list. A list
 * is one client's, so with no clients there is nowhere to put them.
 *
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 30. Needs shopping.js loaded first; the aggregate is passed in.
 * No DOM and no storage, so add-all.test.mjs drives every rule.
 */
(function (global) {
  'use strict';

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };
  var tn = function (n, one, other, v) {
    if (global.CoachI18n) return global.CoachI18n.tn(n, one, other, v);
    var vars = { n: n };
    Object.keys(v || {}).forEach(function (k) { vars[k] = v[k]; });
    return t(n === 1 ? one : other, vars);
  };

  var STEP = 0.5;
  var MIN = 0.5;

  function startServings(recipe) {
    return recipe && recipe.servings > 0 ? recipe.servings : 1;
  }

  function clamp(v) {
    return typeof v === 'number' && isFinite(v) && v >= MIN ? v : MIN;
  }

  function heading(tag, count) {
    return tag + ' · ' + tn(count, '{n} recipe', '{n} recipes');
  }

  function availability(clients) {
    return (clients || []).length
      ? { enabled: true, line: null }
      : { enabled: false, line: t('Add a client first.') };
  }

  /** One aggregate of the shown recipes, each at its chosen servings (its own
   *  when none was chosen). */
  function lines(recipes, servingsById, aggregate) {
    var portions = (recipes || []).filter(function (r) {
      return r && (r.ingredients || []).length;
    }).map(function (r) {
      var chosen = (servingsById || {})[r.id];
      return { recipe: r, servings: chosen == null ? startServings(r) : clamp(chosen) };
    });
    return portions.length ? aggregate(portions) : [];
  }

  /** The client's list with the lines added; `added` is how many. */
  function add(items, recipes, servingsById, clientId, now, ids, aggregate) {
    if (!clientId) return { items: items || [], added: 0 };
    return global.CoachShopping.addLines(items, lines(recipes, servingsById, aggregate), clientId, now, ids);
  }

  global.CoachAddAll = {
    TITLE: 'Add all to the list',
    NO_INGREDIENTS: 'No ingredients',
    STEP: STEP,
    MIN: MIN,
    startServings: startServings,
    clamp: clamp,
    heading: heading,
    availability: availability,
    lines: lines,
    add: add,
  };
})(typeof window !== 'undefined' ? window : globalThis);
