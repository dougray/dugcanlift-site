import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Fill my week (LIFT superproject,
// docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
// section 19). The search and its summary are the kit's cook/fill-week.js,
// byte for byte; this file runs the kit's hand-written cases through this
// app's own wiring (fill-input.js: recipes and planned meals as LIFT web
// stores them) and pins what the review shows. The screen is checked in
// cook-week-dom.test.mjs. Run from the repo root: node --test lift/*.test.mjs

const read = (f) => readFileSync(f, 'utf8');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The order index.html loads them, one global scope.
const { LiftFillWeek, LiftFillInput, LiftPlanTotals } = new Function(
  ['lift/dough.js', 'lift/cook/tags.js', 'lift/cook/fill-week.js', 'lift/plan-day-totals.js', 'lift/fill-input.js']
    .map(read).join('\n;\n') + '\n;return { LiftFillWeek, LiftFillInput, LiftPlanTotals };')();

const fixtureBytes = readFileSync('lift/fixtures/fill-week-cases.json');
const fixture = JSON.parse(fixtureBytes);
// JSON has no non-finite numbers; the cases spell them as strings.
const number = (v) => (typeof v === 'string' ? Number(v) : v);
const figures = (f) => (f == null ? f
  : { calories: number(f.calories), proteinG: number(f.proteinG), carbsG: number(f.carbsG), fatG: number(f.fatG) });
const plain = (v) => JSON.parse(JSON.stringify(v));

test("the fill-week cases and the cook files are the kit's bytes", () => {
  assert.equal(sha(fixtureBytes), read('lift/fixtures/fill-week-cases.sha256').trim());
  const manifest = read('lift/cook/cook-files.sha256');
  ['fill-week.js', 'copy-name.js'].forEach((f) => {
    const line = manifest.split('\n').find((l) => l.endsWith(`  ${f}`));
    assert.ok(line, `cook-files.sha256 lists ${f}`);
    assert.equal(sha(readFileSync(`lift/cook/${f}`)), line.split(' ')[0], f);
  });
  assert.ok(fixture.cases.length >= 24);
});

// Each case as LIFT web holds it: a recipe's per-serving figures are its
// nutritionPerServing; a planned meal is a plan entry with an upper-case meal
// and the figures as its snapshot at one serving, which mealFigures scales back
// to exactly those figures.
const asRecipe = (r) => ({ id: r.id, name: r.name, servings: 1, nutritionPerServing: figures(r.perServing),
  ...(r.tags.length ? { tags: r.tags } : {}) });
const asMeal = (p, i) => ({ id: `p${i}`, recipeId: p.recipeId, recipeName: p.recipeId, date: p.day,
  meal: p.slot.toUpperCase(), servings: 1, snapshotNutrition: figures(p.figures), loggedFoodEntryId: null });

test('testFillCasesFromTheKitFixture', () => {
  fixture.cases.forEach((c) => {
    const request = LiftFillInput.request({
      today: c.today, days: c.days, slots: c.slots, goal: figures(c.goal), chip: c.chip,
      recipes: c.recipes.map(asRecipe), plan: c.planned.map(asMeal),
    });
    const result = LiftFillWeek.suggest(request);
    const { picks, ...counts } = plain(result);
    assert.deepEqual(picks, c.expect.picks, c.id);
    assert.deepEqual(counts, c.expect.counts, c.id);
    assert.deepEqual(plain(LiftFillWeek.summary(result)), c.expect.summary, c.id);
  });
});

const goal = { calories: 2000, proteinG: 150, carbsG: 200, fatG: 60 };
const recipe = (id, n, extra = {}) => ({ id, name: id, servings: 1, nutritionPerServing: n, ...extra });

test('testARecipeWithoutMacrosIsNeverPicked', () => {
  const recipes = [recipe('none', null), recipe('zero', { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 4 }),
    recipe('one', { calories: 500, proteinG: 30, carbsG: 50, fatG: 20 })];
  const result = LiftFillWeek.suggest(LiftFillInput.request({
    today: '2026-12-07', days: ['2026-12-07', '2026-12-08'], slots: ['breakfast', 'lunch', 'dinner', 'snack'],
    goal, chip: null, recipes, plan: [],
  }));
  assert.ok(result.picks.length > 0);
  assert.ok(result.picks.every((p) => p.recipeId === 'one'));
  assert.equal(result.recipesWithoutMacros, 2);
});

test('only planned meals on the shown days and in the four slots reach the search', () => {
  const request = LiftFillInput.request({
    today: '2026-12-07', days: ['2026-12-07'], slots: ['dinner'], goal, chip: 'Dinner',
    recipes: [recipe('a', { calories: 1, proteinG: 0, carbsG: 0, fatG: 0 }, { tags: ['Dinner'] })],
    plan: [
      { id: 'x', recipeId: 'a', date: '2026-12-07', meal: 'LUNCH', servings: 2, snapshotNutrition: { calories: 300, proteinG: 1, carbsG: 2, fatG: 3 } },
      { id: 'y', recipeId: 'a', date: '2026-12-01', meal: 'LUNCH', servings: 1, snapshotNutrition: null },
      { id: 'z', recipeId: 'a', date: '2026-12-07', meal: 'BRUNCH', servings: 1, snapshotNutrition: null },
      { id: 'w', recipeId: 'a', date: '2026-12-07', meal: 'DINNER', amountGrams: 200, snapshotNutritionPerGram: { calories: 2, proteinG: 0, carbsG: 0, fatG: 0 } },
    ],
  });
  assert.deepEqual(plain(request), {
    today: '2026-12-07', days: ['2026-12-07'], slots: ['dinner'], goal, chip: 'Dinner',
    recipes: [{ id: 'a', name: 'a', perServing: { calories: 1, proteinG: 0, carbsG: 0, fatG: 0 }, tags: ['Dinner'] }],
    planned: [
      { day: '2026-12-07', slot: 'lunch', recipeId: 'a', figures: { calories: 600, proteinG: 2, carbsG: 4, fatG: 6 } },
      { day: '2026-12-07', slot: 'dinner', recipeId: 'a', figures: { calories: 400, proteinG: 0, carbsG: 0, fatG: 0 } },
    ],
  });
});

test('testFillRemembersSlotsOnTheDevice', () => {
  const store = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
  };
  const s = store();
  assert.deepEqual([...LiftFillInput.slots(s)], ['breakfast', 'lunch', 'dinner'], 'Breakfast, Lunch, Dinner on, Snack off');
  LiftFillInput.saveSlots(s, ['snack', 'dinner']);
  assert.equal(s.m.get('lift.fillWeekSlots'), '["dinner","snack"]', 'one device key, in meal order');
  assert.deepEqual([...LiftFillInput.slots(s)], ['dinner', 'snack']);
  LiftFillInput.saveSlots(s, []);
  assert.deepEqual([...LiftFillInput.slots(s)], [], 'none on is remembered too');
  s.setItem('lift.fillWeekSlots', 'not json');
  assert.deepEqual([...LiftFillInput.slots(s)], ['breakfast', 'lunch', 'dinner']);
  s.setItem('lift.fillWeekSlots', '["lunch","brunch",3]');
  assert.deepEqual([...LiftFillInput.slots(s)], ['lunch']);
  assert.deepEqual([...LiftFillInput.slots(null)], ['breakfast', 'lunch', 'dinner']);
});

test('testNothingNewInTheBackup', () => {
  // The backup is written from STORED and OPTIONAL, by name; the Fill slots
  // are a key of their own beside them, as the aisle switch is.
  const shim = { window: {} };
  new Function('window', read('lift/backup.js')).call(shim, shim.window);
  const B = shim.window.LiftBackup;
  assert.deepEqual([...B.STORED], ['goal', 'food', 'workouts', 'settings', 'steps', 'coach', 'profile',
    'weights', 'recipes', 'plan', 'routines', 'outdoor']);
  assert.equal(LiftFillInput.SLOTS_KEY, 'lift.fillWeekSlots');
  const app = read('lift/app.js');
  assert.ok(!/fillWeekSlots/.test(app.slice(app.indexOf('const KEY = {'), app.indexOf('function load('))),
    'not a KEY, so no backup reads it');
});

test('when Fill is offered, and the line under it when it is not', () => {
  const some = [recipe('a', { calories: 400, proteinG: 1, carbsG: 1, fatG: 1 })];
  assert.equal(LiftFillInput.offer(goal, some), null);
  assert.equal(LiftFillInput.offer(null, some), 'Fill my week needs your goal. Set one first.');
  assert.equal(LiftFillInput.offer({ ...goal, calories: 0 }, some), 'Fill my week needs your goal. Set one first.');
  assert.equal(LiftFillInput.offer(goal, [recipe('b', null), recipe('c', { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 })]),
    'None of your recipes has macros yet.');
  assert.equal(LiftFillInput.offer(null, []), 'Fill my week needs your goal. Set one first.', 'the goal is said first');
});

test('testReviewLinesAreDayTotalsOfPlannedPlusSuggested', () => {
  const day = '2026-12-08';
  const oats = recipe('oats', { calories: 350, proteinG: 15, carbsG: 55, fatG: 8 });
  const bowl = recipe('bowl', { calories: 600, proteinG: 45, carbsG: 70, fatG: 15 });
  const soup = recipe('soup', null);
  const byId = (id) => [oats, bowl, soup].find((r) => r.id === id);
  const plan = [
    { id: 'p1', recipeId: 'oats', recipeName: 'oats', date: day, meal: 'BREAKFAST', servings: 1,
      snapshotNutrition: oats.nutritionPerServing, loggedFoodEntryId: null },
    { id: 'p2', recipeId: 'oats', recipeName: 'oats', date: '2026-12-09', meal: 'BREAKFAST', servings: 1,
      snapshotNutrition: oats.nutritionPerServing, loggedFoodEntryId: null },
  ];
  const suggestions = [
    { day, meal: 'LUNCH', recipeId: 'bowl', servings: 1.5 },
    { day, meal: 'DINNER', recipeId: 'soup', servings: 1 },
    { day: '2026-12-09', meal: 'LUNCH', recipeId: 'bowl', servings: 1 },
  ];
  const lines = LiftFillInput.dayLines(plan, day, suggestions, byId, goal);
  // What the plan would show once these are booked: the same function the
  // day's heading reads, over the plan as it would stand.
  const booked = LiftFillInput.book(plan, suggestions, byId, (() => { let n = 0; return () => `b${++n}`; })());
  assert.deepEqual(lines, LiftPlanTotals.dayLines(booked, day, goal));
  assert.deepEqual(lines, ['1250 of 2000 kcal · from 2 of 3 meals',
    'Protein 83 of 150 g · Carbs 160 of 200 g · Fat 31 of 60 g'], '82.5 and 30.5 round half away from zero');
});

test('testFillBooksNothingUntilAdd: booking is one new plan, in the shape a placed meal has', () => {
  const bowl = recipe('bowl', { calories: 600, proteinG: 45, carbsG: 70, fatG: 15 });
  const plan = [];
  let n = 0;
  const out = LiftFillInput.book(plan, [{ day: '2026-12-08', meal: 'LUNCH', recipeId: 'bowl', servings: 1.5 },
    { day: '2026-12-08', meal: 'DINNER', recipeId: 'gone', servings: 1 }], (id) => (id === 'bowl' ? bowl : null), () => `b${++n}`);
  assert.deepEqual(plan, [], 'the plan passed in is not changed');
  assert.deepEqual(out, [{ id: 'b1', recipeId: 'bowl', recipeName: 'bowl', date: '2026-12-08', meal: 'LUNCH',
    servings: 1.5, snapshotNutrition: bowl.nutritionPerServing, loggedFoodEntryId: null }],
  'a suggestion whose recipe is gone books nothing');
});

test('the review words', () => {
  assert.equal(LiftFillInput.addLabel(1), 'Add 1 meal to the plan');
  assert.equal(LiftFillInput.addLabel(18), 'Add 18 meals to the plan');
  assert.deepEqual([...LiftFillInput.SERVING_OPTIONS], [0.5, 1, 1.5, 2, 3, 4]);
  assert.deepEqual([...LiftFillInput.servingOptions(2.5)], [0.5, 1, 1.5, 2, 2.5, 3, 4], 'what Change returned stays choosable');
  assert.equal(LiftFillInput.servingsName('Turkey chili'), 'Servings of Turkey chili');
  assert.equal(LiftFillInput.changeName('Tue, Dec 8', 'DINNER'), 'Change Tue, Dec 8 dinner');
  assert.equal(LiftFillInput.removeName('Turkey chili'), 'Remove Turkey chili from the suggestions');
  assert.equal(LiftFillInput.ALREADY, 'Already planned:');
  assert.deepEqual(plain(LiftFillInput.fromPicks([{ day: 'd', slot: 'dinner', recipeId: 'r', servings: 2 }])),
    [{ day: 'd', meal: 'DINNER', recipeId: 'r', servings: 2 }]);
  assert.deepEqual([...LiftFillInput.reviewDays([{ day: 'b' }, { day: 'a' }, { day: 'b' }])], ['b', 'a']);
});

test('testFillWordsNeverGrade', () => {
  const banned = /best|optimal|perfect|balanced|match|%/i;
  const words = [LiftFillInput.TITLE, ...LiftFillInput.INTRO, ...LiftFillInput.RULES, LiftFillInput.NEEDS_GOAL,
    LiftFillInput.NO_MACROS, LiftFillInput.ALREADY, LiftFillInput.SLOTS_LABEL, LiftFillInput.RECIPES_LABEL,
    LiftFillInput.addLabel(1), LiftFillInput.addLabel(3), LiftFillInput.servingsName('x'),
    LiftFillInput.changeName('Today', 'LUNCH'), LiftFillInput.removeName('x')];
  words.forEach((w) => assert.doesNotMatch(w, banned, w));
  assert.equal(LiftFillInput.TITLE, 'Fill my week');
  assert.deepEqual([...LiftFillInput.INTRO], ['Picks from your recipes to come close to your goal each day.',
    'Nothing is planned until you add it.']);
  assert.deepEqual([...LiftFillInput.RULES], [
    'Only empty meals are filled. A recipe is used at most once a day and twice a week.',
    'A recipe tagged breakfast, lunch, dinner or snack is used only for that meal.']);
  // And every word the panel is built with in index.html.
  const html = read('lift/index.html');
  const panel = html.slice(html.indexOf('<div id="fill-panel"'), html.indexOf('<!-- /fill-panel -->'));
  assert.ok(panel.length > 0, 'index.html has the Fill panel');
  const text = panel.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.doesNotMatch(text, banned);
  [LiftFillInput.TITLE, ...LiftFillInput.INTRO, LiftFillInput.SLOTS_LABEL, LiftFillInput.RECIPES_LABEL,
    ...LiftFillInput.RULES, 'Suggest', 'Back', 'Cancel'].forEach((w) => assert.ok(text.includes(w), w));
});
