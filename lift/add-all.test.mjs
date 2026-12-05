import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Add all to the list (LIFT superproject,
// docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
// section 30). A collection is a tag: with a tag chip selected, every recipe
// shown -- the chip and the search text both apply -- goes onto the list in
// one aggregate, as added lines, the way "Add ingredients to the list" adds
// one recipe's. Run from the repo root: node --test lift/*.test.mjs

const read = (f) => readFileSync(f, 'utf8');
const { LiftShopping, LiftRecipeTags } = new Function(
  ['lift/dough.js', 'lift/cook/aisles.js', 'lift/cook/tags.js', 'lift/shopping.js'].map(read).join('\n;\n')
  + '\n;return { LiftShopping, LiftRecipeTags };')();

const appSource = read('lift/app.js');
const slice = (start, end) => {
  const i = appSource.indexOf(start);
  const j = appSource.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `app.js still has ${start}`);
  return appSource.slice(i, j);
};

// The parser that runs on Save, and the list's own filter, lifted out of app.js.
const { parseIngredient } = new Function(
  slice("const COUNT_UNIT = '\\u0000count';", '/* Counts print bare') + '\nreturn { parseIngredient };')();
const { shownRecipes } = new Function('LiftRecipeTags',
  slice('function recipeMatchesQuery(recipe, query) {', '\n}\n') + '\n}\n'
  + slice('function shownRecipes(list, query, chip) {', '\n}\n') + '\n}\nreturn { shownRecipes };')(LiftRecipeTags);

const recipe = (id, name, servings, lines, tags) => ({
  id, name, servings, ingredients: lines.map(parseIngredient), ...(tags ? { tags } : {}),
});

const turkey = recipe('t', 'Roast turkey', 8, ['4000 g turkey', '2 tbsp butter'], ['Thanksgiving']);
const stuffing = recipe('s', 'Cornbread stuffing', 6, ['300 g cornbread', '2 tbsp butter', '1 onion'], ['thanksgiving']);
const sauce = recipe('c', 'Cranberry sauce', 4, [], ['Thanksgiving']);
const chili = recipe('h', 'Turkey chili', 4, ['500 g turkey', '1 onion'], ['dinner']);
const library = [chili, turkey, sauce, stuffing];

test('testAddAllUsesTheRecipesShown', () => {
  // The chip alone: the tagged recipes, sorted as the list sorts them.
  assert.deepEqual(shownRecipes(library, '', 'Thanksgiving').map((r) => r.id), ['s', 'c', 't']);
  // The chip and the search text: only what both let through.
  const shown = shownRecipes(library, 'turkey', 'Thanksgiving');
  assert.deepEqual(shown.map((r) => r.id), ['t'], 'Turkey chili matches the text, not the chip');

  // One aggregate of the shown recipes at the chosen servings.
  const portions = shownRecipes(library, '', 'Thanksgiving').map((r) => ({ recipe: r, servings: r.servings }));
  portions[2].servings = 4; // turkey at half
  let n = 0;
  const items = LiftShopping.addedItems(portions, 1000, () => `ID${++n}`);
  assert.deepEqual(items.map((i) => i.text), LiftShopping.aggregate(portions).map(LiftShopping.addedItemText));
  assert.deepEqual(items.map((i) => i.text), [
    'butter, 3 tbsp', 'cornbread, 300 g', 'onion, 1', 'turkey, 2000 g',
  ], 'butter from two recipes is one line; the turkey at 4 of 8 servings is half');
  assert.deepEqual(items.map((i) => i.id), ['id1', 'id2', 'id3', 'id4'], 'ids are stored lowercase');
  assert.deepEqual(items.map((i) => i.addedAt), [1000, 1001, 1002, 1003], 'kept in the order they were made');
});

test('Add all adds lines; it never merges with what is on the list', () => {
  const before = [{ id: 'old', text: 'butter, 1 tbsp', addedAt: 1 }];
  const items = LiftShopping.addedItems([{ recipe: stuffing, servings: 6 }], 5, () => 'n');
  assert.equal(items.find((i) => i.text.startsWith('butter')).text, 'butter, 2 tbsp');
  assert.equal([...before, ...items].filter((i) => i.text.startsWith('butter')).length, 2);
});

test('one recipe through addedItems is what Add ingredients always added', () => {
  let n = 0;
  const one = LiftShopping.addedItems([{ recipe: chili, servings: 2 }], 7, () => `x${++n}`);
  n = 0;
  const old = LiftShopping.forRecipe(chili, 2)
    .map((line, i) => LiftShopping.newItem(LiftShopping.addedItemText(line), 7 + i, `x${++n}`)).filter(Boolean);
  assert.deepEqual(one, old);
});

test('the sheet: a stepper per recipe from its own servings, and the heading', () => {
  assert.equal(LiftShopping.startServings(turkey), 8);
  assert.equal(LiftShopping.stepServings(0.5, -1), 0.5, 'never under 0.5');
  assert.equal(LiftShopping.addAllHeading('Thanksgiving', 5), 'Thanksgiving · 5 recipes');
  assert.equal(LiftShopping.addAllHeading('Thanksgiving', 1), 'Thanksgiving · 1 recipe');
  assert.equal(LiftShopping.ADD_ALL, 'Add all to the list');
  assert.equal(LiftShopping.NO_INGREDIENTS, 'No ingredients');
});
