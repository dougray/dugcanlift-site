import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// The shopping list by aisle: the kit's matcher (coach/cook/aisles.js, a
// byte-for-byte copy of dugcanlift-kit cook/web/aisles.js), the kit's case
// table (coach/fixtures/aisles-cases.json), and what Coach web feeds it
// (shopping.js). The test names are the ones every Cook build carries (LIFT
// superproject docs/superpowers/plans/2026-11-30-recime-features.md, "Phase B
// deltas"). Run from the repo root: node --test coach/*.test.mjs

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/aisles.js', 'dough.js', 'shopping.js'].forEach(load);
const A = win.LiftAisles;
const S = win.CoachShopping;

const { parseIngredient, buildShoppingList } = new Function(
  readFileSync('coach/parser.js', 'utf8')
    + '\nreturn { parseIngredient, buildShoppingList };')();

const fixture = JSON.parse(readFileSync('coach/fixtures/aisles-cases.json', 'utf8'));

/* ---------------- the kit's bytes ---------------- */

test("the aisle fixture is the kit's, byte for byte", () => {
  const pinned = readFileSync('coach/fixtures/aisles-cases.sha256', 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/);
  assert.equal(sha(readFileSync('coach/fixtures/aisles-cases.json')), pinned,
    'Copy dugcanlift-kit data/aisles-cases.json AND aisles-cases.sha256 over together; never edit either here.');
});

const cookManifest = readFileSync('coach/cook/cook-files.sha256', 'utf8').trim().split('\n').map((line) => {
  const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
  assert.ok(m, `cook-files.sha256 line is not "<sha256>  <path>": ${line}`);
  return { hash: m[1], file: m[2].replace(/^web\//, '') };
});

test("the cook files are the kit's, byte for byte", () => {
  assert.ok(cookManifest.length >= 3);
  cookManifest.forEach(({ hash, file }) => {
    assert.equal(sha(readFileSync(`coach/cook/${file}`)), hash, `coach/cook/${file} does not match cook-files.sha256`);
  });
  const here = readdirSync('coach/cook').filter((f) => f !== 'cook-files.sha256').sort();
  assert.deepEqual(here, cookManifest.map((m) => m.file).sort(), 'nothing in coach/cook the kit does not list');
});

/* ---------------- the matcher, case for case ---------------- */

test('the ten aisles, in order, under the approved headings', () => {
  assert.deepEqual(A.ORDER, fixture.aisles);
  assert.deepEqual(A.ORDER.map((id) => A.TITLES[id]), fixture.titles);
  assert.deepEqual(fixture.titles, ['Produce', 'Meat & seafood', 'Dairy & eggs', 'Bakery', 'Frozen',
    'Canned & jarred', 'Pantry', 'Spices', 'Drinks', 'Other']);
});

const recipe = (lines, servings = 1) => ({
  id: 'r', name: 'R', servings, ingredients: lines.map((l) => parseIngredient(l)), steps: [],
});
const derivedRows = (lines) => S.rows(buildShoppingList([{ clientId: 'c', recipeId: 'r', servings: 1 }],
  () => recipe(lines)), [], [], {}, 'c', parseIngredient);

fixture.cases.forEach((c, i) => {
  test(`every aisle case through the app's own shopping builder: ${c.kind} ${JSON.stringify(c.input)} (${i})`, () => {
    if (c.kind === 'name' || c.kind === 'note') {
      // The matcher on the name (and unit) as given...
      assert.equal(A.aisleFor(c.input, c.unit || null), c.aisle);
      // ...and a derived line whose ingredient parsed to that item and unit.
      const line = { key: c.input.trim().toLowerCase(), ingredients: [{ rawText: c.input, item: c.input, qty: 1, unit: c.unit || '\u0000count' }] };
      assert.equal(S.aisleOfLine(line), c.aisle);
    } else if (c.kind === 'noItem') {
      // A line that never parsed is Other, whatever it mentions.
      const rows = derivedRows([c.input]);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].aisle, 'other');
    } else if (c.kind === 'added') {
      const read = A.addedItem(c.input, parseIngredient);
      assert.deepEqual(read && { item: read.item, unit: read.unit }, c.reads);
      const rows = S.rows([], [S.newItem(c.input, 'c', 1, 'x')], [], {}, 'c', parseIngredient);
      assert.equal(rows[0].aisle, c.aisle);
    } else {
      assert.fail(`unknown kind ${c.kind}`);
    }
  });
});

/* ---------------- the list, grouped ---------------- */

test('aCanUnitIsCanned', () => {
  const rows = derivedRows(['1 can (14 oz) tomatoes', '2 tomatoes']);
  // One key, "(14 oz) tomatoes" and "tomatoes" are two lines; the can decides
  // the first, the second is fresh.
  const byKey = Object.fromEntries(rows.map((r) => [r.tickKey, r.aisle]));
  assert.equal(byKey['(14 oz) tomatoes'], 'canned');
  assert.equal(byKey.tomatoes, 'produce');
  // A can on any ingredient behind a line files the whole line as canned.
  const merged = derivedRows(['1 can tomatoes', '2 tomatoes']);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].aisle, 'canned');
});

test('addedAndDerivedOfOneNameShareAnAisle', () => {
  const items = [S.newItem('Chicken thigh, 600 g', 'c', 5, 'a1')];
  const rows = S.rows(buildShoppingList([{ clientId: 'c', recipeId: 'r', servings: 1 }],
    () => recipe(['400 g chicken thigh', '1 lemon'])), items, [], S.setTick({}, 'c', 'added:a1', true),
  'c', parseIngredient);
  const meat = S.sections(rows, true).find((s) => s.aisle === 'meat');
  assert.deepEqual(meat.rows.map((r) => [r.name, r.added, r.checked]),
    [['chicken thigh', false, false], ['Chicken thigh, 600 g', true, true]],
    'same aisle, adjacent, the derived one first, ticks independent');
});

test('anAddedItemWithNoParsedItemIsOther', () => {
  ['paper towels', 'milk', 'Salt, to taste', 'Parsley, a handful'].forEach((text) => {
    assert.equal(S.aisleOfText(text, parseIngredient), 'other', text);
  });
  // Without the parser nothing reads: Other, never a guess.
  assert.equal(S.aisleOfText('2 lemons'), 'other');
});

const sample = () => {
  const items = [S.newItem('paper towels', 'c', 1, 'p'), S.newItem('2 lemons', 'c', 2, 'l')];
  const notes = S.setNote([], 'c', 'greek yogurt', 'the 0% one');
  const ticks = S.setTick(S.setTick({}, 'c', 'rice', true), 'c', 'added:p', true);
  const derived = buildShoppingList([{ clientId: 'c', recipeId: 'r', servings: 2 }],
    () => recipe(['500 g Greek yogurt', '200 g Rice', '1 can black beans', 'salt to taste'], 1));
  return S.rows(derived, items, notes, ticks, 'c', parseIngredient);
};

test('groupingKeepsTicksAndAmounts', () => {
  const rows = sample();
  const grouped = S.sections(rows, true);
  const flat = S.sections(rows, false);
  assert.equal(flat.length, 1);
  assert.equal(flat[0].title, null);
  assert.deepEqual(flat[0].rows, rows, 'off: the list it always was');
  const regrouped = grouped.flatMap((s) => s.rows);
  assert.equal(regrouped.length, rows.length);
  rows.forEach((r) => {
    const same = regrouped.find((g) => g.tickKey === r.tickKey);
    assert.equal(same, r, 'the very same row: no tick, amount or note changed');
    assert.equal(S.detail(same), S.detail(r));
  });
  // Headings in aisle order, no empty aisle.
  assert.deepEqual(grouped.map((s) => s.aisle), ['produce', 'dairy', 'canned', 'pantry', 'other']);
  assert.ok(grouped.every((s) => s.rows.length > 0));
  // Within an aisle the list's own order.
  grouped.forEach((s) => {
    const order = rows.filter((r) => r.aisle === s.aisle);
    assert.deepEqual(s.rows, order);
  });
});

test('noteStaysWithItsLineWhenGrouped', () => {
  const dairy = S.sections(sample(), true).find((s) => s.aisle === 'dairy');
  assert.equal(dairy.rows[0].name, 'Greek yogurt');
  assert.equal(dairy.rows[0].note, 'the 0% one');
  const text = S.text(sample(), true).split('\n');
  const at = text.indexOf('  [ ] Greek yogurt, 1000 g');
  assert.ok(at > 0, text.join('\n'));
  assert.equal(text[at + 1], '      note: the 0% one');
});

test('sharedTextFollowsTheSwitch', () => {
  const rows = sample();
  assert.equal(S.text(rows, false), S.text(rows), 'off is the flat text it always was');
  assert.ok(!S.text(rows, false).includes('Produce'));
  assert.equal(S.text(rows, true), [
    'Shopping list',
    'Produce',
    '  [ ] 2 lemons',
    'Dairy & eggs',
    '  [ ] Greek yogurt, 1000 g',
    '      note: the 0% one',
    'Canned & jarred',
    '  [ ] black beans, 2 can',
    'Pantry',
    '  [x] Rice, 400 g',
    'Other',
    '  [x] paper towels',
    '  [ ] salt to taste',
  ].join('\n'));
});

test("sharedTextFollowsTheSwitch: the kit's grouped shopping text, case for case", () => {
  const cases = JSON.parse(readFileSync('coach/fixtures/shopping-text-cases.json', 'utf8')).cases;
  cases.filter((c) => c.grouped).forEach((c) => {
    assert.equal(win.CoachDough.shoppingListText(c.sections, true), c.text, c.id);
  });
});

test('testGroupingLeavesTicksPerClient', () => {
  const plan = [
    { clientId: 'jordan', recipeId: 'r', servings: 1 },
    { clientId: 'sam', recipeId: 'r', servings: 1 },
  ];
  const r = recipe(['200 g Rice', '1 lemon']);
  const ticks = S.setTick({}, 'jordan', 'rice', true);
  const rowsFor = (id) => S.rows(buildShoppingList(plan.filter((p) => p.clientId === id), () => r),
    [], [], ticks, id, parseIngredient);
  const jordan = S.sections(rowsFor('jordan'), true);
  const sam = S.sections(rowsFor('sam'), true);
  assert.deepEqual(jordan.map((s) => s.aisle), sam.map((s) => s.aisle));
  const rice = (sections) => sections.find((s) => s.aisle === 'pantry').rows[0];
  assert.equal(rice(jordan).checked, true);
  assert.equal(rice(sam).checked, false, "Jordan's tick is not Sam's");
});

test('"Group by aisle" is on unless this device turned it off', () => {
  assert.equal(S.groupingOn(null), true);
  assert.equal(S.groupingOn('true'), true);
  assert.equal(S.groupingOn('false'), false);
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');
const sw = readFileSync('coach/sw.js', 'utf8');

test('the switch uses the approved words and its own storage key, not in a backup', () => {
  assert.ok(html.includes('Group by aisle'));
  assert.ok(app.includes("'coach.shoppingByAisle'"));
  const backup = app.slice(app.indexOf('function saveBackup'), app.indexOf('function restoreLibrary'));
  assert.ok(!/shoppingByAisle|SHOP_BY_AISLE/.test(backup), 'a setting of this browser, never in a file');
});

test('Share and Print pass the switch', () => {
  assert.match(app, /CoachShopping\.text\(shoppingRows\(planClientId\), shoppingByAisle\(\)\), \$\('#shop-share'\)/);
  assert.match(app, /CoachShopping\.text\(shoppingRows\(planClientId\), shoppingByAisle\(\)\)\);/);
});

test('aisles.js loads before shopping.js and is in the shell', () => {
  assert.ok(html.indexOf('src="cook/aisles.js"') > 0);
  assert.ok(html.indexOf('src="cook/aisles.js"') < html.indexOf('src="shopping.js"'));
  assert.ok(sw.includes("'/coach/cook/aisles.js'"));
});
