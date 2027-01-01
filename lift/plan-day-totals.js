/* A planned day's calories, protein, carbs and fat: the two lines Cook → Plan
 * shows under each day's heading, measured against the goal Home reads when
 * one is set.
 *
 * A port of dugcanlift-kit's data/plan-day-totals-reference.mjs, the rule
 * LiftCore.PlanDayTotals (Swift) and com.dugcanlift.kit.PlanDayTotals (Kotlin)
 * hold too. plan-day-totals.test.mjs runs every case in
 * fixtures/plan-day-totals-cases.json through `lines`, so a day that reads
 * differently here than on LIFT iPhone fails here. Spec: LIFT superproject,
 * docs/superpowers/specs/2026-11-30-plan-day-totals-design.md.
 *
 * Plain globals, as shopping.js is. It reads `doughRoundText` from dough.js,
 * which loads first: half away from zero on the value's shortest decimal
 * string, the rounding the dough table and the shopping amounts already use,
 * so all six builds agree on a tie. Reads only; nothing here is stored.
 */
const LiftPlanTotals = (() => {
  'use strict';

  // Words on screen go through i18n.js; without it (node tests), English.
  var t = function (s, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.t(s, v)
      : String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? String(v[k]) : m; });
  };
  var tn = function (one, other, n, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.tn(one, other, n, v) : t(n === 1 ? one : other, Object.assign({ count: n }, v));
  };

  const FIGURES = ['calories', 'proteinG', 'carbsG', 'fatG'];
  const SLOTS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  /* Present, and not the all-zero "macros not set" shape. Fiber does not
   * count, so a zero-calorie dinner never quietly lowers a day. */
  const hasNutrition = (m) => m != null && FIGURES.some((k) => num(m[k]) !== 0);

  /* A goal is no goal when it is missing or its calories are not above 0. */
  const usableGoal = (g) => (g != null && num(g.calories) > 0 ? g : null);

  /* Zero or two lines. A meal without nutrition is left out of the sums,
   * never counted as zero, and the first line then says how many meals the
   * totals cover. Sums are unrounded; each number is rounded once, last, with
   * no digit grouping. */
  function lines(meals, goal) {
    const covered = meals.filter(hasNutrition);
    if (!covered.length) return [];
    const sum = {};
    FIGURES.forEach((k) => { sum[k] = covered.reduce((t, m) => t + num(m[k]), 0); });
    const r = (v) => doughRoundText(num(v), 0);
    const g = usableGoal(goal);
    const of = (k, unit) => (g ? t('{sum} of {goal}', { sum: r(sum[k]), goal: r(g[k]) }) + unit : `${r(sum[k])}${unit}`);
    let first = of('calories', ' kcal');
    if (covered.length < meals.length) first += t(' · from {covered} of {count} meals', { covered: covered.length, count: meals.length });
    return [first, t('Protein {protein} · Carbs {carbs} · Fat {fat}', { protein: of('proteinG', ' g'), carbs: of('carbsG', ' g'), fat: of('fatG', ' g') })];
  }

  /* What logging this planned meal stands for, unrounded: its per-gram
   * snapshot times its grams when it was planned by weight
   * (BACKUP-FORMAT's `amountGrams` and `snapshotNutritionPerGram`, which a
   * backup from LIFT iPhone or Android carries), otherwise its per-serving
   * snapshot times its servings. Null when it has neither: no nutrition, never
   * zero. LIFT iPhone's PlannedMeal.scaledNutrition, the same rule. The plan
   * row's calories read this too. */
  function mealFigures(m) {
    if (!m) return null;
    const grams = Number(m.amountGrams);
    const perGram = m.snapshotNutritionPerGram;
    const [per, factor] = grams > 0 && perGram ? [perGram, grams]
      : m.snapshotNutrition ? [m.snapshotNutrition, num(Number(m.servings))]
        : [null, 0];
    if (!per) return null;
    const out = {};
    FIGURES.forEach((k) => { out[k] = num(per[k]) * factor; });
    return out;
  }

  /* The day's planned meals, in the four slots the plan shows. */
  const dayMeals = (plan, day) => (plan || []).filter((m) => m && m.date === day && SLOTS.includes(m.meal));

  /* The lines under one day's heading. */
  const dayLines = (plan, day, goal) => lines(dayMeals(plan, day).map(mealFigures), goal);

  return { hasNutrition, lines, mealFigures, dayMeals, dayLines };
})();
