import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Loaded the way the browser loads it, like backup.test.mjs does.
const shim = { window: {} };
for (const f of ['set-types.js', 'cook/copy-name.js', 'routines.js']) {
  new Function('window', readFileSync(`lift/${f}`, 'utf8')).call(shim, shim.window);
}
const R = shim.window.LiftRoutines;
const C = shim.window.LiftCopyName;

let n = 0;
const makeId = () => `id-${++n}`;
const splits = JSON.parse(readFileSync('lift/splits.json', 'utf8'));
const starters = R.parseStarters(splits, makeId, 1);

// MARK: - The shipped file

test('splits.json is the kit\'s bytes', () => {
  const pinned = readFileSync('lift/splits.sha256', 'utf8').trim().split(/\s+/)[0];
  assert.equal(createHash('sha256').update(readFileSync('lift/splits.json')).digest('hex'), pinned);
});

test('the 26 starters are read, in twelve folders, the first ten as they were', () => {
  assert.equal(starters.length, 26);
  assert.deepEqual(starters.slice(0, 10).map((r) => r.name),
    ['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full Body', 'Mobility', 'Active Rest', 'Short Run', 'Long Run']);
  assert.deepEqual(R.byFolder(starters).map((g) => g.folder),
    ['Push/Pull/Legs', 'Upper/Lower', 'Full Body', 'Mobility & Recovery', 'Running',
      'Home Gym Upper/Lower', 'Home Gym Push/Pull/Legs', 'Dumbbell Full Body', 'Dumbbell Upper/Lower',
      'Dumbbell Push/Pull/Legs', 'Bodyweight Full Body', 'Bodyweight Upper/Lower']);
});

test('every starter exercise is in the exercise library, with the stored equipment spelling', () => {
  // The reason splits waited on the library: a name that does not match
  // generates history that lines up with nothing.
  const lib = JSON.parse(readFileSync('lift/exercises.json', 'utf8'));
  const byName = new Map(lib.exercises.map(([name, , eq]) => [name, lib.equipment[eq] || '']));
  const titleCase = (t) => t.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  starters.forEach((r) => r.exercises.forEach((e) => {
    assert.ok(byName.has(e.name), `${r.name}: ${e.name} is not in exercises.json`);
    assert.equal(e.equipment, titleCase(byName.get(e.name)), `${e.name} equipment`);
  }));
});

test('the plank is timed and not repped', () => {
  const plank = starters.find((r) => r.name === 'Full Body').exercises.at(-1);
  assert.equal(plank.name, 'Plank');
  assert.equal(plank.targetDurationSec, 45);
  assert.equal(plank.targetReps, null);
});

test('every read mints fresh ids', () => {
  const again = R.parseStarters(splits, makeId, 1);
  assert.notEqual(again[0].id, starters[0].id);
  assert.notEqual(again[0].exercises[0].id, starters[0].exercises[0].id);
});

// MARK: - Parsing

test('one bad entry costs that split, not the list', () => {
  const parsed = R.parseStarters({ routines: [
    { name: 'Good', exercises: [{ name: 'Plank', sets: 2, durationSec: 30 }] },
    { exercises: [{ name: 'No name' }] },
    { name: 'Empty', exercises: [] },
    null,
  ] }, makeId, 1);
  assert.deepEqual(parsed.map((r) => r.name), ['Good']);
});

test('a missing set count falls back rather than shipping zero sets', () => {
  const [r] = R.parseStarters({ routines: [{ name: 'X', exercises: [{ name: 'Squat', reps: 5 }] }] }, makeId, 1);
  assert.equal(r.exercises[0].targetSets, 3);
});

test('rubbish is an empty list, not a crash', () => {
  assert.deepEqual(R.parseStarters(null, makeId, 1), []);
  assert.deepEqual(R.parseStarters({ routines: 'no' }, makeId, 1), []);
});

// MARK: - Adding

test('a starter already added is recognised by folder and name, in any case', () => {
  const push = starters[0];
  assert.equal(R.alreadySaved(push, [{ name: 'PUSH', folder: 'push/pull/legs' }]), true);
  assert.equal(R.alreadySaved(push, [{ name: 'Push day', folder: 'Push/Pull/Legs' }]), false, 'a renamed copy gets it offered again');
  assert.equal(R.alreadySaved(push, [{ name: 'Push', folder: 'Other' }]), false);
});

test('adding makes a copy with its own ids', () => {
  const copy = R.copyOf(starters[0], makeId, 99);
  assert.notEqual(copy.id, starters[0].id);
  assert.notEqual(copy.exercises[0].id, starters[0].exercises[0].id);
  assert.equal(copy.exercises[0].name, starters[0].exercises[0].name);
  assert.equal(copy.createdAt, 99);
});

test('a blank folder groups under My Routines', () => {
  assert.deepEqual(R.byFolder([{ name: 'a', folder: '' }, { name: 'b', folder: '  ' }]).map((g) => g.folder), ['My Routines']);
});

// MARK: - Starting one

test('starting lays out one set per target set, with only the targets it has', () => {
  const push = starters[0];
  const session = R.toSession(push, '2026-09-16', makeId, 5);
  assert.equal(session.date, '2026-09-16');
  assert.equal(session.name, 'Push');
  const bench = session.exercises[0];
  assert.equal(bench.sets.length, 4);
  assert.deepEqual(Object.keys(bench.sets[0]).sort(), ['id', 'reps']);
  assert.equal(bench.sets[0].reps, 6);
  assert.equal('weightLb' in bench.sets[0], false, 'blank weight stays blank, never zero');
});

test('a timed starter becomes timed sets', () => {
  const run = R.toSession(starters.find((r) => r.name === 'Long Run'), '2026-09-16', makeId, 5);
  const trail = run.exercises.find((e) => e.name === 'Trail Running/Walking');
  assert.equal(trail.sets[0].durationSec, 3600);
  assert.equal('reps' in trail.sets[0], false);
});

// MARK: - Saving a workout as a routine

test('saving a workout keeps the common reps, the top weight and the set count', () => {
  const session = { name: 'Monday', exercises: [{ name: 'Squat', equipment: 'Barbell', sets: [
    { reps: 5, weightLb: 225 }, { reps: 5, weightLb: 245 }, { reps: 1, weightLb: 275 },
  ] }] };
  const r = R.fromSession(session, '', 'Mine', makeId, 1);
  assert.equal(r.name, 'Monday', 'falls back to the workout name');
  assert.equal(r.folder, 'Mine');
  const squat = r.exercises[0];
  assert.equal(squat.targetSets, 3);
  assert.equal(squat.targetReps, 5, 'one heavy single does not become the template');
  assert.equal(squat.targetWeightLb, 275);
});

test('saving a stretch session keeps its time', () => {
  const r = R.fromSession({ exercises: [{ name: 'Cat Stretch', sets: [{ durationSec: 45 }, { durationSec: 45 }] }] },
    'Evening', '', makeId, 1);
  assert.equal(r.exercises[0].targetDurationSec, 45);
  assert.equal(r.exercises[0].targetReps, null);
});

test('an exercise with no sets still saves as one set', () => {
  const r = R.fromSession({ exercises: [{ name: 'Row', sets: [] }] }, 'x', '', makeId, 1);
  assert.equal(r.exercises[0].targetSets, 1);
});

// MARK: - The routine editor and Arrange (spec item 28)

const ex = (id, extra = {}) => ({ id, name: id, equipment: 'Barbell', targetSets: 3, targetReps: 8,
  targetWeightLb: null, targetRpe: null, targetDurationSec: null, targetDistanceMeters: null, note: '', ...extra });

test('copy-name.js is the kit\'s rule, case for case', () => {
  const cases = JSON.parse(readFileSync('lift/fixtures/copy-name-cases.json', 'utf8'));
  const pinned = readFileSync('lift/fixtures/copy-name-cases.sha256', 'utf8').trim().split(/\s+/)[0];
  assert.equal(createHash('sha256').update(readFileSync('lift/fixtures/copy-name-cases.json')).digest('hex'), pinned);
  for (const c of cases.cases) assert.equal(C.next(c.name, c.existing), c.expect, JSON.stringify(c));
});

test('rename keeps the old name for a blank one', () => {
  const r = { name: 'Push', exercises: [] };
  R.rename(r, '  Push A ');
  assert.equal(r.name, 'Push A');
  R.rename(r, '   ');
  assert.equal(r.name, 'Push A');
});

test('a new exercise has three sets and blank targets, never 0', () => {
  const e = R.newExercise(' Barbell Curl ', 'Barbell', makeId);
  assert.equal(e.name, 'Barbell Curl');
  assert.equal(e.targetSets, 3);
  for (const k of ['targetReps', 'targetWeightLb', 'targetRpe', 'targetDurationSec', 'targetDistanceMeters']) {
    assert.equal(e[k], null, k);
  }
});

test('moving an exercise to another routine regroups both; its kinds and sides go with it', () => {
  const push = { name: 'Push', exercises: [ex('a', { group: 1 }), ex('b', { group: 1, setKinds: [null, 'drop'], eachSide: true }), ex('c')] };
  const pull = { name: 'Pull', exercises: [ex('d', { group: 1 }), ex('e', { group: 1 })] };
  R.moveExercise(push, 1, pull, 1);
  assert.deepEqual(push.exercises.map((e) => [e.id, e.group]), [['a', undefined], ['c', undefined]], 'no group of one left');
  assert.deepEqual(pull.exercises.map((e) => e.id), ['d', 'b', 'e']);
  assert.deepEqual(pull.exercises.map((e) => e.group), [undefined, undefined, undefined], 'the superset is split by the arrival');
  assert.deepEqual(pull.exercises[1].setKinds, [null, 'drop']);
  assert.equal(pull.exercises[1].eachSide, true);
});

test('Move up and Move down reorder within a routine', () => {
  const r = { name: 'Legs', exercises: [ex('a'), ex('b'), ex('c', { group: 1 }), ex('d', { group: 1 })] };
  R.moveExercise(r, 2, r, 1);
  assert.deepEqual(r.exercises.map((e) => e.id), ['a', 'c', 'b', 'd']);
  assert.ok(r.exercises.every((e) => e.group === undefined), 'a moved exercise leaves its superset');
});

test('removing an exercise regroups', () => {
  const r = { name: 'Legs', exercises: [ex('a', { group: 1 }), ex('b', { group: 1 }), ex('c')] };
  R.removeExercise(r, 0);
  assert.deepEqual(r.exercises.map((e) => [e.id, e.group]), [['b', undefined], ['c', undefined]]);
});

test('Copy a routine in: new ids, the same name when free in the folder, otherwise a copy name', () => {
  const pushA = { id: 'p', name: 'Push', folder: 'PPL', createdAt: 0,
    exercises: [ex('a', { group: 1, eachSide: true }), ex('b', { group: 1, setKinds: [null, 'restPause'] })] };
  const all = [pushA, { id: 'q', name: 'Push', folder: 'Upper/Lower', exercises: [] }];
  const intoNew = R.copyInto(pushA, 'Bro split', all, makeId, 5);
  assert.equal(intoNew.name, 'Push');
  assert.equal(intoNew.folder, 'Bro split');
  assert.notEqual(intoNew.id, 'p');
  assert.ok(intoNew.exercises.every((e, i) => e.id !== pushA.exercises[i].id));
  assert.deepEqual(intoNew.exercises.map((e) => [e.group, e.eachSide, e.setKinds]),
    [[1, true, undefined], [1, undefined, [null, 'restPause']]]);
  intoNew.exercises[1].setKinds.push('drop');
  assert.deepEqual(pushA.exercises[1].setKinds, [null, 'restPause'], 'the copy shares nothing');
  assert.equal(R.copyInto(pushA, 'upper/lower', all, makeId, 5).name, 'Push copy');
  assert.equal(R.copyNameIn('Push', 'X', [{ name: 'push', folder: 'x' }, { name: 'Push copy', folder: 'X' }]), 'Push copy 2');
});
