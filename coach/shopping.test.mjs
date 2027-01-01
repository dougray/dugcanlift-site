import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// The shopping list you can write on: added items, notes, ticks, Clear ticks,
// the backup's two keys and the client removal. Phase B's test list (LIFT
// superproject docs/superpowers/plans/2026-11-29-dough-and-shopping-list.md),
// which every Cook build carries under the same names, plus the two that are
// Coach's alone. Run from the repo root: node --test coach/*.test.mjs

// Loaded the way the browser loads them, into one window, in index.html's
// order: shopping.js reads CoachDough's amount formatter, and the kit's
// aisle rules for each row's aisle (aisles.test.mjs).
const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['cook/aisles.js', 'sides.js', 'effort.js', 'prescriptions.js', 'nutrients.js', 'recipe-nutrition.js',
  'road-picks.js', 'client-removal.js', 'dough.js', 'shopping.js'].forEach(load);
const S = win.CoachShopping;


// parser.js declares plain functions for app.js to call; hand them back out.
const { parseIngredient, buildShoppingList, buildRecipeShoppingList } = new Function(
  readFileSync('coach/parser.js', 'utf8')
    + '\nreturn { parseIngredient, buildShoppingList, buildRecipeShoppingList };')();

const recipe = (id, name, servings, lines) => ({
  id, name, servings, ingredients: lines.map((l) => parseIngredient(l)), steps: [],
});

const CHILI = recipe('chili', 'Chili', 3, [
  '600 g Chicken thigh', '5 eggs', '1 tbsp olive oil', '2 tbsp olive oil',
  'a handful of parsley', '250 ml stock',
]);
const RICE = recipe('rice', 'Rice bowl', 2, ['200 g Rice', 'salt to taste', '1 lemon']);
const RECIPES = [CHILI, RICE];
const byId = (id) => RECIPES.find((r) => r.id === id);

const meal = (id, clientId, recipeId, servings) =>
  ({ id, clientId, recipeId, servings, date: '2026-12-01', meal: 'DINNER' });

let counter = 0;
const ids = () => `ID-${++counter}`;

/* ---------------- added items and the plan ---------------- */

test('addedItemSurvivesPlanChange', () => {
  const items = [S.newItem('Birthday candles', 'jordan', 100, 'a1')];
  const before = S.rows(buildShoppingList([meal('m1', 'jordan', 'chili', 3)], byId),
    items, [], {}, 'jordan');
  assert.ok(before.some((r) => r.added && r.name === 'Birthday candles'));
  assert.ok(before.some((r) => !r.added && r.name === 'Chicken thigh'));

  // The plan changes completely, then empties: the added line stays each time.
  const changed = S.rows(buildShoppingList([meal('m2', 'jordan', 'rice', 2)], byId),
    items, [], {}, 'jordan');
  assert.ok(changed.some((r) => r.added && r.name === 'Birthday candles'));
  assert.ok(!changed.some((r) => r.name === 'Chicken thigh'));
  const empty = S.rows([], items, [], {}, 'jordan');
  assert.deepEqual(empty.map((r) => r.name), ['Birthday candles']);
});

test('an empty field adds nothing, and a typed line is trimmed', () => {
  assert.equal(S.newItem('   ', 'jordan', 1, 'x'), null);
  assert.equal(S.newItem('', 'jordan', 1, 'x'), null);
  assert.deepEqual(S.newItem('  2 lb chicken ', 'jordan', 5, 'ABC'),
    { id: 'abc', text: '2 lb chicken', addedAt: 5, clientId: 'jordan' });
});

test('noteOnDerivedLineHiddenNotDeletedWhenPlanDropsIt', () => {
  const notes = S.setNote([], 'jordan', 'chicken thigh', ' skin on ');
  assert.deepEqual(notes, [{ key: 'chicken thigh', text: 'skin on', clientId: 'jordan' }]);

  const kept = S.rows(buildShoppingList([meal('m1', 'jordan', 'chili', 1)], byId),
    [], notes, {}, 'jordan');
  assert.equal(kept.find((r) => r.tickKey === 'chicken thigh').note, 'skin on');

  // The plan drops the line: no row shows the note, and the note is still held.
  const dropped = S.rows(buildShoppingList([meal('m2', 'jordan', 'rice', 1)], byId),
    [], notes, {}, 'jordan');
  assert.ok(dropped.every((r) => r.note == null));
  assert.equal(notes.length, 1);
  // And the line coming back brings it back.
  const back = S.rows(buildShoppingList([meal('m3', 'jordan', 'chili', 2)], byId),
    [], notes, {}, 'jordan');
  assert.equal(back.find((r) => r.tickKey === 'chicken thigh').note, 'skin on');
});

test('an empty note removes it, on a derived line and on an added one', () => {
  const notes = S.setNote(S.setNote([], 'jordan', 'rice', 'brown'), 'jordan', 'rice', '   ');
  assert.deepEqual(notes, []);
  const items = S.setItemNote([S.newItem('Candles', 'jordan', 1, 'a1')], 'A1', 'blue');
  assert.equal(items[0].note, 'blue');
  const cleared = S.setItemNote(items, 'a1', '');
  assert.equal('note' in cleared[0], false);
});

test('a note is one client\'s: the same line for another client has none', () => {
  const notes = S.setNote([], 'jordan', 'rice', 'brown');
  const sam = S.rows(buildShoppingList([meal('m1', 'sam', 'rice', 2)], byId), [], notes, {}, 'sam');
  assert.equal(sam.find((r) => r.tickKey === 'rice').note, null);
});

/* ---------------- order ---------------- */

test('derived and added lines share one list, sorted by lowercased name', () => {
  const derived = buildShoppingList([meal('m1', 'jordan', 'rice', 2)], byId);
  const items = [
    S.newItem('Rice', 'jordan', 300, 'late'),
    S.newItem('rice', 'jordan', 200, 'early'),
    S.newItem('apples', 'jordan', 100, 'apples'),
    S.newItem('Zucchini', 'jordan', 50, 'z'),
  ];
  const rows = S.rows(derived, items, [], {}, 'jordan');
  // Equal names: the derived line first, then the added ones by addedAt.
  assert.deepEqual(rows.map((r) => [r.name, r.added]), [
    ['apples', true],
    ['lemon', false],
    ['Rice', false],
    ['rice', true],
    ['Rice', true],
    ['salt to taste', false],
    ['Zucchini', true],
  ]);
});

/* ---------------- ticks and Clear ticks ---------------- */

test('tickingAddedItemDoesNotTickDerivedLineOfSameName', () => {
  const derived = buildShoppingList([meal('m1', 'jordan', 'rice', 2)], byId);
  const items = [S.newItem('Rice', 'jordan', 1, 'B7E1')];
  const ticks = S.setTick({}, 'jordan', S.addedTickKey('B7E1'), true);
  assert.deepEqual(ticks, { jordan: ['added:b7e1'] });

  const rows = S.rows(derived, items, [], ticks, 'jordan');
  assert.equal(rows.find((r) => r.added).checked, true);
  assert.equal(rows.find((r) => !r.added && r.tickKey === 'rice').checked, false);

  // And the other way round.
  const derivedTick = S.setTick({}, 'jordan', 'rice', true);
  const again = S.rows(derived, items, [], derivedTick, 'jordan');
  assert.equal(again.find((r) => r.added).checked, false);
  assert.equal(again.find((r) => !r.added && r.tickKey === 'rice').checked, true);
});

test('two added copies of a name tick apart', () => {
  const items = [S.newItem('Spinach', 'jordan', 1, 'one'), S.newItem('Spinach', 'jordan', 2, 'two')];
  const ticks = S.setTick({}, 'jordan', S.addedTickKey('two'), true);
  assert.deepEqual(S.rows([], items, [], ticks, 'jordan').map((r) => r.checked), [false, true]);
});

test('unticking the last tick leaves no key for the client', () => {
  const on = S.setTick({}, 'jordan', 'rice', true);
  assert.deepEqual(S.setTick(on, 'jordan', 'rice', false), {});
  assert.deepEqual(on, { jordan: ['rice'] }, 'the map passed in is not changed');
});

test('clearTicksDeletesOnlyTickedAddedItems', () => {
  const items = [
    S.newItem('Candles', 'jordan', 1, 'ticked'),
    S.newItem('Napkins', 'jordan', 2, 'unticked'),
  ];
  let ticks = S.setTick({}, 'jordan', S.addedTickKey('ticked'), true);
  ticks = S.setTick(ticks, 'jordan', 'rice', true);

  const after = S.clearTicks(items, ticks, 'jordan');
  assert.deepEqual(after.items.map((i) => i.id), ['unticked']);
  assert.equal(after.removed, 1);
  assert.deepEqual(after.ticks, {});
  // The derived line is unticked, not deleted: the plan still makes it.
  const rows = S.rows(buildShoppingList([meal('m1', 'jordan', 'rice', 2)], byId),
    after.items, [], after.ticks, 'jordan');
  assert.ok(rows.some((r) => r.tickKey === 'rice' && !r.checked));
  assert.ok(rows.every((r) => !r.checked));
});

test('clearTicksIsPerClient', () => {
  const items = [
    S.newItem('Candles', 'jordan', 1, 'j1'),
    S.newItem('Candles', 'sam', 1, 's1'),
  ];
  let ticks = S.setTick({}, 'jordan', S.addedTickKey('j1'), true);
  ticks = S.setTick(ticks, 'sam', S.addedTickKey('s1'), true);
  ticks = S.setTick(ticks, 'sam', 'rice', true);

  const after = S.clearTicks(items, ticks, 'jordan');
  assert.deepEqual(after.items.map((i) => i.id), ['s1']);
  assert.deepEqual(after.ticks, { sam: ['added:s1', 'rice'] });
});

test('Remove takes the item and its tick, and nothing else', () => {
  const items = [S.newItem('Candles', 'jordan', 1, 'a'), S.newItem('Foil', 'jordan', 2, 'b')];
  let ticks = S.setTick({}, 'jordan', S.addedTickKey('a'), true);
  ticks = S.setTick(ticks, 'jordan', S.addedTickKey('b'), true);
  const after = S.removeItem(items, ticks, 'A');
  assert.deepEqual(after.items.map((i) => i.id), ['b']);
  assert.deepEqual(after.ticks, { jordan: ['added:b'] });
});

/* ---------------- Add ingredients to the list ---------------- */

test('addIngredientsMatchesPlanListAtSameServings', () => {
  // One aggregate for both: a recipe added at two servings gives exactly the
  // lines a meal planned at two servings does.
  [0.5, 1, 2, 3, 4.5].forEach((servings) => {
    assert.deepEqual(buildRecipeShoppingList(CHILI, servings),
      buildShoppingList([meal('m', 'jordan', 'chili', servings)], byId), `at ${servings}`);
  });
  // And the items added from it are those lines' text.
  const lines = buildRecipeShoppingList(CHILI, 2);
  const { items, added } = S.addLines([], lines, 'jordan', 10, ids);
  assert.equal(added, lines.length);
  assert.deepEqual(items.map((i) => i.text), lines.map(S.addedItemText));
  assert.ok(items.every((i) => i.clientId === 'jordan' && i.addedAt === 10));
});

test('addedItemText is the kit\'s rule, case for case', () => {
  // dugcanlift-kit ShoppingAddTests.testAddedItemText, the same lines.
  const r = recipe('t', 'Thighs', 2, ['600 g Chicken thigh', 'a handful of parsley', '5 eggs',
    '1 tbsp olive oil', 'olive oil']);
  const text = Object.fromEntries(buildRecipeShoppingList(r, 2).map((l) => [l.key, S.addedItemText(l)]));
  assert.equal(text['chicken thigh'], 'Chicken thigh, 600 g');
  assert.equal(text['a handful of parsley'], 'a handful of parsley', 'nothing parsed: the raw text, bare');
  assert.equal(text.eggs, 'eggs, 5', 'a count prints bare');
  assert.equal(text['olive oil'], 'olive oil, 1 tbsp', 'unparsed text that repeats the name reads once');
  const third = buildRecipeShoppingList(recipe('e', 'Eggs', 3, ['5 eggs']), 1);
  assert.deepEqual(third.map(S.addedItemText), ['eggs, 1.67']);
});

test('an added item reads an unparsed repeat of its name once', () => {
  // Kit 1.19.1: "1 tbsp olive oil" plus a bare "olive oil" reads "olive oil,
  // 1 tbsp" both on the list and when added. Compared trimmed and
  // case-insensitively; other unparsed text still follows the amounts.
  const line = (displayName, amounts, unparsed) => ({ displayName, amounts, unparsed });
  assert.equal(S.addedItemText(line('olive oil', { tbsp: 1 }, ['olive oil'])), 'olive oil, 1 tbsp');
  assert.equal(S.addedItemText(line('Olive oil', { tbsp: 1 }, [' OLIVE OIL '])), 'Olive oil, 1 tbsp');
  assert.equal(S.addedItemText(line('olive oil', { tbsp: 1 }, ['olive oil', 'a splash'])),
    'olive oil, 1 tbsp + a splash');
  assert.equal(S.addedItemText(line('salt to taste', {}, ['salt to taste'])), 'salt to taste',
    'a line with no amounts is still its name alone');
  const r = recipe('o', 'Oil', 1, ['1 tbsp olive oil', 'olive oil']);
  const rows = S.rows(buildRecipeShoppingList(r, 1), [], [], {}, 'c');
  assert.equal(S.text(rows), 'Shopping list\n[ ] olive oil, 1 tbsp');
  assert.deepEqual(buildRecipeShoppingList(r, 1).map(S.addedItemText), ['olive oil, 1 tbsp']);
});

test('adding the same recipe twice adds its lines twice', () => {
  const lines = buildRecipeShoppingList(RICE, 2);
  const once = S.addLines([], lines, 'jordan', 1, ids).items;
  const twice = S.addLines(once, lines, 'jordan', 2, ids).items;
  assert.equal(twice.length, lines.length * 2);
});

test('the confirmation counts the items', () => {
  assert.equal(S.addedMessage(1), 'Added 1 item to the list');
  assert.equal(S.addedMessage(4), 'Added 4 items to the list');
});

/* ---------------- Share and Print ---------------- */

const shopping = JSON.parse(readFileSync('coach/fixtures/shopping-text-cases.json', 'utf8'));
shopping.cases.filter((c) => !c.grouped).forEach((c) => {
  test(`shoppingTextMatchesFixture: ${c.id}`, () => {
    // The fixture's lines, through this file's text, which is the kit's
    // ShoppingListText with grouping off.
    assert.equal(S.text(c.sections.flatMap((section) => section.lines)), c.text);
  });
});

test('shoppingTextMatchesFixture: the screen\'s rows print as the fixture does', () => {
  // The ungrouped fixture case, built the way the screen builds it: derived
  // lines from a plan, an added item, a tick and a note.
  const r = recipe('f', 'Fixture', 1, ['500 g Greek yogurt', '2 Lemons', '300 g Spinach']);
  const derived = buildShoppingList([{ clientId: 'c', recipeId: 'f', servings: 1 }], () => r);
  const items = [S.newItem('Birthday candles', 'c', 1, 'b')];
  const notes = S.setNote([], 'c', 'lemons', 'unwaxed');
  const ticks = S.setTick({}, 'c', 'lemons', true);
  const expected = shopping.cases.find((c) => c.id === 'ungrouped').text;
  assert.equal(S.text(S.rows(derived, items, notes, ticks, 'c')), expected);
});

test('the screen\'s detail line is the text\'s tail', () => {
  const rows = S.rows(buildShoppingList([meal('m', 'j', 'chili', 3)], byId), [], [], {}, 'j');
  const oil = rows.find((r) => r.tickKey === 'olive oil');
  assert.equal(S.detail(oil), '3 tbsp');
  const parsley = rows.find((r) => r.tickKey === 'a handful of parsley');
  assert.equal(S.detail(parsley), '', 'a line that never parsed is its name alone');
  S.text(rows).split('\n').slice(1).forEach((line, i) => {
    const tail = S.detail(rows[i]);
    assert.equal(line, `[ ] ${rows[i].name}${tail ? ', ' + tail : ''}`);
  });
});

/* ---------------- backup ---------------- */

test('backupRoundTripsItemsAndNotes', () => {
  const items = [
    { id: 'A1B2', text: 'Candles', addedAt: 1764460800000, clientId: 'jordan', note: 'blue' },
    { id: 'c3', text: 'Foil', addedAt: 1764460800001, clientId: 'sam' },
  ];
  const notes = [{ key: 'rice', text: 'brown', clientId: 'jordan' }];
  const file = JSON.parse(JSON.stringify({
    shoppingItems: S.backupItems(items), shoppingNotes: S.backupNotes(notes),
  }));
  assert.deepEqual(file.shoppingItems, [
    { id: 'a1b2', text: 'Candles', note: 'blue', addedAt: 1764460800000, clientId: 'jordan' },
    { id: 'c3', text: 'Foil', addedAt: 1764460800001, clientId: 'sam' },
  ]);
  assert.deepEqual(file.shoppingNotes, [{ key: 'rice', text: 'brown', clientId: 'jordan' }]);

  const restoredItems = S.mergeItems([], file.shoppingItems, 9).rows;
  const restoredNotes = S.mergeNotes([], file.shoppingNotes).rows;
  assert.deepEqual(S.backupItems(restoredItems), file.shoppingItems);
  assert.deepEqual(S.backupNotes(restoredNotes), file.shoppingNotes);
});

test('both keys are left out when there is nothing to write', () => {
  assert.equal(S.backupItems([]), null);
  assert.equal(S.backupNotes([]), null);
  assert.equal(S.backupItems(undefined), null);
});

test('olderBackupNeverDeletesAnItem', () => {
  const local = [
    { id: 'kept', text: 'Candles', addedAt: 1, clientId: 'jordan' },
    { id: 'newer', text: 'Foil', addedAt: 2, clientId: 'jordan' },
  ];
  const older = [{ id: 'KEPT', text: 'Candles (old spelling)', addedAt: 0, clientId: 'jordan' }];
  const { rows, added } = S.mergeItems(local, older, 3);
  assert.equal(added, 0);
  assert.deepEqual(rows, local, 'nothing deleted, and the local copy wins, ids compared case aside');
  // A file written before added items existed has no key and changes nothing.
  assert.deepEqual(S.mergeItems(local, undefined, 3).rows, local);
  assert.deepEqual(S.mergeNotes([{ key: 'rice', text: 'brown', clientId: 'j' }], undefined).rows,
    [{ key: 'rice', text: 'brown', clientId: 'j' }]);
});

test('notes merge on key and client, the local text winning', () => {
  const local = [{ key: 'rice', text: 'brown', clientId: 'jordan' }];
  const file = [
    { key: 'rice', text: 'white', clientId: 'jordan' },
    { key: 'rice', text: 'jasmine', clientId: 'sam' },
  ];
  const { rows, added } = S.mergeNotes(local, file);
  assert.equal(added, 1);
  assert.deepEqual(rows, [
    { key: 'rice', text: 'brown', clientId: 'jordan' },
    { key: 'rice', text: 'jasmine', clientId: 'sam' },
  ]);
});

test('junk entries are skipped, never a failed import', () => {
  const items = S.mergeItems([], [
    null, 7, 'text', {}, { text: 'no id' }, { id: '', text: 'blank id' }, { id: 5, text: 'number id' },
    { id: 'blank', text: '   ' }, { id: 'ok', text: 'Candles', clientId: 'jordan' },
    { id: 'bad-date', text: 'Foil', addedAt: 'yesterday', clientId: 'jordan' },
    { id: 'huge', text: 'Wrap', addedAt: 9e15, clientId: 'jordan' },
  ], 1234);
  assert.deepEqual(items.rows.map((r) => r.id), ['ok', 'bad-date', 'huge']);
  // A missing or unreadable addedAt is the time of the restore.
  assert.ok(items.rows.every((r) => r.addedAt === 1234));

  const notes = S.mergeNotes([], [null, { key: '', text: 'x' }, { key: 'rice', text: ' ' },
    { key: 'rice', text: 'brown', clientId: 'jordan' }]);
  assert.deepEqual(notes.rows, [{ key: 'rice', text: 'brown', clientId: 'jordan' }]);
});

test('a restore ends by sweeping what belongs to no client on this device', () => {
  const items = [
    { id: 'j', text: 'Candles', addedAt: 1, clientId: 'jordan' },
    { id: 'gone', text: 'Foil', addedAt: 1, clientId: 'former' },
    { id: 'none', text: 'Wrap', addedAt: 1 },
  ];
  const notes = [
    { key: 'rice', text: 'brown', clientId: 'jordan' },
    { key: 'rice', text: 'white', clientId: 'former' },
  ];
  const ticks = { jordan: ['added:j', 'added:missing', 'rice'], former: ['added:gone'] };
  const after = S.sweep(items, notes, ticks, ['jordan', 'sam']);
  assert.deepEqual(after.items.map((i) => i.id), ['j']);
  assert.deepEqual(after.notes.map((n) => n.clientId), ['jordan']);
  // An added: tick whose item is gone goes too; a derived tick stays.
  assert.deepEqual(after.ticks, { jordan: ['added:j', 'rice'] });
});

/* ---------------- the plan link ---------------- */

/* planPayload lives in app.js and reads its stores as module state, so it is
 * taken out of the source and run here with stores handed in -- the shopping
 * ones among them, so a future planPayload that read them would change the
 * bytes and fail this test. */
const appSource = readFileSync('coach/app.js', 'utf8');
const planPayloadSource = (() => {
  const start = appSource.indexOf('function planPayload(clientId) {');
  assert.ok(start > 0, 'planPayload moved; re-point this test');
  return appSource.slice(start, appSource.indexOf('\n}\n', start) + 2);
})();

function planLink(stores) {
  const run = new Function('clients', 'plans', 'sessions', 'settings', 'recipes', 'workouts',
    'roadPicks', 'shoppingItems', 'shoppingNotes', 'shoppingTicks',
    'CoachRoadPicks', 'CoachRecipeNutrition', 'CoachNutrients', 'CoachPrescriptions',
    `const recipeById = (id) => recipes.find((r) => r.id === id);
     const workoutById = (id) => workouts.find((w) => w.id === id);
     const picksFor = (id) => CoachRoadPicks.normalise((roadPicks || {})[id] || []);
     ${planPayloadSource}
     return planPayload;`);
  const planPayload = run(stores.clients, stores.plans, stores.sessions, stores.settings,
    stores.recipes, stores.workouts, stores.roadPicks, stores.shoppingItems,
    stores.shoppingNotes, stores.shoppingTicks, win.CoachRoadPicks, win.CoachRecipeNutrition,
    win.CoachNutrients, win.CoachPrescriptions);
  return JSON.stringify(planPayload('jordan'));
}

test('planLinkByteIdenticalWithNotesAndItems', () => {
  const stores = {
    clients: [{ id: 'jordan', name: 'Jordan Reyes', days: {} }],
    plans: [meal('m1', 'jordan', 'chili', 2), meal('m2', 'jordan', 'rice', 1)],
    sessions: [],
    settings: { name: 'Coach Doug' },
    recipes: RECIPES,
    workouts: [],
    roadPicks: { jordan: ['wendys-large-chili'] },
    shoppingItems: [],
    shoppingNotes: [],
    shoppingTicks: {},
  };
  const before = planLink(stores);
  assert.ok(before.includes('"rf"') && before.includes('"m"'), 'a real plan');

  const lines = buildRecipeShoppingList(CHILI, 2);
  stores.shoppingItems = S.addLines([S.newItem('Birthday candles', 'jordan', 1, 'b')],
    lines, 'jordan', 2, ids).items;
  stores.shoppingItems = S.setItemNote(stores.shoppingItems, 'b', 'blue');
  stores.shoppingNotes = S.setNote([], 'jordan', 'chicken thigh', 'skin on');
  stores.shoppingTicks = S.setTick(S.setTick({}, 'jordan', 'rice', true),
    'jordan', S.addedTickKey('b'), true);
  const after = planLink(stores);

  assert.equal(after, before);
  ['candles', 'skin on', 'added:', 'blue'].forEach((word) =>
    assert.equal(after.toLowerCase().includes(word), false, `the link carries "${word}"`));
});

test('planPayload reads none of the shopping stores', () => {
  ['shoppingItems', 'shoppingNotes', 'shoppingTicks', 'CoachShopping'].forEach((name) =>
    assert.equal(planPayloadSource.includes(name), false, `planPayload mentions ${name}`));
});

/* ---------------- removing a client ---------------- */

test('removingClientRemovesOnlyTheirItemsAndNotes', () => {
  const R = win.CoachClientRemoval;
  const stores = {
    clients: [{ id: 'jordan', name: 'Jordan Reyes', days: {} }, { id: 'sam', name: 'Sam Ortiz', days: {} }],
    plans: [], sessions: [], roadPicks: {}, sentPlans: [],
    shoppingItems: [
      { id: 'j1', text: 'Candles', addedAt: 1, clientId: 'jordan' },
      { id: 's1', text: 'Candles', addedAt: 1, clientId: 'sam' },
    ],
    shoppingNotes: [
      { key: 'rice', text: 'brown', clientId: 'jordan' },
      { key: 'rice', text: 'white', clientId: 'sam' },
    ],
    shoppingTicks: { jordan: ['added:j1', 'rice'], sam: ['added:s1'] },
  };
  const before = JSON.stringify(stores);
  const after = R.remove('jordan', stores);
  assert.deepEqual(after.shoppingItems.map((i) => i.id), ['s1']);
  assert.deepEqual(after.shoppingNotes.map((n) => n.text), ['white']);
  assert.deepEqual(after.shoppingTicks, { sam: ['added:s1'] });
  assert.equal(JSON.stringify(stores), before, 'the stores passed in are not changed');

  // Someone not here changes nothing, and stores without the keys are fine.
  const nobody = R.remove('nobody', stores);
  assert.equal(nobody.shoppingItems, stores.shoppingItems);
  const bare = R.remove('jordan', { ...stores, shoppingItems: undefined, shoppingNotes: undefined,
    shoppingTicks: undefined });
  assert.deepEqual([bare.shoppingItems, bare.shoppingNotes, bare.shoppingTicks], [[], [], {}]);
});

test('the removal sentence is unchanged by the shopping list', () => {
  const R = win.CoachClientRemoval;
  const imp = { clientName: 'Jordan Reyes', loggedDays: 2, plannedMeals: 2, bookedSessions: 1 };
  assert.equal(R.confirmationText(imp),
    'Their 2 logged days will be removed from this device, and the 2 planned meals and '
      + '1 booked session you made for them. Your recipes and workouts stay. A backup file '
      + "you saved earlier still has them. This can't be undone.");
  assert.equal(R.confirmationText(imp).toLowerCase().includes('shopping'), false);
});

/* ---------------- the words ---------------- */

test('the screen uses the settled words', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  ['placeholder="Add an item"', '>Add</button>', '>Clear ticks</button>',
    'Ticked items you added are removed.', '>Share</button>', '>Print</button>']
    .forEach((s) => assert.ok(html.includes(s), s));
  ["'Add ingredients to the list'", "'Add a client first.'", "'Note'", "'Remove'",
    "'Add a note'"].forEach((s) => assert.ok(appSource.includes(s), s));
});

test('shopping.js is in the shell and loads after dough.js', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  assert.ok(html.indexOf('src="dough.js"') < html.indexOf('src="shopping.js"'));
  assert.ok(html.indexOf('src="shopping.js"') < html.indexOf('src="app.js"'));
  assert.ok(readFileSync('coach/sw.js', 'utf8').includes("'/coach/shopping.js'"));
});

test('nothing in shopping.js reaches for the network', () => {
  const src = readFileSync('coach/shopping.js', 'utf8');
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((call) =>
    assert.ok(!src.includes(call), `shopping.js calls ${call}`));
});

