import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// The shopping list you can write on. The plan's test list for Phase B
// (LIFT superproject, docs/superpowers/plans/2026-11-29-dough-and-shopping-list.md),
// the same names in every Cook build, plus the rules shopping.js and backup.js
// hold for it.

// dough.js, cook/aisles.js then shopping.js, plain globals, the order
// index.html loads them.
const S = new Function(readFileSync('lift/dough.js', 'utf8') + '\n' + readFileSync('lift/cook/aisles.js', 'utf8')
  + '\n' + readFileSync('lift/shopping.js', 'utf8')
  + '\nreturn { LiftShopping, shoppingListText, cookTextAmountsLabel };')();
const { LiftShopping } = S;

const shim = { window: {} };
new Function('window', readFileSync('lift/backup.js', 'utf8')).call(shim, shim.window);
const LiftBackup = shim.window.LiftBackup;

const appSource = readFileSync('lift/app.js', 'utf8');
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

// app.js's own buildShoppingList, the plan's list, run against a recipe table.
const planList = (meals, recipes) => new Function('LiftShopping', 'recipeById',
  slice('function buildShoppingList(meals) {', '\n}\n') + '\n}\nreturn buildShoppingList;')(
  LiftShopping, (id) => recipes.find((r) => r.id === id))(meals);

const recipe = (id, servings, lines) => ({ id, name: id, servings, ingredients: lines.map(parseIngredient) });
const derived = (key, displayName = key, amounts = {}) => ({ key, displayName, amounts, unparsed: [] });

// MARK: - The plan's tests

test('addedItemSurvivesPlanChange', () => {
  const items = [LiftShopping.newItem('Birthday candles', 1000, 'A1')];
  const before = LiftShopping.rows([derived('spinach', 'Spinach', { g: 300 })], items, [], []);
  assert.ok(before.some((r) => r.kind === 'added' && r.name === 'Birthday candles'));
  // The week moves on: the plan makes different lines, or none at all.
  for (const after of [[derived('rice', 'Rice', { g: 200 })], []]) {
    const rows = LiftShopping.rows(after, items, [], []);
    assert.deepEqual(rows.filter((r) => r.kind === 'added').map((r) => r.name), ['Birthday candles']);
  }
});

test('noteOnDerivedLineHiddenNotDeletedWhenPlanDropsIt', () => {
  const notes = LiftShopping.setNote([], 'spinach', 'the baby kind');
  const shown = LiftShopping.rows([derived('spinach', 'Spinach')], [], notes, []);
  assert.equal(shown[0].note, 'the baby kind');
  // The plan no longer makes spinach: no line, so no note on screen ...
  const dropped = LiftShopping.rows([derived('rice')], [], notes, []);
  assert.equal(dropped.some((r) => r.note), false);
  // ... and the note is still stored, back as soon as the plan makes the line.
  assert.deepEqual(notes, [{ key: 'spinach', text: 'the baby kind' }]);
  assert.equal(LiftShopping.rows([derived('spinach', 'Spinach')], [], notes, [])[0].note, 'the baby kind');
});

test('clearTicksDeletesOnlyTickedAddedItems', () => {
  const items = [
    LiftShopping.newItem('Candles', 1, 'a'),
    LiftShopping.newItem('Foil', 2, 'b'),
  ];
  const ticks = ['spinach', 'added:a'];
  const { items: left, ticks: after } = LiftShopping.clearTicks(items, ticks);
  assert.deepEqual(left.map((i) => i.text), ['Foil'], 'the ticked added item goes, the unticked one stays');
  assert.deepEqual(after, [], 'every line is unticked, derived ones included');
  // The derived line is still there: the plan makes it, so it is only unticked.
  const rows = LiftShopping.rows([derived('spinach')], left, [], after);
  assert.deepEqual(rows.map((r) => [r.name, r.checked]), [['Foil', false], ['spinach', false]]);
});

test('tickingAddedItemDoesNotTickDerivedLineOfSameName', () => {
  const items = [LiftShopping.newItem('Spinach', 5, 'C0FFEE')];
  const ticks = [LiftShopping.tickKey(items[0])];
  assert.deepEqual(ticks, ['added:c0ffee'], 'an added tick is keyed added:<lowercase id>');
  const rows = LiftShopping.rows([derived('spinach', 'Spinach', { g: 300 })], items, [], ticks);
  assert.deepEqual(rows.map((r) => [r.kind, r.checked]), [['derived', false], ['added', true]]);
  // And the other way round.
  const other = LiftShopping.rows([derived('spinach', 'Spinach')], items, [], ['spinach']);
  assert.deepEqual(other.map((r) => [r.kind, r.checked]), [['derived', true], ['added', false]]);
});

test('addIngredientsMatchesPlanListAtSameServings', () => {
  const r = recipe('chilli', 4, ['500 g beef mince', '2 cans tomatoes', '1 onion', 'salt to taste', '1.5 tbsp cumin']);
  const other = recipe('rice', 2, ['300 g rice']);
  for (const servings of [0.5, 2, 2.5, 4, 7]) {
    const added = LiftShopping.forRecipe(r, servings);
    const planned = planList([{ recipeId: 'chilli', servings }], [r, other]);
    assert.deepEqual(added, planned, `${servings} servings`);
  }
  // Two servings of four buys half.
  assert.deepEqual(LiftShopping.forRecipe(r, 2).find((l) => l.key === 'beef mince').amounts, { g: 250 });
});

test('backupRoundTripsItemsAndNotes', () => {
  const items = [
    { id: 'aa', text: 'Candles', addedAt: 1700000000000 },
    { id: 'bb', text: 'Foil', note: 'the wide roll', addedAt: 1700000000001 },
  ];
  const notes = [{ key: 'spinach', text: 'baby leaves' }];
  const data = LiftBackup.buildData({
    shoppingItems: LiftBackup.shoppingItemsOut(items),
    shoppingNotes: LiftBackup.shoppingNotesOut(notes),
  }, {});
  const file = JSON.parse(JSON.stringify({ v: 1, app: 'lift', data }));
  assert.deepEqual(file.data.shoppingItems, items);
  assert.deepEqual(file.data.shoppingNotes, notes);

  const restoredItems = [];
  const restoredNotes = [];
  assert.equal(LiftBackup.mergeShoppingItems(restoredItems, file.data.shoppingItems, 0), 2);
  assert.equal(LiftBackup.mergeShoppingNotes(restoredNotes, file.data.shoppingNotes), 1);
  assert.deepEqual(restoredItems, items);
  assert.deepEqual(restoredNotes, notes);
  // Not kept as unknown sections, which would write a stale copy back out.
  assert.deepEqual(LiftBackup.unknownSections(file.data), {});
});

test('olderBackupNeverDeletesAnItem', () => {
  const device = [
    { id: 'aa', text: 'Candles, edited here', addedAt: 5 },
    { id: 'bb', text: 'Foil', addedAt: 6 },
  ];
  // An older file has only the first, under its old text and upper case id.
  const added = LiftBackup.mergeShoppingItems(device, [{ id: 'AA', text: 'Candles', addedAt: 1 }], 99);
  assert.equal(added, 0);
  assert.deepEqual(device.map((i) => [i.id, i.text]), [['aa', 'Candles, edited here'], ['bb', 'Foil']]);
  // A file with no section at all changes nothing.
  assert.equal(LiftBackup.mergeShoppingItems(device, undefined, 99), 0);
  assert.equal(device.length, 2);

  const notes = [{ key: 'spinach', text: 'mine' }];
  LiftBackup.mergeShoppingNotes(notes, [{ key: 'spinach', text: 'theirs' }, { key: 'rice', text: 'basmati' }]);
  assert.deepEqual(notes, [{ key: 'spinach', text: 'mine' }, { key: 'rice', text: 'basmati' }],
    'a note merges on its key, the device\'s winning');
});

test('planLinkByteIdenticalWithNotesAndItems', () => {
  // The link to a coach is buildPayload's JSON. Run app.js's own encoder with
  // the shopping state empty and then full: the bytes must not move.
  const code = slice('/** The compact payload.', 'async function buildLink');
  assert.ok(!/shopping/i.test(code), 'the link encoder reads nothing of the shopping list');
  const day = '2026-11-30';
  const encode = (shoppingItems, shoppingNotes, shoppingTicks) => {
    const saved = Date.now;
    Date.now = () => 1764500000000;
    try {
      const f = new Function('shoppingItems', 'shoppingNotes', 'shoppingTicks',
        'todayKey', 'shiftDate', 'lastNDays', 'sessionsFor', 'entriesFor', 'outdoorOn', 'settings', 'LiftSides',
        'MEALS', 'mealOf', 'totals', 'LiftNutrients', 'LiftOutdoor', 'outdoor', 'steps', 'weights', 'clientId',
        'coach', 'profile', 'goal', 'LiftTape', 'localStorage',
        code + '\nreturn buildPayload(1, true);');
      return JSON.stringify(f(shoppingItems, shoppingNotes, shoppingTicks,
        () => day, () => day, () => [day],
        () => [{ name: 'Push', exercises: [{ name: 'Bench', equipment: 'Barbell', sets: [{ weight: 185, reps: 5 }] }] }],
        () => [{ name: 'Oats', servings: 1, calories: 300, proteinG: 10, fatG: 5, carbsG: 50, fiberG: 8, meal: 'BREAKFAST' }],
        () => [], { focus: 'BODYBUILDING' }, { encodeSet: (s) => [s.weight, s.reps] },
        ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'], (e) => e.meal, () => ({}),
        { itemRows: () => null, dayTotals: () => null },
        { shareDay: () => [], shareBests: () => null, shareLastRoute: () => null }, [],
        { [day]: 8000 }, {}, () => 'abc123', { you: 'Sam', route: false }, null, null,
        { load: () => ({}), shareDay: () => null }, {}));
    } finally {
      Date.now = saved;
    }
  };
  const empty = encode([], [], []);
  const full = encode([{ id: 'aa', text: 'Candles', note: 'tall ones', addedAt: 1 }],
    [{ key: 'oats', text: 'the big bag' }], ['added:aa', 'oats']);
  assert.equal(full, empty);
});

test('shoppingTextMatchesFixture', () => {
  // The kit's fixture, through the same path Share and Print take on this
  // screen: rows in, LiftShopping.listText out. LIFT web has no aisles yet,
  // so only the ungrouped cases apply; dough.test.mjs runs every case through
  // shoppingListText itself.
  const cases = JSON.parse(readFileSync('lift/fixtures/shopping-text-cases.json', 'utf8')).cases
    .filter((c) => !c.grouped);
  assert.ok(cases.length >= 3);
  for (const c of cases) {
    const rows = c.sections.flatMap((s) => s.lines).map((l) => ({
      name: l.name, amounts: l.amounts, unparsed: l.unparsed, checked: l.checked, note: l.note,
    }));
    assert.equal(LiftShopping.listText(rows), c.text, c.id);
  }
});

// MARK: - Order

test('derived and added lines share one list, sorted by lowercased name', () => {
  const items = [
    LiftShopping.newItem('spinach', 30, 'late'),
    LiftShopping.newItem('Apples', 10, 'x'),
    LiftShopping.newItem('Spinach', 20, 'early'),
  ];
  const rows = LiftShopping.rows([derived('spinach', 'Spinach'), derived('beef', 'Beef')], items, [], []);
  assert.deepEqual(rows.map((r) => [r.kind, r.name, r.id]), [
    ['added', 'Apples', 'x'],
    ['derived', 'Beef', undefined],
    // A tie: the derived line first, then the added ones by when they were added.
    ['derived', 'Spinach', undefined],
    ['added', 'Spinach', 'early'],
    ['added', 'spinach', 'late'],
  ]);
});

test('Share and Print give the lines in the order the screen shows them, notes and ticks included', () => {
  const items = [{ ...LiftShopping.newItem('Birthday candles', 1, 'a'), note: 'tall ones' }];
  const rows = LiftShopping.rows([derived('spinach', 'Spinach', { g: 300 })], items,
    [{ key: 'spinach', text: 'baby leaves' }], ['spinach']);
  assert.equal(LiftShopping.listText(rows),
    'Shopping list\n[ ] Birthday candles\n    note: tall ones\n[x] Spinach, 300 g\n    note: baby leaves');
});

// MARK: - Adding

test('an empty field adds nothing; a typed one is kept as typed, trimmed', () => {
  assert.equal(LiftShopping.newItem('', 1, 'a'), null);
  assert.equal(LiftShopping.newItem('   ', 1, 'a'), null);
  assert.deepEqual(LiftShopping.newItem('  2 lb chicken ', 7, 'ABC'), { id: 'abc', text: '2 lb chicken', addedAt: 7 });
});

test('added text is the kit\'s addedItemText', () => {
  // The kit's ShoppingAddTests.testAddedItemText, case for case.
  const r = recipe('thighs', 2, ['600 g Chicken thigh', 'a handful of parsley', '5 eggs', '1 tbsp olive oil', 'olive oil']);
  const text = Object.fromEntries(LiftShopping.forRecipe(r, 2).map((l) => [l.key, LiftShopping.addedItemText(l)]));
  assert.equal(text['chicken thigh'], 'Chicken thigh, 600 g');
  assert.equal(text['a handful of parsley'], 'a handful of parsley', 'nothing parsed: the raw text, bare');
  assert.equal(text.eggs, 'eggs, 5', 'a count prints bare');
  assert.equal(text['olive oil'], 'olive oil, 1 tbsp', 'unparsed text that repeats the name reads once');
  const third = LiftShopping.forRecipe(recipe('eggs', 3, ['5 eggs']), 1);
  assert.deepEqual(third.map(LiftShopping.addedItemText), ['eggs, 1.67']);
});

test('added text leaves out only unparsed text that repeats the name', () => {
  const line = (unparsed) => ({ key: 'olive oil', displayName: 'Olive oil', amounts: { tbsp: 1 }, unparsed });
  assert.equal(LiftShopping.addedItemText(line(['  OLIVE OIL '])), 'Olive oil, 1 tbsp', 'trimmed, any case');
  assert.equal(LiftShopping.addedItemText(line(['olive oil', 'a splash more'])), 'Olive oil, 1 tbsp + a splash more');
  assert.equal(LiftShopping.addedItemText({ ...line(['salt to taste']), displayName: 'salt to taste', amounts: {} }),
    'salt to taste', 'no amounts: the name alone');
  // The list's own text holds the same rule, so the two read alike.
  assert.equal(LiftShopping.listText([{ name: 'Olive oil', amounts: { tbsp: 1 }, unparsed: ['olive oil'], checked: false, note: null }]),
    'Shopping list\n[ ] Olive oil, 1 tbsp');
});

test('an optional ingredient is left off, as the kit leaves it off', () => {
  const r = recipe('salad', 1, ['100 g lettuce', '20 g croutons']);
  r.ingredients[1].optional = true;
  assert.deepEqual(LiftShopping.forRecipe(r, 1).map((l) => l.key), ['lettuce']);
});

test('the servings stepper moves by 0.5, never under 0.5, from the recipe\'s servings', () => {
  assert.equal(LiftShopping.startServings({ servings: 4 }), 4);
  assert.equal(LiftShopping.startServings({ servings: 0 }), 1);
  assert.equal(LiftShopping.stepServings(4, 1), 4.5);
  assert.equal(LiftShopping.stepServings(1, -1), 0.5);
  assert.equal(LiftShopping.stepServings(0.5, -1), 0.5);
});

test('the confirmation says how many', () => {
  assert.equal(LiftShopping.addedMessage(1), 'Added 1 item to the list');
  assert.equal(LiftShopping.addedMessage(5), 'Added 5 items to the list');
});

// MARK: - Notes and Remove

test('an empty note removes the note', () => {
  let notes = LiftShopping.setNote([], 'spinach', '  baby  ');
  assert.deepEqual(notes, [{ key: 'spinach', text: 'baby' }]);
  notes = LiftShopping.setNote(notes, 'spinach', ' ');
  assert.deepEqual(notes, []);

  let items = [LiftShopping.newItem('Foil', 1, 'a')];
  items = LiftShopping.setItemNote(items, 'A', 'wide');
  assert.equal(items[0].note, 'wide');
  items = LiftShopping.setItemNote(items, 'a', '');
  assert.equal('note' in items[0], false);
});

test('Remove takes the item and its tick, and nothing else', () => {
  const items = [LiftShopping.newItem('Foil', 1, 'a'), LiftShopping.newItem('Candles', 2, 'b')];
  const out = LiftShopping.removeItem(items, ['added:a', 'added:b', 'spinach'], 'A');
  assert.deepEqual(out.items.map((i) => i.id), ['b']);
  assert.deepEqual(out.ticks, ['added:b', 'spinach']);
});

// MARK: - Backup details

test('a file written before the shopping list restores unchanged, and an empty list writes nothing', () => {
  const data = LiftBackup.buildData({ shoppingItems: [], shoppingNotes: [] }, {});
  assert.equal('shoppingItems' in data, false);
  assert.equal('shoppingNotes' in data, false);
  const items = [];
  const notes = [];
  assert.equal(LiftBackup.mergeShoppingItems(items, undefined, 1) + LiftBackup.mergeShoppingNotes(notes, undefined), 0);
});

test('junk entries are skipped, never failing the import', () => {
  const items = [];
  const added = LiftBackup.mergeShoppingItems(items, [
    null, 'Candles', { text: 'no id' }, { id: '', text: 'blank id' }, { id: 'a', text: '  ' },
    { id: 'B', text: ' Foil ', note: '  ', addedAt: 'yesterday' },
  ], 42);
  assert.equal(added, 1);
  assert.deepEqual(items, [{ id: 'b', text: 'Foil', addedAt: 42 }],
    'ids lower case, a blank note dropped, a missing addedAt the time of the restore');

  const notes = [];
  LiftBackup.mergeShoppingNotes(notes, [null, { key: '', text: 'x' }, { key: 'rice', text: '' }, { key: 'rice', text: 'basmati' }]);
  assert.deepEqual(notes, [{ key: 'rice', text: 'basmati' }]);
  // Not an array at all is no section.
  assert.equal(LiftBackup.mergeShoppingItems([], { id: 'a', text: 'x' }, 1), 0);
});

test('ticks are still never written to a backup', () => {
  assert.equal('shopping' in LiftBackup.buildData({}, { shopping: ['added:a'] }), false);
});

// MARK: - The page

test('shopping.js loads after dough.js and before app.js, and is cached for offline', () => {
  const html = readFileSync('lift/index.html', 'utf8');
  const at = (name) => html.indexOf(`<script src="${name}">`);
  assert.ok(at('dough.js') > 0 && at('dough.js') < at('shopping.js') && at('shopping.js') < at('app.js'));
  assert.ok(readFileSync('lift/sw.js', 'utf8').includes("'/lift/shopping.js'"));
});

test('the screen\'s amounts are the kit\'s formatter, the one Share and Print use', () => {
  assert.match(slice('function amountsLabel(amounts) {', '\n}\n'), /return cookTextAmountsLabel\(amounts\);/);
  assert.equal(S.cookTextAmountsLabel({ g: 1.005 }), '1.01 g');
});

test('shopping.js asks nothing of the network', () => {
  const src = readFileSync('lift/shopping.js', 'utf8');
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((word) => {
    assert.ok(!src.includes(word), word);
  });
});
