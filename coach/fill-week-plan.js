/* Fill this week, Coach web's side of it.
 *
 * The search and its summary lines are the kit's (cook/fill-week.js,
 * LiftFillWeek, checked against the kit's fill-week-cases.json and the same in
 * all six Cook builds). This file is only what Coach feeds it and what Coach
 * does with the answer:
 *
 * - The goal is the selected plan client's own `goal`, the one they sent and
 *   the one day totals already read against. No goal, or one whose calories
 *   are not above 0, and Fill is off and says so, with the client's name.
 *   Coach never invents a target, and ranks recipes, never the client.
 * - A planned meal's figures are its recipe's current per-serving nutrition
 *   times its servings (CoachPlanDayTotals.mealFigures), what the plan link
 *   sends and what the day's totals read. Only this client's meals count.
 * - The review is a value: suggestions can be re-served, changed or removed,
 *   and the day's lines are recomputed from the plan plus what is left. Nothing
 *   is booked until Add, which books every row left in one go as ordinary
 *   meals; Back and Cancel book nothing.
 * - Which meals to fill is remembered on this device, not per client and not
 *   in a backup (app.js stores it under STORAGE_KEY).
 *
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 19. Every string here is the spec's.
 *
 * Needs cook/tags.js, cook/fill-week.js, recipe-tags.js and
 * plan-day-totals.js loaded first. No DOM and no storage, so
 * fill-week.test.mjs can drive every rule.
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

  var FIGURES = ['calories', 'proteinG', 'carbsG', 'fatG'];
  var SERVING_OPTIONS = [0.5, 1, 1.5, 2, 3, 4];
  var DEFAULT_SLOTS = ['breakfast', 'lunch', 'dinner'];
  var RULES = [
    'Only empty meals are filled. A recipe is used at most once a day and twice a week.',
    'A recipe tagged breakfast, lunch, dinner or snack is used only for that meal.',
  ];

  function kit() { return global.LiftFillWeek; }
  function totals() { return global.CoachPlanDayTotals; }
  function words() { return kit().MEAL_WORDS; }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  /** The four figures the search reads, or null when there are none. A
   *  non-finite figure is passed as it is; the kit reads it as 0. */
  function figures(n) {
    if (!n || typeof n !== 'object') return null;
    var out = {};
    FIGURES.forEach(function (k) { out[k] = typeof n[k] === 'number' ? n[k] : 0; });
    return out;
  }

  function usableGoal(goal) {
    return goal && num(goal.calories) > 0 ? goal : null;
  }

  /* ---------------- when it is offered ---------------- */

  /** Whether the button shows, whether it can be pressed, and the one line
   *  under it when it cannot. With no client, or no recipes, the plan screen
   *  shows its own state instead and the button is not shown. */
  function availability(client, recipes) {
    var list = Array.isArray(recipes) ? recipes : [];
    if (!client || !list.length) return { shown: false, enabled: false, line: null };
    if (!usableGoal(client.goal)) {
      return { shown: true, enabled: false,
        line: t("{name} hasn't sent a goal, so there is nothing to aim at.", { name: client.name }) };
    }
    var any = list.some(function (r) { return totals().hasNutrition(r && r.nutritionPerServing); });
    if (!any) return { shown: true, enabled: false, line: t('None of your recipes has macros yet.') };
    return { shown: true, enabled: true, line: null };
  }

  /** The sheet's opening sentence, naming the client. */
  function intro(client) {
    return t("Picks from your recipes to come close to {name}'s goal each day. "
      + 'Nothing is planned until you add it.', { name: client.name });
  }

  /* ---------------- the slots, remembered on this device ---------------- */

  /** The stored choice, read leniently: known words only, in meal order. A
   *  missing or unreadable value is the default, Breakfast, Lunch and Dinner. */
  function readSlots(raw) {
    var parsed = null;
    try { parsed = raw == null ? null : JSON.parse(raw); } catch (e) { parsed = null; }
    if (!Array.isArray(parsed)) return DEFAULT_SLOTS.slice();
    return words().filter(function (w) { return parsed.indexOf(w) >= 0; });
  }

  function writeSlots(slots) {
    return JSON.stringify(words().filter(function (w) { return (slots || []).indexOf(w) >= 0; }));
  }

  function toggleSlot(slots, slot) {
    var on = (slots || []).indexOf(slot) >= 0;
    return words().filter(function (w) {
      return w === slot ? !on : (slots || []).indexOf(w) >= 0;
    });
  }

  /* ---------------- what the search is given ---------------- */

  /** The kit's request from Coach's stores. `plans` is every planned meal;
   *  only the client's, on the given days, are passed. `mealFigures(plan)` is
   *  CoachPlanDayTotals.mealFigures against app.js's recipe lookup. */
  function request(o) {
    var client = o.client;
    var days = o.days || [];
    var goal = client && client.goal ? figures(client.goal) : null;
    var recipes = (o.recipes || []).map(function (r) {
      return {
        id: r.id,
        name: r.name,
        perServing: figures(r.nutritionPerServing),
        tags: global.CoachRecipeTags.of(r),
      };
    });
    var planned = (o.plans || []).filter(function (p) {
      return p && client && p.clientId === client.id && days.indexOf(p.date) >= 0;
    }).map(function (p) {
      return { day: p.date, slot: String(p.meal).toLowerCase(), recipeId: p.recipeId,
        figures: o.mealFigures(p) };
    });
    return {
      today: o.today,
      days: days.slice(),
      slots: (o.slots || []).slice(),
      goal: goal,
      chip: o.chip == null ? null : o.chip,
      recipes: recipes,
      planned: planned,
    };
  }

  /* ---------------- the review ---------------- */

  /** The review of a search's result: the days it picked for, in order, and
   *  one row a pick, each with a key that survives edits. */
  function start(result) {
    var days = [];
    var rows = (result.picks || []).map(function (p, i) {
      if (days.indexOf(p.day) < 0) days.push(p.day);
      return { key: 's' + i, day: p.day, slot: p.slot, recipeId: p.recipeId, servings: p.servings };
    });
    return { days: days, rows: rows };
  }

  function edit(state, key, change) {
    return {
      days: state.days,
      rows: state.rows.map(function (r) {
        if (r.key !== key) return r;
        var next = { key: r.key, day: r.day, slot: r.slot, recipeId: r.recipeId, servings: r.servings };
        Object.keys(change).forEach(function (k) { next[k] = change[k]; });
        return next;
      }),
    };
  }

  function setServings(state, key, servings) { return edit(state, key, { servings: servings }); }

  /** What Change returns from the plan's own recipe picker. */
  function replace(state, key, recipeId, servings) {
    return edit(state, key, { recipeId: recipeId, servings: servings });
  }

  function remove(state, key) {
    return { days: state.days, rows: state.rows.filter(function (r) { return r.key !== key; }) };
  }

  function count(state) { return state.rows.length; }

  /** The day's two lines as they would read with what is left booked: the
   *  client's meals that day, then the suggestions, through the same rule and
   *  figures day totals use. */
  function dayLines(state, day, o) {
    var existing = (o.plans || []).filter(function (p) {
      return p && p.clientId === o.client.id && p.date === day;
    }).map(o.mealFigures);
    var suggested = state.rows.filter(function (r) { return r.day === day; }).map(function (r) {
      return o.mealFigures({ recipeId: r.recipeId, servings: r.servings });
    });
    return totals().lines(existing.concat(suggested), o.client.goal || null);
  }

  /** The day's meals in meal order: the names already planned (no controls),
   *  and the suggestions. Meals with neither are left out. */
  function dayRows(state, day, o) {
    var out = [];
    words().forEach(function (slot) {
      var planned = (o.plans || []).filter(function (p) {
        return p && p.clientId === o.clientId && p.date === day && String(p.meal).toLowerCase() === slot;
      }).map(function (p) { return p.recipeName; });
      var suggestions = state.rows.filter(function (r) { return r.day === day && r.slot === slot; });
      if (planned.length || suggestions.length) {
        out.push({ slot: slot, planned: planned, suggestions: suggestions });
      }
    });
    return out;
  }

  /** Every row left, booked as ordinary meals for the client, in day then
   *  meal order. Returns a new list; the caller saves it once. */
  function book(plans, state, clientId, recipeById, newId) {
    var added = [];
    state.rows.forEach(function (r) {
      var recipe = recipeById(r.recipeId);
      if (!recipe) return;
      added.push({
        id: newId(),
        clientId: clientId,
        recipeId: recipe.id,
        recipeName: recipe.name,
        date: r.day,
        meal: r.slot.toUpperCase(),
        servings: r.servings,
      });
    });
    return (plans || []).concat(added);
  }

  /* ---------------- words ---------------- */

  function addLabel(n) {
    return tn(n, 'Add {n} meal to the plan', 'Add {n} meals to the plan');
  }

  function alreadyPlanned(name) { return t('Already planned: {name}', { name: name }); }

  function slotLabel(slot) { return t(slot.charAt(0).toUpperCase() + slot.slice(1)); }

  /** The servings menu, with a value the picker returned added in order. */
  function servingOptions(current) {
    var out = SERVING_OPTIONS.slice();
    if (typeof current === 'number' && current > 0 && out.indexOf(current) < 0) {
      out.push(current);
      out.sort(function (a, b) { return a - b; });
    }
    return out;
  }

  function servingsName(name) { return t('Servings of {name}', { name: name }); }
  function changeName(dayLabel, slot) { return t('Change {day} {meal}', { day: dayLabel, meal: slot }); }
  function removeName(name) { return t('Remove {name} from the suggestions', { name: name }); }

  global.CoachFillWeek = {
    STORAGE_KEY: 'coach.fillWeekSlots',
    SERVING_OPTIONS: SERVING_OPTIONS,
    DEFAULT_SLOTS: DEFAULT_SLOTS,
    RULES: RULES,
    availability: availability,
    intro: intro,
    readSlots: readSlots,
    writeSlots: writeSlots,
    toggleSlot: toggleSlot,
    request: request,
    start: start,
    setServings: setServings,
    replace: replace,
    remove: remove,
    count: count,
    dayLines: dayLines,
    dayRows: dayRows,
    book: book,
    addLabel: addLabel,
    alreadyPlanned: alreadyPlanned,
    slotLabel: slotLabel,
    servingOptions: servingOptions,
    servingsName: servingsName,
    changeName: changeName,
    removeName: removeName,
  };
})(typeof window !== 'undefined' ? window : globalThis);
