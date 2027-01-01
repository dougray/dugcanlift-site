import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('./food-amount.js');
await import('./barcode-food.js');
const B = globalThis.LiftBarcodeFood;

const per100 = { calories: 42, proteinG: 0, carbsG: 10.6, fatG: 0, sodiumMg: 4.2 };

test('a food is asked in grams or ounces, a drink in ml or fl oz', () => {
  assert.equal(B.unit('g', false).abbreviation, 'g');
  assert.equal(B.unit('oz', false).abbreviation, 'oz');
  assert.equal(B.unit('g', true).abbreviation, 'ml');
  assert.equal(B.unit('oz', true).abbreviation, 'fl oz');
  assert.ok(Math.abs(B.unit('oz', true).toBase(12) - 354.88) < 0.01);
});

test('a drink is logged with its amount in the name and no weight', () => {
  const entry = B.entry({ name: 'Cola', per100, amount: 355, perMilliliter: true, unitKey: 'g' });
  assert.equal(entry.name, 'Cola, 355 ml');
  assert.equal(entry.servings, 1);
  assert.equal('amountGrams' in entry, false);
  assert.deepEqual([entry.calories, entry.carbsG, entry.sodiumMg], [149, 38, 15]);
});

test('a food is logged by weight, like any weighed entry', () => {
  const entry = B.entry({ name: 'Oats', per100, amount: 50, perMilliliter: false, unitKey: 'g' });
  assert.deepEqual([entry.name, entry.amountGrams, entry.calories, entry.fiberG], ['Oats', 50, 21, 0]);
  assert.equal('saturatedFatG' in entry, false);
  assert.equal(B.entry({ name: 'Oats', per100, amount: 0, perMilliliter: false, unitKey: 'g' }), null);
});

test('remembering needs the four macros; blank is left out, never zero', () => {
  const typed = { calories: 100, proteinG: 1, carbsG: 2, fatG: 0, fiberG: null, saturatedFatG: null, sugarG: 3, sodiumMg: null };
  assert.deepEqual(B.per100FromTyped(typed), { calories: 100, proteinG: 1, carbsG: 2, fatG: 0, sugarG: 3 });
  assert.equal(B.per100FromTyped({ ...typed, proteinG: null }), null);
  assert.equal(B.per100FromTyped({ ...typed, calories: -1 }), null);
});

test('names carry the brand, and the source line carries the month', () => {
  assert.equal(B.displayName('Oats', 'Acme'), 'Oats (Acme)');
  assert.equal(B.displayName('Oats', null), 'Oats');
  assert.equal(B.month('2026-10-29', 'en-US'), 'October 2026');
});
