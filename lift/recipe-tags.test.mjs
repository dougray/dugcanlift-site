import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Recipe tags (LIFT superproject, docs/superpowers/plans/2026-11-12-recime-3-tags.md
// Task 5, as the 2026-11-30 plan settles it). The rule is the kit's
// cook/tags.js (its bytes are checked in cook-mode.test.mjs); this file checks
// that the form, the list and a restore here use it, and that a tag never
// reaches a number. Run from the repo root: node --test lift/*.test.mjs

const read = (f) => readFileSync(f, 'utf8');

// Loaded as the page loads it, a classic script setting window.LiftRecipeTags.
const tagsShim = {};
new Function('window', read('lift/cook/tags.js')).call(tagsShim, tagsShim);
const { LiftRecipeTags } = tagsShim;

const shim = { window: {} };
new Function('window', read('lift/backup.js')).call(shim, shim.window);
const LiftBackup = shim.window.LiftBackup;

const appSource = read('lift/app.js');
const slice = (start, end) => {
  const i = appSource.indexOf(start);
  const j = appSource.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `app.js still has ${start}`);
  return appSource.slice(i, j);
};

/* A restore's recipe half, as app.js runs it: each arriving recipe's tags
 * read leniently (tagsField), the union into recipes already here, then
 * addMissing for the rest. */
function restore(device, file) {
  const arriving = file.map((r) => {
    const out = { ...r, ...LiftBackup.tagsField(r.tags, LiftRecipeTags) };
    if (out.tags === undefined) delete out.tags;
    return out;
  });
  LiftBackup.mergeRecipeTags(device, arriving, LiftRecipeTags);
  LiftBackup.addMissing(device, arriving);
  return device;
}

test('restoreUnionsIgnoringCase', () => {
  const device = restore([{ id: 'A1', name: 'Chili', tags: ['Dinner'] }],
    [{ id: 'a1', name: 'Chili', tags: ['dinner', 'meal prep'] }]);
  assert.deepEqual(device, [{ id: 'A1', name: 'Chili', tags: ['Dinner', 'meal prep'] }]);
});

test('restoreTakesTagsForANewRecipe', () => {
  const device = restore([], [{ id: 'b', name: 'Oats', tags: ['Breakfast', ' quick '] }]);
  assert.deepEqual(device[0].tags, ['Breakfast', 'quick']);
});

test('aFileWithoutTagsChangesNothing', () => {
  const before = [{ id: 'a', name: 'Chili', tags: ['Dinner'] }, { id: 'c', name: 'Soup' }];
  const device = restore(structuredClone(before), [{ id: 'a', name: 'Chili' }, { id: 'c', name: 'Soup' }]);
  assert.deepEqual(device, before, 'nothing removed, and a recipe with none gains no empty list');
  assert.ok(!('tags' in device[1]));
});

test('lenientTagsInAFile', () => {
  const device = restore([], [
    { id: 'a', name: 'One', tags: ['a', 3, null, 'b', '  '] },
    { id: 'b', name: 'Two', tags: 'dinner' },
    { id: 'c', name: 'Three', tags: { dinner: true } },
  ]);
  assert.deepEqual(device.map((r) => r.tags), [['a', 'b'], undefined, undefined]);
  assert.ok(!('tags' in device[1]) && !('tags' in device[2]));
});

test('emptyTagsAreNeverWritten', () => {
  // storeRecipe, lifted out of app.js, against a fake store.
  const store = new Function('LiftRecipeTags', 'parseIngredient', 'uid', 'save', 'KEY', 'recipeLines',
    `let recipes = [{ id: 'a', name: 'Chili', tags: ['Dinner'] }];
     ${slice('function storeRecipe(fields, ingredientText, id) {', '\n}\n')}
     }
     return { storeRecipe, all: () => recipes };`)(
    LiftRecipeTags, (raw) => ({ rawText: raw }), () => 'new', () => {}, { recipes: 'lift.recipes' },
    (t) => String(t || '').split('\n').filter(Boolean));
  store.storeRecipe({ name: 'Chili', tags: ['  '] }, '', 'a');
  assert.ok(!('tags' in store.all()[0]), 'clearing the last tag removes the key');
  store.storeRecipe({ name: 'Soup', tags: [] }, '', null);
  assert.ok(!('tags' in store.all()[1]), 'a new recipe with none has no key');
  store.storeRecipe({ name: 'Soup', tags: ['Lunch', 'lunch'] }, '', 'new');
  assert.deepEqual(store.all()[1].tags, ['Lunch']);
  // The catalogue's Add passes no tags at all: a recipe's own are left alone.
  store.storeRecipe({ name: 'Soup' }, '', 'new');
  assert.deepEqual(store.all()[1].tags, ['Lunch']);
  // A backup writes recipes as stored, so a recipe with none carries no `tags`.
  const data = LiftBackup.buildData({ recipes: store.all() }, {});
  assert.ok(!('tags' in data.recipes[0]));
});

test('aVanishedTagFallsBackToAll', () => {
  // The chip row's selection, as renderRecipeTagChips runs it: after the last
  // recipe carrying "quick" goes, the chip is All (null).
  const chipsNow = LiftRecipeTags.chips([['dinner']]);
  assert.equal(LiftRecipeTags.selection('quick', chipsNow), null);
  assert.equal(LiftRecipeTags.selection('Dinner', chipsNow), 'dinner');
  assert.match(slice('function renderRecipeTagChips() {', '\n}\n'),
    /recipeTagChip = LiftRecipeTags\.selection\(recipeTagChip, inUse\);/);
});

test('the list shows a recipe matching the search AND the chip', () => {
  // The filter is shownRecipes, which "Add all to the list" reads too.
  const filter = slice('function shownRecipes(list, query, chip) {', '\n}\n');
  assert.match(filter, /recipeMatchesQuery\(r, query\) && LiftRecipeTags\.matches\(r\.tags \|\| \[\], chip\)/);
  const body = slice('function renderRecipes() {', '\n}\n');
  assert.match(body, /shownRecipes\(recipes, query, recipeTagChip\)/);
});

test('a tag never reaches a number or a list', () => {
  // The shopping list and the plan's numbers never read tags.
  ['lift/shopping.js', 'lift/plan-day-totals.js'].forEach((f) => assert.ok(!read(f).includes('tags'), f));
  assert.ok(!slice('function buildShoppingList(meals) {', '\n}\n').includes('tags'));
});

test('the editor field stops at 40 characters, and the words are the spec\'s', () => {
  const html = read('lift/index.html');
  assert.match(html, /<input type="text" id="r-tag-input" maxlength="40"/);
  assert.match(html, /<label for="r-tag-input">Tags<\/label>/);
  assert.match(html, /placeholder="Add tag"/);
  assert.match(html, />Add tag<\/button>/);
  assert.match(slice('function renderRecipeTagChips() {', '\n}\n'), /label: t\('All'\)/);
});

test('the chip row is not remembered: a section change clears it, as it clears the search', () => {
  assert.match(slice('function renderCook() {', '\n}\n'), /recipeTagChip = null;/);
  assert.ok(!/localStorage[^\n]*recipeTagChip|save\([^\n]*recipeTagChip/.test(appSource));
});
