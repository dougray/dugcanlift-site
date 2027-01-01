import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

// Tape measurements: SHARE-FORMAT.md `tm`, a Coach backup day's `tape`, and
// the client page's card. The sites are the kit's table (dugcanlift-kit
// data/tape-sites.json, copied here unchanged with its .sha256). Spec: LIFT
// superproject docs/superpowers/specs/2026-12-02-train-from-alpha-progression-design.md,
// item 25. Run from the repo root: node --test coach/*.test.mjs

// Loaded the way the browser loads them, in index.html's order.
const win = {};
const load = (file) => new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(win, win);
['route.js', 'nutrients.js', 'sides.js', 'dough.js', 'tape.js', 'share-import.js'].forEach(load);
const T = win.CoachTape;
const { expandDay } = win.CoachShareImport;
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

// The tests pin a locale only so they can assert a string; the app uses the
// reader's.
const date = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const FIXTURE = 'tape-sites';
const sites = JSON.parse(readFileSync(`coach/fixtures/${FIXTURE}.json`, 'utf8'));

/* ---------------- the sites ---------------- */

test(`${FIXTURE}.json is the kit's bytes`, () => {
  const pinned = readFileSync(`coach/fixtures/${FIXTURE}.sha256`, 'utf8').trim();
  assert.match(pinned, /^[0-9a-f]{64}$/, `${FIXTURE}.sha256 should be one bare sha256`);
  const actual = createHash('sha256').update(readFileSync(`coach/fixtures/${FIXTURE}.json`)).digest('hex');
  assert.equal(actual, pinned,
    `${FIXTURE}.json is not the kit's copy: copy it and its .sha256 from dugcanlift-kit data/ together`);
});

test('the thirteen sites are the kit\'s, in its order, with its words and codes', () => {
  assert.deepEqual(T.SITES.map(({ backup, label, wire }) => ({ backup, label, wire })), sites.sites);
});

test('a centimeter reader sees what was measured: inches back to cm, one decimal', () => {
  // The kit's conversions are centimeters to the inches on the wire. Coach
  // reads inches and shows centimeters; every case must come back as the
  // centimeters the client typed, to the tenth a screen shows.
  sites.conversions.forEach((c) => {
    assert.equal(T.valueText(c.inches, 'kg'), `${win.CoachDough.roundText(c.centimeters, 1)} cm`, `${c.centimeters} cm`);
  });
});

test('inches read as sent, trimmed', () => {
  assert.equal(T.valueText(32.5, 'lb'), '32.5 in');
  assert.equal(T.valueText(15, 'lb'), '15 in');
  assert.equal(T.valueText(14.75, 'lb'), '14.75 in');
  assert.equal(T.valueText(32.01, 'kg'), '81.3 cm');
  assert.equal(T.valueText(25, 'kg'), '63.5 cm');
});

/* ---------------- reading `tm` ---------------- */

test('tm becomes the day\'s tape, keyed by the backup names', () => {
  assert.deepEqual(T.fromWire({ wa: 32.5, la: 14.75, ra: 15 }), { waist: 32.5, leftArm: 14.75, rightArm: 15 });
});

test('a malformed tm is no tape', () => {
  [[1, 2], 'wa', null, undefined, 3, true, {}].forEach((tm) => assert.equal(T.fromWire(tm), null, JSON.stringify(tm)));
});

test('a bad entry drops only itself', () => {
  assert.deepEqual(
    T.fromWire({ wa: 32.5, zz: 10, la: 0, ra: -3, hi: '40', ch: true, n: 15.25, sh: null, lt: Infinity }),
    { waist: 32.5, neck: 15.25 });
  assert.equal(T.fromWire({ zz: 10, la: 0 }), null, 'nothing left is no tape');
});

test('a day carrying tm keeps its tape beside the rest of it', () => {
  const day = expandDay({ k: 0, bw: 180, tm: { wa: 32.5 } }, [], [], MEALS);
  assert.equal(day.bodyweightLb, 180);
  assert.deepEqual(day.tape, { waist: 32.5 });
});

test('a day holding only tm is still a day', () => {
  assert.deepEqual(expandDay({ k: 3, tm: { la: 14.75, ra: 15 } }, [], [], MEALS), { tape: { leftArm: 14.75, rightArm: 15 } });
});

test('a malformed tm keeps the rest of the day', () => {
  ['wa', [1], null, { zz: 1 }].forEach((tm) => {
    const day = expandDay({ k: 1, bw: 180, tm }, [], [], MEALS);
    assert.equal(day.bodyweightLb, 180);
    assert.equal('tape' in day, false, JSON.stringify(tm));
  });
});

test('a link with no tm expands as it always did', () => {
  const day = expandDay({ k: 1, bw: 180 }, [], [], MEALS);
  assert.deepEqual(day, { bodyweightLb: 180 });
});

/* ---------------- the backup ---------------- */

test('a backup day\'s tape is read as leniently as the wire', () => {
  assert.deepEqual(T.fromBackup({ waist: 32.5, wa: 30, elbow: 9, hips: 0, neck: '15', chest: 40 }), { waist: 32.5, chest: 40 });
  [null, 'waist', [32.5], {}].forEach((t) => assert.equal(T.fromBackup(t), null, JSON.stringify(t)));
});

test('restoring a client cleans every day\'s tape and leaves a day without one alone', () => {
  const client = { id: 'c', days: {
    '2026-11-01': { bodyweightLb: 180, tape: { waist: 33, bogus: 1 } },
    '2026-11-02': { bodyweightLb: 181, tape: 'junk' },
    '2026-11-03': { bodyweightLb: 182 },
  } };
  T.normaliseClient(client);
  assert.deepEqual(client.days['2026-11-01'], { bodyweightLb: 180, tape: { waist: 33 } });
  assert.deepEqual(client.days['2026-11-02'], { bodyweightLb: 181 });
  assert.deepEqual(client.days['2026-11-03'], { bodyweightLb: 182 });
});

test('a backup round-trips a day\'s tape as inches under the backup names', () => {
  const day = expandDay({ k: 0, tm: { wa: 32.5, la: 14.75 } }, [], [], MEALS);
  const file = JSON.parse(JSON.stringify({ v: 2, clients: [{ id: 'c', days: { '2026-12-01': day } }] }));
  const back = file.clients[0];
  T.normaliseClient(back);
  assert.deepEqual(back.days['2026-12-01'].tape, { waist: 32.5, leftArm: 14.75 });
});

/* ---------------- the card ---------------- */

const days = {
  '2026-10-03': { tape: { waist: 33.5, leftArm: 14.5 } },
  '2026-10-20': { tape: { waist: 33 } },
  '2026-11-01': { bodyweightLb: 180 },
  '2026-11-28': { tape: { waist: 32.5, neck: 15.25 } },
};

test('one line per site measured, in site order, the latest and the earliest beside it', () => {
  assert.deepEqual(T.lines(days, 'lb', date), [
    'Neck 15.25 in · Nov 28',
    'Waist 32.5 in · Nov 28 (33.5 in · Oct 3)',
    'Left arm 14.5 in · Oct 3',
  ]);
});

test('a kilogram reader gets centimeters', () => {
  assert.deepEqual(T.lines({ '2026-11-28': { tape: { waist: 32.01 } }, '2026-10-03': { tape: { waist: 33.5 } } }, 'kg', date),
    ['Waist 81.3 cm · Nov 28 (85.1 cm · Oct 3)']);
});

test('no tape is no card', () => {
  assert.deepEqual(T.lines({ '2026-11-01': { bodyweightLb: 180 } }, 'lb', date), []);
  assert.deepEqual(T.lines({}, 'lb', date), []);
});

test('nothing on the card grades a measurement', () => {
  const said = T.lines(days, 'lb', date).join('\n');
  assert.doesNotMatch(said, /lost|gained|down|up\b|better|worse|[+−↑↓▲▼]|-\d/i);
});

test('the card is drawn with no color class, no arrow and no roster column', () => {
  const app = readFileSync('coach/app.js', 'utf8');
  const start = app.indexOf('function renderTape(');
  assert.ok(start > 0, 'renderTape is not in app.js');
  const body = app.slice(start, app.indexOf('\n}\n', start));
  assert.match(body, /CoachTape\.lines\(/);
  assert.doesNotMatch(body, /delta|under|over|good|bad|color|colour|warn|accent/i,
    'tape is shown, never graded: no class on a line says which way it went');
  const roster = app.slice(app.indexOf('function renderRoster('), app.indexOf('/* ---------------- one client'));
  assert.doesNotMatch(roster, /tape/i, 'tape has no roster column');
});

test('the card sits beside body weight, under the spec\'s heading', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  const weight = html.indexOf('<h2>Bodyweight</h2>');
  const tape = html.indexOf('Tape measurements</h2>');
  const lifts = html.indexOf('<h2>Lift progression</h2>');
  assert.ok(weight > 0 && tape > weight && tape < lifts, 'Tape measurements should follow Bodyweight');
});

test('tape.js loads before share-import.js and is in the shell', () => {
  const html = readFileSync('coach/index.html', 'utf8');
  const at = (f) => html.indexOf(`<script src="${f}"></script>`);
  assert.ok(at('tape.js') > 0 && at('dough.js') < at('tape.js') && at('tape.js') < at('share-import.js'));
  assert.ok(readFileSync('coach/sw.js', 'utf8').includes("'/coach/tape.js'"));
});

/* ---------------- interop: LIFT web's own encoder ---------------- */

// fixtures/tape-share-link.txt and tape-share-expected.json were written once
// by LIFT web's encoder (dugcanlift-site lift/fixtures/generate-tape-share.mjs,
// commit 114c061) and copied here unchanged. They prove Coach reads what a
// client's app sends, not only what Coach writes itself. Never regenerate them
// from this code.
const link = readFileSync('coach/fixtures/tape-share-link.txt', 'utf8').trim();
const expected = JSON.parse(readFileSync('coach/fixtures/tape-share-expected.json', 'utf8'));
const payload = JSON.parse(inflateRawSync(Buffer.from(link.split('#1z')[1], 'base64url')));
const dayKey = (r, k) => {
  const [y, m, d] = r.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + k));
  return date.toISOString().slice(0, 10);
};
const decoded = Object.fromEntries(payload.d.map((raw) => [dayKey(payload.r, raw.k || 0), expandDay(raw, payload.x || [], payload.fd || [], MEALS)]));

test('LIFT web\'s link: every day with tape arrives with exactly its readings, under the backup names', () => {
  assert.equal(payload.r, expected.r);
  expected.days.forEach((e) => {
    assert.equal(dayKey(payload.r, e.k), e.date);
    const day = decoded[e.date];
    assert.ok(day, `no day ${e.date}`);
    assert.deepEqual(day.tape, e.tape, e.date);
    assert.deepEqual(T.fromWire(e.tm), e.tape, `${e.date}: tm reads as its tape`);
    if (e.bw != null) assert.equal(day.bodyweightLb, e.bw);
    else assert.equal('bodyweightLb' in day, false, `${e.date} is a tm-only day`);
  });
  assert.equal(Object.values(decoded).filter((d) => d.tape).length, expected.days.length);
});

test('LIFT web\'s link: the card reads it, every site in order', () => {
  assert.deepEqual(T.lines(decoded, 'lb', date), [
    'Neck 15 in · Nov 28 (15.25 in · Nov 17)',
    'Shoulders 47.25 in · Nov 28',
    'Chest 41.5 in · Nov 28',
    'Waist 32.5 in · Nov 28 (33.5 in · Nov 3)',
    'Hips 38.75 in · Nov 28 (39 in · Nov 3)',
    'Left arm 14.76 in · Nov 28 (14.5 in · Nov 3)',
    'Right arm 15 in · Nov 28 (14.75 in · Nov 3)',
    'Left forearm 11.5 in · Nov 28',
    'Right forearm 11.75 in · Nov 28',
    'Left thigh 23.62 in · Nov 28',
    'Right thigh 23.75 in · Dec 1 (23.5 in · Nov 28)',
    'Left calf 14.25 in · Nov 28',
    'Right calf 14.5 in · Nov 28',
  ]);
  assert.equal(T.lines(decoded, 'kg', date)[5], 'Left arm 37.5 cm · Nov 28 (36.8 cm · Nov 3)');
});
