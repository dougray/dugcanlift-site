import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Loaded the way the browser loads it, in index.html's order. Run from the
// repo root: node --test coach/
const shim = { window: {} };
['sides.js', 'dough.js', 'effort.js', 'prescriptions.js', 'road-picks.js'].forEach((file) => {
  new Function('window', readFileSync(`coach/${file}`, 'utf8')).call(shim, shim.window);
});
const R = shim.window.CoachRoadPicks;
const P = shim.window.CoachPrescriptions;

// The bundled file itself, the same bytes LIFT has.
const DATA = JSON.parse(readFileSync('coach/road-food.json', 'utf8'));

/* ---------------- the bundled data ---------------- */

// Coach's copy fell three chains behind LIFT's on 2026-09-23 -- Burger King,
// Whataburger and Chipotle reached five app repos and not this one, so a coach
// could not pick at a place their client could see. Nothing here would have
// caught it: every other check passes just as happily on an old copy. This one
// reads the file as BYTES, never a re-encoded string, because the contract is
// over the file itself.
test("the bundled road-food.json is the kit's file, byte for byte", () => {
  const sum = readFileSync('coach/road-food.sha256', 'utf8').trim();
  assert.match(sum, /^[0-9a-f]{64}$/, 'coach/road-food.sha256 should be one bare sha256 and nothing else');
  const actual = createHash('sha256').update(readFileSync('coach/road-food.json')).digest('hex');
  assert.equal(actual, sum,
    'coach/road-food.json does not match coach/road-food.sha256.\n' +
    'Copy dugcanlift-kit/data/road-food.json AND data/road-food.sha256 over together,\n' +
    'and bump CACHE in coach/sw.js. Never edit either file here, and never re-write the\n' +
    'checksum by hand: the kit writes it (node data/validate-road-food.mjs --write-checksum)\n' +
    'and the other five app repos pin the same one.');
});

/* ---------------- the stored list ---------------- */

test('picks are trimmed strings, unique, in the order they were ticked', () => {
  assert.deepEqual(R.normalise([' b ', 'a', 'b', '', 'a', null, 7, {}, 'c']), ['b', 'a', 'c']);
  assert.deepEqual(R.normalise(null), []);
  assert.deepEqual(R.normalise('wendys-large-chili'), [], 'a bare string is not a list');
});

test('toggle adds at the end and removes by id', () => {
  assert.deepEqual(R.toggle(['a', 'b'], 'c', true), ['a', 'b', 'c']);
  assert.deepEqual(R.toggle(['a', 'b'], 'a', false), ['b']);
  assert.deepEqual(R.toggle(['a', 'b'], 'a', true), ['b', 'a'], 'ticking one already on is a no-op re-add');
  assert.deepEqual(R.toggle([], 'a', false), []);
});

test('toggleAll picks or clears one place without touching another', () => {
  const items = [{ id: 'x1' }, { id: 'x2' }];
  assert.deepEqual(R.toggleAll(['a'], items, true), ['a', 'x1', 'x2']);
  assert.deepEqual(R.toggleAll(['a', 'x1', 'x2'], items, false), ['a']);
  assert.deepEqual(R.toggleAll(['a', 'x1'], items, true), ['a', 'x1', 'x2'], 'no duplicates');
});

/* ---------------- the wire ---------------- */

test('no picks is no key at all, never an empty list', () => {
  assert.equal(R.wire([]), null);
  assert.equal(R.wire(null), null);
  assert.equal(R.wire(['', '  ']), null);
  // What app.js does with it: `if (picks) payload.rf = picks`. A plan with no
  // picks is byte for byte the plan main wrote.
  const payload = { v: 1, t: 'plan', l: 'a1b2c3d4', n: 'Doug', r: [], m: [] };
  const before = JSON.stringify(payload);
  const picks = R.wire([]);
  if (picks) payload.rf = picks;
  assert.equal(JSON.stringify(payload), before);
  assert.ok(!before.includes('rf'));
});

test('picks travel as a flat list of ids, in order', () => {
  assert.deepEqual(R.wire(['wendys-large-chili', 'chickfila-grilled-filet']),
    ['wendys-large-chili', 'chickfila-grilled-filet']);
});

test('a plan with picks reads them back exactly, and junk reads as none', () => {
  const ids = ['wendys-large-chili', 'snack-jack-links-original-beef-jerky'];
  assert.deepEqual(R.fromWire(JSON.parse(JSON.stringify(R.wire(ids)))), ids);
  [undefined, null, 0, 'wendys-large-chili', { a: 1 }].forEach((junk) => {
    assert.deepEqual(R.fromWire(junk), [], String(junk));
  });
  assert.deepEqual(R.fromWire(['a', 'a', 3, ' b']), ['a', 'b'], 'read leniently, never refused');
});

test('nothing is filtered against this app\'s own copy of the file on the way out', () => {
  // The coach's bundle and the client's are two builds updated at different
  // times, so only the receiver can say what it has. An id this copy does not
  // know still travels; LIFT skips it silently.
  const ids = ['wendys-large-chili', 'gone-from-the-menu-2019'];
  assert.deepEqual(R.wire(ids), ids);
  assert.deepEqual(R.missing(ids, DATA), ['gone-from-the-menu-2019']);
});

/* ---------------- against the bundled file ---------------- */

test('the bundled file carries each chain\'s own document date, where its document states one', () => {
  // Coach says both dates on a place card and warns about neither, but the
  // file is the same bytes LIFT reads, and LIFT warns from `publishedOn`. A
  // copy that lost the field here would be a copy that had drifted.
  const by = (id) => DATA.chains.find((c) => c.id === id);
  assert.equal(by('burgerking').publishedOn, '2022-11');
  assert.equal(by('whataburger').publishedOn, '2021-03-29');
  assert.equal(by('chipotle').publishedOn, '2024-10');
  // Blank stays blank: a chain whose document states no date has no key at all.
  assert.equal('publishedOn' in by('sonic'), false);
  assert.equal('publishedOn' in by('quiktrip'), false);
  for (const c of DATA.chains) {
    assert.match(c.checkedOn, /^\d{4}-\d{2}-\d{2}$/, `${c.id} checkedOn`);
    if ('publishedOn' in c) assert.match(c.publishedOn, /^\d{4}-\d{2}(-\d{2})?$/, `${c.id} publishedOn`);
  }
});

/* ---------------- a place card's dates ----------------
 *
 * Coach iPhone's `RoadFoodDates`, word for word. The locale is pinned here only
 * so a string can be asserted; the page passes none and gets the reader's. */

test('a place card says when its chart was published and when it was checked', () => {
  assert.equal(R.dateLine({ publishedOn: '2022-11', checkedOn: '2026-09-20' }, 'en-US'),
    'Published Nov 2022 · checked Sep 20, 2026');
  assert.equal(R.dateLine({ publishedOn: '2021-03-29', checkedOn: '2026-09-23' }, 'en-US'),
    'Published Mar 29, 2021 · checked Sep 23, 2026');
});

test('a document that names only a month is printed only to the month', () => {
  assert.equal(R.documentText('2022-11', 'en-US'), 'Nov 2022');
  assert.equal(R.documentText('2024-10', 'en-US'), 'Oct 2024');
  // No day is invented: not "Nov 1, 2022".
  assert.doesNotMatch(R.documentText('2022-11', 'en-US'), /\b1\b/);
});

test('a chain whose document states no date says only when it was checked', () => {
  assert.equal(R.dateLine({ checkedOn: '2026-09-20' }, 'en-US'), 'Checked Sep 20, 2026');
  assert.equal(R.dateLine({ publishedOn: '2022-11' }, 'en-US'), 'Published Nov 2022');
  assert.equal(R.dateLine({}, 'en-US'), '');
  assert.equal(R.dateLine(null, 'en-US'), '');
});

test('a value that is not YYYY-MM-DD or YYYY-MM is left out with its clause, never "Invalid Date"', () => {
  const junk = ['', 'soon', '2022', '2022-1', '2022-13', '2022-00', '22-11-01', '2026-02-31',
    '2026-09-20T00:00:00Z', 'Nov 2022', '2026/09/20', 20260920, null, undefined, {}];
  for (const value of junk) {
    assert.equal(R.documentText(value, 'en-US'), null, `publishedOn ${JSON.stringify(value)}`);
    assert.equal(R.dayText(value, 'en-US'), null, `checkedOn ${JSON.stringify(value)}`);
    assert.equal(R.dateLine({ publishedOn: value, checkedOn: '2026-09-20' }, 'en-US'),
      'Checked Sep 20, 2026');
    assert.equal(R.dateLine({ publishedOn: '2022-11', checkedOn: value }, 'en-US'),
      'Published Nov 2022');
  }
  // A checked date is a whole day; a month alone is not one.
  assert.equal(R.dayText('2026-09', 'en-US'), null);
  // Surrounding space is forgiven, as Coach iPhone forgives it.
  assert.equal(R.dayText(' 2026-09-20 ', 'en-US'), 'Sep 20, 2026');
});

test('a day key is a local calendar day, not UTC midnight', (t) => {
  // Parsed as an instant, "2026-09-20" is the 19th anywhere west of Greenwich,
  // and CI runs in UTC, where the bug would not show. So both sides of it.
  const before = process.env.TZ;
  t.after(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });
  for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
    process.env.TZ = zone;
    assert.equal(R.dayText('2026-09-20', 'en-US'), 'Sep 20, 2026', zone);
    assert.equal(R.documentText('2026-09', 'en-US'), 'Sep 2026', zone);
  }
});

test('the date is written in the reader\'s locale', () => {
  // Compared with the runtime's own formatting rather than a literal, so a
  // newer ICU spelling "Sept" differently does not fail a correct build.
  const day = { year: 'numeric', month: 'short', day: 'numeric' };
  const month = { year: 'numeric', month: 'short' };
  for (const locale of ['en-GB', 'de-DE', 'ja-JP']) {
    const checked = new Date(2026, 8, 20).toLocaleDateString(locale, day);
    const published = new Date(2022, 10, 1).toLocaleDateString(locale, month);
    assert.equal(R.dateLine({ publishedOn: '2022-11', checkedOn: '2026-09-20' }, locale),
      `Published ${published} · checked ${checked}`, locale);
  }
  assert.notEqual(R.dayText('2026-09-20', 'de-DE'), R.dayText('2026-09-20', 'en-US'));
});

test('nothing on a place card warns: the line is two dates and no judgment', () => {
  for (const c of DATA.chains) {
    const line = R.dateLine(c, 'en-US');
    assert.ok(line, `${c.id} has a date to say`);
    assert.doesNotMatch(line, /Invalid|old|stale|out of date|warn|may have changed/i, c.id);
  }
});

test('every id in the bundled file is unique: the ids are the whole contract', () => {
  const all = R.catalogue(DATA).map((e) => e.id);
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.length > 50, 'chains and snacks both counted');
});

test('the catalogue covers chain items and gas-station snacks alike', () => {
  const index = R.index(DATA);
  const chilli = index['wendys-large-chili'];
  assert.equal(chilli.placeName, "Wendy's");
  const jerky = index['snack-jack-links-original-beef-jerky'];
  assert.equal(jerky.placeId, 'snacks');
  assert.equal(jerky.placeName, 'Gas station');
});

test('counts and the summary line count only what this copy has', () => {
  const wendys = DATA.chains.find((c) => c.id === 'wendys');
  const ids = ['wendys-large-chili', 'wendys-4-pc-tenders', 'gone-from-the-menu-2019'];
  assert.equal(R.countIn(ids, wendys.items), 2);
  assert.equal(R.summary(ids, DATA), '2 items at 1 place');
  assert.equal(R.summary(['wendys-large-chili', 'snack-rxbar-blueberry'], DATA),
    '2 items at 2 places');
  assert.equal(R.summary(['wendys-large-chili'], DATA), '1 item at 1 place');
  assert.equal(R.summary([], DATA), '');
  assert.equal(R.summary(['gone-from-the-menu-2019'], DATA), '',
    'an id nothing here knows is not counted on screen, though it still travels');
});
/* ---------------- the fixture ---------------- */

// coach/fixtures/web-plan-road-picks.txt: a link this app's own encoder wrote
// in a browser, with picks at two chains and a gas-station snack plus one id
// that is deliberately not in the file. The same bytes are checked into
// dugcanlift-site as lift/fixtures/web-plan-road-picks.txt, and the iOS and
// Android decoders read this file too. Never regenerate it from a decoder.
const FIXTURE = readFileSync('coach/fixtures/web-plan-road-picks.txt', 'utf8');

test('the road-picks fixture carries rf as a flat list of ids', async () => {
  const payload = JSON.parse(await P.unpack(FIXTURE));
  assert.equal(payload.v, 1, 'purely additive: no version bump');
  assert.equal(payload.t, 'plan');
  assert.ok(Array.isArray(payload.rf));
  assert.ok(payload.rf.every((id) => typeof id === 'string'));
  assert.deepEqual(R.fromWire(payload.rf), payload.rf, 'already normalised');

  const index = R.index(DATA);
  const places = new Set(payload.rf.filter((id) => index[id]).map((id) => index[id].placeId));
  assert.ok(places.size >= 3, 'two chains and the gas station at least');
  assert.ok(places.has('snacks'), 'a gas-station snack');
  assert.equal(R.missing(payload.rf, DATA).length, 1,
    'exactly one id the data does not have, so a decoder\'s skip rule is exercised');
});

/* ---------------- the copy is the kit's bytes ---------------- */

// The README has always said this file is a verbatim copy of the kit's and
// must not drift, and nothing checked it. The tests above check what the data
// means -- ids resolve, the dated charts carry their dates -- and every one of
// them passes just as happily on a copy several chains behind, so nothing here
// would ever say it had.
