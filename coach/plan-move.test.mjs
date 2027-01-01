import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import './test-english.mjs';

// Moving a planned meal in Cook -> Plan (plan-move.js), by the Move panel or
// by a drag, and the page's wiring of both. Test names are the ones every Cook
// build carries (LIFT superproject docs/superpowers/plans/2026-12-02-cook-
// fill-week-drag-collections-duplicate.md). Run from the repo root:
// node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['plan-move.js'].forEach(load);
const M = win.CoachPlanMove;
const plain = (v) => JSON.parse(JSON.stringify(v));

const meal = (id, clientId, date, mealName, servings = 1) =>
  ({ id, clientId, recipeId: 'chili', recipeName: 'Turkey chili', date, meal: mealName, servings });
const PLANS = () => [
  meal('a', 'jordan', '2026-12-07', 'DINNER', 1.5),
  meal('b', 'jordan', '2026-12-08', 'DINNER'),
  meal('c', 'sam', '2026-12-07', 'DINNER'),
];

test('testMoveChangesOnlyDayAndMeal', () => {
  const plans = PLANS();
  const before = JSON.stringify(plans);
  const { plans: after, moved } = M.move(plans, 'a', 'jordan', '2026-12-09', 'LUNCH');
  assert.equal(JSON.stringify(plans), before, 'the old list is not changed');
  assert.deepEqual(plain(after[0]), { id: 'a', clientId: 'jordan', recipeId: 'chili', recipeName: 'Turkey chili',
    date: '2026-12-09', meal: 'LUNCH', servings: 1.5 }, 'id, recipe, servings and client stay');
  assert.deepEqual(plain(after.slice(1)), plain(plans.slice(1)), 'nothing else moves');
  assert.equal(after.length, plans.length);
  assert.equal(moved.id, 'a');
  // Keys the stored meal did not have are not added.
  assert.deepEqual(Object.keys(after[0]).sort(), Object.keys(plans[0]).sort());
});

test('testMoveToItsOwnSlotIsANoOp', () => {
  const plans = PLANS();
  const result = M.move(plans, 'a', 'jordan', '2026-12-07', 'DINNER');
  assert.equal(result.plans, plans);
  assert.equal(result.moved, null);
});

test('dropping on an occupied slot adds beside what is there', () => {
  const { plans } = M.move(PLANS(), 'a', 'jordan', '2026-12-08', 'DINNER');
  assert.deepEqual(plans.filter((p) => p.date === '2026-12-08' && p.meal === 'DINNER').map((p) => p.id), ['a', 'b']);
});

test("only the plan client's meal moves, and an unknown id or slot moves nothing", () => {
  const plans = PLANS();
  assert.equal(M.move(plans, 'c', 'jordan', '2026-12-09', 'LUNCH').plans, plans, "another client's meal");
  assert.equal(M.move(plans, 'zzz', 'jordan', '2026-12-09', 'LUNCH').plans, plans);
  assert.equal(M.move(plans, 'a', 'jordan', '2026-12-09', 'BRUNCH').plans, plans);
  assert.equal(M.move(plans, 'a', 'jordan', '', 'LUNCH').plans, plans);
});

test('the words: the panel, its choices, and what a screen reader hears', () => {
  assert.equal(M.title('Turkey chili'), 'Move Turkey chili');
  assert.equal(M.moveName('Turkey chili'), 'Move Turkey chili');
  assert.equal(M.movedMessage('Turkey chili', 'Tuesday', 'DINNER'), 'Moved Turkey chili to Tuesday, dinner.');
  assert.equal(M.movedMessage('Oats', 'Today', 'BREAKFAST'), 'Moved Oats to Today, breakfast.');
  assert.deepEqual(plain(M.MEALS), ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']);
  assert.deepEqual(plain(M.mealChoices()), [
    { value: 'BREAKFAST', label: 'Breakfast' }, { value: 'LUNCH', label: 'Lunch' },
    { value: 'DINNER', label: 'Dinner' }, { value: 'SNACK', label: 'Snack' }]);
  assert.equal(M.canMove(PLANS()[0], '2026-12-07', 'DINNER'), false, 'Move is off until one changes');
  assert.equal(M.canMove(PLANS()[0], '2026-12-08', 'DINNER'), true);
  assert.equal(M.canMove(PLANS()[0], '2026-12-07', 'SNACK'), true);
  assert.equal(M.DRAG_TYPE, 'application/x-dugcanlift-meal');
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

const sourceOf = (signature) => {
  const start = app.indexOf(signature);
  assert.ok(start > 0, `${signature} moved; re-point this test`);
  return app.slice(start, app.indexOf('\n}\n', start) + 2);
};

/* A stand-in for the few elements the Move panel touches: enough DOM to run
 * the page's own openMovePanel and moveMeal, unchanged, with no drag event
 * anywhere. */
function fakeElement(id) {
  return {
    id, value: '', textContent: '', disabled: false, innerHTML: '', children: [], hidden: true,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, appendChild(child) { this.children.push(child); },
    focus() {},
  };
}

test('testMoveWithoutDragging', () => {
  const elements = {};
  const $ = (sel) => (elements[sel] = elements[sel] || fakeElement(sel));
  const document = { createElement: () => fakeElement('option'), querySelector: () => null };
  let saved = null;
  let rendered = 0;
  const said = [];
  const stores = { plans: PLANS() };
  const run = new Function('$', 'document', 'CoachPlanMove', 'stores', 'save', 'COOK_KEY', 'renderCook',
    'cookWeek', 'dayWords', 'planClientId', 'openPanel', 'closePanel', 'say',
    `let plans = stores.plans;
     ${sourceOf('function moveMeal(id, day, meal) {')}
     ${sourceOf('function openMovePanel(p) {')}
     return { openMovePanel, get plans() { return plans; } };`);
  const page = run($, document, M, stores, (key, value) => { saved = [key, value]; }, { plans: 'coach.plans' },
    () => { rendered += 1; }, () => ['2026-12-07', '2026-12-08', '2026-12-09'],
    (d) => ({ '2026-12-07': 'Today', '2026-12-08': 'Tomorrow', '2026-12-09': 'Wednesday' })[d],
    'jordan', () => {}, () => {}, (text) => said.push(text));

  page.openMovePanel(stores.plans[0]);
  assert.equal($('#move-title').textContent, 'Move Turkey chili');
  assert.equal($('#move-day').value, '2026-12-07', 'starts on its own day');
  assert.equal($('#move-meal').value, 'DINNER', 'and its own meal');
  assert.equal($('#move-go').disabled, true, 'Move is off until one changes');
  assert.deepEqual($('#move-day').children.map((o) => o.textContent), ['Today', 'Tomorrow', 'Wednesday']);
  assert.deepEqual($('#move-meal').children.map((o) => o.textContent), ['Breakfast', 'Lunch', 'Dinner', 'Snack']);

  $('#move-day').value = '2026-12-09';
  $('#move-day').onchange();
  assert.equal($('#move-go').disabled, false);
  $('#move-meal').value = 'LUNCH';
  $('#move-meal').onchange();
  $('#move-go').onclick();

  assert.equal(page.plans[0].date, '2026-12-09');
  assert.equal(page.plans[0].meal, 'LUNCH');
  assert.equal(page.plans[0].servings, 1.5);
  assert.deepEqual(saved, ['coach.plans', page.plans]);
  assert.equal(rendered, 1);
  assert.deepEqual(said, ['Moved Turkey chili to Wednesday, lunch.']);
});

test('a drag carries only the id, under the private type, and drops through moveMeal', () => {
  const render = sourceOf('function renderCookPlan() {');
  assert.ok(render.includes("cookEl('button', 'chip', t('Move'))"), 'a visible Move on every meal');
  assert.ok(render.includes('openMovePanel(p)'));
  assert.ok(render.includes('draggable = true'));
  assert.ok(render.includes('setData(CoachPlanMove.DRAG_TYPE, p.id)'));
  assert.ok(render.includes('getData(CoachPlanMove.DRAG_TYPE)'));
  assert.ok(render.includes('moveMeal('));
  assert.ok(!render.includes("setData('text"), 'nothing another app reads');
  // Move sits before Remove on each meal, as "beside Remove".
  assert.ok(render.indexOf("'Move'") < render.indexOf("'Remove'"));
});

test('the Move panel and the spoken status are on the page', () => {
  ['id="move-panel"', 'id="move-title"', 'id="move-day"', 'id="move-meal"', 'id="move-go"', 'id="move-cancel"',
    'id="plan-status"'].forEach((id) => assert.ok(html.includes(id), id));
  assert.match(html, /id="plan-status"[^>]*aria-live="polite"|aria-live="polite"[^>]*id="plan-status"/);
  assert.ok(html.indexOf('src="plan-move.js"') > 0 && html.indexOf('src="plan-move.js"') < html.indexOf('src="app.js"'));
  assert.ok(sw.includes("'/coach/plan-move.js'"));
  assert.ok(readFileSync('coach/style.css', 'utf8').includes('.droptarget'));
});
