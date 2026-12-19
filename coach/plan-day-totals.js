/* A planned day's totals in Cook -> Plan: two lines under the day's heading,
 *
 *   1640 of 1748 kcal · from 3 of 4 meals
 *   Protein 120 of 160 g · Carbs 150 of 167 g · Fat 55 of 49 g
 *
 * or nothing. A port of dugcanlift-kit's data/plan-day-totals-reference.mjs,
 * the rule every build is checked against through the kit's shared fixture
 * (copied unchanged into fixtures/plan-day-totals-cases.json with its
 * .sha256). The Swift and Kotlin kits (PlanDayTotals) and LIFT web hold the
 * same rule; change it in every build or in none. Spec: LIFT superproject
 * docs/superpowers/specs/2026-11-30-plan-day-totals-design.md.
 *
 * - A meal counts when its nutrition is present and not the all-zero "macros
 *   not set" shape. A meal without nutrition is never counted as zero: when
 *   some of a day's meals have nutrition and some do not, the first line says
 *   how many it covers. A day none of whose meals has nutrition shows nothing.
 * - Sums are unrounded, then each sum and each goal is rounded once, last,
 *   half away from zero on the shortest decimal string (dough.js's
 *   roundText), and written with no grouping.
 * - A meal's figures are its recipe's CURRENT per-serving nutrition times the
 *   meal's servings -- what the plan link sends (`u` x `q`) and what the
 *   client's LIFT will show. Coach web keeps no snapshot. A meal whose recipe
 *   is gone has no nutrition.
 * - The goal is the selected plan client's own, sent in their link. A missing
 *   goal, or one whose calories are not above 0, is no goal: totals only.
 *   Measured against, never graded -- no color, no score, no "over".
 *
 * No DOM and no storage here, so plan-day-totals.test.mjs pins every string;
 * app.js only draws them. Nothing is stored and the plan link is untouched.
 */
(function (global) {
  'use strict';

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };

  var FIGURES = ['calories', 'proteinG', 'carbsG', 'fatG'];

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  function dough() { return global.CoachDough; }

  /** Present, and not the all-zero "macros not set" shape. Fiber does not
   *  count. */
  function hasNutrition(m) {
    return m != null && FIGURES.some(function (k) { return num(m[k]) !== 0; });
  }

  function usableGoal(g) { return g != null && num(g.calories) > 0 ? g : null; }

  /** Zero or two strings for one day: `meals` are each meal's figures,
   *  already scaled (null = no nutrition), `goal` the client's or null. */
  function lines(meals, goal) {
    var all = meals || [];
    var covered = all.filter(hasNutrition);
    if (!covered.length) return [];
    var sum = {};
    FIGURES.forEach(function (k) {
      sum[k] = covered.reduce(function (t, m) { return t + num(m[k]); }, 0);
    });
    var r = function (v) { return dough().roundText(num(v), 0); };
    var g = usableGoal(goal);
    var of = function (k, unit) {
      return g ? t('{value} of {goal}', { value: r(sum[k]), goal: r(g[k]) }) + unit : r(sum[k]) + unit;
    };
    var first = of('calories', ' kcal');
    if (covered.length < all.length) {
      first += ' · ' + t('from {covered} of {all} meals', { covered: covered.length, all: all.length });
    }
    return [first, t('Protein {protein} · Carbs {carbs} · Fat {fat}',
      { protein: of('proteinG', ' g'), carbs: of('carbsG', ' g'), fat: of('fatG', ' g') })];
  }

  /** One planned meal's figures, unrounded: its recipe's current per-serving
   *  nutrition times its servings, or null when the recipe is gone or has no
   *  nutrition. `recipeById` is app.js's lookup, the one the plan link
   *  encoder uses. */
  function mealFigures(plan, recipeById) {
    var recipe = plan ? recipeById(plan.recipeId) : null;
    var n = recipe ? recipe.nutritionPerServing : null;
    if (!n || typeof n !== 'object') return null;
    var servings = num(plan.servings);
    var out = {};
    FIGURES.forEach(function (k) { out[k] = num(n[k]) * servings; });
    return out;
  }

  /** The figures of every meal one client has planned on one day, in the
   *  order they were planned. */
  function dayMeals(plans, clientId, day, recipeById) {
    return (Array.isArray(plans) ? plans : [])
      .filter(function (p) { return p && p.clientId === clientId && p.date === day; })
      .map(function (p) { return mealFigures(p, recipeById); });
  }

  /** The day's two lines for the selected plan client, read against that
   *  client's own goal. */
  function dayLines(plans, client, day, recipeById) {
    if (!client) return [];
    return lines(dayMeals(plans, client.id, day, recipeById), client.goal || null);
  }

  global.CoachPlanDayTotals = {
    hasNutrition: hasNutrition,
    lines: lines,
    mealFigures: mealFigures,
    dayMeals: dayMeals,
    dayLines: dayLines,
  };
})(typeof window !== 'undefined' ? window : globalThis);
