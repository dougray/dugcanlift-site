import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Cook week tools reach no format: a moved, filled or duplicated thing is an
// ordinary one, the plan link and the backup are what they were for a store
// that uses none of this, and PLAN-FORMAT and BACKUP-FORMAT do not change.
// Spec: LIFT superproject docs/superpowers/specs/2026-12-02-cook-fill-week-
// drag-collections-duplicate-design.md, "Wire, backup and schema". Run from
// the repo root: node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/tags.js', 'cook/fill-week.js', 'cook/copy-name.js', 'sides.js', 'prescriptions.js', 'nutrients.js',
  'recipe-nutrition.js', 'road-picks.js', 'dough.js', 'shopping.js', 'recipe-tags.js', 'plan-day-totals.js',
  'plan-move.js', 'duplicate.js', 'fill-week-plan.js'].forEach(load);

const app = readFileSync('coach/app.js', 'utf8');
const sourceOf = (signature) => {
  const start = app.indexOf(signature);
  assert.ok(start > 0, `${signature} moved; re-point this test`);
  return app.slice(start, app.indexOf('\n}\n', start) + 2);
};

const nutrition = (calories, proteinG, carbsG, fatG) => ({ calories, proteinG, carbsG, fatG, fiberG: 0 });
const RECIPES = [
  { id: 'oats', name: 'Oats', servings: 2, ingredients: [], steps: [], nutritionPerServing: nutrition(400, 20, 60, 10) },
  { id: 'chili', name: 'Chili', servings: 4, ingredients: [], steps: [], nutritionPerServing: nutrition(520, 38, 45, 18) },
];
const JORDAN = { id: 'jordan', name: 'Jordan', goal: { calories: 1800, proteinG: 140, carbsG: 180, fatG: 60 } };
const meal = (id, recipeId, date, mealName, servings = 1) =>
  ({ id, clientId: 'jordan', recipeId, recipeName: RECIPES.find((r) => r.id === recipeId).name,
    date, meal: mealName, servings });

function planLink(plans, recipes = RECIPES) {
  const run = new Function('clients', 'plans', 'sessions', 'settings', 'recipes', 'workouts',
    'roadPicks', 'CoachRoadPicks', 'CoachRecipeNutrition', 'CoachNutrients', 'CoachPrescriptions',
    `const recipeById = (id) => recipes.find((r) => r.id === id);
     const workoutById = (id) => workouts.find((w) => w.id === id);
     const picksFor = (id) => CoachRoadPicks.normalise((roadPicks || {})[id] || []);
     ${sourceOf('function planPayload(clientId) {')}
     return planPayload;`);
  return JSON.stringify(run([JORDAN], plans, [], { name: 'Coach' }, recipes, [], {}, win.CoachRoadPicks,
    win.CoachRecipeNutrition, win.CoachNutrients, win.CoachPrescriptions)('jordan'));
}

test('a moved meal is an ordinary meal in the plan link', () => {
  const moved = win.CoachPlanMove.move([meal('a', 'chili', '2026-12-07', 'DINNER', 2)],
    'a', 'jordan', '2026-12-09', 'LUNCH').plans;
  assert.equal(planLink(moved), planLink([meal('a', 'chili', '2026-12-09', 'LUNCH', 2)]));
});

test('a filled meal is an ordinary meal in the plan link', () => {
  const state = win.CoachFillWeek.start({ picks: [{ day: '2026-12-07', slot: 'dinner', recipeId: 'chili', servings: 1.5 }] });
  const booked = win.CoachFillWeek.book([], state, 'jordan', (id) => RECIPES.find((r) => r.id === id), () => 'x');
  assert.equal(planLink(booked), planLink([meal('x', 'chili', '2026-12-07', 'DINNER', 1.5)]));
});

test('testNothingNewInTheBackup', () => {
  // saveBackup, run on a store that uses none of this, writes exactly the
  // shape it always did: nothing from Fill, Move, Add all or Duplicate.
  const stores = {
    clients: [JORDAN], settings: { name: 'Coach', email: '', unit: null }, recipes: RECIPES,
    plans: [meal('a', 'chili', '2026-12-07', 'DINNER')], workouts: [], sessions: [], roadPicks: {},
    sentPlans: [], shoppingItems: [], shoppingNotes: [],
  };
  let written = null;
  const run = new Function('clients', 'settings', 'recipes', 'plans', 'workouts', 'sessions', 'roadPicks',
    'sentPlans', 'shoppingItems', 'shoppingNotes', 'CoachSides', 'CoachPrescriptions', 'CoachShopping',
    'Blob', 'URL', 'el', 'todayKey',
    `${sourceOf('function saveBackup() {')}\nreturn saveBackup;`);
  run(stores.clients, stores.settings, stores.recipes, stores.plans, stores.workouts, stores.sessions,
    stores.roadPicks, stores.sentPlans, stores.shoppingItems, stores.shoppingNotes, win.CoachSides,
    win.CoachPrescriptions, win.CoachShopping,
    function Blob(parts) { written = parts.join(''); }, { createObjectURL: () => 'blob:', revokeObjectURL() {} },
    () => ({ click() {} }), () => '2026-12-07')();
  assert.equal(written, JSON.stringify({ v: 2, clients: stores.clients, settings: stores.settings,
    recipes: RECIPES, plans: stores.plans, workouts: [], sessions: [], roadPicks: {} }, null, 1));
  const backup = sourceOf('function saveBackup() {');
  ['fillWeek', 'CoachFillWeek', 'CoachPlanMove', 'CoachAddAll', 'CoachDuplicate'].forEach((name) =>
    assert.ok(!backup.includes(name), name));
});

test('a duplicate is an ordinary recipe in the plan link, under its own name', () => {
  const copy = win.CoachDuplicate.recipe(RECIPES[1], RECIPES, () => 'chili-2', 0);
  const link = JSON.parse(planLink([{ id: 'm', clientId: 'jordan', recipeId: 'chili-2', recipeName: copy.name,
    date: '2026-12-07', meal: 'DINNER', servings: 1 }], RECIPES.concat([copy])));
  assert.equal(link.r[0].n, 'Chili copy');
  assert.deepEqual(link.r[0].u, JSON.parse(planLink([meal('m', 'chili', '2026-12-07', 'DINNER')])).r[0].u);
});

test('nothing new reaches for the network', () => {
  ['plan-move.js', 'duplicate.js', 'add-all.js', 'fill-week-plan.js', 'cook/fill-week.js', 'cook/copy-name.js']
    .forEach((file) => {
      const src = readFileSync(`coach/${file}`, 'utf8');
      ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((call) =>
        assert.ok(!src.includes(call), `${file} calls ${call}`));
    });
});

test('the shell cache was bumped for the new files', () => {
  const sw = readFileSync('coach/sw.js', 'utf8');
  const version = Number(/const CACHE = 'coach-v(\d+)';/.exec(sw)[1]);
  assert.ok(version >= 53, 'bump CACHE in sw.js when a shell file changes');
});
