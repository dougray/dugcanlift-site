import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { load, memoryStorage, kitFixture } from './train-load.mjs';

const { LiftSplitPicks: S } = load('split-picks.js');
const file = kitFixture('splits.json', 'splits.sha256');
const cases = kitFixture('fixtures/split-picks-cases.json', 'fixtures/split-picks-cases.sha256');

test('every split-pick case', () => {
  const list = S.splits(file);
  for (const c of cases.cases) assert.deepEqual(S.fitting(list, c.days, c.notOwned).map((s) => s.folder), c.expect, c.id);
});

test('needs are derived from the routines, and the rest fit any week', () => {
  const full = S.splits(file).find((s) => s.folder === 'Bodyweight Full Body');
  assert.deepEqual(full.needs, ['body only']);
  assert.deepEqual(S.otherFolders(file), ['Mobility & Recovery', 'Running']);
});

test('days a week: 3 unless chosen, 2 to 6 only', () => {
  const s = memoryStorage();
  assert.equal(S.days(s), 3);
  S.setDays(5, s);
  assert.equal(S.days(s), 5);
  S.setDays(9, s);
  assert.equal(S.days(s), 5);
  assert.equal(S.addText(3), 'Add these 3 routines');
});

test('every exercise in splits.json is in the exercise library, name and equipment', () => {
  const lib = JSON.parse(readFileSync('lift/exercises.json', 'utf8'));
  const known = new Set(lib.exercises.map(([name, , eq]) => `${name}|${lib.equipment[eq] || ''}`.toLowerCase()));
  for (const r of file.routines) {
    for (const e of r.exercises) assert.ok(known.has(`${e.name}|${e.equipment || ''}`.toLowerCase()), `${e.name} (${e.equipment})`);
  }
});
