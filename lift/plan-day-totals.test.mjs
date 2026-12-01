import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// A planned day's totals in Cook → Plan. The spec's "Behavior to pin in
// tests" 1-6 (LIFT superproject,
// docs/superpowers/specs/2026-11-30-plan-day-totals-design.md), in this
// build's terms, plus the shared fixture's checksum.

// dough.js then plan-day-totals.js, plain globals, the order index.html loads them.
const T = new Function(readFileSync('lift/dough.js', 'utf8') + '\n' + readFileSync('lift/plan-day-totals.js', 'utf8')
  + '\nreturn { LiftPlanTotals };')();
const { LiftPlanTotals } = T;

const appSource = readFileSync('lift/app.js', 'utf8');
const slice = (start, end) => {
  const i = appSource.indexOf(start);
  const j = appSource.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `app.js still has ${start}`);
  return appSource.slice(i, j);
};

// The fixture is dugcanlift-kit's data/plan-day-totals-cases.json, byte for
// byte. Copy it and its .sha256 over together; never edit either here.
const fixture = readFileSync('lift/fixtures/plan-day-totals-cases.json');

test('the plan day totals fixture is the kit\'s bytes', () => {
  const pinned = readFileSync('lift/fixtures/plan-day-totals-cases.sha256', 'utf8').trim();
  assert.equal(createHash('sha256').update(fixture).digest('hex'), pinned);
});

// 1. Every fixture case gives its exact lines.
test('every fixture case gives its exact lines', () => {
  const { cases } = JSON.parse(fixture);
  assert.ok(cases.length >= 10);
  for (const c of cases) assert.deepEqual(LiftPlanTotals.lines(c.meals, c.goal), c.lines, c.id);
});

const goal = { calories: 1748, proteinG: 160, carbsG: 167, fatG: 49, fiberG: 24 };
const dinner = { calories: 640, proteinG: 42, carbsG: 60, fatG: 20 };

// 2. A meal without nutrition is never counted as zero.
test('a meal without nutrition is left out, never counted as zero, and the line says so', () => {
  const [first] = LiftPlanTotals.lines([dinner, null, { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 9 }], goal);
  assert.equal(first, '640 of 1748 kcal · from 1 of 3 meals', 'fiber alone is still "macros not set"');
  assert.equal(LiftPlanTotals.lines([dinner, dinner], goal)[0], '1280 of 1748 kcal', 'every meal covered: no clause');
  assert.deepEqual(LiftPlanTotals.lines([null, null], goal), [], 'none covered: nothing at all');
  assert.deepEqual(LiftPlanTotals.lines([], goal), [], 'an empty day: nothing at all');
});

// 3. No goal shows totals only; this build has no placeholder goal to show.
test('no goal reads totals only, and a goal of 0 calories is no goal', () => {
  assert.deepEqual(LiftPlanTotals.lines([dinner], null),
    ['640 kcal', 'Protein 42 g · Carbs 60 g · Fat 20 g']);
  assert.deepEqual(LiftPlanTotals.lines([dinner], { ...goal, calories: 0 }),
    LiftPlanTotals.lines([dinner], null));
});

test('the goal is the one Home reads, null until one is set, never a placeholder', () => {
  // LIFT web keeps no placeholder numbers: `goal` is null until the
  // calculator saves one, and the plan passes that same variable.
  assert.match(appSource, /^let goal = load\(KEY\.goal, null\);$/m);
  assert.match(slice('function renderPlan() {', '\n}\n'), /LiftPlanTotals\.dayLines\(plan, day, goal\)/);
});

// 4. Coach reads the selected client's goal: not this build. LIFT web has one
//    person and one goal, read above.

// 5. Each meal's contribution is the unrounded figure logging stands for.
test('a day built from real planned meals adds the unrounded snapshot times servings', () => {
  // placeMeal, lifted out of app.js, writes the meals exactly as the plan does.
  const env = { plan: [], n: 0 };
  const placeMeal = new Function('env', `let plan = env.plan;
    const KEY = {}; const uid = () => 'm' + (env.n++); const save = () => {}; const render = () => {};
    ${slice('function placeMeal(recipe, day, meal, servings) {', '\n}\n')}\n}
    return (...a) => { placeMeal(...a); env.plan = plan; };`)(env);

  const chilli = { id: 'r1', name: 'Chilli', nutritionPerServing: { calories: 433.3, proteinG: 31.25, carbsG: 40.5, fatG: 14.75, fiberG: 9 } };
  const oats = { id: 'r2', name: 'Oats', nutritionPerServing: { calories: 389.5, proteinG: 16.9, carbsG: 66.3, fatG: 6.9 } };
  const mystery = { id: 'r3', name: 'Mystery', nutritionPerServing: null };
  placeMeal(oats, '2026-12-01', 'BREAKFAST', 0.5);
  placeMeal(chilli, '2026-12-01', 'DINNER', 1.5);
  placeMeal(mystery, '2026-12-01', 'LUNCH', 1);
  placeMeal(chilli, '2026-12-02', 'DINNER', 1);

  const day = LiftPlanTotals.dayMeals(env.plan, '2026-12-01');
  assert.equal(day.length, 3, 'only that day');
  const input = day.map(LiftPlanTotals.mealFigures);
  const source = day.map((m) => (m.snapshotNutrition
    ? Object.fromEntries(['calories', 'proteinG', 'carbsG', 'fatG'].map((k) => [k, m.snapshotNutrition[k] * m.servings]))
    : null));
  assert.deepEqual(input, source);
  // Unrounded: 389.5 * 0.5 + 433.3 * 1.5 = 844.7, read once, last.
  assert.deepEqual(LiftPlanTotals.dayLines(env.plan, '2026-12-01', null),
    ['845 kcal · from 2 of 3 meals', 'Protein 55 g · Carbs 94 g · Fat 26 g']);
});

test('a meal planned by weight is its per-gram snapshot times its grams', () => {
  // BACKUP-FORMAT's grams meal, as a backup from LIFT iPhone or Android
  // carries it: a per-gram snapshot and no per-serving one.
  const byWeight = {
    id: 'g', recipeId: 'r1', recipeName: 'Chilli', date: '2026-12-01', meal: 'LUNCH', servings: 1,
    amountGrams: 350, snapshotNutrition: null,
    snapshotNutritionPerGram: { calories: 1.25, proteinG: 0.1, carbsG: 0.12, fatG: 0.05 },
    loggedFoodEntryId: null,
  };
  assert.deepEqual(LiftPlanTotals.mealFigures(byWeight),
    { calories: 1.25 * 350, proteinG: 0.1 * 350, carbsG: 0.12 * 350, fatG: 0.05 * 350 });
  // Grams win over servings when a meal carries both.
  const both = { ...byWeight, servings: 3, snapshotNutrition: dinner };
  assert.equal(LiftPlanTotals.mealFigures(both).calories, 437.5);
  // A servings meal is untouched.
  assert.equal(LiftPlanTotals.mealFigures({ servings: 2, snapshotNutrition: dinner }).calories, 1280);
  assert.equal(LiftPlanTotals.mealFigures({ servings: 2, snapshotNutrition: null }), null);
});

test('the plan row reads the same figure the day adds up, grams included', () => {
  const render = slice('function renderPlan() {', '\n}\n');
  assert.match(render, /const figures = LiftPlanTotals\.mealFigures\(m\);/);
  assert.match(render, /Math\.round\(figures\.calories\)/);
  assert.ok(!/snapshotNutrition\.calories \* m\.servings/.test(render), 'the row no longer ignores grams');
});

test('only the four slots the plan shows are counted', () => {
  const plan = [
    { date: 'd', meal: 'DINNER', servings: 1, snapshotNutrition: dinner },
    { date: 'd', meal: 'ELEVENSES', servings: 1, snapshotNutrition: dinner },
    { date: 'e', meal: 'DINNER', servings: 1, snapshotNutrition: dinner },
  ];
  assert.equal(LiftPlanTotals.dayMeals(plan, 'd').length, 1);
});

// 6. Nothing new is stored and nothing is sent.
test('the totals store nothing and ask nothing of the network', () => {
  const src = readFileSync('lift/plan-day-totals.js', 'utf8');
  ['localStorage', 'save(', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((word) => {
    assert.ok(!src.includes(word), word);
  });
  // The plan is read, never written, to draw them.
  const plan = [{ date: 'd', meal: 'DINNER', servings: 1, snapshotNutrition: { ...dinner } }];
  const before = JSON.stringify(plan);
  LiftPlanTotals.dayLines(plan, 'd', goal);
  assert.equal(JSON.stringify(plan), before);
});

test('plan-day-totals.js loads after dough.js and before app.js, and is cached for offline', () => {
  const html = readFileSync('lift/index.html', 'utf8');
  const at = (name) => html.indexOf(`<script src="${name}">`);
  assert.ok(at('dough.js') > 0 && at('dough.js') < at('plan-day-totals.js') && at('plan-day-totals.js') < at('app.js'));
  assert.ok(readFileSync('lift/sw.js', 'utf8').includes("'/lift/plan-day-totals.js'"));
});
