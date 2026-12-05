import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, kitFixture } from './train-load.mjs';

const { LiftPersonalBests: B } = load('train-numbers.js', 'personal-bests.js');
const cases = kitFixture('fixtures/personal-bests-cases.json', 'fixtures/personal-bests-cases.sha256');

test('every records case', () => {
  for (const c of cases.cases) assert.deepEqual(B.results(c.lifts, c.unit), c.expect, c.id);
});

const w = (id, date, startedAt, exercises) => ({ id, date, startedAt, exercises });
const ex = (name, sets, equipment = 'Barbell') => ({ id: name + Math.random(), name, equipment, sets });

test('the log becomes the day\'s lifts: pooled sessions, sides apart, earlier days by date', () => {
  const log = [
    w('a', '2026-12-01', 1, [ex('Bench Press', [{ weightLb: 215, reps: 5 }])]),
    w('b', '2026-12-03', 3, [ex('Bench Press', [{ weightLb: 45, reps: 10, warmup: true }, { weightLb: 225, reps: 5 }])]),
    w('c', '2026-12-03', 2, [ex('Lunge', [{ weightLb: 40, reps: 10, side: 'left' }, { weightLb: 40, reps: 8, side: 'right' }], 'Dumbbell')]),
    w('d', '2026-11-20', 0, [ex('Lunge', [{ weightLb: 40, reps: 8, side: 'left' }, { weightLb: 40, reps: 8, side: 'right' }], 'Dumbbell')]),
    w('e', '2026-12-05', 5, [ex('Bench Press', [{ weightLb: 300, reps: 1 }])]),
  ];
  const lifts = B.liftsOn('2026-12-03', log);
  assert.deepEqual(lifts.map((l) => l.title),
    ['Lunge (Dumbbell) · Left', 'Lunge (Dumbbell) · Right', 'Bench Press (Barbell)']);
  const out = B.results(lifts, 'lb');
  assert.deepEqual(out, [
    { title: 'Lunge (Dumbbell) · Left', lines: ['Most reps at 40 lb: 10 (was 8)', 'Most volume: 400 lb (was 320 lb)'] },
    { title: 'Bench Press (Barbell)', lines: ['Heaviest: 225 lb (was 215 lb)', 'Most volume: 1,125 lb (was 1,075 lb)'] },
  ]);
});

test('a first session says nothing, and nothing is stored', () => {
  const log = [w('a', '2026-12-01', 1, [ex('Squat', [{ weightLb: 225, reps: 5 }])])];
  assert.deepEqual(B.results(B.liftsOn('2026-12-01', log), 'lb'), []);
  assert.deepEqual(Object.keys(log[0]), ['id', 'date', 'startedAt', 'exercises']);
});
