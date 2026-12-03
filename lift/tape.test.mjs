import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { load, memoryStorage, kitFixture } from './train-load.mjs';

const { LiftTape: T } = load('train-numbers.js', 'tape.js');
const sites = kitFixture('fixtures/tape-sites.json', 'fixtures/tape-sites.sha256');

test('the thirteen sites are the kit\'s table, in its order', () => {
  assert.deepEqual(T.SITES.map((s) => ({ backup: s.backup, label: s.label, wire: s.wire })),
    sites.sites.map((s) => ({ backup: s.backup, label: s.label, wire: s.wire })));
});

test('every conversion case: centimeters to inches, to 0.01', () => {
  for (const c of sites.conversions) assert.equal(T.inches(c.centimeters), c.inches, String(c.centimeters));
});

test('a typed reading: blank and junk are not measured, the rest to 0.01', () => {
  assert.equal(T.typed(''), null);
  assert.equal(T.typed('  '), null);
  assert.equal(T.typed('abc'), null);
  assert.equal(T.typed('0'), null);
  assert.equal(T.typed('-3'), null);
  assert.equal(T.typed('32.505'), 32.51);
  assert.equal(T.typed('14.75'), 14.75);
  assert.equal(T.text(32.5), '32.5 in');
});

test('saving again replaces today\'s reading; a day with nothing left goes', () => {
  const tape = {};
  T.setDay(tape, '2026-12-01', { waist: 33, leftArm: 14.75 });
  T.setDay(tape, '2026-12-01', { waist: 32.5, leftArm: null });
  assert.deepEqual(tape, { '2026-12-01': { waist: 32.5 } });
  T.setDay(tape, '2026-12-01', {});
  assert.deepEqual(tape, {});
});

test('latest per site, in site order, and a site\'s 90 days', () => {
  const tape = { '2026-10-03': { waist: 33.5, neck: 15 }, '2026-11-28': { waist: 32.5 } };
  assert.deepEqual(T.latest(tape).map((l) => [l.site.label, l.inches, l.day]),
    [['Neck', 15, '2026-10-03'], ['Waist', 32.5, '2026-11-28']]);
  assert.deepEqual(T.points(tape, 'waist', '2026-10-01'), [{ key: '2026-10-03', value: 33.5 }, { key: '2026-11-28', value: 32.5 }]);
  assert.deepEqual(T.points(tape, 'waist', '2026-11-01'), [{ key: '2026-11-28', value: 32.5 }]);
});

test('storage keeps only real days, known sites and readings above 0', () => {
  const s = memoryStorage({ 'lift.tape': JSON.stringify({
    '2026-12-01': { waist: 32.5, elbow: 9, hips: 0, chest: 'x' }, nope: { waist: 1 }, '2026-12-02': [] }) });
  assert.deepEqual(T.load(s), { '2026-12-01': { waist: 32.5 } });
  T.save({}, s);
  assert.equal(s.has('lift.tape'), false);
});

test('tm: wire codes in site order, absent when none; read leniently', () => {
  const tape = { '2026-12-01': { rightArm: 15, waist: 32.5, leftArm: 14.75 } };
  assert.equal(JSON.stringify(T.shareDay(tape, '2026-12-01')), '{"wa":32.5,"la":14.75,"ra":15}');
  assert.equal(T.shareDay(tape, '2026-12-02'), null);
  assert.equal(T.fromWire([1, 2]), null);
  assert.equal(T.fromWire('wa'), null);
  assert.deepEqual(T.fromWire({ wa: 32.5, zz: 3, la: -1, ra: 'x', ch: Infinity, n: 15 }), { waist: 32.5, neck: 15 });
});

test('backup: omitted when empty; restore adds by day and site, the device wins, junk skipped', () => {
  assert.equal(T.backupOut({}), null);
  const tape = { '2026-12-01': { waist: 32.5 } };
  const added = T.mergeBackup(tape, { '2026-12-01': { waist: 40, hips: 38 }, '2026-11-01': { chest: 41, bogus: 2 }, x: 5 });
  assert.equal(added, 2);
  assert.deepEqual(tape, { '2026-12-01': { waist: 32.5, hips: 38 }, '2026-11-01': { chest: 41 } });
  assert.equal(T.mergeBackup(tape, 'junk'), 0);
});

/* The interop fixture: written once by generate-tape-share.mjs with this
 * encoder, then read by every other build. Never regenerated. */
test('the tape share fixture decodes to what it says', () => {
  const link = readFileSync('lift/fixtures/tape-share-link.txt', 'utf8').trim();
  const expected = JSON.parse(readFileSync('lift/fixtures/tape-share-expected.json', 'utf8'));
  const fragment = link.split('#')[1];
  assert.ok(fragment.startsWith('1z'));
  const payload = JSON.parse(inflateRawSync(Buffer.from(fragment.slice(2), 'base64url')).toString('utf8'));
  const days = payload.d.filter((d) => d.tm).map((d) => ({ k: d.k, tm: d.tm }));
  assert.deepEqual(days, expected.days.map((d) => ({ k: d.k, tm: d.tm })));
  for (const d of expected.days) assert.deepEqual(T.fromWire(d.tm), d.tape, `day ${d.k}`);
});
