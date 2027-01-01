/* Moving a planned meal to another day or meal in Cook -> Plan.
 *
 * A move changes the meal's day and meal and nothing else: the same id,
 * recipe, servings and client. Dropping on a slot that already holds a meal
 * adds beside it (a slot holds several meals), and a move onto its own slot
 * does nothing. Only the plan client's meals move, and only to the plan's
 * shown days, which app.js offers. The plan link and the day's totals rebuild
 * from the moved meal as they do from any edit.
 *
 * Every move can be made without a drag: the Move button on each meal opens a
 * panel with the day and the meal. A drag (HTML drag and drop) carries only the
 * meal's id, under a private type no other app reads.
 *
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 20. No DOM and no storage, so plan-move.test.mjs drives every rule.
 */
(function (global) {
  'use strict';

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };

  var MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  var DRAG_TYPE = 'application/x-dugcanlift-meal';

  function label(meal) { return t(meal.charAt(0) + meal.slice(1).toLowerCase()); }

  /** Whether the panel's choice differs from where the meal is. */
  function canMove(meal, day, slot) {
    return !!meal && (day !== meal.date || slot !== meal.meal);
  }

  /** `plans` with one meal moved, and the moved meal; the same list and null
   *  when nothing moves. */
  function move(plans, id, clientId, day, slot) {
    var list = Array.isArray(plans) ? plans : [];
    var found = list.find(function (p) { return p && p.id === id && p.clientId === clientId; });
    if (!found || !day || MEALS.indexOf(slot) < 0 || !canMove(found, day, slot)) {
      return { plans: plans, moved: null };
    }
    var moved = {};
    Object.keys(found).forEach(function (k) { moved[k] = found[k]; });
    moved.date = day;
    moved.meal = slot;
    return {
      plans: list.map(function (p) { return p === found ? moved : p; }),
      moved: moved,
    };
  }

  function mealChoices() {
    return MEALS.map(function (m) { return { value: m, label: label(m) }; });
  }

  function title(name) { return t('Move {name}', { name: name }); }

  /** The Move button's accessible name. */
  function moveName(name) { return t('Move {name}', { name: name }); }

  /** What a screen reader hears after a move: the day as the plan shows it,
   *  the meal lowercased. */
  function movedMessage(name, dayLabel, meal) {
    return t('Moved {name} to {day}, {meal}.', { name: name, day: dayLabel, meal: label(meal).toLowerCase() });
  }

  global.CoachPlanMove = {
    MEALS: MEALS,
    DRAG_TYPE: DRAG_TYPE,
    canMove: canMove,
    move: move,
    mealChoices: mealChoices,
    title: title,
    moveName: moveName,
    movedMessage: movedMessage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
