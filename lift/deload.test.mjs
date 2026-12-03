import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, memoryStorage, kitFixture } from './train-load.mjs';

const W = load('train-numbers.js', 'rotation.js', 'deload.js', 'gyms.js', 'progression.js');
const D = W.LiftDeload;
const cases = kitFixture('fixtures/deload-cases.json', 'fixtures/deload-cases.sha256');

test('every suggestion case', () => {
  for (const c of cases.suggestion) {
    assert.deepEqual(D.suggestion(c.lifts, c.today, c.lastDeloadEnd, c.snoozedUntil), c.expect, c.id);
  }
});

test('every weight, sets and line case', () => {
  for (const c of cases.weight) assert.equal(D.weight(c.top, c.step), c.expect, c.id);
  for (const c of cases.sets) assert.equal(D.sets(c.straight), c.expect, String(c.straight));
  for (const c of cases.line) assert.equal(D.line(c.weight, c.from, c.sets, c.reps, c.unit), c.expect);
});

const session = (date, name, sets, extra = {}) => ({ id: `${name}-${date}`, date, startedAt: Date.parse(date), name: 'Mine',
  exercises: [{ id: `${name}-${date}-e`, name, equipment: 'Barbell', sets }], ...extra });

test('the log is read a day at a time, warm-ups, kinds and sides left out', () => {
  const lifts = D.lifts([
    session('2026-12-01', 'Bench Press', [{ weightLb: 300, reps: 10, warmup: true }, { weightLb: 200, reps: 5 }]),
    session('2026-12-01', 'Bench Press', [{ weightLb: 210, reps: 5 }]),
    session('2026-11-28', 'Bench Press', [{ weightLb: 400, reps: 5, kind: 'drop' }, { weightLb: 400, reps: 5, side: 'left' }, { weightLb: 190, reps: 5 }]),
  ], '2026-12-10');
  assert.equal(lifts.length, 1);
  assert.equal(lifts[0].name, 'Bench Press (Barbell)');
  assert.deepEqual(lifts[0].sessions.map((s) => s.dayKey), ['2026-12-01', '2026-11-28']);
  assert.equal(lifts[0].sessions[0].bestE1RM, 210 * (1 + 5 / 30));
  assert.equal(lifts[0].sessions[1].bestE1RM, 190 * (1 + 5 / 30));
});

test('a day inside a lighter week is skipped', () => {
  const weeks = [{ from: '2026-11-27', to: '2026-12-03' }];
  const lifts = D.lifts([session('2026-12-01', 'Squat', [{ weightLb: 200, reps: 5 }]),
    session('2026-11-20', 'Squat', [{ weightLb: 200, reps: 5 }])], '2026-12-10', (k) => D.inside(weeks, k));
  assert.deepEqual(lifts[0].sessions.map((s) => s.dayKey), ['2026-11-20']);
});

test('start, end now and snooze', () => {
  const s = memoryStorage();
  D.start(s, '2026-12-03');
  assert.deepEqual(D.readWeeks(s), [{ from: '2026-12-03', to: '2026-12-09' }]);
  assert.deepEqual(D.active(D.readWeeks(s), '2026-12-09'), { from: '2026-12-03', to: '2026-12-09' });
  assert.equal(D.active(D.readWeeks(s), '2026-12-10'), null);
  D.endNow(s, '2026-12-05');
  assert.deepEqual(D.readWeeks(s), [{ from: '2026-12-03', to: '2026-12-04' }]);
  assert.equal(D.lastEnd(D.readWeeks(s)), '2026-12-04');
  D.start(s, '2026-12-20');
  D.endNow(s, '2026-12-20');
  assert.deepEqual(D.readWeeks(s), [{ from: '2026-12-03', to: '2026-12-04' }], 'started and ended the same day: gone');
  D.snooze(s, '2026-12-20');
  assert.equal(D.snoozedUntil(s), '2027-01-03');
});

test('only the last 8 lighter weeks are kept', () => {
  const s = memoryStorage();
  for (let i = 0; i < 10; i++) D.start(s, D.addDays('2026-01-01', i * 30));
  assert.equal(D.readWeeks(s).length, 8);
  assert.equal(D.readWeeks(s)[0].from, D.addDays('2026-01-01', 60));
});

test('the until line', () => {
  assert.equal(D.untilText({ from: '2026-12-03', to: '2026-12-09' }, 'en-US'), 'Lighter week until Wed, Dec 9');
});

/* The next weight during a lighter week, and around one. */
const routine = { id: 'r', name: 'Mine', folder: '', exercises: [{ id: 'x', name: 'Squat', equipment: 'Barbell', targetSets: 3, targetReps: 5 }] };
const ctx = (extra) => ({ routines: [routine], workouts: [], training: [], templates: [], today: '2026-12-10', enabled: true, perSide: false, ...extra });

test('in a lighter week the line is 10% under last top, half the sets', () => {
  const past = session('2026-12-05', 'Squat', [{ weightLb: 185, reps: 5 }, { weightLb: 185, reps: 5 }, { weightLb: 185, reps: 5 }]);
  const today = session('2026-12-10', 'Squat', [{ weightLb: 185, reps: 5 }]);
  const l = W.LiftProgression.lighter(today, today.exercises[0], ctx({ workouts: [past, today] }));
  assert.deepEqual(l, { weight: 165, from: 185, sets: 2, reps: 5 });
  assert.equal(D.line(l.weight, l.from, l.sets, l.reps, 'lb'), 'Lighter week: 165 lb, 2 sets of 5. About 10% under 185 lb.');
});

test('sessions in a lighter week are not read by the next weight', () => {
  const before = session('2026-11-20', 'Squat', [185, 185, 185].map((w) => ({ weightLb: w, reps: 5 })));
  const light = session('2026-12-05', 'Squat', [165, 165].map((w) => ({ weightLb: w, reps: 5 })));
  const today = session('2026-12-10', 'Squat', [{ weightLb: 185, reps: 5 }]);
  const weeks = [{ from: '2026-12-03', to: '2026-12-09' }];
  const s = W.LiftProgression.suggestion(today, today.exercises[0],
    ctx({ workouts: [before, light, today], skip: (k) => D.inside(weeks, k) }));
  assert.equal(s.kind, 'up');
  assert.equal(s.from, 185);
});

test('a coach\'s session gets neither line', () => {
  const coachDay = session('2026-12-10', 'Squat', [{ weightLb: 185, reps: 5 }], { id: 'c1' });
  const c = ctx({ workouts: [coachDay], training: [{ startedSessionId: 'c1', date: '2026-12-10' }] });
  assert.equal(W.LiftProgression.lighter(coachDay, coachDay.exercises[0], c), null);
});

test('a dumbbell lift\'s lighter week takes the heaviest dumbbell at or under 90%', () => {
  const r = { id: 'r', name: 'Mine', folder: '', exercises: [{ id: 'x', name: 'Curl', equipment: 'Dumbbell', targetSets: 3, targetReps: 10 }] };
  const ses = (date, w) => ({ id: date, date, startedAt: Date.parse(date), name: 'Mine',
    exercises: [{ id: date + 'e', name: 'Curl', equipment: 'Dumbbell', sets: [{ weightLb: w, reps: 10 }] }] });
  const today = ses('2026-12-10', 40);
  const l = W.LiftProgression.lighter(today, today.exercises[0], { routines: [r], workouts: [ses('2026-12-05', 40), today],
    training: [], templates: [], today: '2026-12-10', enabled: true, perSide: false, dumbbells: [20, 25, 30, 35, 40] });
  assert.deepEqual(l, { weight: 35, from: 40, sets: 2, reps: 10 });
});
