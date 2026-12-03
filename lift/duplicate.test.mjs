import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Duplicate a recipe and a routine (LIFT superproject,
// docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
// section 31). The name is the kit's LiftCopyName (cook/copy-name.js, its
// bytes checked here and in cook-mode.test.mjs); what is copied is
// duplicate.js. Run from the repo root: node --test lift/*.test.mjs

const read = (f) => readFileSync(f, 'utf8');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Loaded as the page loads them: classic scripts in one global scope.
const { LiftCopyName, LiftRoutines, LiftDuplicate } = new Function(
  ['lift/cook/copy-name.js', 'lift/routines.js', 'lift/duplicate.js'].map(read).join('\n;\n')
  + '\n;return { LiftCopyName, LiftRoutines, LiftDuplicate };')();

let seq = 0;
const makeId = () => `new-${++seq}`;
const NOW = 1_800_000_000_000;

/* ---------------- the name ---------------- */

const fixture = JSON.parse(read('lift/fixtures/copy-name-cases.json'));

test("the copy-name cases are the kit's bytes", () => {
  assert.equal(sha(readFileSync('lift/fixtures/copy-name-cases.json')),
    read('lift/fixtures/copy-name-cases.sha256').trim());
  assert.ok(fixture.cases.length >= 16);
});

test('testDuplicateNamesFollowTheKit', () => {
  // Every case through the app's own naming: the existing names are the
  // library's recipe names, and every routine's, all folders.
  fixture.cases.forEach((c) => {
    const recipes = c.existing.map((name, i) => ({ id: `r${i}`, name }));
    assert.equal(LiftDuplicate.recipeName({ name: c.name }, recipes), c.expect, c.id);
    const routines = c.existing.map((name, i) => ({ id: `t${i}`, name, folder: i % 2 ? 'Push Pull Legs' : '', exercises: [] }));
    assert.equal(LiftDuplicate.routineName({ name: c.name }, routines), c.expect, c.id);
  });
});

/* ---------------- a recipe ---------------- */

const chili = () => ({
  id: 'r1',
  name: 'Turkey chili',
  servings: 4,
  prepMinutes: 15,
  cookMinutes: 40,
  steps: ['Brown the turkey', 'Simmer'],
  ingredients: [
    { rawText: '500 g turkey mince', item: 'turkey mince', qty: 500, unit: 'g', grams: 500 },
    { rawText: '1 can beans', item: 'beans', qty: 1, unit: 'can', grams: null, note: 'drained', optional: true },
  ],
  nutritionPerServing: { calories: 420, proteinG: 38, carbsG: 30, fatG: 14, fiberG: 9, sodiumMg: 600, estimated: true },
  totalWeightGrams: 1600,
  tags: ['dinner', 'Meal prep'],
  sourceUrl: 'https://example.com/chili',
  sourceAuthor: 'A. Cook',
  transcript: 'From the video',
  importedAt: 1_700_000_000_000,
  // A field another build keeps that this one has no screen for.
  futureField: { kept: [1, 2] },
});

test('testDuplicateRecipeCopiesEveryField', () => {
  const original = chili();
  const before = structuredClone(original);
  const copy = LiftDuplicate.recipe(original, [original], makeId, NOW);

  assert.notEqual(copy.id, original.id);
  assert.equal(copy.name, 'Turkey chili copy');
  assert.equal(copy.importedAt, NOW);
  const { id: _a, name: _b, importedAt: _c, ...rest } = copy;
  const { id: _d, name: _e, importedAt: _f, ...was } = before;
  assert.deepEqual(rest, was, 'every other stored field, sources included');
  assert.deepEqual(original, before, 'the original is not changed');
});

test('a recipe that carries createdAt gets a new one', () => {
  const original = { ...chili(), createdAt: 5 };
  const copy = LiftDuplicate.recipe(original, [original], makeId, NOW);
  assert.equal(copy.createdAt, NOW);
});

test('testDuplicateRecipeCopiesTags', () => {
  const original = chili();
  const copy = LiftDuplicate.recipe(original, [original], makeId, NOW);
  assert.deepEqual(copy.tags, ['dinner', 'Meal prep']);
  assert.notEqual(copy.tags, original.tags);
  const untagged = { ...chili(), tags: undefined };
  delete untagged.tags;
  assert.ok(!('tags' in LiftDuplicate.recipe(untagged, [untagged], makeId, NOW)), 'no tags is still no key');
});

test('a duplicated recipe shares nothing with its original', () => {
  const original = chili();
  const copy = LiftDuplicate.recipe(original, [original], makeId, NOW);
  copy.ingredients.forEach((ing, i) => assert.notEqual(ing, original.ingredients[i]));
  assert.notEqual(copy.nutritionPerServing, original.nutritionPerServing);
  assert.notEqual(copy.steps, original.steps);
  // Changing or deleting one leaves the other whole.
  copy.ingredients[0].rawText = 'changed';
  copy.nutritionPerServing.calories = 1;
  assert.equal(original.ingredients[0].rawText, '500 g turkey mince');
  assert.equal(original.nutritionPerServing.calories, 420);
  let recipes = [original, copy];
  recipes = recipes.filter((r) => r.id !== original.id);
  assert.equal(recipes[0].ingredients.length, 2);
});

/* ---------------- a routine ---------------- */

const push = () => ({
  id: 't1',
  name: 'Push A',
  folder: 'Push Pull Legs',
  createdAt: 1_700_000_000_000,
  note: 'Heavy day',
  exercises: [
    { id: 'e1', name: 'Bench Press', equipment: 'Barbell', targetSets: 4, targetReps: 8, targetWeightLb: 185,
      targetRpe: null, targetDurationSec: null, targetDistanceMeters: null, note: '', group: 1,
      setKinds: [null, null, 'drop', 'restPause'] },
    { id: 'e2', name: 'Cable Fly', equipment: 'Cable', targetSets: 3, targetReps: 12, targetWeightLb: null,
      targetRpe: null, targetDurationSec: null, targetDistanceMeters: null, note: '', group: 1 },
    { id: 'e3', name: 'Single Arm Press', equipment: 'Dumbbell', targetSets: 3, targetReps: 10, targetWeightLb: 40,
      targetRpe: null, targetDurationSec: null, targetDistanceMeters: null, note: '', eachSide: true,
      prescribed: [{ reps: 10, side: 'left' }, { reps: 10 }] },
  ],
  futureField: 'kept',
});

test('testDuplicateRoutineCopiesSidesAndTypes', () => {
  const original = push();
  const before = structuredClone(original);
  const copy = LiftDuplicate.routine(original, 'Push A copy', makeId, NOW);

  assert.notEqual(copy.id, original.id);
  assert.equal(copy.name, 'Push A copy');
  assert.equal(copy.folder, 'Push Pull Legs', 'the copy keeps its folder');
  assert.equal(copy.createdAt, NOW);
  assert.equal(copy.note, 'Heavy day');
  assert.equal(copy.futureField, 'kept');
  assert.equal(copy.exercises.length, 3);
  copy.exercises.forEach((e, i) => {
    assert.notEqual(e.id, original.exercises[i].id, 'a new id for every exercise');
    const { id: _a, ...rest } = e;
    const { id: _b, ...was } = before.exercises[i];
    assert.deepEqual(rest, was, 'superset, set kinds, each side and named sides');
  });
  assert.equal(new Set([...copy.exercises.map((e) => e.id), copy.id]).size, 4);
  assert.deepEqual(original, before, 'the original is not changed');
});

test('deleting either routine leaves the other whole', () => {
  const original = push();
  const copy = LiftDuplicate.routine(original, 'Push A copy', makeId, NOW);
  copy.exercises[2].prescribed[0].side = 'right';
  copy.exercises[0].setKinds[2] = null;
  assert.equal(original.exercises[2].prescribed[0].side, 'left');
  assert.equal(original.exercises[0].setKinds[2], 'drop');
  let routines = [original, copy].filter((r) => r.id !== copy.id);
  assert.deepEqual(routines[0], push());
  routines = [original, LiftDuplicate.routine(original, 'Again', makeId, NOW)].filter((r) => r.id !== original.id);
  assert.equal(routines[0].exercises[0].group, 1);
});

test('a routine copy goes through LiftRoutines.copyOf, so its exercises are what copyOf makes', () => {
  const original = push();
  let n = 0;
  const ids = () => `id-${++n}`;
  const viaCopyOf = LiftRoutines.copyOf(structuredClone(original), ids, NOW);
  n = 0;
  const copy = LiftDuplicate.routine(original, 'Push A', ids, NOW);
  assert.deepEqual(copy.exercises, viaCopyOf.exercises);
});

test('the name panel: a blank name duplicates nothing, and the folder sentence is for a named folder only', () => {
  assert.equal(LiftDuplicate.routineNameOk('  '), false);
  assert.equal(LiftDuplicate.routineNameOk(' Push B '), true);
  assert.equal(LiftDuplicate.folderSentence({ folder: 'Push Pull Legs' }),
    'The copy joins the Push Pull Legs folder, so it takes a turn in its rotation.');
  assert.equal(LiftDuplicate.folderSentence({ folder: '  ' }), null);
  assert.equal(LiftDuplicate.folderSentence({}), null);
  assert.equal(LiftDuplicate.ROUTINE_TITLE, 'Duplicate routine');
  assert.equal(LiftDuplicate.actionName('Turkey chili'), 'Duplicate Turkey chili');
  const copy = LiftDuplicate.routine(push(), '  Push B  ', makeId, NOW);
  assert.equal(copy.name, 'Push B', 'the name is trimmed');
});
