import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, memoryStorage, kitFixture } from './train-load.mjs';

const { LiftEffort: E } = load('train-numbers.js', 'effort.js');
const cases = kitFixture('fixtures/effort-cases.json', 'fixtures/effort-cases.sha256');

test('labels are the fixture\'s', () => {
  assert.equal(E.label('rpe'), cases.labels.rpe);
  assert.equal(E.label('rir'), cases.labels.rir);
});

test('every display case', () => {
  for (const c of cases.display) {
    assert.equal(E.text(c.rpe, c.scale), c.text, `text ${c.rpe} ${c.scale}`);
    assert.equal(E.inline(c.rpe, c.scale), c.inline, `inline ${c.rpe} ${c.scale}`);
    assert.equal(E.labeled(c.rpe, c.scale), c.labeled, `labeled ${c.rpe} ${c.scale}`);
  }
});

test('every typed case: a typed RIR stores RPE', () => {
  for (const c of cases.typed) assert.equal(E.rpe(c.typed, c.scale), c.expect, `${c.typed} ${c.scale}`);
});

test('the setting is off until turned on, and stored only while on', () => {
  const s = memoryStorage();
  assert.equal(E.scale(s), 'rpe');
  E.setScale('rir', s);
  assert.equal(E.scale(s), 'rir');
  E.setScale('rpe', s);
  assert.equal(s.has(E.KEY), false);
});
