import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Cook week tools on the plan screen (LIFT superproject,
// docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
// sections 19 and 20). app.js talks to the page as it loads, so it cannot be
// imported; as live-card.test.mjs does, this lifts the plan section out of
// app.js *as it is now* and runs it against a page just big enough to click
// through. So these cases read the code that ships:
//   - a meal moves with the Move panel alone, no drag, and the screen reader
//     hears where it went;
//   - a logged meal has no Move and does not drag; its own slot is a no-op;
//   - a drop of this app's own type moves a meal, and a drop of anything else
//     does nothing;
//   - Fill books nothing until "Add N meals to the plan": not Suggest, not an
//     edit, not Back, not Cancel.
// Run from the repo root: node --test lift/*.test.mjs

const read = (f) => readFileSync(f, 'utf8');

// app.js says its words through i18n.js's t() and tn(). Loaded with no page,
// i18n.js is English, so the lifted code reads exactly as it always has.
new Function(readFileSync('lift/i18n.js', 'utf8'))();
const appSource = read('lift/app.js');
function grab(start, end) {
  const i = appSource.indexOf(start);
  assert.ok(i >= 0, `app.js has "${start}"`);
  const j = appSource.indexOf(end, i);
  assert.ok(j > i, `app.js has "${end}" after it`);
  return appSource.slice(i, j);
}
const ELEMENT_HELPERS = grab('const el = (tag, cls, text) => {', 'function statline(');
const PLAN_SECTION = grab('/* A day\'s totals line, each', '/* Two browser dialogs to place one dinner');

// The kit's and this app's plain scripts, one global scope, as the page has them.
const libs = new Function(
  ['lift/dough.js', 'lift/cook/tags.js', 'lift/cook/fill-week.js', 'lift/plan-day-totals.js', 'lift/fill-input.js',
    'lift/plan-move.js'].map(read).join('\n;\n')
  + '\n;return { LiftRecipeTags, LiftFillWeek, LiftPlanTotals, LiftFillInput, LiftPlanMove };')();

/* ---------------- a page just big enough ---------------- */

class FakeEl {
  constructor(tag, id) {
    this.tagName = String(tag).toUpperCase();
    this.id = id || '';
    this.children = [];
    this.parentElement = null;
    this.classes = new Set();
    this.attrs = {};
    this.own = '';
    this.listeners = {};
    this.disabled = false;
    this.onclick = null;
    this.onchange = null;
    this.value = '';
    this.draggable = false;
    this.classList = {
      add: (...cs) => cs.forEach((c) => this.classes.add(c)),
      remove: (...cs) => cs.forEach((c) => this.classes.delete(c)),
      contains: (c) => this.classes.has(c),
      toggle: (c, on) => {
        const want = on === undefined ? !this.classes.has(c) : !!on;
        if (want) this.classes.add(c); else this.classes.delete(c);
        return want;
      },
    };
  }
  set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classes].join(' '); }
  set textContent(v) { this.own = String(v); this.children = []; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this.children.forEach((c) => { c.parentElement = null; }); this.children = []; this.own = ''; }
  appendChild(c) { if (c.parentElement) c.remove(); c.parentElement = this; this.children.push(c); return c; }
  remove() { const p = this.parentElement; if (p) p.children = p.children.filter((c) => c !== this); this.parentElement = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  dispatch(type, event = {}) {
    const e = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...event };
    (this.listeners[type] || []).forEach((fn) => fn(e));
    if (type === 'change' && this.onchange) this.onchange(e);
    return e;
  }
  click() { if (!this.disabled && this.onclick) this.onclick({ target: this }); }
  focus() { page.focused = this; }
  scrollIntoView() {}
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(simple) {
    return simple.every((part) => {
      if (part.startsWith('#')) return this.id === part.slice(1);
      if (part.startsWith('.')) return this.classes.has(part.slice(1));
      const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
      if (attr) return attr[2] === undefined ? attr[1] in this.attrs : this.attrs[attr[1]] === attr[2];
      return this.tagName === part.toUpperCase();
    });
  }
  // Descendant selectors of #id, .class, tag and [attr] / [attr="v"] parts.
  querySelectorAll(selector) {
    const steps = selector.trim().split(/\s+/).map((s) => s.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|^[a-z]+/gi));
    let found = [this];
    steps.forEach((simple) => { found = [...new Set(found.flatMap((n) => n.all().filter((c) => c.matches(simple))))]; });
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

const page = { focused: null };
const IDS = ['cook-plan', 'plan-said', 'move-panel', 'move-title', 'move-day', 'move-meal', 'move-go', 'move-cancel',
  'fill-panel', 'fill-title', 'fill-settings', 'fill-review', 'fill-slots', 'fill-tags-wrap', 'fill-tags',
  'fill-suggest', 'fill-close', 'fill-summary', 'fill-days', 'fill-add', 'fill-back', 'fill-cancel', 'picker'];
let root;
/* A fresh page for each case: the section wires its buttons as it loads. */
function newPage() {
  root = new FakeEl('body');
  page.focused = null;
  IDS.forEach((id) => root.appendChild(new FakeEl(id.endsWith('-day') || id.endsWith('-meal') ? 'select' : 'button', id)));
  ['move-panel', 'fill-panel', 'fill-review', 'picker'].forEach((id) => root.querySelector(`#${id}`).classes.add('hidden'));
}
const document = {
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => Object.assign(new FakeEl('#text'), { own: String(text) }),
  querySelector: (s) => root.querySelector(s),
  querySelectorAll: (s) => root.querySelectorAll(s),
  get activeElement() { return page.focused; },
  body: root,
};
const $ = (s) => root.querySelector(s);

/* ---------------- the app's section, against that page ---------------- */

const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const n = (calories, proteinG, carbsG, fatG) => ({ calories, proteinG, carbsG, fatG });

function boot({ plan, recipes, goal, storage = new Map() }) {
  newPage();
  const saves = [];
  const localStorage = { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)) };
  let seq = 0;
  const env = {
    document, $, localStorage, ...libs,
    KEY: { plan: 'lift.plan' },
    save: (key, value) => saves.push({ key, value: JSON.parse(JSON.stringify(value)) }),
    dateLabel: (day) => `Day ${day.slice(8)}`,
    cookWeek: () => DAYS.slice(),
    todayKey: () => DAYS[0],
    servingsLabel: (v) => (v === 1 ? '1 serving' : `${v} servings`),
    uid: () => `new-${++seq}`,
    logPlannedMeal: () => {},
    pickRecipe: () => {},
  };
  const names = Object.keys(env);
  const api = new Function(...names, 'state', `
    let plan = state.plan, recipes = state.recipes, goal = state.goal;
    const recipeById = (id) => recipes.find((r) => r.id === id);
    ${ELEMENT_HELPERS}
    ${PLAN_SECTION}
    function render() { if ($('#fill-panel').classList.contains('hidden')) renderPlan(); }
    return { renderPlan, get plan() { return plan; }, fill };
  `)(...names.map((k) => env[k]), { plan, recipes, goal });
  api.renderPlan();
  return { api, saves, storage };
}

const button = (label) => root.querySelectorAll('button').find((b) => b.getAttribute('aria-label') === label
  || b.textContent === label);

const chili = { id: 'chili', name: 'Turkey chili', servings: 4, nutritionPerServing: n(480, 42, 40, 14) };
const oats = { id: 'oats', name: 'Overnight oats', servings: 1, nutritionPerServing: n(350, 20, 55, 8), tags: ['Breakfast'] };
const meal = (over) => ({ id: 'm1', recipeId: 'chili', recipeName: 'Turkey chili', date: DAYS[1], meal: 'DINNER',
  servings: 1.5, snapshotNutrition: chili.nutritionPerServing, loggedFoodEntryId: null, ...over });

test('testMoveWithoutDragging', () => {
  const { api, saves } = boot({ plan: [meal()], recipes: [chili], goal: null });
  button('Move Turkey chili').click();
  assert.ok(!$('#move-panel').classList.contains('hidden'), 'the Move panel opens');
  assert.equal($('#move-title').textContent, 'Move Turkey chili');
  assert.equal($('#move-day').value, DAYS[1], 'it starts on the meal\'s own day');
  assert.equal($('#move-meal').value, 'DINNER', 'and its own meal');
  assert.deepEqual($('#move-day').children.map((o) => [o.value, o.textContent]), DAYS.map((d) => [d, `Day ${d.slice(8)}`]),
    'the plan\'s shown days, with its own day labels');
  assert.deepEqual($('#move-meal').children.map((o) => o.textContent), ['Breakfast', 'Lunch', 'Dinner', 'Snack']);
  assert.equal($('#move-go').disabled, true, 'Move is off until something changes');
  assert.equal(page.focused, $('#move-day'), 'focus goes to Day');

  $('#move-day').value = DAYS[3];
  $('#move-day').dispatch('change');
  assert.equal($('#move-go').disabled, false);
  $('#move-meal').value = 'LUNCH';
  $('#move-meal').dispatch('change');
  $('#move-go').onclick();

  assert.deepEqual(api.plan, [{ ...meal(), date: DAYS[3], meal: 'LUNCH' }], 'only the day and the meal changed');
  assert.deepEqual(saves.map((s) => s.key), ['lift.plan']);
  assert.equal($('#plan-said').textContent, 'Moved Turkey chili to Day 10, lunch.');
  assert.ok($('#move-panel').classList.contains('hidden'));
  assert.equal(page.focused && page.focused.getAttribute('aria-label'), 'Move Turkey chili', 'focus back on its Move');
});

test('testMoveToItsOwnSlotIsANoOp, and Cancel moves nothing', () => {
  const { api, saves } = boot({ plan: [meal()], recipes: [chili], goal: null });
  button('Move Turkey chili').click();
  assert.equal($('#move-go').disabled, true);
  $('#move-go').click();
  assert.deepEqual(saves, []);
  assert.deepEqual(api.plan, [meal()]);
  // Changed and changed back is its own slot again.
  $('#move-day').value = DAYS[2];
  $('#move-day').dispatch('change');
  assert.equal($('#move-go').disabled, false);
  $('#move-day').value = DAYS[1];
  $('#move-day').dispatch('change');
  assert.equal($('#move-go').disabled, true);
  $('#move-day').value = DAYS[2];
  $('#move-day').dispatch('change');
  $('#move-cancel').click();
  assert.ok($('#move-panel').classList.contains('hidden'));
  assert.deepEqual(saves, []);
});

test('testALoggedMealCannotMove: no Move, and it does not drag', () => {
  boot({ plan: [meal({ loggedFoodEntryId: 'f1' }), meal({ id: 'm2', recipeName: 'Oats', meal: 'BREAKFAST' })],
    recipes: [chili], goal: null });
  assert.equal(button('Move Turkey chili'), undefined);
  assert.ok(button('Move Oats'));
  const lines = root.querySelectorAll('#cook-plan .planmeal');
  const logged = lines.find((l) => l.textContent.startsWith('Turkey chili'));
  const free = lines.find((l) => l.textContent.startsWith('Oats'));
  assert.equal(logged.draggable, false);
  assert.equal((logged.listeners.dragstart || []).length, 0);
  assert.equal(free.draggable, true);
});

test('a drag carries the meal id under this app\'s type, and a drop on a slot moves it beside what is there', () => {
  const { api, saves } = boot({ plan: [meal(), meal({ id: 'm2', recipeName: 'Oats', recipeId: 'oats', date: DAYS[2], meal: 'LUNCH' })],
    recipes: [chili, oats], goal: null });
  const line = root.querySelectorAll('#cook-plan .planmeal').find((l) => l.textContent.startsWith('Turkey chili'));
  const data = {};
  const transfer = { types: [], setData(t, v) { data[t] = v; this.types.push(t); }, getData: (t) => data[t] || '' };
  line.dispatch('dragstart', { dataTransfer: transfer });
  assert.deepEqual(data, { 'application/x-dugcanlift-meal': 'm1' }, 'only the id, only this app\'s type');

  // Day 3 (DAYS[2]) lunch holds Oats; the chili lands beside it.
  const card = root.querySelectorAll('#cook-plan .card')[2];
  const lunch = card.querySelectorAll('.planrow')[1];
  const over = lunch.dispatch('dragenter', { dataTransfer: transfer });
  assert.equal(over.defaultPrevented, true);
  assert.ok(lunch.classes.has('droptarget'), 'outlined while the meal is over it');
  lunch.dispatch('drop', { dataTransfer: transfer });
  assert.deepEqual(api.plan.map((m) => [m.id, m.date, m.meal]), [['m1', DAYS[2], 'LUNCH'], ['m2', DAYS[2], 'LUNCH']]);
  assert.equal($('#plan-said').textContent, 'Moved Turkey chili to Day 09, lunch.');
  assert.equal(saves.length, 1);

  // Text from another app is not a meal.
  const other = { types: ['text/plain'], getData: () => 'm1' };
  const breakfast = root.querySelectorAll('#cook-plan .card')[0].querySelectorAll('.planrow')[0];
  assert.equal(breakfast.dispatch('dragover', { dataTransfer: other }).defaultPrevented, false);
  breakfast.dispatch('drop', { dataTransfer: other });
  assert.equal(saves.length, 1);
});

test('testFillBooksNothingUntilAdd', () => {
  const goal = { calories: 1800, proteinG: 150, carbsG: 180, fatG: 60 };
  const recipes = [chili, oats, { id: 'bowl', name: 'Burrito bowl', servings: 2, nutritionPerServing: n(550, 45, 60, 14) }];
  const { api, saves, storage } = boot({ plan: [meal()], recipes, goal });
  const before = JSON.stringify(api.plan);
  const planSaves = () => saves.filter((s) => s.key === 'lift.plan');

  assert.equal($('#fill-open') === null, false);
  root.querySelector('#cook-plan').querySelector('#fill-open').click();
  assert.ok(!$('#fill-panel').classList.contains('hidden'));
  assert.ok($('#cook-plan').classList.contains('hidden'), 'a sheet over the plan');
  assert.deepEqual(root.querySelector('#fill-slots').children.map((c) => [c.textContent, c.getAttribute('aria-pressed')]),
    [['Breakfast', 'true'], ['Lunch', 'true'], ['Dinner', 'true'], ['Snack', 'false']]);
  assert.deepEqual(root.querySelector('#fill-tags').children.map((c) => c.textContent), ['All', 'Breakfast']);

  // Snack on is remembered on the device, and books nothing.
  root.querySelector('#fill-slots').children[3].click();
  assert.equal(storage.get('lift.fillWeekSlots'), '["breakfast","lunch","dinner","snack"]');

  $('#fill-suggest').click();
  assert.ok(api.fill.suggestions.length > 0, 'something was suggested');
  assert.ok(!$('#fill-review').classList.contains('hidden'));
  assert.equal(planSaves().length, 0, 'Suggest books nothing');
  assert.equal($('#fill-add').textContent, `Add ${api.fill.suggestions.length} meals to the plan`);

  // An edit books nothing, and the day's lines follow it.
  const select = root.querySelectorAll('#fill-days .fillservings')[0];
  select.value = '4';
  select.onchange();
  assert.equal(api.fill.suggestions[0].servings, 4);
  assert.equal(planSaves().length, 0, 'an edit books nothing');

  $('#fill-back').click();
  assert.equal(api.fill.suggestions, null, 'Back drops the suggestions');
  assert.ok(!$('#fill-settings').classList.contains('hidden'));
  $('#fill-suggest').click();
  $('#fill-cancel').click();
  assert.ok($('#fill-panel').classList.contains('hidden'));
  assert.equal(planSaves().length, 0, 'Back and Cancel book nothing');
  assert.equal(JSON.stringify(api.plan), before);

  // Then Add: everything left, in one save.
  root.querySelector('#cook-plan').querySelector('#fill-open').click();
  $('#fill-suggest').click();
  const removeName = root.querySelectorAll('#fill-days button').find((b) => /from the suggestions$/.test(b.getAttribute('aria-label') || ''));
  removeName.click();
  const left = api.fill.suggestions.length;
  assert.equal($('#fill-add').textContent, left === 1 ? 'Add 1 meal to the plan' : `Add ${left} meals to the plan`);
  $('#fill-add').click();
  assert.equal(planSaves().length, 1, 'one save');
  assert.equal(api.plan.length, 1 + left);
  assert.deepEqual(api.plan[0], meal(), 'the planned meal is untouched');
  assert.ok($('#fill-panel').classList.contains('hidden'));
});

test('Fill is offered whenever the plan shows, off with one line when there is no goal', () => {
  boot({ plan: [], recipes: [chili], goal: null });
  const open = root.querySelector('#cook-plan').querySelector('#fill-open');
  assert.equal(open.textContent, 'Fill my week');
  assert.equal(open.disabled, true);
  assert.equal(root.querySelector('#cook-plan').querySelector('#fill-why').textContent,
    'Fill my week needs your goal. Set one first.');
  boot({ plan: [], recipes: [{ ...chili, nutritionPerServing: null }], goal: { calories: 2000, proteinG: 1, carbsG: 1, fatG: 1 } });
  assert.equal(root.querySelector('#cook-plan').querySelector('#fill-why').textContent, 'None of your recipes has macros yet.');
});
