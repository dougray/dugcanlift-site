import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// dough.js is plain globals; run it and hand back what the tests read.
const D = new Function(readFileSync('lift/dough.js', 'utf8') + `
return { DOUGH_STYLES, DOUGH_DIAMETERS, DOUGH_YEAST_TYPES, DOUGH_FERMENTATIONS, DOUGH_STEPS,
  doughRows, doughAmountText, doughPercentText, doughSummary, doughText, doughRecipeTitle,
  doughRecipeLines, doughSteps, doughTotalGrams, doughSuggestedPieceGrams, doughPercentFromField,
  doughEffectivePercents, doughConvertedYeast, doughYeastChanged, doughGramsFromOunces, doughOuncesFromGrams, doughRoundText,
  recipeText, shoppingListText };`)();

// The three fixtures are dugcanlift-kit's data/ files, byte for byte, pinned
// by the checksum the kit's validators write. Copy the JSON and its .sha256
// over together; never edit either here.
const FIXTURES = ['dough-cases', 'recipe-text-cases', 'shopping-text-cases'];
const read = (name) => readFileSync(`lift/fixtures/${name}.json`);

test('the three Cook fixtures are the kit\'s bytes', () => {
  for (const name of FIXTURES) {
    const pinned = readFileSync(`lift/fixtures/${name}.sha256`, 'utf8').trim();
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), pinned, name);
  }
});

const dough = JSON.parse(read('dough-cases'));

test('the style table is the fixture\'s', () => {
  assert.deepEqual(D.DOUGH_STYLES, dough.styles);
  assert.deepEqual(D.DOUGH_DIAMETERS, dough.diameters);
  assert.deepEqual(D.DOUGH_YEAST_TYPES, dough.yeastTypes);
  assert.deepEqual(D.DOUGH_FERMENTATIONS, dough.fermentations);
  assert.deepEqual(D.DOUGH_STEPS, dough.steps);
});

test('each pizza style\'s default piece weight is its default diameter\'s suggestion', () => {
  for (const style of D.DOUGH_STYLES.filter((s) => s.pizza)) {
    assert.equal(D.doughSuggestedPieceGrams(style, style.defaultDiameter), style.defaultPieceGrams, style.id);
  }
});

test('every dough case gives the fixture\'s rows, words, lines and steps', () => {
  for (const c of dough.cases) {
    const input = c;
    const rows = D.doughRows(input).map((r) => ({
      name: r.name,
      amount: D.doughAmountText(r.grams, c.unit, r.isYeast),
      percent: D.doughPercentText(r.percent, r.isYeast),
    }));
    assert.deepEqual(rows, c.expect.rows, c.id);
    assert.equal(Number(D.doughRoundText(D.doughTotalGrams(input), 2)), c.expect.totalGrams, c.id);
    assert.equal(D.doughSummary(input, c.unit), c.expect.summary, c.id);
    assert.equal(D.doughText(input, c.unit), c.expect.text, c.id);
    assert.equal(D.doughRecipeTitle(input, c.unit), c.expect.recipe.title, c.id);
    assert.equal(c.pieces, c.expect.recipe.servings, c.id);
    assert.equal(D.doughTotalGrams(input), c.expect.recipe.totalWeightGrams, c.id);
    assert.deepEqual(D.doughRecipeLines(input), c.expect.recipe.lines, c.id);
    assert.deepEqual(D.doughSteps(input), c.expect.recipe.steps, c.id);
  }
});

test('the spec\'s worked example, before rounding', () => {
  const c = dough.cases.find((x) => x.id === 'spec-example');
  const [flour, water, salt, yeast] = D.doughRows(c).map((r) => r.grams);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} vs ${b}`);
  near(flour, 1544.52);
  near(water, 957.60);
  near(salt, 43.25);
  near(yeast, 4.63);
});

test('the dough weighs T whatever the yeast', () => {
  const base = { style: 'neapolitan', pieces: 6, pieceGrams: 425, percents: null };
  for (const yeastType of D.DOUGH_YEAST_TYPES.map((y) => y.id)) {
    for (const fermentation of D.DOUGH_FERMENTATIONS.map((f) => f.id)) {
      const sum = D.doughRows({ ...base, yeastType, fermentation }).reduce((t, r) => t + r.grams, 0);
      assert.ok(Math.abs(sum - 2550) < 1e-9, `${yeastType}/${fermentation}: ${sum}`);
    }
  }
});

test('a new yeast choice keeps edited percents but puts the yeast back to the style\'s', () => {
  const edited = { hydration: 70, salt: 2.1, oil: 1.5, sugar: 0.5, yeast: 0.4 };
  const after = D.doughYeastChanged(edited,
    { style: 'neapolitan', yeastType: 'fresh', fermentation: 'overnight' });
  assert.deepEqual(after, { hydration: 70, salt: 2.1, oil: 1.5, sugar: 0.5, yeast: 0.3 * 3 * 0.5 });
  assert.equal(after.yeast, D.doughConvertedYeast('neapolitan', 'fresh', 'overnight'));
  // Not the edited 0.4 carried across, and not 0.4 scaled by the factors.
  assert.notEqual(after.yeast, 0.4);
  assert.notEqual(after.yeast, 0.4 * 3 * 0.5);
  assert.equal(edited.yeast, 0.4, 'the edited percents are not changed in place');
  // An unedited dough has nothing to keep and already follows the style.
  assert.equal(D.doughYeastChanged(null, { style: 'loaf', yeastType: 'activeDry', fermentation: 'coldMulti' }), null);
  // The style's own yeast is the same figure, multiplied in the same order.
  for (const c of dough.cases.filter((x) => !x.percents)) {
    assert.equal(D.doughEffectivePercents(c).yeast, D.doughConvertedYeast(c.style, c.yeastType, c.fermentation), c.id);
  }
});

// Review focus 2: a percentage field cleared to blank.
test('blankPercentReadsAsZero', () => {
  for (const blank of ['', '   ', null, undefined, 'abc', '-3', 'NaN', 'Infinity']) {
    assert.equal(D.doughPercentFromField(blank), 0, JSON.stringify(blank));
  }
  assert.equal(D.doughPercentFromField('62'), 62);
  assert.equal(D.doughPercentFromField(' 2.8 '), 2.8);

  const percents = {
    hydration: D.doughPercentFromField(''),
    salt: D.doughPercentFromField(''),
    oil: D.doughPercentFromField(''),
    sugar: D.doughPercentFromField(''),
    yeast: D.doughPercentFromField(''),
  };
  const input = { style: 'newYork', pieces: 3, pieceGrams: 503, yeastType: 'instant',
    fermentation: 'sameDay', percents };
  const rows = D.doughRows(input);
  // Oil and sugar at 0 are hidden; the four that always show are still there.
  assert.deepEqual(rows.map((r) => r.name), ['Flour', 'Water', 'Salt', 'Instant dry yeast']);
  assert.equal(rows.reduce((t, r) => t + r.grams, 0), 1509, 'still totals T');
  const text = D.doughText(input, 'g');
  assert.doesNotMatch(text, /nan|undefined|-/i);
  assert.match(text, /Water 0 g · 0%/);
  assert.deepEqual(D.doughRecipeLines(input), ['1509 g bread flour']);
});

test('ounces to grams to ounces is exact', () => {
  // A piece weight typed in ounces is held in grams and shown in ounces again:
  // what was typed comes back, at every hundredth up to 100 oz.
  for (let i = 1; i <= 10000; i++) {
    const oz = i / 100;
    const shown = D.doughAmountText(D.doughGramsFromOunces(oz), 'oz', false);
    assert.equal(shown, `${D.doughRoundText(oz, 2)} oz`, String(oz));
  }
  assert.equal(D.doughAmountText(D.doughGramsFromOunces(14), 'oz', false), '14 oz');
  // Grams typed and shown as grams: the whole grams survive the trip too.
  for (let g = 1; g <= 5000; g++) {
    assert.equal(D.doughAmountText(D.doughGramsFromOunces(D.doughOuncesFromGrams(g)), 'g', false), `${g.toLocaleString('en-US')} g`);
  }
});

test('a few grams of yeast in ounces is never "0 oz"', () => {
  assert.equal(D.doughAmountText(4.6, 'oz', true), '0.16 oz');
  assert.equal(D.doughAmountText(0.1, 'oz', true), '<0.01 oz');
  assert.equal(D.doughAmountText(0, 'oz', true), '0 oz');
});

// The saved lines are read back by the same parser the recipe form's Save
// uses, lifted out of app.js as ingredient-parser.test.mjs does, and must give
// the table's grams.
function liftParser() {
  const src = readFileSync('lift/app.js', 'utf8');
  const i = src.indexOf("const COUNT_UNIT = '\\u0000count';");
  const j = src.indexOf('/* Counts print bare', i);
  assert.ok(i >= 0 && j > i, 'parseIngredient is where this test expects it');
  return new Function(src.slice(i, j) + '\nreturn { parseIngredient };')();
}

test('saved lines read back as the table\'s grams', () => {
  const { parseIngredient } = liftParser();
  for (const c of dough.cases) {
    const expected = D.doughRows(c)
      .map((r) => ({ item: r.ingredient, grams: Number(D.doughRoundText(r.grams, r.isYeast ? 1 : 0)) }))
      .filter((r) => r.grams !== 0);
    const parsed = D.doughRecipeLines(c).map(parseIngredient);
    assert.deepEqual(parsed.map((p) => ({ item: p.item, grams: p.grams })), expected, c.id);
    assert.ok(parsed.every((p) => p.unit === 'g'), c.id);
  }
});

test('every recipe text case', () => {
  for (const c of JSON.parse(read('recipe-text-cases')).cases) {
    assert.equal(D.recipeText(c), c.text, c.id);
  }
});

test('every shopping text case', () => {
  for (const c of JSON.parse(read('shopping-text-cases')).cases) {
    assert.equal(D.shoppingListText(c.sections, c.grouped), c.text, c.id);
  }
});

// The recipe list's search, lifted out of app.js.
function liftSearch() {
  const src = readFileSync('lift/app.js', 'utf8');
  const i = src.indexOf('function recipeMatchesQuery(');
  const j = src.indexOf('\n}\n', i);
  assert.ok(i >= 0 && j > i, 'recipeMatchesQuery is where this test expects it');
  return new Function(src.slice(i, j + 2) + '\nreturn recipeMatchesQuery;')();
}

test('recipe search matches the title or any ingredient, any case', () => {
  const matches = liftSearch();
  const chili = { name: 'Beef Chili', ingredients: [{ rawText: '500 g ground beef' }, { rawText: '1 tin Kidney beans' }] };
  const oats = { name: 'Overnight oats', ingredients: [] };
  const bare = { name: 'Toast' };
  assert.ok(matches(chili, 'chili'));
  assert.ok(matches(chili, 'CHILI'));
  assert.ok(matches(chili, 'kidney'));
  assert.ok(matches(chili, '  Ground Beef '));
  assert.ok(!matches(chili, 'oats'));
  assert.ok(matches(oats, 'NIGHT'));
  assert.ok(!matches(bare, 'beef'), 'a recipe with no ingredients list is not an error');
  for (const r of [chili, oats, bare]) {
    assert.ok(matches(r, ''), 'an empty query matches everything');
    assert.ok(matches(r, '   '));
  }
});

test('the shell caches dough.js and the page loads it before app.js', () => {
  assert.match(readFileSync('lift/sw.js', 'utf8'), /'\/lift\/dough\.js'/);
  const html = readFileSync('lift/index.html', 'utf8');
  const dough = html.indexOf('<script src="dough.js">');
  assert.ok(dough > 0 && dough < html.indexOf('<script src="app.js">'));
});

test('dough.js asks nothing of the network', () => {
  const src = readFileSync('lift/dough.js', 'utf8');
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((word) => {
    assert.ok(!src.includes(word), word);
  });
});
