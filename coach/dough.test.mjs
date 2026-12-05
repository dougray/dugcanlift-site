import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The Dough tool and the recipe and shopping-list text, against the kit's three
// shared fixtures (dugcanlift-kit data/, copied here unchanged with their
// .sha256). Never regenerate a fixture from this code: it would then prove only
// that the code agrees with itself. Run from the repo root:
// node --test coach/*.test.mjs
const shim = { window: {} };
new Function('window', readFileSync('coach/dough.js', 'utf8')).call(shim, shim.window);
const D = shim.window.CoachDough;
const { parseIngredient } = new Function(
  readFileSync('coach/parser.js', 'utf8') + '\nreturn { parseIngredient };')();

const FIXTURES = ['dough-cases', 'recipe-text-cases', 'shopping-text-cases'];
const fixture = (name) => JSON.parse(readFileSync(`coach/fixtures/${name}.json`, 'utf8'));
const dough = fixture('dough-cases');

/* ---------------- the fixtures are the kit's bytes ---------------- */

FIXTURES.forEach((name) => {
  test(`${name}.json is the kit's bytes`, () => {
    const pinned = readFileSync(`coach/fixtures/${name}.sha256`, 'utf8').trim();
    assert.match(pinned, /^[0-9a-f]{64}$/, `${name}.sha256 should be one bare sha256`);
    const actual = createHash('sha256').update(readFileSync(`coach/fixtures/${name}.json`)).digest('hex');
    assert.equal(actual, pinned,
      `${name}.json is not the kit's copy: copy it and its .sha256 from dugcanlift-kit data/ together`);
  });
});

/* ---------------- the table ---------------- */

test('the styles, diameters, yeast types, fermentations and steps are the fixture table', () => {
  assert.deepEqual(D.STYLES, dough.styles);
  assert.deepEqual(D.DIAMETERS, dough.diameters);
  assert.deepEqual(D.YEAST_TYPES, dough.yeastTypes);
  assert.deepEqual(D.FERMENTATIONS, dough.fermentations);
  assert.deepEqual(D.STEPS, dough.steps);
});

test("each pizza style's piece weight is the suggestion at its own diameter", () => {
  D.STYLES.filter((s) => s.pizza).forEach((s) => {
    assert.equal(D.suggestedPieceGrams(s, s.defaultDiameter), s.defaultPieceGrams, s.id);
  });
});

/* ---------------- every case ---------------- */

dough.cases.forEach((c) => {
  test(`dough case ${c.id}`, () => {
    const e = c.expect;
    assert.equal(D.totalGrams(c), e.recipe.totalWeightGrams);
    assert.equal(Number(D.roundText(D.totalGrams(c), 2)), e.totalGrams);
    assert.equal(D.summary(c, c.unit), e.summary);
    assert.deepEqual(D.rows(c).map((r) => ({
      name: r.name,
      amount: D.amountText(r.grams, c.unit, r.isYeast),
      percent: D.percentText(r.percent, r.isYeast),
    })), e.rows);
    assert.equal(D.text(c, c.unit), e.text);
    assert.equal(D.recipeTitle(c, c.unit), e.recipe.title);
    assert.deepEqual(D.recipeLines(c), e.recipe.lines);
    assert.deepEqual(D.steps(c), e.recipe.steps);
    D.rows(c).forEach((r) => {
      assert.ok(Number.isFinite(r.grams) && r.grams >= 0, `${c.id} ${r.name}: ${r.grams}`);
    });
  });
});

test("the spec's worked example, before rounding", () => {
  const c = dough.cases.find((x) => x.id === 'spec-example');
  const [flour, water, salt, yeast] = D.rows(c).map((r) => Number(D.roundText(r.grams, 2)));
  assert.deepEqual([flour, water, salt, yeast], [1544.52, 957.6, 43.25, 4.63]);
});

test('the total stays fixed when the yeast changes; flour and water move', () => {
  const base = { ...D.defaultInput('neapolitan'), pieces: 6, pieceGrams: 425 };
  const fresh = { ...base, yeastType: 'fresh', fermentation: 'overnight' };
  const sum = (input) => D.rows(input).reduce((t, r) => t + r.grams, 0);
  assert.ok(Math.abs(sum(base) - 2550) < 1e-9);
  assert.ok(Math.abs(sum(fresh) - 2550) < 1e-9);
  assert.notEqual(D.rows(fresh)[0].grams, D.rows(base)[0].grams);
});

/* ---------------- the edges ---------------- */

test('blankPercentReadsAsZero', () => {
  const percents = D.percentsFromFields({ hydration: '', salt: ' ', oil: '', sugar: 'x', yeast: '-1' });
  assert.deepEqual(percents, { hydration: 0, salt: 0, oil: 0, sugar: 0, yeast: 0 });
  const input = { ...D.defaultInput('newYork'), percents };
  const rows = D.rows(input);
  // Flour alone carries the whole dough, and the 0% rows are there or hidden,
  // never NaN and never "nan%".
  assert.equal(rows[0].grams, D.totalGrams(input));
  assert.deepEqual(rows.map((r) => r.name), ['Flour', 'Water', 'Salt', 'Instant dry yeast']);
  assert.ok(!/nan/i.test(D.text(input, 'g')));
  assert.deepEqual(D.recipeLines(input), ['1509 g bread flour']);

  const some = D.percentsFromFields({ hydration: '65', salt: '2.5', oil: '', sugar: '', yeast: '0.4' });
  assert.deepEqual(some, { hydration: 65, salt: 2.5, oil: 0, sugar: 0, yeast: 0.4 });
  const sum = D.rows({ ...input, percents: some }).reduce((t, r) => t + r.grams, 0);
  assert.ok(Math.abs(sum - D.totalGrams(input)) < 1e-9);
});

test('a hydration of 100 and 24 pieces give no NaN and no negative', () => {
  const input = { ...D.defaultInput('neapolitan'), pieces: 24,
    percents: { hydration: 100, salt: 0, oil: 0, sugar: 0, yeast: 0 } };
  D.rows(input).forEach((r) => assert.ok(Number.isFinite(r.grams) && r.grams >= 0));
  assert.equal(D.amountText(D.rows(input)[1].grams, 'g', false), '2,988 g');
});

test('a tiny yeast in ounces reads <0.01 oz, never 0 oz', () => {
  assert.equal(D.amountText(0.1, 'oz', true), '<0.01 oz');
  assert.equal(D.amountText(4.6, 'oz', true), '0.16 oz');
  assert.equal(D.amountText(0, 'oz', true), '0 oz');
});

test('ounces to grams to ounces is exact as shown, for every 0.01 oz up to 200 oz', () => {
  for (let c = 1; c <= 20000; c++) {
    const typed = D.roundText(c / 100, 2);
    const grams = D.gramsFromOunces(Number(typed));
    assert.equal(D.roundText(D.ouncesFromGrams(grams), 2), typed);
  }
  // The coach's piece weight is held in grams, so switching the unit and back
  // shows the grams that were there: 425 g is 14.99 oz, then 425 g again.
  assert.equal(D.amountText(425, 'oz', false), '14.99 oz');
  assert.equal(D.amountText(425, 'g', false), '425 g');
});

/* ---------------- Save as recipe ---------------- */

test("Save as recipe writes lines the parser reads back as the table's grams", () => {
  dough.cases.forEach((c) => {
    const body = D.recipeBody(c, c.unit, parseIngredient);
    assert.equal(body.name, c.expect.recipe.title);
    assert.equal(body.servings, c.pieces);
    assert.equal(body.totalWeightGrams, c.expect.recipe.totalWeightGrams);
    assert.deepEqual(body.steps, c.expect.recipe.steps);
    assert.equal(body.nutritionPerServing, null, 'no nutrition until the coach costs it');
    const shown = D.rows(c)
      .map((r) => Number(D.roundText(r.grams, r.isYeast ? 1 : 0)))
      .filter((g) => g !== 0);
    assert.deepEqual(body.ingredients.map((i) => i.unit), shown.map(() => 'g'), c.id);
    assert.deepEqual(body.ingredients.map((i) => i.grams), shown, c.id);
    assert.deepEqual(body.ingredients.map((i) => i.rawText), c.expect.recipe.lines);
  });
});

test('the default input is Neapolitan at its defaults', () => {
  assert.deepEqual(D.defaultInput(), {
    style: 'neapolitan', pieces: 4, pieceGrams: 249, diameter: 12,
    yeastType: 'instant', fermentation: 'sameDay', percents: null,
  });
});

/* ---------------- recipe and shopping text ---------------- */

fixture('recipe-text-cases').cases.forEach((c) => {
  test(`recipe text case ${c.id}`, () => {
    assert.equal(D.recipeText(c), c.text);
  });
});

test("a stored recipe's text uses the lines as written", () => {
  const stored = {
    name: 'Oats', servings: 1,
    ingredients: [parseIngredient('50 g oats'), parseIngredient('a pinch of salt')],
    steps: [], nutritionPerServing: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, sodiumMg: 40 },
  };
  assert.equal(D.storedRecipeText(stored), 'Oats\n1 serving\n\nIngredients\n- 50 g oats\n- a pinch of salt');
});

const shopping = fixture('shopping-text-cases');
test("the shopping fixture's count unit is the parser's", () => {
  assert.equal(shopping.countUnit, D.COUNT_UNIT);
});
shopping.cases.forEach((c) => {
  test(`shopping text case ${c.id}`, () => {
    assert.equal(D.shoppingListText(c.sections, c.grouped), c.text);
  });
});

/* ---------------- recipe search ---------------- */

const recipe = (name, lines) => ({ name, ingredients: lines.map(parseIngredient) });
const chili = recipe('Beef Chili', ['500 g lean beef mince', '1 can Kidney Beans']);
const oats = recipe('Overnight oats', ['50 g oats', '150 g Greek yogurt']);

test('search matches the title and any ingredient as written', () => {
  assert.ok(D.recipeMatches(chili, 'chili'));
  assert.ok(D.recipeMatches(chili, 'kidney'));
  assert.ok(D.recipeMatches(oats, '150 g greek'));
  assert.ok(!D.recipeMatches(oats, 'beef'));
});

test('search is case-insensitive', () => {
  assert.ok(D.recipeMatches(chili, 'BEEF CHILI'));
  assert.ok(D.recipeMatches(oats, 'YOGURT'));
});

test('an empty query matches every recipe', () => {
  assert.ok(D.recipeMatches(chili, ''));
  assert.ok(D.recipeMatches(oats, '   '));
  assert.ok(D.recipeMatches({ name: 'No lines' }, null));
});

test('nothing in dough.js reaches for the network', () => {
  const src = readFileSync('coach/dough.js', 'utf8');
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((call) => {
    assert.ok(!src.includes(call), `dough.js calls ${call}`);
  });
});
