import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load, memoryStorage } from './train-load.mjs';

const W = load('my-equipment.js', 'plates.js', 'gyms.js');
const { LiftGyms: G, LiftPlates: P, LiftEquipment: E } = W;
let n = 0;
const makeId = () => `g${++n}`;

test('the first read builds "My gym" from today\'s keys, exactly, and leaves them in place', () => {
  const rack = P.standard('lb');
  P.setPairs(rack, 2, 45);
  P.setBar(rack, 'barbell', 35);
  const s = memoryStorage({
    'lift.equipmentNotOwned': JSON.stringify(['cable', 'machine']),
    'lift.plateSetup.pounds': JSON.stringify(rack),
  });
  const state = G.load(s, makeId);
  assert.equal(state.gyms.length, 1);
  const g = state.gyms[0];
  assert.equal(g.name, 'My gym');
  assert.deepEqual(g.notOwned, ['cable', 'machine']);
  assert.deepEqual(g.plates, rack);
  assert.deepEqual(g.dumbbells, [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
  assert.ok(s.has('lift.equipmentNotOwned') && s.has('lift.plateSetup.pounds'));
  // Read again: the same gym, not a second one.
  assert.deepEqual(G.load(s, makeId), state);
});

test('an untouched browser gets everything a commercial gym has', () => {
  const now = G.now(memoryStorage(), makeId);
  assert.equal(now.notOwned.size, 0);
  assert.deepEqual(now.plates, P.standard('lb'));
});

test('the old keys are no longer read once gyms exist', () => {
  const s = memoryStorage();
  G.load(s, makeId);
  E.save(new Set(['barbell']), s);
  assert.equal(G.now(s).notOwned.size, 0);
});

test('add, choose, rename, and delete never the last', () => {
  const s = memoryStorage();
  const first = G.load(s, makeId).gyms[0];
  const home = G.add(s, 'Home', makeId);
  assert.equal(G.now(s).name, 'Home');
  G.setNotOwned(s, home.id, new Set(['machine', 'cable']));
  G.setDumbbells(s, home.id, [50, 10, 10, 25, -5]);
  assert.deepEqual(G.now(s).dumbbells, [10, 25, 50]);
  assert.deepEqual([...G.now(s).notOwned], ['cable', 'machine']);
  G.choose(s, first.id);
  assert.equal(G.now(s).name, 'My gym');
  G.rename(s, first.id, '  Downtown ');
  assert.equal(G.now(s).name, 'Downtown');
  G.remove(s, first.id);
  assert.equal(G.now(s).name, 'Home');
  G.remove(s, home.id);
  assert.equal(G.load(s).gyms.length, 1, 'the last gym stays');
  assert.equal(G.deleteQuestion('Home'),
    "Delete Home? Its equipment, plates and dumbbells go with it. Your training log doesn't change.");
});

test('a dumbbell lift goes up to the next one owned and backs off to 90% or under', () => {
  const owned = [10, 20, 25, 35, 50];
  assert.equal(G.nextUp(owned, 25), 35);
  assert.equal(G.nextUp(owned, 50), null);
  assert.equal(G.backOff(owned, 50), 35);
  assert.equal(G.backOff(owned, 10), null);
});

test('the next weight on dumbbells uses the gym\'s', () => {
  const R = load('rotation.js', 'my-equipment.js', 'plates.js', 'gyms.js', 'progression.js').LiftProgression;
  const met = [{ date: '2026-12-01', sets: [{ weight: 25, reps: 10 }, { weight: 25, reps: 10 }] }];
  assert.equal(R.next(10, 2, met, 5, [20, 25, 35]).to, 35);
  assert.equal(R.next(10, 2, met, 5, [20, 25]).kind, 'same', 'none above: the same again');
  const short = [{ date: '2026-12-08', sets: [{ weight: 50, reps: 6 }] }, { date: '2026-12-01', sets: [{ weight: 50, reps: 7 }] }];
  assert.deepEqual(R.next(10, 1, short, 5, [30, 40, 45, 50]), { kind: 'backOff', to: 45, from: 50, target: 10 });
  assert.equal(R.next(10, 2, met, 5, null).to, 30, 'not dumbbells: a 5 lb step');
});
