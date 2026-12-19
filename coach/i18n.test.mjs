import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { scriptKeys, scriptFiles, pageKeys } from './test-i18n-keys.mjs';

// Languages (LIFT superproject docs/superpowers/specs/2026-12-05-languages-
// design.md, glossary 2026-12-05-languages-glossary-es.md): every word Coach
// web says has a Spanish entry in i18n/es.json, keyed by its English, and the
// shared sentences use the glossary's Spanish word for word. Run from the repo
// root: node --test coach/*.test.mjs

const ES = JSON.parse(readFileSync('coach/i18n/es.json', 'utf8'));
const has = (key) => Object.prototype.hasOwnProperty.call(ES, key);
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/* index.html words that stay as written: product and data-set names, the
 * bookmarklet's own name, addresses, and the two placeholders that show the
 * ingredient parser's own (English, locale-invariant) format. */
const KEEP = new Set([
  'Coach', 'Send to Coach', 'OpenStreetMap', 'OpenFreeMap', 'MapLibre', 'Noto Sans',
  'Open Database License', 'kcal', '“LIFT log from …”',
  '<a id="bm-link" class="bookmarklet" draggable="true">Send to Coach</a>',
  'https://www.dugcanlift.com/coach/#1z…', 'you@example.com',
  'Creamy Tuscan Chicken\n\nIngredients:\n- 2 chicken breasts\n- 200 g spinach\n\nMethod:\n1. Sear the chicken\n\nServes 4',
  '500 g lean beef mince',
]);

/* ---------------- loading the modules the way the page does ---------------- */

function load(files, setup) {
  const win = {};
  if (setup) setup(win);
  files.forEach((file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win));
  return win;
}

/* Strings a table or a constant holds, said through t(value) where shown. */
function tableKeys() {
  const w = load(['sides.js', 'tape.js', 'dough.js', 'nutrients.js', 'route.js', 'fill-week-plan.js', 'plan-log.js',
    'add-all.js', 'printout.js', 'recipe-nutrition.js', 'cook/aisles.js']);
  const D = w.CoachDough;
  const keys = [
    ...w.CoachTape.SITES.map((s) => s.label),
    ...D.STYLES.map((s) => s.name),
    ...D.YEAST_TYPES.map((y) => y.name),
    ...D.FERMENTATIONS.flatMap((f) => [f.name, f.line, f.step]),
    ...Object.values(D.STEPS),
    ...Object.values(w.CoachNutrients.LABEL),
    ...w.CoachRoute.TYPES,
    ...w.CoachFillWeek.RULES,
    w.CoachPlanLog.FOOTER, w.CoachPlanLog.MEAL_NOTE, ...w.CoachPlanLog.MEAL_SLOTS,
    w.CoachAddAll.NO_INGREDIENTS,
    w.CoachPrintout.REMOVED_WORKOUT,
    w.CoachRecipeNutrition.ESTIMATED_SUFFIX, w.CoachRecipeNutrition.ESTIMATED_NOTE,
    ...Object.values(w.LiftAisles.TITLES),
  ];
  // LiftMap.copy, as app.js reads it (`words.x`, `LiftMap.copy.x`).
  const app = readFileSync('coach/app.js', 'utf8');
  const map = readFileSync('coach/map/map.js', 'utf8');
  const copy = map.slice(map.indexOf('var copy = Object.freeze({'), map.indexOf('});', map.indexOf('var copy')));
  const used = new Set([...app.matchAll(/(?:words|LiftMap\.copy)\.(\w+)/g)].map((m) => m[1]));
  used.forEach((name) => {
    const m = copy.match(new RegExp(`\\b${name}: (['"])((?:(?!\\1).)*)\\1`));
    assert.ok(m, `LiftMap.copy.${name}`);
    keys.push(m[2]);
  });
  return keys;
}

/* app.js and nutrients.js tables with no export: the labels in SIDE_CHOICES,
 * KIND_CHOICES, the set table's header and fields, the equipment chips, the
 * photo and paste notes, the bookmarklet note, the meal words, the weight
 * units, the nutrients' short labels. Each must still be a literal in the
 * source, so a renamed one fails here rather than silently showing English. */
const APP_TABLES = [
  'Both', 'L', 'R', 'Both sides', 'Left', 'Right',
  'Straight', 'Straight set', 'Drop', 'Drop set: no rest before it', 'Rest-pause', 'Rest-pause: a short pause before it',
  'Set', 'Reps', 'Side', 'Type', 'weight (lb)', 'reps',
  'Reading the photo…', "Couldn't read any text in that photo. Try a clearer or closer one.",
  'Check the numbers. A photo can misread them.',
  'Split on the headings in the text — check it read them right.',
  'The text labeled one section and this worked out the rest, so check the division.',
  'The text had no headings, so everything landed in Ingredients — cut any method steps out and paste them into Method.',
  'On a computer, drag it to your bookmarks bar.',
  'Breakfast', 'Lunch', 'Dinner', 'Snack', 'Grams', 'Ounces', 'Sat fat',
];
const EQUIPMENT = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Body Only', 'Kettlebells'];

/* ---------------- every string has an entry ---------------- */

test('every t() and tn() literal in Coach web has a Spanish entry', () => {
  const missing = scriptKeys().filter((k) => !has(k.key)).map((k) => `${k.file}: ${k.key}`);
  assert.deepEqual(missing, []);
});

test('a counted string has both Spanish forms', () => {
  scriptKeys().filter((k) => k.one != null).forEach((k) => {
    const e = ES[k.key];
    assert.ok(e && typeof e.one === 'string' && typeof e.other === 'string', `${k.file}: ${k.key}`);
  });
});

test('every word index.html writes has a Spanish entry, or is a name that stays', () => {
  const { text, attrs } = pageKeys();
  const words = [...text, ...attrs.map((a) => a.key)].filter((s) => /[A-Za-z]{2}/.test(s));
  assert.ok(words.length > 150, `read ${words.length} strings out of index.html`);
  assert.deepEqual(words.filter((s) => !KEEP.has(s) && !has(s)), []);
});

test('every table a screen says through t(value) has its entries', () => {
  const src = scriptFiles().map((f) => readFileSync(`coach/${f}`, 'utf8')).join('\n');
  APP_TABLES.forEach((s) => assert.ok(src.includes(`'${s}'`) || src.includes(`"${s}"`), `still in the source: ${s}`));
  const keys = [...tableKeys(), ...APP_TABLES, ...EQUIPMENT];
  assert.deepEqual(keys.filter((k) => !has(k)), []);
  // The chips are the library's lowercase equipment, title-cased.
  assert.ok(src.includes("const EQUIPMENT_FILTERS = ['barbell', 'dumbbell', 'machine', 'cable', 'body only', 'kettlebells'];"));
});

test('no entry is left over from a string that is gone', () => {
  const { text, attrs } = pageKeys();
  const known = new Set([...scriptKeys().map((k) => k.key), ...text, ...attrs.map((a) => a.key),
    ...tableKeys(), ...APP_TABLES, ...EQUIPMENT]);
  assert.deepEqual(Object.keys(ES).filter((k) => !known.has(k)), []);
});

test('every entry is marked for review and keeps its placeholders and markup', () => {
  Object.entries(ES).forEach(([key, e]) => {
    assert.equal(typeof e.reviewed, 'boolean', key);
    const forms = typeof e.text === 'string' ? [e.text] : [e.one, e.other];
    forms.forEach((form) => {
      assert.equal(typeof form, 'string', key);
      assert.ok(form.trim(), key);
      // A plural form may drop {n} ("Un cliente..."), never add a name.
      const want = placeholders(key);
      const got = placeholders(form);
      got.forEach((p) => assert.ok(want.includes(p) || p === 'n', `${key}: {${p}}`));
      if (typeof e.text === 'string') assert.deepEqual(got, want, key);
      const markup = /<\/?(?:a|b|strong|code|em|br)\b[^>]*>/g;
      assert.deepEqual(form.match(markup) || [], key.match(markup) || [], key);
    });
  });
});

/* ---------------- the glossary's shared sentences ---------------- */

test('the shared sentences are the glossary\'s Spanish, word for word', () => {
  const said = (key) => ES[key].text;
  assert.equal(said('not logged'), 'sin registrar');
  assert.equal(said('outside the log they sent'), 'fuera del registro que enviaron');
  assert.equal(said('Sides level'), 'Lados parejos');
  assert.equal(said('Right ahead by {pct}%'), 'Derecha adelante por {pct}%');
  assert.equal(said('Left ahead by {pct}%'), 'Izquierda adelante por {pct}%');
  assert.equal(said('Mean estimated 1RM of the last {min} sessions each'),
    'Media del 1RM estimado de las últimas {min} sesiones de cada lado');
  assert.equal(said('gap closing'), 'la brecha se cierra');
  assert.equal(said('gap widening'), 'la brecha se abre');
  assert.equal(said('gap steady'), 'la brecha se mantiene');
  assert.equal(said('Needs {min} sessions a side · {left} left, {right} right so far'),
    'Necesita {min} sesiones por lado · {left} izquierda, {right} derecha hasta ahora');
  assert.equal(said('L'), 'I');
  assert.equal(said('R'), 'D');
  assert.equal(said('drop'), 'descendente');
  assert.equal(said('rest-pause'), 'descanso-pausa');
  assert.equal(said('Superset {letter}'), 'Superserie {letter}');
  assert.equal(said('Circuit {letter}'), 'Circuito {letter}');
  assert.ok(ES["Their {n} logged days will be removed from this device{also}. Your recipes and workouts stay. A backup file you saved earlier still has them. This can't be undone."]
    .other.endsWith('Esto no se puede deshacer.'));
  assert.equal(said('That recipe link could not be read, so nothing was added. Open the recipe page and tap Send to Coach again.'),
    'No se pudo leer ese enlace de receta, así que no se agregó nada. Abre la página de la receta y toca Send to Coach otra vez.');
  assert.equal(said('That page has no recipe Coach can read. Copy the recipe text and use Paste a recipe instead.'),
    'Esa página no tiene una receta que Coach pueda leer. Copia el texto de la receta y usa Pegar una receta.');
  assert.equal(said('{value} of {goal}'), '{value} de {goal}');
  assert.equal(said('Protein {protein} · Carbs {carbs} · Fat {fat}'), 'Proteína {protein} · Carbohidratos {carbs} · Grasa {fat}');
  assert.equal(said('from {covered} of {all} meals'), 'de {covered} de {all} comidas');
  assert.equal(said('from {covered} of {foods} foods'), 'de {covered} de {foods} alimentos');
  assert.equal(said('Published {published} · checked {checked}'), 'Publicado {published} · revisado {checked}');
  assert.equal(said('Ticked items you added are removed.'), 'Se quitan los artículos marcados que agregaste.');
  assert.equal(said('Add a client first.'), 'Primero agrega un cliente.');
  assert.equal(said('Paste a recipe'), 'Pegar una receta');
  assert.equal(said('Print or save as PDF'), 'Imprimir o guardar como PDF');
  assert.equal(said('Clear ticks'), 'Quitar marcas');
  assert.equal(said('Pick all'), 'Elegir todo');
  // "Adherence", "missed" and "skipped" never reach a screen; nor does their Spanish.
  const all = JSON.stringify(ES).toLowerCase();
  ['adherencia', 'perdido', 'saltado', 'deberías'].forEach((w) => assert.ok(!all.includes(w), w));
});

/* ---------------- what a screen says ---------------- */

/* i18n.js with the Spanish table in place, then the modules after it, as
 * index.html loads them. */
function spanish() {
  const w = { navigator: { languages: ['en-US'] } };
  new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(w, w);
  w.CoachI18n.use('es', ES);
  ['sides.js'].forEach((f) => new Function('window', readFileSync(`coach/${f}`, 'utf8')).call(w, w));
  return w;
}

test('a screen-level sentence is Spanish under es', () => {
  const w = spanish();
  const S = w.CoachSides;
  assert.deepEqual(S.imbalanceLines({ enough: true, strong: null, percent: 0, trend: 'closing' }), {
    headline: 'Lados parejos',
    detail: 'Media del 1RM estimado de las últimas 3 sesiones de cada lado · la brecha se cierra',
  });
  assert.equal(S.imbalanceLines({ enough: true, strong: S.RIGHT, percent: 0.053, trend: null }).headline,
    'Derecha adelante por 5.3%');
  assert.equal(S.imbalanceLines({ enough: false, sessions: { left: 2, right: 2 } }).detail,
    'Necesita 3 sesiones por lado · 2 izquierda, 2 derecha hasta ahora');
  assert.equal(w.t('Remove this client'), 'Quitar este cliente');
});

test('English stays English, whatever table is loaded', () => {
  const w = {};
  new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(w, w);
  w.CoachI18n.use('en', ES);
  ['sides.js'].forEach((f) => new Function('window', readFileSync(`coach/${f}`, 'utf8')).call(w, w));
  assert.equal(w.CoachSides.imbalanceLines({ enough: true, strong: null, percent: 0, trend: 'steady' }).detail,
    'Mean estimated 1RM of the last 3 sessions each · gap steady');
  assert.equal(w.tn(1, '{n} set', '{n} sets'), '1 set');
  assert.equal(w.tn(2, '{n} set', '{n} sets'), '2 sets');
});

test('counts follow Spanish\'s own rule, and a missing entry shows its English', () => {
  const w = {};
  new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(w, w);
  w.CoachI18n.use('es', ES);
  assert.equal(w.tn(1, '{n} set', '{n} sets'), '1 serie');
  assert.equal(w.tn(0, '{n} set', '{n} sets'), '0 series');
  assert.equal(w.tn(3, '{n} set', '{n} sets'), '3 series');
  assert.equal(w.t('Not a string anyone wrote {x}', { x: 1 }), 'Not a string anyone wrote 1');
});

test('System takes the first browser language Coach has', () => {
  const w = {};
  new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(w, w);
  const { fromSystem, CHOICES } = w.CoachI18n;
  assert.deepEqual(CHOICES, ['system', 'en', 'es']);
  assert.equal(fromSystem(['es-MX', 'en-US']), 'es');
  assert.equal(fromSystem(['fr-FR', 'es-419']), 'es');
  assert.equal(fromSystem(['fr-FR', 'en-GB', 'es']), 'en');
  assert.equal(fromSystem(['de']), 'en');
  assert.equal(fromSystem([]), 'en');
});

test('the choice is this browser\'s, and Spanish is in the shell', () => {
  const store = { 'coach.language': 'es' };
  const w = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    navigator: { languages: ['en-US'] },
  };
  new Function('window', readFileSync('coach/i18n.js', 'utf8')).call(w, w);
  assert.equal(w.CoachI18n.choice(), 'es');
  assert.equal(w.CoachI18n.language(), 'es');
  assert.equal(w.CoachI18n.dateLocale(), 'es', 'a Spanish screen in an English browser says its dates in Spanish');

  const html = readFileSync('coach/index.html', 'utf8');
  const sw = readFileSync('coach/sw.js', 'utf8');
  assert.ok(html.indexOf('src="i18n.js"') > 0 && html.indexOf('src="i18n.js"') < html.indexOf('src="app.js"'));
  assert.ok(html.includes('id="language-mode"'));
  assert.ok(sw.includes("'/coach/i18n.js'"));
  assert.ok(sw.includes("'/coach/i18n/es.json'"));
  // Nothing about the language goes into a backup.
  assert.ok(!readFileSync('coach/app.js', 'utf8').includes('coach.language'));
});
