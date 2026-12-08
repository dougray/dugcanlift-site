import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('./barcode.js');
await import('./remembered.js');
await import('./backup.js');
const R = globalThis.LiftRemembered;
const Backup = globalThis.LiftBackup;

const per100 = { calories: 375, proteinG: 12.5, carbsG: 73.5, fatG: 6.7 };
const row = (over = {}) => ({ code: '36000291452', name: 'Oats', per100g: per100, rememberedAt: 10, updatedAt: 20, ...over });

test('a row is read by the backup format\'s rules', () => {
  const [food] = R.rows([row({ code: '0036000291452', brand: ' Acme ', servingGrams: 28, per100g: { ...per100, sodiumMg: -1, sugarG: 'x', fiberG: 0 } })]);
  assert.deepEqual(food, {
    code: '36000291452', name: 'Oats', brand: 'Acme', per100g: { ...per100, fiberG: 0 },
    servingGrams: 28, rememberedAt: 10, updatedAt: 20,
  });
});

test('rows that cannot be a food are skipped, never fatal', () => {
  const junk = [null, 5, row({ code: '36000291453' }), row({ code: '00000000' }), row({ code: 36000291452 }),
    row({ name: '  ' }), row({ per100g: { ...per100, fatG: undefined } }), row({ per100g: { ...per100, calories: -1 } })];
  assert.deepEqual(R.rows(junk), []);
  assert.deepEqual(R.rows('nonsense'), []);
});

test('a bad date is the oldest; rememberedAt falls back to updatedAt', () => {
  assert.equal(R.rows([row({ updatedAt: 1e17 })])[0].updatedAt, 0);
  assert.equal(R.rows([row({ rememberedAt: 'x' })])[0].rememberedAt, 20);
});

test('merge is by code, newest wins, a tie keeps this device\'s, and the newer replaces the whole food', () => {
  const device = R.rows([row({ brand: 'Acme' })]);
  assert.equal(R.merge(device, R.rows([row({ name: 'Older', updatedAt: 19 })]))[0].name, 'Oats');
  assert.equal(R.merge(device, R.rows([row({ name: 'Same' })]))[0].name, 'Oats');
  const newer = R.merge(device, R.rows([row({ name: 'Newer', updatedAt: 21 })]));
  assert.equal(newer.length, 1);
  assert.equal(newer[0].name, 'Newer');
  assert.equal(newer[0].brand, undefined);
});

test('a correction keeps when it was first remembered, its brand and its serving', () => {
  const first = R.remember([], { code: '36000291452', name: 'Oats', per100g: per100, servingGrams: 28, now: 100 });
  const held = [{ ...first[0], brand: 'Acme' }];
  const [again] = R.remember(held, { code: '36000291452', name: 'Oat rings', per100g: per100, now: 200 });
  assert.deepEqual([again.name, again.brand, again.servingGrams, again.rememberedAt, again.updatedAt],
    ['Oat rings', 'Acme', 28, 100, 200]);
  assert.deepEqual(R.forget([again], '36000291452'), []);
  assert.equal(R.find([again], '36000291452'), again);
  assert.equal(R.find([again], '1'), null);
});

test('backups carry them only when there are some, and never as a preserved unknown section', () => {
  assert.equal('rememberedBarcodes' in Backup.buildData({}, { rememberedBarcodes: [row()] }), false);
  assert.deepEqual(Backup.buildData({ rememberedBarcodes: R.rows([row()]) }, {}).rememberedBarcodes.length, 1);
  assert.deepEqual(Backup.unknownSections({ rememberedBarcodes: [row()] }), {});
});
