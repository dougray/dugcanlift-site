import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Moving a planned meal (LIFT superproject,
// docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
// section 20). plan-move.js holds the rule the Move panel and a drop both run;
// this file checks that rule. cook-week-dom.test.mjs checks the screen.
// Run from the repo root: node --test lift/*.test.mjs

const shim = { window: {} };
new Function('window', readFileSync('lift/plan-move.js', 'utf8')).call(shim, shim.window);
const M = shim.window.LiftPlanMove;

const meal = (over = {}) => ({
  id: 'm1', recipeId: 'r1', recipeName: 'Turkey chili', date: '2026-12-08', meal: 'DINNER',
  servings: 1.5, snapshotNutrition: { calories: 500, proteinG: 40, carbsG: 50, fatG: 12 }, loggedFoodEntryId: null,
  ...over,
});

test('testMoveChangesOnlyDayAndMeal', () => {
  const other = meal({ id: 'm2', date: '2026-12-09', meal: 'LUNCH' });
  const grams = meal({ id: 'm3', amountGrams: 250, snapshotNutritionPerGram: { calories: 2 }, fromCoach: true });
  const plan = [meal(), other, grams];
  const before = structuredClone(plan);

  const out = M.move(plan, 'm1', '2026-12-10', 'BREAKFAST');
  assert.deepEqual(out.plan[0], { ...before[0], date: '2026-12-10', meal: 'BREAKFAST' });
  assert.equal(out.moved.id, 'm1');
  assert.deepEqual(out.plan[1], before[1], 'the other meals are untouched');
  assert.deepEqual(plan, before, 'the plan passed in is not changed');

  // A meal planned by weight keeps its grams and per-gram snapshot, and a
  // coach's meal moves like any other.
  const byWeight = M.move(plan, 'm3', '2026-12-09', 'LUNCH');
  assert.deepEqual(byWeight.plan[2], { ...before[2], date: '2026-12-09', meal: 'LUNCH' });
  assert.equal(byWeight.plan.length, 3, 'a move adds beside what is there; nothing is replaced');
});

test('testMoveToItsOwnSlotIsANoOp', () => {
  const plan = [meal()];
  const out = M.move(plan, 'm1', '2026-12-08', 'DINNER');
  assert.equal(out.moved, null);
  assert.equal(out.plan, plan, 'the same plan back, so nothing is saved');
});

test('testALoggedMealCannotMove', () => {
  const logged = meal({ loggedFoodEntryId: 'f1' });
  assert.equal(M.canMove(logged), false);
  assert.equal(M.canMove(meal()), true);
  const plan = [logged];
  const out = M.move(plan, 'm1', '2026-12-09', 'DINNER');
  assert.equal(out.moved, null);
  assert.equal(out.plan, plan);
});

test('an unknown meal or slot moves nothing', () => {
  const plan = [meal()];
  assert.equal(M.move(plan, 'nope', '2026-12-09', 'DINNER').moved, null);
  assert.equal(M.move(plan, 'm1', '2026-12-09', 'BRUNCH').moved, null);
  assert.equal(M.move(plan, 'm1', '', 'DINNER').moved, null);
});

test('what a screen reader hears after a move', () => {
  assert.equal(M.announcement('Turkey chili', 'Tue, Dec 8', 'DINNER'), 'Moved Turkey chili to Tue, Dec 8, dinner.');
  assert.equal(M.announcement('Oats', 'Today', 'BREAKFAST'), 'Moved Oats to Today, breakfast.');
});

test('the panel words and the drag type', () => {
  assert.equal(M.title('Turkey chili'), 'Move Turkey chili');
  assert.equal(M.buttonName('Turkey chili'), 'Move Turkey chili');
  assert.deepEqual([...M.SLOTS], ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']);
  assert.deepEqual([...M.SLOTS].map(M.slotLabel), ['Breakfast', 'Lunch', 'Dinner', 'Snack']);
  assert.equal(M.DRAG_TYPE, 'application/x-dugcanlift-meal');
});

test('a drop reads only the meal id, and only from this app\'s own type', () => {
  const transfer = (types) => ({ types: Object.keys(types), getData: (t) => types[t] || '' });
  assert.equal(M.droppedId(transfer({ 'application/x-dugcanlift-meal': 'm1' })), 'm1');
  assert.equal(M.droppedId(transfer({ 'text/plain': 'm1' })), null, 'text from elsewhere is not a meal');
  assert.equal(M.droppedId(null), null);
  assert.equal(M.carriesMeal(transfer({ 'application/x-dugcanlift-meal': '' })), true);
  assert.equal(M.carriesMeal(transfer({ 'text/uri-list': 'x' })), false);
});
