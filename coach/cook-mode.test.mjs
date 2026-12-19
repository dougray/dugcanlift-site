import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Cook mode in Coach web: the kit's rules (coach/cook/cook-mode.js, pinned by
// aisles.test.mjs's cook-files check) run on recipes as Coach stores them,
// and the page around them. The screen hold is screen-hold.test.mjs. Test
// names follow LIFT superproject
// docs/superpowers/plans/2026-11-12-recime-2-cook-mode-and-aisles.md.
// Run from the repo root: node --test coach/*.test.mjs

const win = {};
new Function('window', readFileSync('coach/cook/cook-mode.js', 'utf8')).call(win, win);
const M = win.LiftCookMode;

const { parseIngredient } = new Function(
  readFileSync('coach/parser.js', 'utf8') + '\nreturn { parseIngredient };')();

test('testStepLabel', () => {
  const s = M.create(['Heat the oil', 'Add the rice', 'Simmer'], 4);
  assert.equal(M.stepLabel(s), 'Step 1 of 3');
  assert.equal(M.stepLabel(M.next(s)), 'Step 2 of 3');
});

test('testNextStopsAtTheLastStep', () => {
  let s = M.create(['One', 'Two'], 2);
  assert.equal(M.canGoBack(s), false);
  s = M.next(s);
  assert.equal(M.canGoNext(s), false);
  assert.equal(M.step(M.next(s)), 'Two', 'no wrap');
  assert.equal(M.step(M.back(M.back(s))), 'One', 'Back stops at the first');
});

test('testBlankStepsAreDropped', () => {
  // A recipe's steps as the form saves them can never be blank, but one from
  // a backup or another build can.
  const s = M.create(['Mix', '  ', '', 'Bake'], 1);
  assert.equal(M.stepLabel(s), 'Step 1 of 2');
  assert.equal(M.hasSteps(M.create([], 4)), false);
  assert.equal(M.hasSteps(M.create(undefined, 4)), false);
});

const ingredients = ['4 cups rice', '2 eggs', 'Salt to taste', '500 g chicken thigh'].map(parseIngredient);

test('testScaledLines', () => {
  const s = M.stepServings(M.stepServings(M.create([], 4), -1), -1);
  assert.equal(s.servings, 2);
  assert.deepEqual(M.ingredientLines(s, ingredients),
    ['2 cups rice', '1 eggs', 'Salt to taste', '250 g chicken thigh']);
});

test('testZeroServingsRecipeScalesAsOne', () => {
  // 0.0001 is how the iPhones store a blank servings field.
  [0, null, undefined, -3, 'junk', 0.0001].forEach((own) => {
    const s = M.create([], own);
    assert.equal(s.servings, 1, String(own));
    assert.deepEqual(M.ingredientLines(s, ingredients),
      ['4 cups rice', '2 eggs', 'Salt to taste', '500 g chicken thigh']);
    assert.ok(!M.ingredientLines(M.stepServings(s, 1), ingredients).some((l) => /NaN|Infinity/.test(l)));
  });
});

test('the servings stepper moves by 1 and stops at 1', () => {
  let s = M.create([], 2);
  s = M.stepServings(s, -1);
  s = M.stepServings(s, -1);
  assert.equal(s.servings, 1);
  assert.equal(M.stepServings(s, 1).servings, 2);
});

test('testStepTextNeverScales', () => {
  const s = M.stepServings(M.create(['Add 2 cups of stock and 400 g tomatoes'], 2), 2);
  assert.equal(M.step(s), 'Add 2 cups of stock and 400 g tomatoes');
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');
const cook = app.slice(app.indexOf('/* ---------------- COOK: Cook mode'), app.indexOf('const RECIPE_DETAIL_INPUTS'));

test('the words are the spec\'s', () => {
  assert.match(app, /cookEl\('button', 'chip', t\('Cook'\)\)/);
  assert.match(html, />Back<\/button>/);
  assert.match(html, />Next<\/button>/);
  assert.match(html, /aria-controls="cm-ingredients">Ingredients<\/button>/);
  assert.match(html, />Ingredients<\/strong>/);
  assert.match(html, /<p class="cm-step">This recipe has no steps yet\.<\/p>/);
  assert.equal(M.NO_STEPS, 'This recipe has no steps yet.');
  assert.match(html, /<button class="wide" id="cm-edit">Edit<\/button>/);
  // "Done" closes Cook mode (approved 2026-12-02).
  assert.match(html, /<button class="ghost" id="cm-close">Done<\/button>/);
  assert.match(cook, /LiftCookMode\.stepLabel\(state\)/, '"Step n of m" is the kit\'s');
  // The servings line is the app's existing label, no new string.
  assert.match(cook, /servingsText\(state\.servings\)/);
});

test('the screen is held while Cook mode is open and let go on close', () => {
  const open = cook.slice(cook.indexOf('function openCookMode'), cook.indexOf('function closeCookMode'));
  const close = cook.slice(cook.indexOf('function closeCookMode'), cook.indexOf('function cookModeDo'));
  assert.match(cook, /CoachScreenHold\.create\(navigator, document\)/);
  assert.match(open, /cookScreen\.hold\(\)/);
  assert.match(close, /cookScreen\.release\(\)/);
  assert.ok(!/cookScreen\.hold/.test(close));
  // One owner of the wake lock in Coach: nothing else asks for one.
  const elsewhere = app.replace(cook, '');
  assert.ok(!/wakeLock|cookScreen\.hold/.test(elsewhere));
});

test('the arrow keys page and Escape closes, only while Cook mode is open', () => {
  assert.match(cook, /if \(!cooking \|\| event\.defaultPrevented/);
  assert.match(cook, /'ArrowRight'\) \{ event\.preventDefault\(\); cookModeDo\(LiftCookMode\.next\)/);
  assert.match(cook, /'ArrowLeft'\) \{ event\.preventDefault\(\); cookModeDo\(LiftCookMode\.back\)/);
  assert.match(cook, /'Escape'\) \{ event\.preventDefault\(\); closeCookMode\(\)/);
});

test('a recipe with no steps offers Edit, which opens the recipe', () => {
  const edit = cook.slice(cook.indexOf("$('#cm-edit').onclick"));
  assert.match(edit, /closeCookMode\(\);\s*if \(id\) openRecipeForm\(id\);/);
});

test('Cook mode stores nothing', () => {
  assert.ok(!/save\(|localStorage/.test(cook));
});

test('cook-mode.js and screen-hold.js load before app.js and are in the shell', () => {
  const at = (s) => html.indexOf(s);
  assert.ok(at('src="cook/cook-mode.js"') > 0 && at('src="cook/cook-mode.js"') < at('src="app.js"'));
  assert.ok(at('src="screen-hold.js"') > 0 && at('src="screen-hold.js"') < at('src="app.js"'));
  assert.ok(sw.includes("'/coach/cook/cook-mode.js'") && sw.includes("'/coach/screen-hold.js'"));
});
