/* Fill my week, as LIFT web wires it: what goes into the kit's search, what
 * the review shows, and what Add books. Spec: LIFT superproject,
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 19.
 *
 * The search and its summary are the kit's (cook/fill-week.js, LiftFillWeek),
 * never re-derived here. This file only says how this build's data reaches
 * it:
 *
 * - A recipe's per-serving figures are its `nutritionPerServing`; one without
 *   macros, or with the all-zero "macros not set" shape, is never picked and
 *   is counted in the summary instead (the kit's rule).
 * - A planned meal's figures are `LiftPlanTotals.mealFigures`, the meal's own
 *   scaled snapshot -- the figure the day's totals add up, grams included.
 * - The goal is the one Home reads. No goal, or 0 calories, and Fill is off
 *   with a line saying why.
 * - The review's day lines are `LiftPlanTotals.lines` over the day's planned
 *   meals plus the suggestions as they stand, which is exactly what the day's
 *   heading would read once they were booked.
 * - Nothing is booked until Add, and Add books every suggestion left in one
 *   new plan, each in the shape a placed meal has.
 * - The four Meals to fill toggles are remembered on this device under
 *   `lift.fillWeekSlots`: not a KEY, so never in a backup.
 *
 * Nothing on this screen grades a day: no "best", no percentage, no color.
 * The only verdict on a day is the day-totals lines, which state numbers.
 *
 * Plain globals, as plan-day-totals.js is. Reads LiftPlanTotals, which loads
 * first.
 */
const LiftFillInput = (() => {
  'use strict';

  // Words on screen go through i18n.js; without it (node tests), English.
  var t = function (s, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.t(s, v)
      : String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? String(v[k]) : m; });
  };
  var tn = function (one, other, n, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.tn(one, other, n, v) : t(n === 1 ? one : other, Object.assign({ count: n }, v));
  };

  const WORDS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const SLOTS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  const FIGURES = ['calories', 'proteinG', 'carbsG', 'fatG'];
  const SLOTS_KEY = 'lift.fillWeekSlots';
  const DEFAULT_SLOTS = ['breakfast', 'lunch', 'dinner'];
  const SERVING_OPTIONS = [0.5, 1, 1.5, 2, 3, 4];

  const TITLE = t('Fill my week');
  const INTRO = [t('Picks from your recipes to come close to your goal each day.'),
    t('Nothing is planned until you add it.')];
  const SLOTS_LABEL = t('Meals to fill');
  const RECIPES_LABEL = t('Recipes');
  const RULES = [t('Only empty meals are filled. A recipe is used at most once a day and twice a week.'),
    t('A recipe tagged breakfast, lunch, dinner or snack is used only for that meal.')];
  const NEEDS_GOAL = t('Fill my week needs your goal. Set one first.');
  const NO_MACROS = t('None of your recipes has macros yet.');
  const ALREADY = t('Already planned:');

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const usableGoal = (g) => (g != null && num(g.calories) > 0 ? g : null);

  /* The toggles as this device last left them; Breakfast, Lunch and Dinner
   * until then. In meal order, meal words only. */
  function slots(storage) {
    let raw = null;
    try { raw = storage ? storage.getItem(SLOTS_KEY) : null; } catch (e) { raw = null; }
    if (raw == null) return DEFAULT_SLOTS.slice();
    let list;
    try { list = JSON.parse(raw); } catch (e) { return DEFAULT_SLOTS.slice(); }
    if (!Array.isArray(list)) return DEFAULT_SLOTS.slice();
    return WORDS.filter((w) => list.includes(w));
  }

  function saveSlots(storage, list) {
    try { storage.setItem(SLOTS_KEY, JSON.stringify(WORDS.filter((w) => (list || []).includes(w)))); } catch (e) {
      /* A full store costs remembering, nothing else. */
    }
  }

  /* Null when Fill can run, otherwise the one line under the disabled button.
   * The goal is said first: without one there is nothing to aim at. */
  function offer(goal, recipes) {
    if (!usableGoal(goal)) return NEEDS_GOAL;
    if (!(recipes || []).some((r) => LiftPlanTotals.hasNutrition(r && r.nutritionPerServing))) return NO_MACROS;
    return null;
  }

  const fourFigures = (f) => {
    if (f == null) return null;
    const out = {};
    FIGURES.forEach((k) => { out[k] = f[k]; });
    return out;
  };

  /* The kit's request, from the plan and the library as this build stores
   * them. */
  function request({ today, days, slots: chosen, goal, chip, recipes, plan }) {
    const shown = days || [];
    return {
      today,
      days: shown.slice(),
      slots: (chosen || []).slice(),
      goal: fourFigures(goal),
      chip: chip == null ? null : chip,
      recipes: (recipes || []).map((r) => ({
        id: r.id,
        name: r.name,
        perServing: r.nutritionPerServing == null ? null : fourFigures(r.nutritionPerServing),
        tags: Array.isArray(r.tags) ? r.tags.slice() : [],
      })),
      planned: (plan || []).filter((m) => m && shown.includes(m.date) && SLOTS.includes(m.meal)).map((m) => ({
        day: m.date,
        slot: m.meal.toLowerCase(),
        recipeId: m.recipeId,
        figures: LiftPlanTotals.mealFigures(m),
      })),
    };
  }

  /* The kit's picks as the review holds them: the plan's own upper-case meal. */
  const fromPicks = (picks) => (picks || []).map((p) => ({
    day: p.day, meal: p.slot.toUpperCase(), recipeId: p.recipeId, servings: p.servings,
  }));

  /* The days the review shows, in the order the picks came. */
  function reviewDays(suggestions) {
    const out = [];
    (suggestions || []).forEach((s) => { if (!out.includes(s.day)) out.push(s.day); });
    return out;
  }

  /* A suggestion as the plan entry Add would make of it: placeMeal's shape,
   * the per-serving snapshot never pre-scaled. Null when its recipe is gone. */
  function asMeal(s, recipeById, id) {
    const r = recipeById(s.recipeId);
    if (!r) return null;
    return {
      id,
      recipeId: r.id,
      recipeName: r.name,
      date: s.day,
      meal: s.meal,
      servings: s.servings,
      snapshotNutrition: r.nutritionPerServing,
      loggedFoodEntryId: null,
    };
  }

  /* The plan with every suggestion booked, as one new array. */
  function book(plan, suggestions, recipeById, makeId) {
    const made = (suggestions || []).map((s) => asMeal(s, recipeById, null)).filter(Boolean)
      .map((m) => ({ ...m, id: makeId() }));
    return [...(plan || []), ...made];
  }

  /* The day's lines as they would read with the suggestions booked. */
  function dayLines(plan, day, suggestions, recipeById, goal) {
    const planned = LiftPlanTotals.dayMeals(plan, day).map(LiftPlanTotals.mealFigures);
    const suggested = (suggestions || []).filter((s) => s.day === day)
      .map((s) => asMeal(s, recipeById, 'suggested'))
      .filter(Boolean)
      .map(LiftPlanTotals.mealFigures);
    return LiftPlanTotals.lines([...planned, ...suggested], goal);
  }

  const addLabel = (n) => tn('Add {count} meal to the plan', 'Add {count} meals to the plan', n);

  /* The servings menu, plus whatever Change returned when it is not on it. */
  function servingOptions(current) {
    const out = SERVING_OPTIONS.slice();
    if (num(current) > 0 && !out.includes(current)) out.push(current);
    return out.sort((a, b) => a - b);
  }

  const servingsName = (name) => t('Servings of {name}', { name });
  // The meal word in the reader's language: "dinner" in English, as before.
  const mealWord = (meal) => { const m = String(meal).toLowerCase(); return t(m.charAt(0).toUpperCase() + m.slice(1)).toLowerCase(); };
  const changeName = (dayLabel, meal) => t('Change {day} {meal}', { day: dayLabel, meal: mealWord(meal) });
  const removeName = (name) => t('Remove {name} from the suggestions', { name });

  return {
    SLOTS_KEY,
    DEFAULT_SLOTS,
    SERVING_OPTIONS,
    TITLE,
    INTRO,
    SLOTS_LABEL,
    RECIPES_LABEL,
    RULES,
    NEEDS_GOAL,
    NO_MACROS,
    ALREADY,
    slots,
    saveSlots,
    offer,
    request,
    fromPicks,
    reviewDays,
    book,
    dayLines,
    addLabel,
    servingOptions,
    servingsName,
    changeName,
    removeName,
  };
})();
