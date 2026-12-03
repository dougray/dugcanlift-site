/* Fill my week's search and summary, shared by LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's cook/web/fill-week.js. Each app copies
 * it byte for byte and pins the copy to cook/web/cook-files.sha256. Never edit a
 * copy. The Swift kit's FillWeek and the Kotlin kit's FillWeek hold the same
 * rules under the same names, and data/fill-week-cases.json pins all three.
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 19.
 *
 * Plain, greedy, one pass, no randomness:
 *
 * - No goal (calories not above 0): nothing is picked.
 * - The pool is the recipes that pass the chip (LiftRecipeTags.matches) and have
 *   nutrition (not missing, not the all-zero "macros not set" shape). Those that
 *   pass the chip without nutrition are counted.
 * - A slot with any pool recipe tagged with its word (ignoring case) takes only
 *   those; otherwise only pool recipes with no meal tag.
 * - Days in the order given; one before today (string compare) is skipped and
 *   counted. Empty slots go breakfast, lunch, dinner, snack.
 * - A day's running total starts as its planned meals with nutrition, in slot
 *   order then input order; each pick is added. Non-finite figures read as 0.
 * - At or above the calorie goal before a slot: left, counted.
 * - Candidates: eligible, not on the day already, used fewer than twice in the
 *   week (planned meals of any given day, plus picks), at 0.5, 1, 1.5, 2.
 * - Target per figure: (goal - running) / k, k the day's undecided empty slots.
 * - d = sum of ((servings x perServing - target) / goal)^2 over calories,
 *   protein, carbs, fat, leaving out a figure whose goal is not above 0.
 * - Smallest d; ties to fewer uses, servings nearer 1, fewer servings, the name
 *   lowercased then the id lowercased, both in code-point order.
 *
 * Classic script, no build step: sets window.LiftFillWeek. Needs
 * window.LiftRecipeTags (tags.js) loaded first. Pure.
 */
(function (window) {
  'use strict';

  var MEAL_WORDS = ['breakfast', 'lunch', 'dinner', 'snack'];
  var SERVING_STEPS = [0.5, 1, 1.5, 2];
  var MAX_USES_PER_WEEK = 2;
  var FIGURES = ['calories', 'proteinG', 'carbsG', 'fatG'];

  function tags() { return window.LiftRecipeTags; }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  /** Present, and not the all-zero "macros not set" shape. */
  function hasNutrition(f) {
    if (f == null) return false;
    return FIGURES.some(function (k) { return num(f[k]) !== 0; });
  }

  /** Code-point order, not UTF-16 code units, so every build sorts alike. */
  function byCodePoint(a, b) {
    var x = Array.from(a);
    var y = Array.from(b);
    for (var i = 0; i < x.length && i < y.length; i++) {
      var d = x[i].codePointAt(0) - y[i].codePointAt(0);
      if (d !== 0) return d < 0 ? -1 : 1;
    }
    return x.length === y.length ? 0 : (x.length < y.length ? -1 : 1);
  }

  /** The meal words among a recipe's tags, lowercased. */
  function mealTags(list) {
    var out = [];
    tags().normalize(list).forEach(function (t) {
      var w = t.toLowerCase();
      if (MEAL_WORDS.indexOf(w) >= 0 && out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }

  function zero() { return { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }; }

  function add(sum, f, scale) {
    FIGURES.forEach(function (k) { sum[k] = sum[k] + num(f[k]) * scale; });
  }

  function suggest(request) {
    var r = request || {};
    var result = { picks: [], slotsAsked: 0, leftNoRecipe: 0, leftGoalReached: 0, recipesWithoutMacros: 0, daysSkipped: 0 };
    var goal = r.goal != null && num(r.goal.calories) > 0 ? r.goal : null;
    var chosen = MEAL_WORDS.filter(function (w) { return (r.slots || []).indexOf(w) >= 0; });
    var days = r.days || [];
    var planned = (r.planned || []).filter(function (p) { return days.indexOf(p.day) >= 0; });

    var pool = [];
    (r.recipes || []).forEach(function (recipe) {
      if (!tags().matches(recipe.tags || [], r.chip == null ? null : r.chip)) return;
      if (hasNutrition(recipe.perServing)) pool.push(recipe);
      else result.recipesWithoutMacros += 1;
    });
    var meals = {};
    pool.forEach(function (recipe) { meals[recipe.id] = mealTags(recipe.tags || []); });
    var eligible = {};
    MEAL_WORDS.forEach(function (w) {
      var tagged = pool.filter(function (recipe) { return meals[recipe.id].indexOf(w) >= 0; });
      eligible[w] = tagged.length ? tagged : pool.filter(function (recipe) { return meals[recipe.id].length === 0; });
    });

    var uses = {};
    planned.forEach(function (p) { uses[p.recipeId] = (uses[p.recipeId] || 0) + 1; });

    days.forEach(function (day) {
      if (day < r.today) { result.daysSkipped += 1; return; }
      var onDay = planned.filter(function (p) { return p.day === day; });
      var empty = chosen.filter(function (w) { return !onDay.some(function (p) { return p.slot === w; }); });
      result.slotsAsked += empty.length;
      if (!goal) return;

      var running = zero();
      MEAL_WORDS.forEach(function (w) {
        onDay.forEach(function (p) { if (p.slot === w && hasNutrition(p.figures)) add(running, p.figures, 1); });
      });
      onDay.forEach(function (p) {
        if (MEAL_WORDS.indexOf(p.slot) < 0 && hasNutrition(p.figures)) add(running, p.figures, 1);
      });
      var used = onDay.map(function (p) { return p.recipeId; });

      empty.forEach(function (slot, index) {
        if (running.calories >= num(goal.calories)) { result.leftGoalReached += 1; return; }
        var k = empty.length - index;
        var target = {};
        FIGURES.forEach(function (f) { target[f] = (num(goal[f]) - running[f]) / k; });
        var best = null;
        eligible[slot].forEach(function (recipe) {
          if (used.indexOf(recipe.id) >= 0 || (uses[recipe.id] || 0) >= MAX_USES_PER_WEEK) return;
          SERVING_STEPS.forEach(function (servings) {
            var d = 0;
            FIGURES.forEach(function (f) {
              var g = num(goal[f]);
              if (!(g > 0)) return;
              var x = (servings * num(recipe.perServing[f]) - target[f]) / g;
              d += x * x;
            });
            var c = { recipe: recipe, servings: servings, d: d, uses: uses[recipe.id] || 0 };
            if (best === null || better(c, best)) best = c;
          });
        });
        if (best === null) { result.leftNoRecipe += 1; return; }
        result.picks.push({ day: day, slot: slot, recipeId: best.recipe.id, servings: best.servings });
        uses[best.recipe.id] = (uses[best.recipe.id] || 0) + 1;
        used.push(best.recipe.id);
        add(running, best.recipe.perServing, best.servings);
      });
    });
    return result;
  }

  function better(a, b) {
    if (a.d !== b.d) return a.d < b.d;
    if (a.uses !== b.uses) return a.uses < b.uses;
    var na = Math.abs(a.servings - 1), nb = Math.abs(b.servings - 1);
    if (na !== nb) return na < nb;
    if (a.servings !== b.servings) return a.servings < b.servings;
    var byName = byCodePoint(String(a.recipe.name).toLowerCase(), String(b.recipe.name).toLowerCase());
    if (byName !== 0) return byName < 0;
    return byCodePoint(String(a.recipe.id).toLowerCase(), String(b.recipe.id).toLowerCase()) < 0;
  }

  function plural(n, one, many) { return n === 1 ? one : many; }

  /** The review's summary lines, each only when its count is above 0. */
  function summary(result) {
    var out = [];
    var n = result.picks.length;
    if (n > 0) {
      var dayCount = result.picks.reduce(function (seen, p) {
        if (seen.indexOf(p.day) < 0) seen.push(p.day);
        return seen;
      }, []).length;
      out.push('Suggested ' + n + plural(n, ' meal', ' meals') + ' for ' + dayCount + plural(dayCount, ' day.', ' days.'));
    } else if (result.slotsAsked === 0) {
      out.push('Nothing to suggest: every meal you picked is already planned.');
    } else {
      out.push('Nothing to suggest.');
    }
    var e = result.leftNoRecipe;
    if (e > 0) out.push(e + plural(e, ' meal left empty: no recipe was left for it.', ' meals left empty: no recipe was left for them.'));
    var g = result.leftGoalReached;
    if (g > 0) out.push(g + plural(g, ' meal left empty: its day already reaches the calorie goal.',
      ' meals left empty: their days already reach the calorie goal.'));
    var m = result.recipesWithoutMacros;
    if (m > 0) out.push(m + plural(m, ' recipe has no macros, so it was not used.', ' recipes have no macros, so they were not used.'));
    var s = result.daysSkipped;
    if (s > 0) out.push(s + plural(s, ' day before today was skipped.', ' days before today were skipped.'));
    return out;
  }

  window.LiftFillWeek = {
    MEAL_WORDS: MEAL_WORDS,
    SERVING_STEPS: SERVING_STEPS,
    MAX_USES_PER_WEEK: MAX_USES_PER_WEEK,
    mealTags: mealTags,
    hasNutrition: hasNutrition,
    suggest: suggest,
    summary: summary,
  };
})(typeof window !== 'undefined' ? window : globalThis);
