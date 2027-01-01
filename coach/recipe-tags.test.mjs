import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Recipe tags in Coach web: the kit's rules (coach/cook/tags.js, pinned by
// aisles.test.mjs's cook-files check), Coach's storage and restore
// (recipe-tags.js), and the page. Test names follow LIFT superproject
// docs/superpowers/plans/2026-11-12-recime-3-tags.md Task 5, which every Cook
// build carries. Run from the repo root: node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/tags.js', 'sides.js', 'prescriptions.js', 'nutrients.js', 'recipe-nutrition.js',
  'recipe-tags.js'].forEach(load);
const T = win.LiftRecipeTags;
const C = win.CoachRecipeTags;

const recipe = (id, tags) => {
  const r = { id, name: id, servings: 2, ingredients: [], steps: [] };
  if (tags !== undefined) r.tags = tags;
  return r;
};

/* ---------------- the kit's rules, as Coach uses them ---------------- */

test('normalizeDropsBlankAndTrims', () => {
  assert.deepEqual(T.normalize(['  dinner\n', ' ', 'Dinner', 'meal prep']), ['dinner', 'meal prep']);
  const r = C.withTags(recipe('a'), ['  dinner\n', ' ', 'Dinner', 'meal prep']);
  assert.deepEqual(r.tags, ['dinner', 'meal prep']);
});

test('emptyTagsAreNeverWritten', () => {
  assert.ok(!('tags' in C.withTags(recipe('a', ['old']), [])), 'clearing every tag removes the key');
  assert.ok(!('tags' in C.withTags(recipe('a'), ['  ', ''])));
  // A saved recipe, through JSON as the backup writes it.
  assert.ok(!JSON.stringify(C.withTags(recipe('a'), [])).includes('tags'));
});

test('the rule never cuts a tag; only the editor field stops at 40', () => {
  const long = 'a tag pasted in from somewhere that runs well past forty characters';
  assert.deepEqual(C.withTags(recipe('a'), [long]).tags, [long]);
  assert.equal(T.EDITOR_MAX_LENGTH, 40);
});

test('lenientTagsInAFile', () => {
  assert.deepEqual(C.of({ tags: ['a', 3, null, 'b'] }), ['a', 'b']);
  assert.deepEqual(C.of({ tags: 'a' }), []);
  assert.deepEqual(C.of({ tags: { 0: 'a' } }), []);
  assert.deepEqual(C.of({}), []);
  assert.deepEqual(C.of(null), []);
});

/* ---------------- restore ---------------- */

test('restoreUnionsIgnoringCase', () => {
  const local = [recipe('r1', ['Dinner'])];
  const incoming = [recipe('r1', ['dinner', 'meal prep'])];
  assert.equal(C.restore(local, incoming), 1);
  assert.deepEqual(local[0].tags, ['Dinner', 'meal prep'], 'local spelling kept, nothing duplicated');
});

test('restoreUnionsIgnoringCase: ids differ only in case', () => {
  const local = [recipe('ABC-1', ['Dinner'])];
  C.restore(local, [recipe('abc-1', ['quick'])]);
  assert.deepEqual(local[0].tags, ['Dinner', 'quick']);
});

test('restoreTakesTagsForANewRecipe', () => {
  const local = [recipe('r1', ['Dinner'])];
  const incoming = [recipe('r2', [' quick ', 'Quick', 7])];
  C.restore(local, incoming);
  assert.deepEqual(incoming[0].tags, ['quick'], 'read leniently, ready for the merge to add');
  assert.deepEqual(local[0].tags, ['Dinner']);
});

test('aFileWithoutTagsChangesNothing', () => {
  const local = [recipe('r1', ['Dinner']), recipe('r2')];
  const before = JSON.stringify(local);
  const incoming = [recipe('r1'), recipe('r2'), recipe('r3')];
  assert.equal(C.restore(local, incoming), 0);
  assert.equal(JSON.stringify(local), before);
  assert.ok(incoming.every((r) => !('tags' in r)), 'no key appears on a recipe that had none');
});

test('a restore never removes a tag', () => {
  const local = [recipe('r1', ['Dinner', 'quick'])];
  C.restore(local, [recipe('r1', [])]);
  assert.deepEqual(local[0].tags, ['Dinner', 'quick']);
  C.restore(local, [recipe('r1', 'junk')]);
  assert.deepEqual(local[0].tags, ['Dinner', 'quick']);
});

test('a file that is not a list of recipes is ignored', () => {
  const local = [recipe('r1', ['Dinner'])];
  assert.equal(C.restore(local, undefined), 0);
  assert.equal(C.restore(local, { r1: 'x' }), 0);
  assert.equal(C.restore(local, [null, 3, 'x', {}]), 0);
  assert.deepEqual(local[0].tags, ['Dinner']);
});

/* ---------------- chips ---------------- */

test('chipsMostUsedFirst, each in the spelling most recipes use', () => {
  const recipes = [recipe('a', ['dinner']), recipe('b', ['Dinner', 'quick']), recipe('c', ['dinner'])];
  assert.deepEqual(C.chips(recipes), ['dinner', 'quick']);
  assert.deepEqual(C.chips([recipe('a', ['Dinner']), recipe('b', ['dinner'])]), ['Dinner']);
});

test('the list shows a recipe when it matches the search AND the chip', () => {
  const recipes = [recipe('Chili', ['dinner']), recipe('Chili oats', ['breakfast']), recipe('Stew', ['dinner'])];
  const search = (q) => (r) => r.name.toLowerCase().includes(q);
  assert.deepEqual(C.shown(recipes, 'Dinner', search('chili')).map((r) => r.id), ['Chili']);
  assert.deepEqual(C.shown(recipes, null, search('chili')).map((r) => r.id), ['Chili', 'Chili oats']);
  assert.deepEqual(C.shown(recipes, 'dinner', search('')).map((r) => r.id), ['Chili', 'Stew']);
});

test('aVanishedTagFallsBackToAll', () => {
  let recipes = [recipe('a', ['dinner']), recipe('b', ['quick'])];
  let chip = T.selection('quick', C.chips(recipes));
  assert.equal(chip, 'quick');
  recipes = recipes.filter((r) => r.id !== 'b');   // the last "quick" recipe is deleted
  chip = T.selection(chip, C.chips(recipes));
  assert.equal(chip, null, 'All, never an empty filtered list with no chip to leave it');
  assert.deepEqual(C.shown(recipes, chip, () => true).map((r) => r.id), ['a']);
});

test('suggestionsSkipTagsAlreadyOnTheRecipe', () => {
  const chips = C.chips([recipe('a', ['Dinner', 'meal prep']), recipe('b', ['dinner party'])]);
  assert.deepEqual(T.suggestions('din', ['dinner'], chips), ['dinner party']);
});

/* ---------------- never in a plan ---------------- */

test('aTagNeverReachesAPlanLink', () => {
  const plain = {
    id: 'r', name: 'Chili', servings: 4,
    ingredients: [{ rawText: '500 g beef', item: 'beef', qty: 500, unit: 'g', grams: 500 }],
    steps: ['Brown the beef'],
    nutritionPerServing: { calories: 500, proteinG: 40, carbsG: 30, fatG: 20, fiberG: 5 },
  };
  const tagged = C.withTags(plain, ['dinner', 'meal prep']);
  const row = win.CoachNutrients.row;
  const a = win.CoachRecipeNutrition.planRecipe(plain, row);
  const b = win.CoachRecipeNutrition.planRecipe(tagged, row);
  assert.deepEqual(b, a);
  assert.equal(JSON.stringify(b), JSON.stringify(a));
  assert.ok(!JSON.stringify(b).includes('dinner'));
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

test('the words are the approved ones', () => {
  assert.match(html, /<label for="r-tag-input">Tags<\/label>/);
  assert.match(html, />Add tag<\/button>/);
  assert.match(html, /placeholder="Add tag"/);
  assert.match(app, /label: t\('All'\), v: null/);
});

test('the editor field stops at 40 characters', () => {
  assert.match(html, /id="r-tag-input" maxlength="40"/);
  assert.match(app, /\$\('#r-tag-input'\)\.maxLength = LiftRecipeTags\.EDITOR_MAX_LENGTH/);
});

test('a restore unions tags before the library merge skips a recipe it has', () => {
  const restore = app.slice(app.indexOf('function restoreLibrary'), app.indexOf('function loadBackup'));
  assert.ok(restore.indexOf('CoachRecipeTags.restore(recipes, parsed.recipes)') > 0);
  assert.ok(restore.indexOf('CoachRecipeTags.restore') < restore.indexOf('stores.forEach'));
});

test('tags.js and recipe-tags.js load before app.js and are in the shell', () => {
  const at = (s) => html.indexOf(s);
  assert.ok(at('src="cook/tags.js"') > 0 && at('src="cook/tags.js"') < at('src="recipe-tags.js"'));
  assert.ok(at('src="recipe-tags.js"') < at('src="app.js"'));
  assert.ok(sw.includes("'/coach/cook/tags.js'") && sw.includes("'/coach/recipe-tags.js'"));
});

test('BACKUP-FORMAT.md documents tags', () => {
  const doc = readFileSync('coach/BACKUP-FORMAT.md', 'utf8');
  assert.match(doc, /`tags\[\]` \(strings\)/);
  assert.match(doc, /\*\*omitted when the recipe has none\*\*/);
  assert.match(doc, /\*\*Restoring unions tags\*\*/);
});
