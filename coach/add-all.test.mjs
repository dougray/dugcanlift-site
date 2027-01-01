import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// "Add all to the list" (add-all.js): when a tag chip is selected, the recipes
// the list shows go onto one client's shopping list in one aggregate, as
// added lines. A collection is a tag; nothing new is stored. Test names are
// the ones every Cook build carries (LIFT superproject docs/superpowers/plans/
// 2026-12-02-cook-fill-week-drag-collections-duplicate.md). Run from the repo
// root: node --test coach/*.test.mjs

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/tags.js', 'cook/aisles.js', 'sides.js', 'prescriptions.js', 'nutrients.js', 'recipe-nutrition.js',
  'dough.js', 'shopping.js', 'recipe-tags.js', 'add-all.js'].forEach(load);
const A = win.CoachAddAll;
const S = win.CoachShopping;
const C = win.CoachRecipeTags;
const plain = (v) => JSON.parse(JSON.stringify(v));

const { parseIngredient, aggregateShopping, buildRecipeShoppingList } = new Function(
  readFileSync('coach/parser.js', 'utf8')
    + '\nreturn { parseIngredient, aggregateShopping, buildRecipeShoppingList };')();

const recipe = (id, name, servings, lines, tags) => ({
  id, name, servings, ingredients: lines.map(parseIngredient), steps: [], tags,
});
const RECIPES = [
  recipe('turkey', 'Roast turkey', 8, ['4000 g turkey', '50 g butter'], ['Thanksgiving']),
  recipe('stuffing', 'Cornbread stuffing', 6, ['300 g cornbread', '50 g butter', '1 onion'], ['thanksgiving']),
  recipe('sauce', 'Cranberry sauce', 4, [], ['Thanksgiving']),
  recipe('chili', 'Turkey chili', 6, ['500 g turkey'], ['dinner']),
];

test('the heading names the tag and counts the recipes', () => {
  assert.equal(A.heading('Thanksgiving', 5), 'Thanksgiving · 5 recipes');
  assert.equal(A.heading('Thanksgiving', 1), 'Thanksgiving · 1 recipe');
  assert.equal(A.TITLE, 'Add all to the list');
  assert.equal(A.NO_INGREDIENTS, 'No ingredients');
});

test('each recipe starts at its own servings, steps by 0.5, never below 0.5', () => {
  assert.equal(A.startServings(RECIPES[0]), 8);
  assert.equal(A.startServings({ servings: null }), 1);
  assert.equal(A.startServings({ servings: 0 }), 1);
  assert.equal(A.STEP, 0.5);
  assert.equal(A.MIN, 0.5);
  assert.equal(A.clamp(0), 0.5);
  assert.equal(A.clamp(-3), 0.5);
  assert.equal(A.clamp(NaN), 0.5);
  assert.equal(A.clamp(2.5), 2.5);
});

test('testAddAllUsesTheRecipesShown', () => {
  // Search text and a chip both apply: "turkey" under Thanksgiving is the roast
  // alone, never the chili, which matches the search but not the chip.
  const shown = C.shown(RECIPES, 'Thanksgiving', (r) => r.name.toLowerCase().includes('turkey')
    || r.ingredients.some((i) => i.rawText.includes('turkey')));
  assert.deepEqual(shown.map((r) => r.id), ['turkey']);

  const all = C.shown(RECIPES, 'Thanksgiving', () => true);
  assert.deepEqual(all.map((r) => r.id), ['turkey', 'stuffing', 'sauce']);
  const servings = { turkey: 4, stuffing: 6, sauce: 4 };
  const lines = A.lines(all, servings, aggregateShopping);
  // One aggregate: the butter of both recipes is one line, scaled by servings.
  assert.deepEqual(plain(lines), plain(aggregateShopping([
    { recipe: all[0], servings: 4 }, { recipe: all[1], servings: 6 }, { recipe: all[2], servings: 4 }])));
  const butter = lines.find((l) => l.displayName === 'butter');
  assert.deepEqual(plain(butter.amounts), { g: 75 }, '25 g from half the roast, 50 g from the stuffing');

  const items = [{ id: 'x', text: 'Birthday candles', addedAt: 1, clientId: 'jordan' }];
  let n = 0;
  const after = A.add(items, all, servings, 'jordan', 1000, () => `id${++n}`, aggregateShopping);
  assert.equal(after.added, lines.length);
  assert.deepEqual(plain(after.items.slice(0, 1)), plain(items), 'added lines never merge with what is there');
  assert.deepEqual(after.items.slice(1).map((i) => i.text), lines.map(S.addedItemText));
  assert.ok(after.items.slice(1).every((i) => i.clientId === 'jordan' && i.addedAt === 1000));
  // One recipe alone is exactly "Add ingredients to the list".
  assert.deepEqual(plain(A.lines([all[0]], { turkey: 3 }, aggregateShopping)),
    plain(buildRecipeShoppingList(all[0], 3)));
});

test('a recipe with no ingredients adds nothing, and a missing serving is its own', () => {
  assert.deepEqual(plain(A.lines([RECIPES[2]], { sauce: 4 }, aggregateShopping)), []);
  assert.deepEqual(plain(A.lines([RECIPES[3]], {}, aggregateShopping)),
    plain(buildRecipeShoppingList(RECIPES[3], 6)));
});

test('testAddAllNeedsAClient', () => {
  assert.deepEqual(plain(A.availability([])), { enabled: false, line: 'Add a client first.' });
  assert.deepEqual(plain(A.availability([{ id: 'jordan' }])), { enabled: true, line: null });
  assert.equal(A.add([], RECIPES, {}, null, 1, () => 'x', aggregateShopping).added, 0, 'no client, no lines');
});

/* ---------------- the page ---------------- */

const app = readFileSync('coach/app.js', 'utf8');
const html = readFileSync('coach/index.html', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

test('the button sits under the chips, only when a tag chip is selected', () => {
  const view = app.slice(app.indexOf('function renderCookRecipes()'), app.indexOf('async function shareText'));
  assert.ok(view.includes("$('#recipe-add-all-wrap').classList.toggle('hidden', recipeTagChip == null)"));
  assert.ok(html.indexOf('id="recipe-tags"') < html.indexOf('id="recipe-add-all-wrap"'));
  assert.ok(html.indexOf('id="recipe-add-all-wrap"') < html.indexOf('id="recipe-list"'));
  ['id="add-all-panel"', 'id="add-all-title"', 'id="add-all-heading"', 'id="add-all-list"', 'id="add-all-go"',
    'id="add-all-cancel"', '>Add all to the list<'].forEach((s) => assert.ok(html.includes(s), s));
  assert.ok(app.includes('A.add(') || app.includes('CoachAddAll.add('));
  assert.ok(app.includes('aggregateShopping'));
});

test('add-all.js loads after shopping.js and is in the shell', () => {
  const at = (src) => html.indexOf(`src="${src}"`);
  assert.ok(at('shopping.js') < at('add-all.js') && at('add-all.js') < at('app.js'));
  assert.ok(sw.includes("'/coach/add-all.js'"));
});
