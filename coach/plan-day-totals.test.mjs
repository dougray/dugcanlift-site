import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// A planned day's totals in Cook -> Plan, against the kit's shared fixture
// (dugcanlift-kit data/plan-day-totals-cases.json, copied here unchanged with
// its .sha256), plus the spec's "Behavior to pin in tests" 2-6. Never
// regenerate the fixture from this code. Spec: LIFT superproject
// docs/superpowers/specs/2026-11-30-plan-day-totals-design.md.
// Run from the repo root: node --test coach/*.test.mjs

// Loaded the way the browser loads them, into one window, in index.html's
// order: plan-day-totals.js reads CoachDough's roundText.
const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['sides.js', 'dough.js', 'effort.js', 'prescriptions.js', 'nutrients.js', 'recipe-nutrition.js', 'road-picks.js',
  'shopping.js', 'plan-day-totals.js'].forEach(load);
const T = win.CoachPlanDayTotals;

const FIXTURE = 'plan-day-totals-cases';
const cases = JSON.parse(readFileSync(`coach/fixtures/${FIXTURE}.json`, 'utf8')).cases;

/* ---------------- 1. the fixture ---------------- */

test(`${FIXTURE}.json is the kit's bytes`, () => {
  const pinned = readFileSync(`coach/fixtures/${FIXTURE}.sha256`, 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/, `${FIXTURE}.sha256 should be one bare sha256`);
  const actual = createHash('sha256').update(readFileSync(`coach/fixtures/${FIXTURE}.json`)).digest('hex');
  assert.equal(actual, pinned,
    `${FIXTURE}.json is not the kit's copy: copy it and its .sha256 from dugcanlift-kit data/ together`);
});

test('the fixture holds the spec\'s cases', () => {
  ['spec-example', 'no-goal', 'partial-day', 'no-meal-has-nutrition', 'all-zero-meal-is-not-counted',
    'empty-day', 'goal-with-zero-calories', 'rounding', 'large-day-ungrouped', 'one-meal']
    .forEach((id) => assert.ok(cases.some((c) => c.id === id), `no case ${id}`));
});

cases.forEach((c) => {
  test(`plan day totals case ${c.id}`, () => {
    assert.deepEqual(T.lines(c.meals, c.goal), c.lines);
  });
});

/* ---------------- the store the plan is drawn from ---------------- */

const nutrition = (calories, proteinG, carbsG, fatG, extra = {}) =>
  ({ calories, proteinG, carbsG, fatG, fiberG: 0, ...extra });
const RECIPES = [
  { id: 'oats', name: 'Oats', servings: 2, nutritionPerServing: nutrition(310.5, 12.25, 48.4, 7.3) },
  { id: 'chili', name: 'Chili', servings: 4, nutritionPerServing: nutrition(520, 38, 45, 18) },
  { id: 'unset', name: 'Salad', servings: 1, nutritionPerServing: nutrition(0, 0, 0, 0) },
  { id: 'bare', name: 'Toast', servings: 1 },
];
const byId = (id) => RECIPES.find((r) => r.id === id);
const plan = (id, clientId, recipeId, servings, date = '2026-12-01', meal = 'DINNER') =>
  ({ id, clientId, recipeId, recipeName: byId(recipeId) ? byId(recipeId).name : 'Gone', date, meal, servings });

const JORDAN = { id: 'jordan', name: 'Jordan Reyes',
  goal: { calories: 2400, proteinG: 180, fatG: 70, carbsG: 260, fiberG: 30 } };
const SAM = { id: 'sam', name: 'Sam Ortiz',
  goal: { calories: 1800, proteinG: 120, fatG: 60, carbsG: 190, fiberG: 25 } };
const ALEX = { id: 'alex', name: 'Alex Kim', goal: null };

/* ---------------- 2. a meal without nutrition is never a zero ---------------- */

test('a meal without nutrition is never counted as zero, and the line says so', () => {
  const plans = [
    plan('a', 'jordan', 'chili', 1, '2026-12-01', 'LUNCH'),
    plan('b', 'jordan', 'unset', 1, '2026-12-01', 'DINNER'), // all-zero: macros not set
    plan('c', 'jordan', 'bare', 1, '2026-12-01', 'SNACK'), // no nutrition at all
    plan('d', 'jordan', 'gone', 2, '2026-12-01', 'BREAKFAST'), // recipe deleted
  ];
  assert.deepEqual(T.dayLines(plans, JORDAN, '2026-12-01', byId), [
    '520 of 2400 kcal · from 1 of 4 meals',
    'Protein 38 of 180 g · Carbs 45 of 260 g · Fat 18 of 70 g',
  ]);
});

test('"from N of M meals" appears exactly when some meals have nutrition and some do not', () => {
  const all = [plan('a', 'jordan', 'chili', 1), plan('b', 'jordan', 'oats', 1)];
  assert.ok(!T.dayLines(all, JORDAN, '2026-12-01', byId)[0].includes('from'));
  const none = [plan('a', 'jordan', 'unset', 1), plan('b', 'jordan', 'gone', 1)];
  assert.deepEqual(T.dayLines(none, JORDAN, '2026-12-01', byId), [], 'no meal with nutrition: nothing');
  assert.deepEqual(T.dayLines([], JORDAN, '2026-12-01', byId), [], 'no meals: nothing');
});

test('a meal whose recipe is gone has no nutrition', () => {
  assert.equal(T.mealFigures(plan('a', 'jordan', 'gone', 1), byId), null);
  assert.equal(T.mealFigures(plan('a', 'jordan', 'bare', 1), byId), null);
  assert.equal(T.hasNutrition(T.mealFigures(plan('a', 'jordan', 'unset', 3), byId)), false,
    'all-zero is "macros not set"');
  assert.equal(T.hasNutrition(nutrition(0, 0, 0, 0, { fiberG: 6 })), false, 'fiber alone does not count');
});

/* ---------------- 3. no goal shows totals only ---------------- */

test('a client who sent no goal, or a 0-calorie goal, gets totals only', () => {
  const plans = [plan('a', 'alex', 'chili', 1)];
  const expected = ['520 kcal', 'Protein 38 g · Carbs 45 g · Fat 18 g'];
  assert.deepEqual(T.dayLines(plans, ALEX, '2026-12-01', byId), expected);
  const zero = { ...ALEX, goal: { calories: 0, proteinG: 150, fatG: 60, carbsG: 200 } };
  assert.deepEqual(T.dayLines(plans, zero, '2026-12-01', byId), expected);
  assert.deepEqual(T.dayLines(plans, { id: 'alex', name: 'Alex' }, '2026-12-01', byId), expected,
    'a client record with no goal key');
});

/* ---------------- 4. the selected client's goal ---------------- */

test('the goal is the selected client\'s, and switching clients changes it', () => {
  const plans = [
    plan('j1', 'jordan', 'chili', 2),
    plan('s1', 'sam', 'chili', 2),
    plan('s2', 'sam', 'oats', 1, '2026-12-01', 'BREAKFAST'),
  ];
  assert.deepEqual(T.dayLines(plans, JORDAN, '2026-12-01', byId), [
    '1040 of 2400 kcal',
    'Protein 76 of 180 g · Carbs 90 of 260 g · Fat 36 of 70 g',
  ]);
  // Sam's own meals, against Sam's own goal -- never Jordan's.
  assert.deepEqual(T.dayLines(plans, SAM, '2026-12-01', byId), [
    '1351 of 1800 kcal',
    'Protein 88 of 120 g · Carbs 138 of 190 g · Fat 43 of 60 g',
  ]);
  assert.deepEqual(T.dayLines(plans, ALEX, '2026-12-01', byId), [], 'Alex planned nothing');
  assert.deepEqual(T.dayLines(plans, null, '2026-12-01', byId), [], 'no client selected');
});

test('only the selected day counts', () => {
  const plans = [plan('a', 'jordan', 'chili', 1, '2026-12-01'), plan('b', 'jordan', 'chili', 1, '2026-12-02')];
  assert.equal(T.dayLines(plans, JORDAN, '2026-12-01', byId)[0], '520 of 2400 kcal');
});

/* ---------------- 5. each meal's figure is what the plan link sends ---------------- */

test('each meal contributes its recipe\'s current per-serving `u` times its servings, unrounded', () => {
  const plans = [
    plan('a', 'jordan', 'oats', 1.5, '2026-12-01', 'BREAKFAST'),
    plan('b', 'jordan', 'chili', 0.75, '2026-12-01', 'DINNER'),
    plan('c', 'jordan', 'gone', 1, '2026-12-01', 'SNACK'),
  ];
  const input = T.dayMeals(plans, 'jordan', '2026-12-01', byId);
  // The plan link's own figures: `u` per serving from planRecipe, times `q`.
  const expected = plans.map((p) => {
    const r = byId(p.recipeId);
    if (!r) return null;
    const u = win.CoachRecipeNutrition.planRecipe(r, win.CoachNutrients.row).u;
    return { calories: u[0] * p.servings, proteinG: u[1] * p.servings,
      carbsG: u[2] * p.servings, fatG: u[3] * p.servings };
  });
  assert.deepEqual(input, expected);
  assert.equal(input[0].calories, 465.75, 'unrounded: 310.5 x 1.5');
});

test('a recipe edited after the meal was planned is read as it is now', () => {
  const recipes = [{ id: 'chili', name: 'Chili', servings: 4, nutritionPerServing: nutrition(520, 38, 45, 18) }];
  const lookup = (id) => recipes.find((r) => r.id === id);
  const plans = [plan('a', 'alex', 'chili', 1)];
  assert.equal(T.dayLines(plans, ALEX, '2026-12-01', lookup)[0], '520 kcal');
  recipes[0].nutritionPerServing = nutrition(600, 40, 50, 20);
  assert.equal(T.dayLines(plans, ALEX, '2026-12-01', lookup)[0], '600 kcal');
});

/* ---------------- 6. the plan link is untouched, and nothing is stored ---------------- */

const appSource = readFileSync('coach/app.js', 'utf8');
const sourceOf = (signature) => {
  const start = appSource.indexOf(signature);
  assert.ok(start > 0, `${signature} moved; re-point this test`);
  return appSource.slice(start, appSource.indexOf('\n}\n', start) + 2);
};
const planPayloadSource = sourceOf('function planPayload(clientId) {');

function planLink(stores) {
  const run = new Function('clients', 'plans', 'sessions', 'settings', 'recipes', 'workouts',
    'roadPicks', 'CoachRoadPicks', 'CoachRecipeNutrition', 'CoachNutrients', 'CoachPrescriptions',
    `const recipeById = (id) => recipes.find((r) => r.id === id);
     const workoutById = (id) => workouts.find((w) => w.id === id);
     const picksFor = (id) => CoachRoadPicks.normalise((roadPicks || {})[id] || []);
     ${planPayloadSource}
     return planPayload;`);
  const planPayload = run(stores.clients, stores.plans, stores.sessions, stores.settings,
    stores.recipes, stores.workouts, stores.roadPicks, win.CoachRoadPicks,
    win.CoachRecipeNutrition, win.CoachNutrients, win.CoachPrescriptions);
  return JSON.stringify(planPayload('jordan'));
}

test('the plan link is byte-identical, and the totals change nothing they read', () => {
  const stores = {
    clients: [JORDAN],
    plans: [plan('a', 'jordan', 'oats', 1.5, '2026-12-01', 'BREAKFAST'),
      plan('b', 'jordan', 'chili', 2, '2026-12-01', 'DINNER'),
      plan('c', 'jordan', 'unset', 1, '2026-12-02', 'LUNCH')],
    sessions: [], settings: { name: 'Coach Doug' }, recipes: RECIPES, workouts: [], roadPicks: {},
  };
  const before = planLink(stores);
  const snapshot = JSON.stringify(stores);
  ['2026-12-01', '2026-12-02', '2026-12-03'].forEach((day) =>
    T.dayLines(stores.plans, JORDAN, day, byId));
  assert.equal(JSON.stringify(stores), snapshot, 'the totals mutate nothing');
  assert.equal(planLink(stores), before);
  // The link is the one main wrote: the recipes' `u`, the meals' `q`, nothing
  // added for totals.
  assert.equal(before, JSON.stringify({
    v: 1, t: 'plan', l: 'jordan', n: 'Coach Doug',
    r: [
      { n: 'Oats', s: 2, u: [310.5, 12.25, 48.4, 7.3, 0], i: [], t: [] },
      { n: 'Chili', s: 4, u: [520, 38, 45, 18, 0], i: [], t: [] },
      { n: 'Salad', s: 1, i: [], t: [] },
    ],
    m: [{ d: '2026-12-01', s: 0, x: 0, q: 1.5 }, { d: '2026-12-01', s: 2, x: 1, q: 2 },
      { d: '2026-12-02', s: 1, x: 2, q: 1 }],
  }));
});

test('planPayload and the plan\'s rendering store nothing for the totals', () => {
  assert.equal(planPayloadSource.includes('CoachPlanDayTotals'), false);
  const src = readFileSync('coach/plan-day-totals.js', 'utf8');
  ['localStorage', 'sessionStorage', 'indexedDB', 'save('].forEach((name) =>
    assert.equal(src.includes(name), false, `plan-day-totals.js mentions ${name}`));
  // renderCookPlan saves only when a meal is removed, as it did before.
  const render = sourceOf('function renderCookPlan() {');
  assert.equal(render.match(/save\(/g).length, 1);
  assert.ok(render.includes('CoachPlanDayTotals.dayLines(plans, planClient, day, recipeById)'));
});

/* ---------------- the words ---------------- */

test('no color, no score, no grading words', () => {
  const plans = [plan('a', 'jordan', 'chili', 9), plan('b', 'jordan', 'bare', 1)];
  const text = T.dayLines(plans, JORDAN, '2026-12-01', byId).join('\n').toLowerCase();
  assert.equal(text, '4680 of 2400 kcal · from 1 of 2 meals\n'
    + 'protein 342 of 180 g · carbs 405 of 260 g · fat 162 of 70 g');
  ['over', 'under', 'budget', '%', 'missed', 'target', 'too'].forEach((word) =>
    assert.equal(text.includes(word), false, `the lines say "${word}"`));
});

/* ---------------- the shell ---------------- */

test('plan-day-totals.js is in the shell and loads after dough.js', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  assert.ok(html.indexOf('src="dough.js"') < html.indexOf('src="plan-day-totals.js"'));
  assert.ok(html.indexOf('src="plan-day-totals.js"') < html.indexOf('src="app.js"'));
  assert.ok(readFileSync('coach/sw.js', 'utf8').includes("'/coach/plan-day-totals.js'"));
});

test('nothing in plan-day-totals.js reaches for the network', () => {
  const src = readFileSync('coach/plan-day-totals.js', 'utf8');
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((call) =>
    assert.ok(!src.includes(call), `plan-day-totals.js calls ${call}`));
});
