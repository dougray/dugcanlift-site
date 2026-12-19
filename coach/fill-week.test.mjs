import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Fill this week in Coach web: the kit's search (coach/cook/fill-week.js, a
// byte-for-byte copy of dugcanlift-kit cook/web/fill-week.js, pinned by
// aisles.test.mjs's cook-files check), the kit's case table
// (coach/fixtures/fill-week-cases.json, copied unchanged with its .sha256),
// and Coach's side of it (fill-week-plan.js): what the search is given, the
// review, and what Add books. Test names are the ones every Cook build carries
// (LIFT superproject docs/superpowers/plans/2026-12-02-cook-fill-week-drag-
// collections-duplicate.md, "App work"). Never regenerate the fixture from
// this code. Run from the repo root: node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/tags.js', 'cook/fill-week.js', 'sides.js', 'prescriptions.js', 'nutrients.js',
  'recipe-nutrition.js', 'dough.js', 'shopping.js', 'recipe-tags.js', 'plan-day-totals.js',
  'fill-week-plan.js'].forEach(load);
const K = win.LiftFillWeek;
const T = win.CoachPlanDayTotals;
const F = win.CoachFillWeek;
const plain = (v) => JSON.parse(JSON.stringify(v));

const FIXTURE = 'fill-week-cases';
const fixture = JSON.parse(readFileSync(`coach/fixtures/${FIXTURE}.json`, 'utf8'));

test(`${FIXTURE}.json is the kit's bytes`, () => {
  const pinned = readFileSync(`coach/fixtures/${FIXTURE}.sha256`, 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/);
  assert.equal(createHash('sha256').update(readFileSync(`coach/fixtures/${FIXTURE}.json`)).digest('hex'), pinned,
    `Copy dugcanlift-kit data/${FIXTURE}.json AND ${FIXTURE}.sha256 over together; never edit either here.`);
});

/* ---------------- the fixture, through Coach's own wiring ---------------- */

// JSON has no non-finite numbers, so the fixture spells them as strings.
const number = (v) => (typeof v === 'string' ? Number(v) : v);
const figures = (f) => (f == null ? undefined
  : { calories: number(f.calories), proteinG: number(f.proteinG), carbsG: number(f.carbsG), fatG: number(f.fatG) });

/* A fixture case as Coach web stores it: recipes with nutritionPerServing and
 * tags, the client's goal, and planned meals in `plans` -- each meal's
 * figures already scaled in the fixture, so the lookup Coach uses
 * (CoachPlanDayTotals.mealFigures, the recipe's current figures times
 * servings) is stood in for by one that returns them. */
function coachStores(c) {
  const client = { id: 'jordan', name: 'Jordan', goal: figures(c.goal) || undefined };
  const recipes = c.recipes.map((r) => {
    const stored = { id: r.id, name: r.name, servings: 1, ingredients: [], steps: [] };
    const n = figures(r.perServing);
    if (n) stored.nutritionPerServing = { ...n, fiberG: 0 };
    if (r.tags.length) stored.tags = r.tags;
    return stored;
  });
  const scaled = new Map();
  const plans = c.planned.map((p, i) => {
    const id = `p${i}`;
    scaled.set(id, figures(p.figures) || null);
    return { id, clientId: 'jordan', recipeId: p.recipeId, recipeName: p.recipeId,
      date: p.day, meal: p.slot.toUpperCase(), servings: 1 };
  });
  // Another client's meal on the same days: never this client's, never counted.
  plans.push({ id: 'other', clientId: 'sam', recipeId: c.recipes[0].id, recipeName: 'x',
    date: c.days[0], meal: 'LUNCH', servings: 1 });
  scaled.set('other', { calories: 9999, proteinG: 0, carbsG: 0, fatG: 0 });
  return { client, recipes, plans, mealFigures: (p) => scaled.get(p.id) };
}

test('testFillCasesFromTheKitFixture', () => {
  assert.ok(fixture.cases.length >= 24);
  fixture.cases.forEach((c) => {
    const s = coachStores(c);
    const request = F.request({ today: c.today, days: c.days, slots: c.slots, client: s.client,
      recipes: s.recipes, plans: s.plans, chip: c.chip, mealFigures: s.mealFigures });
    const result = K.suggest(request);
    const { picks, ...counts } = plain(result);
    assert.deepEqual(picks, c.expect.picks, c.id);
    assert.deepEqual(counts, c.expect.counts, c.id);
    assert.deepEqual(plain(K.summary(result)), c.expect.summary, c.id);
  });
});

/* ---------------- a store to plan from ---------------- */

const nutrition = (calories, proteinG, carbsG, fatG) => ({ calories, proteinG, carbsG, fatG, fiberG: 0 });
const RECIPES = [
  { id: 'oats', name: 'Overnight oats', servings: 2, nutritionPerServing: nutrition(400, 20, 60, 10), tags: ['breakfast'] },
  { id: 'bowl', name: 'Chicken burrito bowl', servings: 4, nutritionPerServing: nutrition(600, 45, 60, 18) },
  { id: 'chili', name: 'Turkey chili', servings: 6, nutritionPerServing: nutrition(520, 40, 45, 16) },
  { id: 'salad', name: 'Salad', servings: 1, nutritionPerServing: nutrition(0, 0, 0, 0) },
  { id: 'toast', name: 'Toast', servings: 1 },
];
const byId = (id) => RECIPES.find((r) => r.id === id);
const mealFigures = (p) => T.mealFigures(p, byId);
const JORDAN = { id: 'jordan', name: 'Jordan', goal: { calories: 1748, proteinG: 160, carbsG: 167, fatG: 49, fiberG: 30 } };
const SAM = { id: 'sam', name: 'Sam', goal: { calories: 2600, proteinG: 200, carbsG: 300, fatG: 80 } };
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09'];
const plan = (id, clientId, recipeId, date, meal, servings = 1) =>
  ({ id, clientId, recipeId, recipeName: byId(recipeId).name, date, meal, servings });

const run = (client, plans, slots = ['breakfast', 'lunch', 'dinner'], chip = null) => {
  const request = F.request({ today: DAYS[0], days: DAYS, slots, client, recipes: RECIPES, plans, chip, mealFigures });
  return { request, result: K.suggest(request) };
};

/* ---------------- when it is offered ---------------- */

test('testNoGoalDisablesFill', () => {
  const noGoal = { id: 'a', name: 'Jordan' };
  const zero = { id: 'b', name: 'Riley', goal: { calories: 0, proteinG: 150, carbsG: 0, fatG: 0 } };
  assert.deepEqual(plain(F.availability(noGoal, RECIPES)),
    { shown: true, enabled: false, line: "Jordan hasn't sent a goal, so there is nothing to aim at." });
  assert.deepEqual(plain(F.availability(zero, RECIPES)),
    { shown: true, enabled: false, line: "Riley hasn't sent a goal, so there is nothing to aim at." });
  assert.deepEqual(plain(F.availability(JORDAN, RECIPES)), { shown: true, enabled: true, line: null });
});

test('no recipe with macros disables Fill, and with no client it is not shown', () => {
  assert.deepEqual(plain(F.availability(JORDAN, [byId('salad'), byId('toast')])),
    { shown: true, enabled: false, line: 'None of your recipes has macros yet.' });
  assert.deepEqual(plain(F.availability(null, RECIPES)), { shown: false, enabled: false, line: null });
  assert.deepEqual(plain(F.availability(JORDAN, [])), { shown: false, enabled: false, line: null },
    'with no recipes the plan itself is not shown, so neither is the button');
});

test('testSwitchingClientsChangesTheGoal', () => {
  const a = run(JORDAN, []).request;
  const b = run(SAM, []).request;
  assert.deepEqual(plain(a.goal), { calories: 1748, proteinG: 160, carbsG: 167, fatG: 49 });
  assert.deepEqual(plain(b.goal), { calories: 2600, proteinG: 200, carbsG: 300, fatG: 80 });
  assert.equal(F.intro(JORDAN), "Picks from your recipes to come close to Jordan's goal each day. "
    + 'Nothing is planned until you add it.');
  assert.ok(F.intro(SAM).includes("Sam's goal"));
});

test("only the plan client's meals are planned for the search", () => {
  const plans = [plan('a', 'jordan', 'chili', DAYS[0], 'DINNER', 2), plan('b', 'sam', 'bowl', DAYS[0], 'LUNCH')];
  const { request } = run(JORDAN, plans);
  assert.deepEqual(plain(request.planned), [{ day: DAYS[0], slot: 'dinner', recipeId: 'chili',
    figures: { calories: 1040, proteinG: 80, carbsG: 90, fatG: 32 } }]);
});

test('a recipe without macros goes to the search with none', () => {
  const { request } = run(JORDAN, []);
  assert.equal(request.recipes.find((r) => r.id === 'toast').perServing, null);
  assert.deepEqual(plain(request.recipes.find((r) => r.id === 'oats').tags), ['breakfast']);
});

test('testARecipeWithoutMacrosIsNeverPicked', () => {
  const { result } = run(JORDAN, [], ['breakfast', 'lunch', 'dinner', 'snack']);
  assert.ok(result.picks.length > 0);
  assert.ok(result.picks.every((p) => p.recipeId !== 'salad' && p.recipeId !== 'toast'));
  assert.equal(result.recipesWithoutMacros, 2);
  assert.ok(K.summary(result).includes('2 recipes have no macros, so they were not used.'));
});

test('testDaysBeforeTodayAreSkipped', () => {
  const request = F.request({ today: DAYS[1], days: DAYS, slots: ['dinner'], client: JORDAN,
    recipes: RECIPES, plans: [], chip: null, mealFigures });
  const result = K.suggest(request);
  assert.equal(result.daysSkipped, 1);
  assert.ok(result.picks.every((p) => p.day !== DAYS[0]));
  assert.ok(K.summary(result).includes('1 day before today was skipped.'));
});

test('the Recipes chip narrows the pool', () => {
  const { result } = run(JORDAN, [], ['breakfast'], 'breakfast');
  assert.ok(result.picks.every((p) => p.recipeId === 'oats'));
});

/* ---------------- the slots, remembered on this device ---------------- */

test('testFillRemembersSlotsOnTheDevice', () => {
  assert.equal(F.STORAGE_KEY, 'coach.fillWeekSlots');
  assert.deepEqual(plain(F.readSlots(null)), ['breakfast', 'lunch', 'dinner'], 'Snack off by default');
  assert.deepEqual(plain(F.readSlots('not json')), ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual(plain(F.readSlots('{"a":1}')), ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual(plain(F.readSlots(F.writeSlots(['snack', 'breakfast']))), ['breakfast', 'snack']);
  assert.deepEqual(plain(F.readSlots(F.writeSlots([]))), [], 'none on is a choice, and Suggest is off');
  assert.deepEqual(plain(F.readSlots('["dinner","brunch",3]')), ['dinner']);
  assert.deepEqual(plain(F.toggleSlot(['breakfast', 'lunch'], 'snack')), ['breakfast', 'lunch', 'snack']);
  assert.deepEqual(plain(F.toggleSlot(['breakfast', 'lunch'], 'lunch')), ['breakfast']);
  // Not per client, and not in a backup: a setting of this browser.
  const app = readFileSync('coach/app.js', 'utf8');
  const backup = app.slice(app.indexOf('function saveBackup'), app.indexOf('function restoreLibrary'));
  assert.ok(!/fillWeek/i.test(backup));
  assert.ok(app.includes('localStorage.setItem(CoachFillWeek.STORAGE_KEY'));
});

/* ---------------- the review ---------------- */

function reviewFor(plans = []) {
  const { result } = run(JORDAN, plans);
  return F.start(result);
}

test('testFillBooksNothingUntilAdd', () => {
  const plans = [plan('a', 'jordan', 'oats', DAYS[0], 'BREAKFAST')];
  const before = JSON.stringify(plans);
  let state = reviewFor(plans);
  const key = state.rows[0].key;
  state = F.setServings(state, key, 3);
  state = F.replace(state, key, 'bowl', 1.5);
  state = F.remove(state, state.rows[1].key);
  F.dayLines(state, DAYS[0], { client: JORDAN, plans, mealFigures });
  assert.equal(JSON.stringify(plans), before, 'suggesting and editing never touch the plan');
  // Add books what is left, in one go, as ordinary meals for this client.
  let n = 0;
  const after = F.book(plans, state, 'jordan', byId, () => `new${++n}`);
  assert.equal(after.length, plans.length + F.count(state));
  assert.equal(JSON.stringify(plans), before, 'book returns a new list');
  assert.deepEqual(plain(after[1]), { id: 'new1', clientId: 'jordan', recipeId: 'bowl',
    recipeName: 'Chicken burrito bowl', date: state.rows[0].day,
    meal: state.rows[0].slot.toUpperCase(), servings: 1.5 });
  // Cancel and Back are nothing but closing the sheet: they never save.
  const app = readFileSync('coach/app.js', 'utf8');
  ['#fill-back', '#fill-cancel', '#fill-cancel-settings'].forEach((id) => {
    const at = app.indexOf(`$('${id}').onclick`);
    assert.ok(at > 0, id);
    const body = app.slice(at, app.indexOf('};', at));
    assert.ok(!body.includes('save('), `${id} saves`);
  });
});

test('testReviewLinesAreDayTotalsOfPlannedPlusSuggested', () => {
  const plans = [plan('a', 'jordan', 'oats', DAYS[0], 'BREAKFAST'), plan('z', 'jordan', 'toast', DAYS[0], 'SNACK')];
  let state = reviewFor(plans);
  state = F.setServings(state, state.rows[0].key, 4);
  const booked = F.book(plans, state, 'jordan', byId, () => Math.random().toString(36));
  state.days.forEach((day) => {
    const review = F.dayLines(state, day, { client: JORDAN, plans, mealFigures });
    assert.deepEqual(plain(review), plain(T.dayLines(booked, JORDAN, day, byId)), day);
    assert.equal(review.length, 2);
  });
  // A meal with no nutrition is never counted as zero: the day says so.
  assert.match(F.dayLines(state, DAYS[0], { client: JORDAN, plans, mealFigures })[0], /· from \d+ of \d+ meals$/);
});

test('the review lists what is already planned, and the add button counts what is left', () => {
  const plans = [plan('a', 'jordan', 'oats', DAYS[0], 'BREAKFAST')];
  let state = reviewFor(plans);
  const rows = F.dayRows(state, DAYS[0], { clientId: 'jordan', plans });
  assert.deepEqual(plain(rows[0]), { slot: 'breakfast', planned: ['Overnight oats'], suggestions: [] });
  assert.equal(F.alreadyPlanned('Overnight oats'), 'Already planned: Overnight oats');
  assert.equal(F.addLabel(18), 'Add 18 meals to the plan');
  assert.equal(F.addLabel(1), 'Add 1 meal to the plan');
  while (F.count(state) > 1) state = F.remove(state, state.rows[0].key);
  assert.equal(F.addLabel(F.count(state)), 'Add 1 meal to the plan');
  state = F.remove(state, state.rows[0].key);
  assert.equal(F.count(state), 0, 'with nothing left the button is hidden');
});

test('the servings menu and the spoken names are the spec\'s', () => {
  assert.deepEqual(plain(F.SERVING_OPTIONS), [0.5, 1, 1.5, 2, 3, 4]);
  assert.deepEqual(plain(F.servingOptions(2.5)), [0.5, 1, 1.5, 2, 2.5, 3, 4],
    'a serving the picker returned is offered too');
  assert.equal(F.servingsName('Turkey chili'), 'Servings of Turkey chili');
  assert.equal(F.changeName('Tuesday', 'dinner'), 'Change Tuesday dinner');
  assert.equal(F.removeName('Turkey chili'), 'Remove Turkey chili from the suggestions');
});

test('no Fill string grades', () => {
  const banned = /best|optimal|perfect|balanced|match|%/i;
  const strings = [F.intro(JORDAN), ...F.RULES, F.availability({ name: 'Jordan' }, RECIPES).line,
    F.availability(JORDAN, [byId('toast')]).line, F.addLabel(1), F.addLabel(18), F.alreadyPlanned('x'),
    F.servingsName('x'), F.changeName('Today', 'lunch'), F.removeName('x'), 'Fill this week', 'Meals to fill',
    'Recipes', 'Suggest', 'Back', 'Cancel'];
  strings.forEach((s) => assert.doesNotMatch(s, banned, s));
  assert.deepEqual(plain(F.RULES), [
    'Only empty meals are filled. A recipe is used at most once a day and twice a week.',
    'A recipe tagged breakfast, lunch, dinner or snack is used only for that meal.',
  ]);
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

test('the Fill sheet uses the spec\'s words', () => {
  ['Fill this week', 'Meals to fill', '>Suggest<', '>Back<'].forEach((w) => assert.ok(html.includes(w), w));
  assert.ok(app.includes('CoachFillWeek.availability('));
});

test('fill-week.js and fill-week-plan.js load in order and are in the shell', () => {
  const at = (src) => html.indexOf(`src="${src}"`);
  assert.ok(at('cook/tags.js') > 0 && at('cook/tags.js') < at('cook/fill-week.js'));
  assert.ok(at('plan-day-totals.js') < at('fill-week-plan.js'));
  assert.ok(at('fill-week-plan.js') < at('app.js'));
  ['/coach/cook/fill-week.js', '/coach/fill-week-plan.js'].forEach((f) => assert.ok(sw.includes(`'${f}'`), f));
});

test('nothing in Fill reaches for the network or storage', () => {
  ['coach/fill-week-plan.js', 'coach/cook/fill-week.js'].forEach((file) => {
    const src = readFileSync(file, 'utf8');
    ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import(', 'localStorage'].forEach((call) =>
      assert.ok(!src.includes(call), `${file} mentions ${call}`));
  });
});
