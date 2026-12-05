import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { allKeys, dynamicKeys, keysIn, pageKeys } from './i18n-keys.mjs';

// The Spanish table and i18n.js, the reader's language (Languages, LIFT
// superproject docs/superpowers/specs/2026-12-05-languages-design.md). Every
// other test runs in English; this one reads Spanish on purpose.

const es = JSON.parse(readFileSync('lift/i18n/es.json', 'utf8'));
const placeholders = (s) => [...new Set(String(s).match(/\{\w+\}/g) || [])].sort();

/** i18n.js in a sandbox of its own, as a page with no document: English until `use`. */
function i18n() {
  const box = {};
  vm.runInNewContext(readFileSync('lift/i18n.js', 'utf8'), box);
  return box.LiftI18n;
}

test('every word LIFT web says has a Spanish entry', () => {
  const { single, plural } = allKeys();
  const missing = [...single, ...dynamicKeys()].filter((k) => !es[k] || typeof es[k].text !== 'string');
  assert.deepEqual(missing, [], 'add these to lift/i18n/es.json');
  const missingPlural = [...plural].filter(([other]) => !es[other]
    || typeof es[other].one !== 'string' || typeof es[other].other !== 'string').map(([other]) => other);
  assert.deepEqual(missingPlural, [], 'a tn() entry needs "one" and "other"');
});

test('every Spanish entry is marked not reviewed until a tester has read it', () => {
  for (const [key, entry] of Object.entries(es)) {
    assert.equal(typeof entry.reviewed, 'boolean', key);
    assert.equal(entry.reviewed, false, `${key}: only a tester's OK marks an entry reviewed`);
  }
});

test('a translation keeps every placeholder its English has', () => {
  for (const [key, entry] of Object.entries(es)) {
    if (typeof entry.text === 'string') {
      assert.deepEqual(placeholders(entry.text), placeholders(key), key);
    } else {
      // A plural's own English forms: {count} may appear in one and not the other.
      const want = placeholders(key).filter((p) => p !== '{count}');
      for (const form of ['one', 'other']) {
        assert.deepEqual(placeholders(entry[form]).filter((p) => p !== '{count}'), want, `${key} (${form})`);
      }
    }
  }
});

test('the scan reads joined literals, plurals and the page', () => {
  const k = keysIn("t('a ' +\n  'b', x); tn('{count} set', '{count} sets', n); tc('Light', 'activity level'); s.t('no'); t(name)");
  assert.deepEqual(k.single, ['a b', 'Light (activity level)']);
  assert.deepEqual(k.plural, [{ one: '{count} set', other: '{count} sets' }]);
  assert.deepEqual(pageKeys('<head><title>x</title></head><body><p>Fuel &amp;\n  water</p>'
    + '<script>t("no")</script><input placeholder="Search"></body>'), ['Search', 'Fuel & water']);
});

test('Spanish is read from the table; a missing entry is English', () => {
  const L = i18n();
  assert.equal(L.t('Today'), 'Today');
  L.use('es', es);
  assert.equal(L.language(), 'es');
  assert.equal(L.t('Today'), 'Hoy');
  assert.equal(L.t('Delete {name}?', { name: 'Leg day' }), '¿Eliminar Leg day?');
  assert.equal(L.tn('{count} set', '{count} sets', 1), '1 serie');
  assert.equal(L.tn('{count} set', '{count} sets', 4), '4 series');
  assert.equal(L.t('Light'), 'Claro');
  assert.equal(L.tc('Light', 'activity level'), 'Ligera');
  assert.equal(L.t('Words nobody has translated'), 'Words nobody has translated');
  assert.equal(L.t('Ticked items you added are removed.'), 'Se quitan los artículos marcados que agregaste.');
});

test('a screen-level sentence reads in Spanish under es', () => {
  const L = i18n();
  L.use('es', es);
  const shim = { window: { LiftI18n: L } };
  new Function('window', readFileSync('lift/sides.js', 'utf8')).call(shim, shim.window);
  const S = shim.window.LiftSides;
  assert.equal(S.imbalanceLines(S.imbalance([100, 100, 100], [100, 100, 100])).headline, 'Lados parejos');
  const ahead = S.imbalanceLines(S.imbalance([80, 80, 80, 95, 95, 95], [100, 100, 100, 100, 100, 100]));
  assert.equal(ahead.headline, 'Derecha adelante por 5%');
  assert.equal(ahead.detail, 'Media del 1RM estimado de las últimas 3 sesiones de cada lado · la brecha se cierra');
  assert.equal(S.imbalanceLines(S.imbalance([100, 102], [120, 118])).detail,
    'Necesita 3 sesiones por lado · 2 izquierda, 2 derecha hasta ahora');
});

test('System follows the browser; a pick wins over it', () => {
  const L = i18n();
  assert.equal(L.resolve('system', ['es-MX', 'en-US']), 'es');
  assert.equal(L.resolve('system', ['fr-FR', 'en-US', 'es']), 'en');
  assert.equal(L.resolve('system', ['fr-FR']), 'en');
  assert.equal(L.resolve('system', []), 'en');
  assert.equal(L.resolve('en', ['es-US']), 'en');
  assert.equal(L.resolve('es', ['en-US']), 'es');
  assert.deepEqual([...L.CHOICES], ['system', 'en', 'es']);
  assert.equal(L.KEY, 'lift.language');
});

test('the page reads its language before anything else runs, and the shell caches it', () => {
  const html = readFileSync('lift/index.html', 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.includes('<script src="i18n.js"></script>'), 'i18n.js loads in <head>');
  assert.ok(html.includes('id="language-mode"'), 'Settings has the Language row');
  const sw = readFileSync('lift/sw.js', 'utf8');
  assert.ok(sw.includes("'/lift/i18n.js'") && sw.includes("'/lift/i18n/es.json'"));
  // index.html's words are translated before app.js draws anything a person typed.
  const app = readFileSync('lift/app.js', 'utf8');
  assert.ok(app.indexOf('LiftI18n.translatePage(document.body)') < app.indexOf('function render'));
});
