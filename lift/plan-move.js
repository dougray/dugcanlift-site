/* Moving a planned meal to another day or meal: the rule the Move panel and a
 * drop on a slot both run. Spec: LIFT superproject,
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 20.
 *
 * - A move changes the meal's day and meal and nothing else: its id, recipe,
 *   servings or grams and snapshot stay, and a coach's meal moves like any
 *   other.
 * - Moving onto an occupied slot adds the meal beside what is there. Nothing
 *   is swapped or replaced.
 * - A move onto the meal's own slot does nothing, and neither does moving a
 *   logged meal: it is in the food log on its day.
 * - A drag carries only the meal's id, under this app's own type, so a drop
 *   of text or a link from elsewhere is never read as a meal.
 *
 * Plain script, as shopping.js is: sets window.LiftPlanMove. Pure; app.js
 * saves and draws.
 */
(function (global) {
  'use strict';

  var SLOTS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
  var DRAG_TYPE = 'application/x-dugcanlift-meal';

  function slotLabel(meal) { return meal.charAt(0) + meal.slice(1).toLowerCase(); }

  function canMove(meal) { return !!meal && !meal.loggedFoodEntryId; }

  /** The plan after moving meal `id` to `day` and `meal`, and the moved meal,
   *  or the same plan and null when nothing moves. */
  function move(plan, id, day, meal) {
    var list = plan || [];
    var found = list.find(function (m) { return m && m.id === id; });
    if (!found || !canMove(found) || !day || SLOTS.indexOf(meal) < 0) return { plan: list, moved: null };
    if (found.date === day && found.meal === meal) return { plan: list, moved: null };
    var moved = Object.assign({}, found, { date: day, meal: meal });
    return {
      plan: list.map(function (m) { return m === found ? moved : m; }),
      moved: moved,
    };
  }

  /** "Moved Turkey chili to Tue, Dec 8, dinner." -- the day as the plan shows it. */
  function announcement(name, dayLabel, meal) {
    return 'Moved ' + name + ' to ' + dayLabel + ', ' + String(meal).toLowerCase() + '.';
  }

  function title(name) { return 'Move ' + name; }

  /** True while a drag carries a meal; the id itself is readable only on drop. */
  function carriesMeal(transfer) {
    return !!transfer && Array.prototype.indexOf.call(transfer.types || [], DRAG_TYPE) >= 0;
  }

  function droppedId(transfer) {
    if (!carriesMeal(transfer)) return null;
    return transfer.getData(DRAG_TYPE) || null;
  }

  global.LiftPlanMove = {
    SLOTS: SLOTS,
    DRAG_TYPE: DRAG_TYPE,
    slotLabel: slotLabel,
    canMove: canMove,
    move: move,
    announcement: announcement,
    title: title,
    buttonName: title,
    carriesMeal: carriesMeal,
    droppedId: droppedId,
  };
})(typeof window !== 'undefined' ? window : globalThis);
