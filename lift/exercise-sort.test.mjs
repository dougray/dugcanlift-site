import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, memoryStorage } from './train-load.mjs';

const { LiftExerciseSort: S } = load('exercise-sort.js');
const lib = [
  { name: 'Barbell Squat', equipment: 'barbell' },
  { name: 'Lat Pulldown', equipment: 'cable' },
  { name: 'lat pulldown', equipment: 'machine' },
  { name: 'Arnold Press', equipment: 'dumbbell' },
  { name: 'Plank', equipment: 'body only' },
];
const day = (date, names) => ({ date, exercises: names.map(([name, equipment]) => ({ name, equipment, sets: [{ reps: 1 }] })) });
const log = [
  day('2026-12-01', [['Lat Pulldown', 'Cable'], ['Barbell Squat', 'Barbell']]),
  day('2026-12-03', [['Barbell Squat', ' Barbell ']]),
  day('2026-12-05', [['Plank', 'Body Only']]),
  day('2026-12-05', [['Plank', 'Body Only']]),
];
const names = (list) => list.map((x) => `${x.name}|${x.equipment}`);
const sortBy = (mode) => names(S.sort(lib, mode, S.history(log), (x) => x.name, (x) => x.equipment));

test('Recent: newest day first, never-done after in library order', () => {
  assert.deepEqual(sortBy('recent'), ['Plank|body only', 'Barbell Squat|barbell', 'Lat Pulldown|cable',
    'lat pulldown|machine', 'Arnold Press|dumbbell']);
});

test('Most done: distinct days, ties by recent', () => {
  // Squat 2 days; Plank 1 day (twice on one day), newer than Pulldown's 1.
  assert.deepEqual(sortBy('most'), ['Barbell Squat|barbell', 'Plank|body only', 'Lat Pulldown|cable',
    'lat pulldown|machine', 'Arnold Press|dumbbell']);
});

test('A to Z: name, case-insensitive, then equipment', () => {
  assert.deepEqual(sortBy('az'), ['Arnold Press|dumbbell', 'Barbell Squat|barbell', 'Lat Pulldown|cable',
    'lat pulldown|machine', 'Plank|body only']);
});

test('a lift is name and equipment, trimmed and lowercased, so a routine-started lift counts', () => {
  const h = S.history([day('2026-12-07', [['  Arnold Press ', 'Dumbbell']])]);
  assert.equal(h.get('arnold press|dumbbell').last, '2026-12-07');
});

test('the choice is kept, Recent as no key', () => {
  const s = memoryStorage();
  assert.equal(S.load(s), 'recent');
  S.save('az', s);
  assert.equal(S.load(s), 'az');
  S.save('recent', s);
  assert.equal(s.has(S.KEY), false);
});
