import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Duplicate a recipe and a workout (duplicate.js), named by the kit's copy
// name rule (coach/cook/copy-name.js, a byte-for-byte copy of dugcanlift-kit
// cook/web/copy-name.js pinned by aisles.test.mjs's cook-files check, and the
// kit's coach/fixtures/copy-name-cases.json). Test names are the ones every
// Cook build carries (LIFT superproject docs/superpowers/plans/2026-12-02-
// cook-fill-week-drag-collections-duplicate.md). Run from the repo root:
// node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/tags.js', 'cook/copy-name.js', 'sides.js', 'prescriptions.js', 'duplicate.js'].forEach(load);
const N = win.LiftCopyName;
const D = win.CoachDuplicate;
const P = win.CoachPrescriptions;
const plain = (v) => JSON.parse(JSON.stringify(v));

/* ---------------- the name ---------------- */

const FIXTURE = 'copy-name-cases';
const fixture = JSON.parse(readFileSync(`coach/fixtures/${FIXTURE}.json`, 'utf8'));

test(`${FIXTURE}.json is the kit's bytes`, () => {
  const pinned = readFileSync(`coach/fixtures/${FIXTURE}.sha256`, 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/);
  assert.equal(createHash('sha256').update(readFileSync(`coach/fixtures/${FIXTURE}.json`)).digest('hex'), pinned,
    `Copy dugcanlift-kit data/${FIXTURE}.json AND ${FIXTURE}.sha256 over together; never edit either here.`);
});

test('testDuplicateNamesFollowTheKit', () => {
  assert.ok(fixture.cases.length >= 16);
  fixture.cases.forEach((c) => assert.equal(N.next(c.name, c.existing), c.expect, c.id));
  // Through Coach's own wiring: every recipe name for a recipe, every workout
  // name for a workout, never the other kind's.
  fixture.cases.forEach((c) => {
    const library = c.existing.map((name, i) => ({ id: `r${i}`, name }));
    const original = { id: 'orig', name: c.name, servings: 1, ingredients: [], steps: [] };
    const copy = D.recipe(original, library.concat([original]), () => 'new', 0);
    assert.equal(copy.name, N.next(c.name, library.map((r) => r.name).concat([c.name])), c.id);
  });
  const workouts = [{ id: 'w1', name: 'Push A', exercises: [] }];
  const recipes = [{ id: 'r1', name: 'Push A copy' }];
  assert.equal(D.workout(workouts[0], workouts, () => 'w2').name, 'Push A copy', 'recipe names are another kind');
  assert.equal(D.recipe(recipes[0], recipes, () => 'r2', 0).name, 'Push A copy 2');
});

/* ---------------- a recipe ---------------- */

const RECIPE = () => ({
  id: 'chili',
  name: 'Turkey chili',
  servings: 6,
  prepMinutes: 15,
  cookMinutes: 40,
  ingredients: [
    { rawText: '500 g turkey mince', item: 'turkey mince', qty: 500, unit: 'g', grams: 500 },
    { rawText: '1 can beans', item: 'beans', qty: 1, unit: 'can', grams: null },
  ],
  steps: ['Brown the turkey', 'Simmer'],
  nutritionPerServing: { calories: 520, proteinG: 40, carbsG: 45, fatG: 16, fiberG: 9, sodiumMg: 640, estimated: true },
  totalWeightGrams: 2400,
  sourceUrl: 'https://example.com/chili',
  sourceAuthor: 'A cook',
  importedAt: 1700000000000,
  tags: ['dinner', 'meal prep'],
  aFieldAnotherBuildWrote: { kept: [1, 2] },
});

test('testDuplicateRecipeCopiesEveryField', () => {
  const original = RECIPE();
  const before = JSON.stringify(original);
  const copy = D.recipe(original, [original], () => 'copy-id', 1765000000000);
  assert.equal(JSON.stringify(original), before, 'the original is untouched');
  assert.equal(copy.id, 'copy-id');
  assert.equal(copy.name, 'Turkey chili copy');
  assert.equal(copy.importedAt, 1765000000000, 'importedAt is now');
  const { id, name, importedAt, ...rest } = copy;
  const { id: _i, name: _n, importedAt: _a, ...originalRest } = original;
  assert.deepEqual(plain(rest), plain(originalRest), 'every other stored field, sources included');
  assert.deepEqual(Object.keys(copy).sort(), Object.keys(original).sort(), 'no key added, none dropped');
});

test('a recipe with no timestamp gains none, and createdAt is now when there is one', () => {
  const bare = { id: 'a', name: 'Toast', servings: 1, ingredients: [], steps: [] };
  assert.deepEqual(Object.keys(D.recipe(bare, [bare], () => 'b', 5)).sort(), Object.keys(bare).sort());
  const dated = { ...bare, createdAt: 1 };
  assert.equal(D.recipe(dated, [dated], () => 'b', 5).createdAt, 5);
});

test('testDuplicateRecipeCopiesTags', () => {
  const original = RECIPE();
  const copy = D.recipe(original, [original], () => 'copy-id', 0);
  assert.deepEqual(copy.tags, ['dinner', 'meal prep']);
  assert.notEqual(copy.tags, original.tags);
  const untagged = { id: 'a', name: 'Toast', servings: 1, ingredients: [], steps: [] };
  assert.ok(!('tags' in D.recipe(untagged, [untagged], () => 'b', 0)), 'an untagged recipe stays without the key');
});

test('a duplicate shares no ingredient row, and deleting either leaves the other whole', () => {
  const original = RECIPE();
  const copy = D.recipe(original, [original], () => 'copy-id', 0);
  copy.ingredients.forEach((ing, i) => assert.notEqual(ing, original.ingredients[i]));
  assert.notEqual(copy.nutritionPerServing, original.nutritionPerServing);
  assert.notEqual(copy.steps, original.steps);
  const kept = JSON.stringify(copy);
  original.ingredients.length = 0;
  original.steps.push('changed');
  original.nutritionPerServing.calories = 1;
  assert.equal(JSON.stringify(copy), kept);
  // Ingredient rows with ids of their own, as another build might write, get new ones.
  const withIds = { ...RECIPE(), ingredients: [{ id: 'i1', rawText: 'salt' }] };
  let n = 0;
  const copied = D.recipe(withIds, [withIds], () => `n${++n}`, 0);
  assert.equal(copied.id, 'n1');
  assert.equal(copied.ingredients[0].id, 'n2');
  assert.equal(copied.ingredients[0].rawText, 'salt');
});

/* ---------------- a workout ---------------- */

const WORKOUT = () => P.normaliseWorkout({
  id: 'push',
  name: 'Push A',
  note: 'Warm up first',
  exercises: [
    { name: 'Bench Press', equipment: 'Barbell', note: '', group: 1,
      sets: [{ weightLb: 135, reps: 8, rpe: null, durationSec: null, distanceM: null },
        { weightLb: 115, reps: 10, rpe: null, durationSec: null, distanceM: null, kind: 'drop' }] },
    { name: 'Chest Fly', equipment: 'Cable', note: '', group: 1,
      sets: [{ weightLb: 30, reps: 12, rpe: null, durationSec: null, distanceM: null }] },
    { name: 'Dumbbell Row', equipment: 'Dumbbell', note: '', eachSide: true,
      sets: [{ weightLb: 50, reps: 8, rpe: null, durationSec: null, distanceM: null },
        { weightLb: 50, reps: 8, rpe: null, durationSec: null, distanceM: null, side: 'left' }] },
  ],
});

test('testDuplicateRoutineCopiesSidesAndTypes', () => {
  const original = WORKOUT();
  const before = JSON.stringify(original);
  const copy = D.workout(original, [original], () => 'push-copy');
  assert.equal(JSON.stringify(original), before);
  assert.equal(copy.id, 'push-copy');
  assert.equal(copy.name, 'Push A copy');
  const { id, name, ...rest } = copy;
  const { id: _i, name: _n, ...originalRest } = original;
  assert.deepEqual(plain(rest), plain(originalRest), 'note, every exercise and set, each side, sides, groups, kinds');
  assert.equal(copy.exercises[0].group, 1);
  assert.equal(copy.exercises[0].sets[1].kind, 'drop');
  assert.equal(copy.exercises[2].eachSide, true);
  assert.equal(copy.exercises[2].sets[1].side, 'left');
  assert.deepEqual(P.groupLabels(copy.exercises).map((l) => (l ? l.member : null)), ['A1', 'A2', null]);
});

test('testDuplicateKeepsSidesAndTypesAfterTheOriginalGoes', () => {
  let workouts = [WORKOUT()];
  const copy = D.workout(workouts[0], workouts, () => 'push-copy');
  workouts.push(copy);
  const kept = JSON.stringify(copy);
  workouts[0].exercises[0].sets[1].kind = 'restPause';
  workouts[0].exercises[2].sets.pop();
  workouts = workouts.filter((w) => w.id !== 'push');
  assert.equal(JSON.stringify(workouts[0]), kept);
  copy.exercises.forEach((e, i) => assert.notEqual(e, WORKOUT().exercises[i]));
});

test('exercise and set ids, where a workout carries them, are new', () => {
  const original = { id: 'w', name: 'Legs', exercises: [{ id: 'e1', name: 'Squat', sets: [{ id: 's1', reps: 5 }] }] };
  let n = 0;
  const copy = D.workout(original, [original], () => `n${++n}`);
  assert.equal(copy.id, 'n1');
  assert.equal(copy.exercises[0].id, 'n2');
  assert.equal(copy.exercises[0].sets[0].id, 'n3');
  assert.equal(copy.exercises[0].sets[0].reps, 5);
});

test('testScheduledSessionsAreNotCopied', () => {
  // A workout carries no booking: sessions name it by id, and the copy has a new one.
  const sessions = [{ id: 'k1', clientId: 'jordan', workoutId: 'push', workoutName: 'Push A', date: '2026-12-07' }];
  const copy = D.workout(WORKOUT(), [WORKOUT()], () => 'push-copy');
  assert.equal(sessions.filter((k) => k.workoutId === copy.id).length, 0);
  assert.ok(!JSON.stringify(copy).includes('k1'));
});

/* ---------------- the page ---------------- */

const app = readFileSync('coach/app.js', 'utf8');
const html = readFileSync('coach/index.html', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

test('Duplicate follows Edit on a recipe card and a workout card, and opens the copy in its editor', () => {
  const recipesView = app.slice(app.indexOf('function renderCookRecipes()'), app.indexOf('async function shareText'));
  assert.ok(recipesView.indexOf("'Edit'") < recipesView.indexOf("'Duplicate'"));
  assert.ok(recipesView.indexOf("'Duplicate'") < recipesView.indexOf("'Share'"));
  assert.ok(recipesView.includes("t('Duplicate {name}', { name: r.name })"));
  assert.ok(app.includes('function duplicateRecipe('));
  const dupRecipe = app.slice(app.indexOf('function duplicateRecipe('), app.indexOf('\n}\n', app.indexOf('function duplicateRecipe(')));
  assert.ok(dupRecipe.includes('save(COOK_KEY.recipes'), 'saved at once');
  assert.ok(dupRecipe.includes('openRecipeForm(copy.id)'));
  assert.ok(!dupRecipe.includes('plans'), 'no planned meal is copied');

  const list = app.slice(app.indexOf('function renderWorkoutList()'), app.indexOf('function openWorkoutForm('));
  assert.ok(list.indexOf("'Edit'") < list.indexOf("'Duplicate'"));
  assert.ok(list.includes("t('Duplicate {name}', { name: workout.name })"));
  const dupWorkout = app.slice(app.indexOf('function duplicateWorkout('), app.indexOf('\n}\n', app.indexOf('function duplicateWorkout(')));
  assert.ok(dupWorkout.includes('save(TRAIN_KEY.workouts'));
  assert.ok(dupWorkout.includes('openWorkoutForm(copy.id)'));
  assert.ok(!dupWorkout.includes('sessions'), 'no session is copied');
});

test('copy-name.js and duplicate.js load before app.js and are in the shell', () => {
  const at = (src) => html.indexOf(`src="${src}"`);
  assert.ok(at('cook/copy-name.js') > 0 && at('cook/copy-name.js') < at('duplicate.js'));
  assert.ok(at('duplicate.js') < at('app.js'));
  ['/coach/cook/copy-name.js', '/coach/duplicate.js'].forEach((f) => assert.ok(sw.includes(`'${f}'`), f));
});
