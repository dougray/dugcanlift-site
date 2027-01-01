import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Effort as RPE or RIR, against the kit's shared fixture (dugcanlift-kit
// data/effort-cases.json, copied here unchanged with its .sha256). Never
// regenerate the fixture from this code. Spec: LIFT superproject
// docs/superpowers/specs/2026-12-02-train-from-alpha-progression-design.md,
// rule 4 and item 27. Run from the repo root: node --test coach/*.test.mjs

// Loaded the way the browser loads them, in index.html's order.
const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['dough.js', 'effort.js', 'sides.js', 'prescriptions.js', 'route.js', 'nutrients.js',
  'share-import.js', 'plan-log.js'].forEach(load);
const E = win.CoachEffort;
const P = win.CoachPrescriptions;
const L = win.CoachPlanLog;

const FIXTURE = 'effort-cases';
const fixture = JSON.parse(readFileSync(`coach/fixtures/${FIXTURE}.json`, 'utf8'));

/* ---------------- the fixture ---------------- */

test(`${FIXTURE}.json is the kit's bytes`, () => {
  const pinned = readFileSync(`coach/fixtures/${FIXTURE}.sha256`, 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/, `${FIXTURE}.sha256 should be one bare sha256`);
  const actual = createHash('sha256').update(readFileSync(`coach/fixtures/${FIXTURE}.json`)).digest('hex');
  assert.equal(actual, pinned,
    `${FIXTURE}.json is not the kit's copy: copy it and its .sha256 from dugcanlift-kit data/ together`);
});

test('the fixture holds the spec\'s cases', () => {
  const rpes = new Set(fixture.display.map((c) => c.rpe));
  [10, 8, 8.5, 6, 0, 7.3, 10.5, -1].forEach((v) => assert.ok(rpes.has(v), `no display case for ${v}`));
  const typed = new Set(fixture.typed.map((c) => c.typed));
  [0, 2, 2.5, 11].forEach((v) => assert.ok(typed.has(v), `no typed case for ${v}`));
});

test('labels', () => {
  Object.entries(fixture.labels).forEach(([scale, expected]) => assert.equal(E.label(scale), expected));
});

fixture.display.forEach((c) => {
  test(`display ${c.rpe} as ${c.scale}`, () => {
    assert.equal(E.text(c.rpe, c.scale), c.text);
    assert.equal(E.inline(c.rpe, c.scale), c.inline);
    assert.equal(E.labeled(c.rpe, c.scale), c.labeled);
  });
});

fixture.typed.forEach((c) => {
  test(`typed ${c.typed} as ${c.scale} stores ${c.expect}`, () => {
    assert.equal(E.rpe(c.typed, c.scale), c.expect);
  });
});

test('a value that is not a number is refused, like any invalid number', () => {
  [NaN, Infinity, null, undefined, '8'].forEach((v) => assert.equal(E.rpe(v, 'rir'), null, String(v)));
});

/* ---------------- the coach's setting ---------------- */

test('the scale is RPE unless it is exactly rir', () => {
  E.setScale(undefined);
  assert.equal(E.scale(), 'rpe');
  E.setScale('rir');
  assert.equal(E.scale(), 'rir');
  ['RIR', 'yes', true, null, 'rpe'].forEach((v) => {
    E.setScale(v);
    assert.equal(E.scale(), 'rpe', String(v));
  });
});

/* ---------------- every RPE text goes through it ---------------- */

const withScale = (scale, fn) => {
  E.setScale(scale);
  try { return fn(); } finally { E.setScale('rpe'); }
};

test('a prescribed set reads @8 as RPE and RIR 2 as RIR, and never changes the number', () => {
  const set = { weightLb: 225, reps: 5, rpe: 8, durationSec: null, distanceM: null };
  assert.equal(P.prescriptionText(set), '225 × 5 · @8');
  assert.equal(withScale('rir', () => P.prescriptionText(set)), '225 × 5 · RIR 2');
  assert.equal(set.rpe, 8, 'the stored value is RPE, whatever the screen says');
  assert.equal(withScale('rir', () => P.prescriptionText({ ...set, rpe: 7.3 })), '225 × 5 · RIR 2.7');
});

test('an RPE outside 0 to 10 keeps its RPE text under RIR', () => {
  assert.equal(withScale('rir', () => P.prescriptionText({ weightLb: 100, reps: 3, rpe: 10.5 })), '100 × 3 · @10.5');
});

test('Booked reads the asked and the logged set through the same scale', () => {
  const set = { weightLb: 185, reps: 8, rpe: 8.5 };
  assert.equal(L.setText(set, 'lb'), '185 × 8 · @8.5');
  assert.equal(withScale('rir', () => L.setText(set, 'lb')), '185 × 8 · RIR 1.5');
  assert.equal(withScale('rir', () => L.spokenSetText(set, 'lb')), '185 by 8, RIR 1.5');
});

test('no RPE text in this app is written by hand', () => {
  // `@` + an rpe anywhere but effort.js would print RPE under an RIR setting.
  ['app.js', 'prescriptions.js', 'plan-log.js', 'printout.js'].forEach((file) => {
    const src = readFileSync(`coach/${file}`, 'utf8');
    assert.doesNotMatch(src, /['`]@['`$]|'@' \+|`@\$\{/, `${file} writes "@" + an RPE itself`);
  });
});

test('the template editor labels and reads its effort field through the scale', () => {
  const src = readFileSync('coach/app.js', 'utf8');
  assert.doesNotMatch(src, /\['rpe', '0\.5', 'RPE'\]/, 'the field is still named RPE whatever the setting');
  assert.match(src, /CoachEffort\.label\(/);
  assert.match(src, /CoachEffort\.rpe\(/, 'a typed RIR must be stored as 10 - RIR');
});

test('Connect has the toggle, with the words', () => {
  const html = readFileSync('coach/index.html', 'utf8').replace(/\s+/g, ' ');
  assert.match(html, /Show effort as RIR/);
  assert.match(html, /RIR is reps in reserve: how many more they could have done\./);
});

test('effort.js loads after dough.js and before everything that prints an RPE', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  const at = (f) => html.indexOf(`<script src="${f}"></script>`);
  assert.ok(at('effort.js') > 0, 'effort.js is not in index.html');
  assert.ok(at('dough.js') < at('effort.js'));
  ['prescriptions.js', 'plan-log.js', 'printout.js', 'app.js'].forEach((f) => assert.ok(at('effort.js') < at(f), f));
  assert.ok(readFileSync('coach/sw.js', 'utf8').includes("'/coach/effort.js'"), 'effort.js is not in the shell');
});
