import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, memoryStorage, kitFixture } from './train-load.mjs';

const W = load('train-numbers.js', 'plates.js', 'warmup.js');
const { LiftWarmup: R, LiftPlates: P } = W;
const cases = kitFixture('fixtures/warmup-cases.json', 'fixtures/warmup-cases.sha256');

/* A plate case runs through plates.js, this build's PlateMath, which also
 * cross-checks it against the kit's reference search. */
function how(gym) {
  if (gym.step != null) return { bar: null, roundDown: R.byStep(gym.step) };
  if (gym.dumbbells != null) return { bar: null, roundDown: R.byDumbbells(gym.dumbbells) };
  const setup = { plates: gym.plates.map((p) => ({ weight: p.weight, pairs: p.pairs })), bars: { barbell: gym.bar } };
  return { bar: gym.bar, roundDown: R.byPlates('barbell', setup) };
}

test('every warm-up case, plates through plates.js', () => {
  assert.ok(cases.cases.length >= 11);
  for (const c of cases.cases) {
    const h = how(c.gym);
    const steps = R.sets(c.working, h.bar, h.roundDown);
    assert.deepEqual(steps, c.expect.steps, c.id);
    assert.equal(R.line(steps, c.working, c.unit), c.expect.line, c.id);
  }
});

const gym = { plates: P.standard('lb'), dumbbells: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50], notOwned: new Set() };
const on = { enabled: true, perSide: false, unit: 'lb' };

test('W is the heaviest straight working set, and the line is the spec\'s', () => {
  const ex = { name: 'Barbell Squat', equipment: 'Barbell', sets: [
    { id: 'a', weightLb: 225, reps: 5 }, { id: 'b', weightLb: 205, reps: 5 }, { id: 'c', weightLb: 245, reps: 8, kind: 'drop' }] };
  const s = R.suggestion(ex, gym, on);
  assert.equal(s.working, 225);
  assert.equal(s.line, 'Warmups for 225 lb: 45 x 10 · 90 x 5 · 135 x 3 · 180 x 2');
});

test('not shown once a warm-up is there, per side, off, bodyweight, or empty', () => {
  const ex = (sets, extra = {}) => ({ name: 'Barbell Squat', equipment: 'Barbell', sets, ...extra });
  assert.equal(R.suggestion(ex([{ weightLb: 45, reps: 10, warmup: true }, { weightLb: 225, reps: 5 }]), gym, on), null);
  assert.equal(R.suggestion(ex([{ weightLb: 225, reps: 5 }]), gym, { ...on, perSide: true }), null);
  assert.equal(R.suggestion(ex([{ weightLb: 225, reps: 5 }]), gym, { ...on, enabled: false }), null);
  assert.equal(R.suggestion({ name: 'Pullups', equipment: 'Body Only', sets: [{ reps: 8 }] }, gym, on), null);
  assert.equal(R.suggestion(ex([{ weightLb: 45, reps: 5 }]), gym, on), null, 'W at the bar: no ramp');
});

test('a dumbbell lift rounds to the dumbbells the gym owns', () => {
  const s = R.suggestion({ name: 'Dumbbell Bench Press', equipment: 'Dumbbell', sets: [{ weightLb: 50, reps: 8 }] },
    { ...gym, dumbbells: [10, 25, 40, 50] }, on);
  assert.equal(s.line, 'Warmups for 50 lb: 10 x 5 · 25 x 3 · 40 x 2');
});

test('Add puts the ramp before the first working set, as warm-ups', () => {
  let n = 0;
  const ex = { sets: [{ id: 'w1', weightLb: 225, reps: 5 }, { id: 'w2', weightLb: 225, reps: 5 }] };
  const out = R.withRamp(ex, [{ weight: 45, reps: 10 }, { weight: 135, reps: 3 }], () => `n${++n}`);
  assert.deepEqual(out.map((s) => s.id), ['n1', 'n2', 'w1', 'w2']);
  assert.deepEqual(out[0], { id: 'n1', weightLb: 45, reps: 10, warmup: true });
  assert.equal(out[2].warmup, undefined);
});

test('"Suggest warmups" is on by default and stored only when off', () => {
  const s = memoryStorage();
  assert.equal(R.enabled(s), true);
  R.setEnabled(false, s);
  assert.equal(R.enabled(s), false);
  R.setEnabled(true, s);
  assert.equal(s.has(R.ENABLED_KEY), false);
});
