import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

await import('./barcode.js');
const B = globalThis.LiftBarcode;

const bytes = readFileSync(new URL('./fixtures/barcodes.json', import.meta.url));
const cases = JSON.parse(bytes);

test('the fixture is the kit\'s bytes', () => {
  const pinned = readFileSync(new URL('./fixtures/barcodes.sha256', import.meta.url), 'utf8').trim().split(/\s+/)[0];
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pinned);
});

test('valid codes normalize', () => {
  for (const c of cases.valid) assert.equal(B.read(c.raw)?.code, c.normalised, c.note);
});

test('invalid codes did not scan cleanly', () => {
  for (const c of cases.invalid) assert.equal(B.read(c.raw), null, c.note);
});

test('UPC-E expands only when the scanner says UPC-E', () => {
  for (const c of cases.upce) assert.equal(B.read(c.raw, 'upce')?.code, c.normalised, c.note);
});

test('a typed barcode is 8 to 14 digits that check out; anything else is a name', () => {
  assert.equal(B.typed('049000000443')?.code, '49000000443');
  assert.equal(B.typed('0 49000 00044 3')?.code, '49000000443');
  assert.equal(B.typed('049000000444'), null);
  assert.equal(B.typed('cheerios 123'), null);
  assert.equal(B.typed('1234'), null);
  assert.equal(B.typed('00000000'), null);
});
