// A drink's amount can be corrected: `food[].amountMl` (coach/BACKUP-FORMAT.md).
// Logged from a per-100 ml product, edited by new over old like a weighed entry,
// written and read by the backup, and absent where the format says absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

await import('./food-amount.js');
await import('./barcode-food.js');
await import('./backup.js');
const A = globalThis.FoodAmount;
const B = globalThis.LiftBarcodeFood;
const K = globalThis.LiftBackup;

const OZ = 29.5735295625;
const cola100 = { calories: 42, proteinG: 0, carbsG: 10.6, fatG: 0, sodiumMg: 4.2 };
const poured = (amount, unitKey = 'g') => B.entry({ name: 'Cola', per100: cola100, amount, perMilliliter: true, unitKey });
const logged = (amount, unitKey) => ({ id: 'd1', date: '2026-12-01', loggedAt: 1, meal: 'SNACK', ...poured(amount, unitKey) });

test('a drink is logged with its volume in milliliters, servings 1 and totals', () => {
  const e = poured(355);
  assert.equal(e.amountMl, 355);
  assert.equal(e.servings, 1);
  assert.equal('amountGrams' in e, false);
  assert.deepEqual([e.calories, e.carbsG], [149, 38]);
  assert.equal(e.name, 'Cola, 355 ml');
});

test('a drink typed in fluid ounces is stored in milliliters, whatever the person sees', () => {
  const e = poured(12 * OZ, 'oz');
  assert.ok(Math.abs(e.amountMl - 354.88) < 0.01);
  assert.equal(e.name, 'Cola, 12 fl oz');
});

test('a food is logged as before, with no amountMl', () => {
  const e = B.entry({ name: 'Oats', per100: cola100, amount: 50, perMilliliter: false, unitKey: 'g' });
  assert.equal(e.amountGrams, 50);
  assert.equal('amountMl' in e, false);
});

test('only an entry the format describes is a drink', () => {
  assert.equal(A.isDrink(logged(250)), true);
  for (const bad of [
    { ...logged(250), amountGrams: 250 },    // never beside amountGrams
    { ...logged(250), servings: 2 },         // totals are for one serving
    { ...logged(250), amountMl: 0 },
    { ...logged(250), amountMl: -5 },
    { ...logged(250), amountMl: null },
    { ...logged(250), amountMl: '250' },
    { ...logged(250), amountMl: NaN },
    { ...logged(250), amountMl: Infinity },
  ]) {
    assert.equal(A.isDrink(bad), false, JSON.stringify(bad));
  }
  // A drink logged before the field has none, and stays as it is.
  const old = { id: 'o', name: 'Cola, 355 ml', servings: 1, calories: 149 };
  assert.equal(A.isDrink(old), false);
  assert.equal(A.baseAmount(old), 0);
  assert.equal(A.amountText(old, 'g'), '');
});

test('the amount reads in the person\'s unit, unless the name already says it', () => {
  assert.equal(A.amountText(logged(355), 'g'), '', 'the name has it');
  assert.equal(A.amountText({ ...logged(355), name: 'Cola' }, 'g'), '355 ml');
  assert.equal(A.amountText({ ...logged(355), name: 'Cola' }, 'oz'), '12 fl oz');
  // A name that carries a different volume does not count as carrying this one.
  assert.equal(A.amountText({ ...logged(355), name: 'Cola, 500 ml' }, 'g'), '355 ml');
  assert.equal(A.nameCarriesAmount(logged(12 * OZ, 'oz')), true);
  assert.equal(A.nameCarriesAmount({ name: 'Cola, 12 fl oz', amountMl: 355 }), true, 'a 355 ml can and a 12 fl oz can are the same can');
});

test('editing the amount rescales every figure by new over old', () => {
  const e = logged(250);
  const typed = { calories: 42, proteinG: 0, fatG: 0, carbsG: 11, fiberG: null };
  const ml = A.editedMilliliters(e, '500', 'g');
  assert.equal(ml, 500);
  const out = A.editWeighed(e, typed, ml);
  assert.equal(out.calories, e.calories * 2);
  assert.equal(out.carbsG, e.carbsG * 2);
  // Down by half again, from the doubled one, lands back.
  const doubled = { ...e, ...out, amountMl: ml };
  assert.equal(A.editWeighed(doubled, { ...typed, calories: A.per100From(doubled).calories, carbsG: A.per100From(doubled).carbsG }, 250).calories, e.calories);
});

test('saving a drink untouched changes nothing, in either unit', () => {
  for (const unitKey of ['g', 'oz']) {
    const e = logged(12 * OZ, unitKey);
    const shown = A.trim(A.DRINK_UNITS[unitKey].fromBase(e.amountMl));
    const ml = A.editedMilliliters(e, shown, unitKey);
    assert.equal(ml, e.amountMl, `${unitKey}: the same volume, not 12 fl oz re-converted`);
    const p = A.per100From(e);
    const out = A.editWeighed(e, { ...p }, ml);
    assert.deepEqual([out.calories, out.proteinG, out.carbsG], [e.calories, e.proteinG, e.carbsG]);
  }
});

test('a figure the person typed is per 100 ml; one left alone scales from its own total', () => {
  const e = logged(355);
  const p = A.per100From(e);
  const out = A.editWeighed(e, { ...p, calories: 50 }, 200);
  assert.equal(out.calories, Math.round(50 * 200 / 100));
  assert.equal(out.carbsG, Math.round(e.carbsG * 200 / 355));
});

test('blank stays blank and an empty amount or calories refuses the save', () => {
  const e = logged(355);
  const p = A.per100From(e);
  assert.equal(A.editWeighed(e, { ...p, calories: null }, 355), null);
  assert.equal(A.editedMilliliters(e, '', 'g'), null);
  assert.equal(A.editedMilliliters(e, '0', 'g'), null);
  assert.equal(A.editedMilliliters(e, 'abc', 'g'), null);
  assert.equal(A.editWeighed(e, p, 0), null);
  assert.equal(A.per100From({ ...e, fiberG: undefined }).fiberG, null, 'fiber was never there');
});

test('the name follows the volume it ends in', () => {
  assert.equal(A.stripAmount('Cola, 355 ml'), 'Cola');
  assert.equal(A.stripAmount('Cola, 12 fl oz'), 'Cola');
  assert.equal(A.stripAmount('Cola (Acme), 8.5 fl oz'), 'Cola (Acme)');
  // Only the one trailing amount, and a product's own words stay.
  assert.equal(A.stripAmount('Coke, 12 fl oz (Coca-Cola), 355 ml'), 'Coke, 12 fl oz (Coca-Cola)');
  assert.equal(A.stripAmount('Cola'), 'Cola');
  assert.equal(A.drinkName('Cola', 500, 'g'), 'Cola, 500 ml');
  assert.equal(A.drinkName('Cola', 500, 'oz'), 'Cola, 16.9 fl oz');
});

test('the amount in a unit round trips through the form text', () => {
  assert.equal(A.drinkAmountText(250, 'g'), '250 ml');
  assert.equal(A.drinkAmountText(250, 'oz'), '8.5 fl oz');
  assert.equal(A.DRINK_UNITS.oz.toBase(8.5), 8.5 * OZ);
});

/* ----- the backup ----- */

// What a restore does with the file's food, in app.js's order.
const restore = (file, held = []) => {
  const arriving = K.foodAmountMl(K.foodFromIos(K.foodWithIosDetails((file.data.food || []).filter(Boolean), file.ext), held, file.ext));
  K.addMissing(held, arriving);
  return held;
};
const file = (food, ext) => JSON.parse(JSON.stringify({ v: 1, app: 'lift', data: { food }, ext }));

test('a backup round trip keeps amountMl, and a drink without it still has none', () => {
  const withMl = logged(355);
  const without = { id: 'old', name: 'Cola, 355 ml', servings: 1, calories: 149, date: '2026-12-01', loggedAt: 2, meal: 'SNACK' };
  const weighed = { id: 'w', ...B.entry({ name: 'Oats', per100: cola100, amount: 50, perMilliliter: false, unitKey: 'g' }), date: '2026-12-01', loggedAt: 3, meal: 'SNACK' };
  const written = JSON.parse(JSON.stringify(K.foodAmountMl([withMl, without, weighed])));
  assert.equal(written[0].amountMl, 355);
  assert.equal('amountMl' in written[1], false, 'never 0 or null');
  assert.equal('amountMl' in written[2], false);
  const back = restore(file(written));
  assert.deepEqual(back, [withMl, without, weighed]);
  assert.equal(back[0].amountMl, 355);
});

test('an invalid amountMl is left out on the way in and on the way out, the entry kept', () => {
  const bad = [
    { id: 'a', servings: 1, calories: 1, amountMl: 0 },
    { id: 'b', servings: 1, calories: 1, amountMl: null },
    { id: 'c', servings: 1, calories: 1, amountMl: '250' },
    { id: 'd', servings: 1, calories: 1, amountMl: -1 },
    { id: 'e', servings: 1, calories: 1, amountMl: 250, amountGrams: 250 },
    { id: 'f', servings: 2, calories: 1, amountMl: 250 },
    { id: 'g', servings: 1, calories: 1, amountMl: 'x' },
  ];
  const before = JSON.stringify(bad);
  for (const list of [K.foodAmountMl(bad), restore(file(bad))]) {
    assert.deepEqual(list.map((e) => e.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.ok(list.every((e) => !('amountMl' in e)), JSON.stringify(list));
  }
  assert.equal(JSON.stringify(bad), before, 'the arriving records are not changed');
  assert.equal(K.foodAmountMl(bad)[4].amountGrams, 250, 'the weight stays');
});

test('a valid record is passed through as it is, and null food is nothing', () => {
  const e = { id: 'a', servings: 1, amountMl: 250.5 };
  assert.equal(K.foodAmountMl([e])[0], e);
  assert.deepEqual(K.foodAmountMl(undefined), []);
});

test('an iPhone file with amountMl restores it, beside quantity and servingUnit in ext', () => {
  const phone = file(
    [{ id: 'AAAA0000-0000-4000-8000-000000000001', name: 'Cola', servings: 1, calories: 150, amountMl: 355,
       date: '2026-12-01', loggedAt: 5, meal: 'SNACK' }],
    { ios: { food: { 'AAAA0000-0000-4000-8000-000000000001': { quantity: 12, servingUnit: 'fl oz' } } } });
  const back = restore(phone);
  assert.equal(back[0].amountMl, 355);
  assert.equal(back[0].servings, 1);
  assert.equal(A.isDrink(back[0]), true);
  // The name has no volume, so the amount is shown from the field.
  assert.equal(A.amountText(back[0], 'oz'), '12 fl oz');
  // And it is on the way back out, unchanged.
  assert.equal(K.foodAmountMl(back)[0].amountMl, 355);
});

test('an older iPhone drink with servings as its amount is still one serving, with no volume', () => {
  const fixture = JSON.parse(readFileSync('lift/fixtures/ios-backup-servings.json', 'utf8'));
  const back = restore(fixture);
  const cola = back.find((e) => e.name === 'Cola');
  assert.equal(cola.servings, 1);
  assert.equal('amountMl' in cola, false);
});

test('restoring never overwrites a drink already here, and an older file never removes its volume', () => {
  const here = [logged(500)];
  const older = file([{ ...logged(500) }, { id: 'D1', name: 'Cola, 355 ml', servings: 1, calories: 149 }]);
  restore(older, here);
  assert.equal(here.length, 1, 'same id in another case is the same record');
  assert.equal(here[0].amountMl, 500);
});

test('a file from a build that never knew the field restores and exports unchanged', () => {
  const food = [{ id: 'x', name: 'Rice', servings: 1, calories: 200, amountGrams: 150, date: '2026-12-01', loggedAt: 9, meal: 'LUNCH' }];
  const back = restore(file(food));
  assert.deepEqual(back, food);
  assert.deepEqual(K.foodAmountMl(back), food);
});

test('a weighed name follows a corrected weight', () => {
  const oats = { name: 'Oats, 40 g', servings: 1, amountGrams: 40 };
  assert.equal(A.savedName(oats, 'Oats', 80, 'g'), 'Oats, 80 g');
  assert.equal(A.savedName(oats, 'Oats', 2 * A.GRAMS_PER_OUNCE, 'oz'), 'Oats, 2 oz');
  assert.equal(A.savedName({ ...oats, name: 'Oats, 1.4 oz' }, 'Oats', 80, 'g'), 'Oats, 80 g');
  assert.equal(A.savedName(oats, 'Porridge', 80, 'g'), 'Porridge, 80 g');
  assert.equal(A.savedName(oats, 'Oats', 40, 'oz'), 'Oats, 40 g', 'untouched stays as it was');
});

test('a size that is not the amount logged is part of the name', () => {
  const bar = { name: 'Bar, 60 g', servings: 1, amountGrams: 30 };
  assert.equal(A.nameCarriesAmount(bar), false);
  assert.equal(A.savedName(bar, 'Bar, 60 g', 45, 'g'), 'Bar, 60 g');
  // A volume is not a weight, nor a weight a volume.
  assert.equal(A.nameCarriesAmount({ name: 'Ice pop, 12 fl oz', amountGrams: 355 }), false);
  assert.equal(A.nameCarriesAmount({ name: 'Cola, 355 g', amountMl: 355 }), false);
  assert.equal(A.savedName({ name: 'Rice', servings: 2 }, 'Rice', undefined, 'g'), 'Rice');
});
