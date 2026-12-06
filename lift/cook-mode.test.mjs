import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Cook mode and the shopping list by aisle (LIFT superproject,
// docs/superpowers/plans/2026-11-30-recime-features.md A4 and A2; plan 2 Task
// 9). The rules are the kit's bytes in lift/cook/; this file checks they are,
// and that app.js and shopping.js put them on screen without changing a
// number. Run from the repo root: node --test lift/*.test.mjs

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (f) => readFileSync(f, 'utf8');

/* Loads classic scripts the way the page does, one global scope: the kit's
 * files set window.X, which with no window here is globalThis, and dough.js
 * and shopping.js declare top-level consts. In this realm, so deepEqual
 * compares arrays. */
function load(files, names) {
  return new Function(files.map(read).join('\n;\n')
    + `\n;return { ${names.join(', ')} };`)();
}

const { LiftAisles, LiftCookMode, LiftShopping, shoppingListText } = load(
  ['lift/dough.js', 'lift/cook/aisles.js', 'lift/cook/cook-mode.js', 'lift/shopping.js'],
  ['LiftAisles', 'LiftCookMode', 'LiftShopping', 'shoppingListText']);

const appSource = read('lift/app.js');
const slice = (start, end) => {
  const i = appSource.indexOf(start);
  const j = appSource.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `app.js still has ${start}`);
  return appSource.slice(i, j);
};

// The parser that really runs on Save, lifted out of app.js as
// ingredient-parser.test.mjs does.
const { parseIngredient } = new Function(
  slice("const COUNT_UNIT = '\\u0000count';", '/* Counts print bare') + '\nreturn { parseIngredient };')();

// app.js's own buildShoppingList, against a recipe table.
const planList = (meals, recipes) => new Function('LiftShopping', 'recipeById',
  slice('function buildShoppingList(meals) {', '\n}\n') + '\n}\nreturn buildShoppingList;')(
  LiftShopping, (id) => recipes.find((r) => r.id === id))(meals);
const recipe = (id, servings, lines) => ({ id, name: id, servings, ingredients: lines.map(parseIngredient) });
const oneLine = (line) => planList([{ recipeId: 'r', servings: 1 }], [recipe('r', 1, [line])]);

/* ---------------- the kit's bytes ---------------- */

const COOK = 'lift/cook';
const manifest = read(`${COOK}/cook-files.sha256`).trim().split('\n').map((line) => {
  const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
  assert.ok(m, `cook-files.sha256 line is not "<sha256>  <path>": ${line}`);
  return { hash: m[1], listed: m[2], here: m[2].replace(/^(cook\/)?web\//, '') };
});

test("the cook files and the fixture are the kit's, byte for byte", () => {
  manifest.forEach(({ hash, here }) => {
    assert.equal(sha(readFileSync(`${COOK}/${here}`)), hash, `${COOK}/${here} does not match cook-files.sha256`);
  });
  ['aisles.js', 'cook-mode.js', 'tags.js'].forEach((f) => assert.ok(manifest.some((m) => m.here === f), f));
  const shipped = readdirSync(COOK).filter((f) => f !== 'cook-files.sha256');
  const listed = new Set(manifest.map((m) => m.here));
  assert.deepEqual(shipped.filter((f) => !listed.has(f)), [], 'nothing in lift/cook the manifest does not list');
  const pinned = read('lift/fixtures/aisles-cases.sha256').trim().split(/\s+/)[0];
  assert.equal(sha(readFileSync('lift/fixtures/aisles-cases.json')), pinned, 'aisles-cases.json');
});

/* ---------------- aisles ---------------- */

const fixture = JSON.parse(read('lift/fixtures/aisles-cases.json'));

test('the aisles and their headings, in order', () => {
  assert.deepEqual([...LiftAisles.ORDER], ['produce', 'meat', 'dairy', 'bakery', 'frozen', 'canned', 'pantry',
    'spices', 'drinks', 'other']);
  assert.deepEqual(LiftAisles.ORDER.map((a) => LiftAisles.TITLES[a]), ['Produce', 'Meat & seafood', 'Dairy & eggs',
    'Bakery', 'Frozen', 'Canned & jarred', 'Pantry', 'Spices', 'Drinks', 'Other']);
});

// Every case through this app's own shopping builder: a name (with its unit,
// when the case has one) as the only ingredient of a recipe, so the line's
// aisle is what Cook -> Shopping would show; an added text through
// shopping.js with app.js's parser; a line that does not parse as itself.
test('every aisle case through the app\'s own shopping builder', () => {
  assert.ok(fixture.cases.length >= 160);
  fixture.cases.forEach((c) => {
    let got;
    if (c.kind === 'added') {
      // What this app's parser reads from the text is the case's `reads`.
      const reads = LiftAisles.addedItem(c.input, parseIngredient);
      assert.deepEqual(reads && { item: reads.item, unit: reads.unit }, c.reads, `reads ${JSON.stringify(c.input)}`);
      got = LiftShopping.rows([], [{ id: 'a', text: c.input, addedAt: 1 }], [], [], parseIngredient)[0].aisle;
    } else if (c.kind === 'noItem') {
      got = oneLine(c.input)[0].aisle;
    } else {
      const line = { rawText: c.input, item: c.input, qty: 1, unit: c.unit || 'g', grams: null };
      got = planList([{ recipeId: 'r', servings: 1 }], [{ id: 'r', servings: 1, ingredients: [line] }])[0].aisle;
    }
    assert.equal(got, c.aisle, `${c.kind} ${JSON.stringify(c.input)}${c.unit ? ` (${c.unit})` : ''}`);
  });
});

test('aCanUnitIsCanned', () => {
  const [line] = oneLine('1 can (14 oz) tomatoes');
  assert.equal(line.aisle, 'canned');
  assert.equal(oneLine('2 tomatoes')[0].aisle, 'produce');
});

test('anAddedItemWithNoParsedItemIsOther', () => {
  const rows = LiftShopping.rows([], [{ id: 'a', text: 'Salt to taste', addedAt: 1 }], [], [], parseIngredient);
  assert.equal(rows[0].aisle, 'other');
});

test('addedAndDerivedOfOneNameShareAnAisle', () => {
  const derived = planList([{ recipeId: 'r', servings: 1 }], [recipe('r', 1, ['600 g chicken thigh'])]);
  // The plan's review case: the plan makes "chicken thigh" and the person
  // added "Chicken thigh, 600 g" (the shape Add ingredients writes).
  const items = [{ id: 'a', text: 'Chicken thigh, 600 g', addedAt: 5 }];
  const rows = LiftShopping.rows(derived, items, [], ['added:a'], parseIngredient);
  assert.deepEqual(rows.map((r) => [r.kind, r.aisle, r.checked]), [['derived', 'meat', false], ['added', 'meat', true]]);
  const [section] = LiftShopping.byAisle(rows);
  assert.equal(section.heading, 'Meat & seafood');
  assert.deepEqual(section.rows.map((r) => r.kind), ['derived', 'added'], 'adjacent, the derived one first');
});

test('groupingKeepsTicksAndAmounts', () => {
  const derived = planList([{ recipeId: 'r', servings: 2 }],
    [recipe('r', 4, ['400 g spinach', '2 cups rice', '1 can coconut milk', 'Salt to taste'])]);
  const rows = LiftShopping.rows(derived, [{ id: 'b', text: 'Foil', addedAt: 1 }], [], ['rice', 'added:b'],
    parseIngredient);
  const flat = rows.map(({ tick, amounts, unparsed, checked, note }) => ({ tick, amounts, unparsed, checked, note }));
  const grouped = LiftShopping.byAisle(rows).flatMap((s) => s.rows)
    .map(({ tick, amounts, unparsed, checked, note }) => ({ tick, amounts, unparsed, checked, note }));
  assert.deepEqual([...grouped].sort((a, b) => (a.tick < b.tick ? -1 : 1)),
    [...flat].sort((a, b) => (a.tick < b.tick ? -1 : 1)), 'the same lines, amounts and ticks');
  assert.deepEqual(rows.find((r) => r.tick === 'spinach').amounts, { g: 200 });
  // An empty aisle has no section.
  assert.ok(LiftShopping.byAisle(rows).every((s) => s.rows.length));
  assert.deepEqual(LiftShopping.byAisle(rows).map((s) => s.aisle), ['produce', 'canned', 'pantry', 'other']
    .filter((a) => rows.some((r) => r.aisle === a)));
});

test('noteStaysWithItsLineWhenGrouped', () => {
  const derived = planList([{ recipeId: 'r', servings: 1 }], [recipe('r', 1, ['200 g spinach', '1 cup rice'])]);
  const rows = LiftShopping.rows(derived, [], [{ key: 'spinach', text: 'the baby kind' }], [], parseIngredient);
  const spinach = LiftShopping.byAisle(rows).flatMap((s) => s.rows).find((r) => r.tick === 'spinach');
  assert.equal(spinach.note, 'the baby kind');
  const text = LiftShopping.listText(rows, true).split('\n');
  const at = text.findIndex((l) => l.includes('spinach'));
  assert.match(text[at + 1], /note: the baby kind/);
});

test('sharedTextFollowsTheSwitch', () => {
  const derived = planList([{ recipeId: 'r', servings: 1 }], [recipe('r', 1, ['200 g spinach', '1 can beans'])]);
  const rows = LiftShopping.rows(derived, [], [], [], parseIngredient);
  const on = LiftShopping.listText(rows, true);
  const off = LiftShopping.listText(rows, false);
  assert.equal(on, shoppingListText([
    { aisle: 'Produce', lines: [{ name: 'spinach', amounts: { g: 200 }, unparsed: [], checked: false, note: null }] },
    { aisle: 'Canned & jarred', lines: [{ name: 'beans', amounts: { can: 1 }, unparsed: [], checked: false, note: null }] },
  ], true));
  assert.ok(!off.includes('Produce'), 'flat when off: no headings');
  assert.match(on, /^Shopping list\nProduce\n {2}\[ \] spinach/);
});

test('"Group by aisle" is on unless this device turned it off, and is never in a backup', () => {
  const storage = (v) => ({ getItem: () => v });
  assert.equal(LiftShopping.groupsByAisle(storage(null)), true);
  assert.equal(LiftShopping.groupsByAisle(storage('true')), true);
  assert.equal(LiftShopping.groupsByAisle(storage('false')), false);
  assert.equal(LiftShopping.GROUP_KEY, 'lift.shoppingByAisle');
  assert.ok(!read('lift/backup.js').includes('shoppingByAisle'));
  assert.match(slice('function renderShopping() {', '\n}\n'), /switchRow\(t\('Group by aisle'\)/);
});

/* ---------------- cook mode ---------------- */

test('Cook is on every recipe card and opens cook mode', () => {
  const card = slice('function renderRecipes() {', '\n}\n');
  assert.match(card, /el\('button', 'ghost', t\('Cook'\)\)/);
  assert.match(card, /openCookMode\(r\.id\)/);
});

test('the words are the spec\'s', () => {
  const html = read('lift/index.html');
  ['>Back<', '>Next<', '>Ingredients<', '>Edit<'].forEach((w) => assert.ok(html.includes(w), w));
  assert.ok(appSource.includes("'Group by aisle'"));
  assert.equal(LiftCookMode.NO_STEPS, 'This recipe has no steps yet.');
});

test('cook mode and a live session share one lock', () => {
  const { wantsScreen } = new Function(slice('function wantsScreen(', '\n}\n') + '\n}\nreturn { wantsScreen };')();
  assert.equal(wantsScreen({ recording: null, live: false, cooking: false }), false);
  assert.equal(wantsScreen({ recording: { id: 1 }, live: false, cooking: false }), true);
  assert.equal(wantsScreen({ recording: null, live: true, cooking: false }), true);
  assert.equal(wantsScreen({ recording: null, live: false, cooking: true }), true);
  // Closing cook mode during a live session: still held.
  assert.equal(wantsScreen({ recording: null, live: true, cooking: false }), true);
  // One owner: syncScreenHold and the visibility listener both ask screenWanted.
  assert.match(slice('function syncScreenHold() {', '\n}\n'), /if \(screenWanted\(\)\)/);
  assert.match(appSource, /if \(screenWanted\(\) && document\.visibilityState === 'visible'\) holdScreenOn\(\);/);
  assert.match(slice('function openCookMode(id) {', '\n}\n'), /syncScreenHold\(\);/);
  assert.match(slice('function closeCookMode() {', '\n}\n'), /syncScreenHold\(\);/);
  // LIFT web's own owner, never cook-mode.js's holder.
  assert.ok(!appSource.includes('LiftCookMode.screen'));
});

test('the cook files load before shopping.js and app.js, and are cached for offline', () => {
  const html = read('lift/index.html');
  const at = (name) => html.indexOf(`<script src="${name}">`);
  ['cook/aisles.js', 'cook/cook-mode.js', 'cook/tags.js'].forEach((f) => {
    assert.ok(at(f) > at('dough.js') && at(f) < at('shopping.js'), f);
    assert.ok(read('lift/sw.js').includes(`'/lift/${f}'`), f);
  });
});

test('the cook files ask nothing of the network', () => {
  ['lift/cook/aisles.js', 'lift/cook/cook-mode.js', 'lift/cook/tags.js', 'lift/shopping.js'].forEach((f) => {
    const src = read(f);
    ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((word) => {
      assert.ok(!src.includes(word), `${f}: ${word}`);
    });
  });
});
