// Name search over the bundled USDA database: the FTS5 reader against SQLite's
// own answers, then the ranking and the junk-input rules. A small database built
// here, then the real one when it is present (CI fetches it first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

await import('./sqlite-read.js');
await import('./name-search.js');
await import('./branded-foods.js');
const N = globalThis.LiftNameSearch;
const F = globalThis.LiftBrandedFoods;

const readAt = (bytes) => async (offset, length) => new Uint8Array(bytes.subarray(offset, offset + length));

/** A LIFT food database with the builder's schema, `rows` as [code, name, brand, ml]. */
function build(rows, { optimize = true, batches = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lift-search-'));
  const path = join(dir, 's.db');
  const db = new DatabaseSync(path);
  db.exec('PRAGMA application_id = 1279870548; PRAGMA user_version = 1');
  db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
  db.exec('CREATE TABLE brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.exec(`CREATE TABLE products (code INTEGER PRIMARY KEY, name TEXT NOT NULL, brand INTEGER,
    kcal INTEGER NOT NULL, protein INTEGER NOT NULL, carbs INTEGER NOT NULL, fat INTEGER NOT NULL,
    fiber INTEGER, sugar INTEGER, satfat INTEGER, sodium INTEGER, serving INTEGER, ml INTEGER NOT NULL DEFAULT 0)`);
  db.exec(`CREATE VIRTUAL TABLE search USING fts5(
    text, content='', detail=none, tokenize='unicode61 remove_diacritics 2')`);
  db.exec("INSERT INTO meta VALUES ('released', '2026-10-29')");
  const brands = new Map();
  const addProduct = db.prepare('INSERT INTO products VALUES (?, ?, ?, 1000, 100, 100, 100, NULL, NULL, NULL, NULL, 280, ?)');
  const addText = db.prepare('INSERT INTO search(rowid, text) VALUES (?, ?)');
  const per = Math.ceil(rows.length / batches);
  for (let b = 0; b < batches; b++) {
    db.exec('BEGIN');
    for (const [code, name, brand, ml] of rows.slice(b * per, (b + 1) * per)) {
      if (brand && !brands.has(brand)) {
        brands.set(brand, brands.size + 1);
        db.prepare('INSERT INTO brands VALUES (?, ?)').run(brands.get(brand), brand);
      }
      addProduct.run(code, name, brand ? brands.get(brand) : null, ml ? 1 : 0);
      addText.run(code, brand ? `${name} ${brand}` : name);
    }
    db.exec('COMMIT');
  }
  if (optimize) db.exec("INSERT INTO search(search) VALUES('optimize')");
  db.close();
  const bytes = readFileSync(path);
  rmSync(dir, { recursive: true });
  return bytes;
}

const names = async (bytes, query, limit) => (await (await F.open(readAt(bytes))).search(query, limit)).map((p) => p.name);

const SMALL = [
  [11, 'OAT RINGS, HONEY', 'Acme Foods', false],
  [12, 'OAT RINGS', 'Acme Foods', false],
  [13, 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE', 'Zed', false],
  [14, 'HONEY OAT BARS', 'Acme Foods', false],
  [15, 'COLA', null, true],
  [16, 'CAFÉ LATTE', 'Beans Co', false],
  [17, 'COFFEE, ICED', 'Beans Co', false],
  [18, "TRADER JOE'S, CORNICHONS", "Joe's Market", false],
];

test('words are the index\'s tokens: no accents, no case, no punctuation', () => {
  assert.deepEqual(N.words("  Joe's  CAFÉ-latte!! 2% "), ['joe', 's', 'cafe', 'latte', '2']);
  assert.deepEqual(N.words('crème brûlée'), ['creme', 'brulee']);
  assert.deepEqual(N.words('a b c d e f g h i j k'), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.equal(N.words('x'.repeat(500))[0].length, 40);
});

test('junk finds nothing and asks nothing of the file', async () => {
  const bytes = build(SMALL);
  for (const junk of ['', '   ', '!!!', '--', '%%%%', '"', "'", '\u0000', 'o', undefined, null, 42, {}]) {
    assert.deepEqual(await names(bytes, junk), [], JSON.stringify(junk));
  }
  assert.deepEqual(await names(bytes, 'zzzz'), []);
  assert.deepEqual(await names(bytes, 'oat zzzz'), []);
  // A very long paste is cut to its first words, and none of the names starts with
  // all of them, so the shorter name leads.
  assert.deepEqual(await names(bytes, 'oat '.repeat(2000)),
    ['OAT RINGS', 'HONEY OAT BARS', 'OAT RINGS, HONEY', 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE']);
  // SQL in the box is only words.
  assert.deepEqual(await names(bytes, "'; DROP TABLE products; --"), []);
});

test('every word must be there, the last as the start of one', async () => {
  const bytes = build(SMALL);
  assert.deepEqual(await names(bytes, 'oat ri'), ['OAT RINGS', 'OAT RINGS, HONEY', 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE']);
  // An earlier word is a whole word: "oa" is not "oat".
  assert.deepEqual(await names(bytes, 'oa rings'), []);
  assert.deepEqual(await names(bytes, 'rings oat'), ['OAT RINGS', 'OAT RINGS, HONEY', 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE']);
  assert.deepEqual(await names(bytes, 'honey'), ['HONEY OAT BARS', 'OAT RINGS, HONEY']);
});

test('the brand is searched with the name', async () => {
  const bytes = build(SMALL);
  assert.deepEqual(await names(bytes, 'acme oat'), ['OAT RINGS', 'HONEY OAT BARS', 'OAT RINGS, HONEY']);
  const found = await (await F.open(readAt(bytes))).search('zed');
  assert.equal(found[0].brand, 'Zed');
});

test('a name that starts with what was typed comes first, then the shorter one', async () => {
  const bytes = build(SMALL);
  // Two names start with "oat", the shorter first; the others have it later and
  // follow, shorter first too.
  assert.deepEqual(await names(bytes, 'oat'),
    ['OAT RINGS', 'OAT RINGS, HONEY', 'HONEY OAT BARS', 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE']);
  assert.deepEqual(await names(bytes, 'oat rings'), ['OAT RINGS', 'OAT RINGS, HONEY', 'CRUNCHY OAT RINGS CEREAL, FAMILY SIZE']);
});

test('the limit is respected and a tie breaks by name, then code', async () => {
  const rows = [];
  for (let i = 0; i < 40; i += 1) rows.push([1000 + i, `PLAIN OAT ${String(i % 4)}`, null, false]);
  const bytes = build(rows);
  const found = await (await F.open(readAt(bytes))).search('plain', 10);
  assert.equal(found.length, 10);
  assert.deepEqual(found.map((p) => p.name), Array(10).fill(0).map((_, i) => `PLAIN OAT ${Math.floor(i / 10)}`));
  assert.deepEqual(found.map((p) => p.code), Array.from({ length: 10 }, (_, i) => 1000 + i * 4));
  assert.equal((await (await F.open(readAt(bytes))).search('plain')).length, 25);
});

test('accents and case are folded, both ways', async () => {
  const bytes = build(SMALL);
  assert.deepEqual(await names(bytes, 'cafe'), ['CAFÉ LATTE']);
  assert.deepEqual(await names(bytes, 'CAFÉ'), ['CAFÉ LATTE']);
  assert.deepEqual(await names(bytes, 'joe s'), ["TRADER JOE'S, CORNICHONS"]);
  assert.deepEqual(await names(bytes, "joe's"), ["TRADER JOE'S, CORNICHONS"]);
});

test('a result is the product a barcode gives, a drink flagged per 100 ml', async () => {
  const bytes = build(SMALL);
  const foods = await F.open(readAt(bytes));
  const cola = (await foods.search('cola'))[0];
  assert.equal(cola.perMilliliter, true);
  assert.equal(cola.brand, null);
  assert.equal(cola.code, 15);
  const viaBarcode = await foods.find('15');
  assert.deepEqual({ name: cola.name, brand: cola.brand, per100: cola.per100, serving: cola.serving, perMilliliter: cola.perMilliliter }, viaBarcode);
  assert.equal(cola.per100.calories, 100);
  assert.equal(cola.serving, 28);
});

test('a database whose index is in several segments is refused, not misread', async () => {
  const rows = SMALL.map((r, i) => [...r]);
  const bytes = build(rows, { optimize: false, batches: 4 });
  await assert.rejects((await F.open(readAt(bytes))).search('oat'), /segments/);
});

test('remembered foods are matched by the same words, newest first', () => {
  const foods = [
    { code: '1', name: 'Oat Rings', brand: 'Acme', updatedAt: 10 },
    { code: '2', name: 'Oats, rolled', updatedAt: 30 },
    { code: '3', name: 'Cola', updatedAt: 20 },
    { code: '4', name: 'Rolled oat bars', brand: 'Zed', updatedAt: 5 },
  ];
  assert.deepEqual(N.remembered(foods, 'oat').map((f) => f.code), ['2', '1', '4']);
  assert.deepEqual(N.remembered(foods, 'acme oat ri').map((f) => f.code), ['1']);
  assert.deepEqual(N.remembered(foods, 'ro oat'), []);
  assert.deepEqual(N.remembered(foods, '  '), []);
  assert.deepEqual(N.remembered(foods, '%%'), []);
});

/* ----- the reader against SQLite's own FTS5 ----- */

/** A deterministic mix of words, so doclists run over many leaf pages. */
function bulk(count) {
  const common = ['protein', 'bar', 'chocolate', 'chip', 'organic', 'milk', 'sea', 'salt'];
  const rare = ['quest', 'kind', 'zephyr', 'yuzu', 'marzipan', 'plum'];
  const rows = [];
  let seed = 7;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < count; i += 1) {
    const parts = [common[next(common.length)], common[next(common.length)]];
    if (next(9) === 0) parts.push(rare[next(rare.length)]);
    if (next(5) === 0) parts.push(`${next(40)}%`);
    rows.push([100000 + i * 37 + next(30), parts.join(' ').toUpperCase(), next(4) === 0 ? 'Brand ' + next(6) : null, false]);
  }
  return rows;
}

async function agrees(bytes, queries) {
  const dir = mkdtempSync(join(tmpdir(), 'lift-oracle-'));
  const path = join(dir, 'o.db');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path, bytes);
  const sqlite = new DatabaseSync(path, { readOnly: true });
  const index = await N.openIndex(await globalThis.LiftSqlite.open(readAt(bytes)));
  for (const q of queries) {
    const w = N.words(q);
    const match = w.map((x, i) => (i === w.length - 1 ? `${x}*` : x)).join(' ');
    const want = w.length === 1 && w[0].length < 2 ? []
      : sqlite.prepare('SELECT rowid FROM search WHERE search MATCH ? ORDER BY rowid').all(match).map((r) => r.rowid);
    assert.deepEqual(await N.candidates(index, q, 1e9), want, q);
    const capped = await N.candidates(index, q, 50);
    if (w.length > 1) {
      assert.deepEqual(capped, want.slice(0, 50), `${q} capped`);
    } else {
      // Alone, a word's own matches come before what it starts, so the first
      // of them are not always the lowest codes: they are some of the matches.
      assert.equal(capped.length, Math.min(50, want.length), `${q} capped`);
      assert.ok(capped.every((c) => want.includes(c)), `${q} capped, all matches`);
    }
    assert.ok(capped.every((c, i) => i === 0 || c > capped[i - 1]), `${q} in order`);
  }
  sqlite.close();
  rmSync(dir, { recursive: true });
}

test('across many pages the codes are exactly what SQLite\'s MATCH finds', async () => {
  const bytes = build(bulk(9000));
  assert.ok(bytes.length > 100 * 4096, 'a database of many pages');
  await agrees(bytes, ['protein', 'prot', 'protein bar', 'bar protein', 'chocolate chip', 'sea salt choc', 'quest', 'quest protein',
    'milk 5', 'organic milk bar sal', 'zephyr', 'marz', 'plum yuzu', 'brand 2', 'brand 2 protein', 'nothing', 'pr', 'm', 'zzz']);
});

test('a search that matches more than the cap keeps the first of them by code', async () => {
  const bytes = build(bulk(9000));
  const index = await N.openIndex(await globalThis.LiftSqlite.open(readAt(bytes)));
  const all = await N.candidates(index, 'protein', 1e9);
  assert.ok(all.length > 1500);
  const some = await N.candidates(index, 'protein', N.CAP);
  assert.equal(some.length, N.CAP);
  assert.deepEqual(some, all.slice(0, N.CAP));
  assert.ok(some.every((c, i) => i === 0 || c > some[i - 1]));
});

const manifest = JSON.parse(readFileSync(new URL('./branded-foods.json', import.meta.url)));
const gzPath = new URL(`./foods-db/${manifest.gz.file}`, import.meta.url);
const real = existsSync(gzPath);

test('the real database: the same codes as SQLite, and a name finds the product its barcode gives', { skip: !real }, async () => {
  const bytes = gunzipSync(readFileSync(gzPath));
  await agrees(bytes, ['chocolate', 'choc', 'greek yogurt', 'quest protein bar', 'cola', "joe's", 'trader joe s', 'kind bar',
    'ch', 'salt and vinegar chips', 'organic tomatoes diced', 'coca', 'hershey s', 'milk chocolate hersh', 'zzzzqq', 'c', '2%']);

  const foods = await F.open(readAt(bytes));
  const hits = await foods.search('coca cola');
  assert.equal(hits.length, 25);
  for (const hit of hits.slice(0, 5)) {
    const again = await foods.find(String(hit.code));
    assert.deepEqual({ name: hit.name, brand: hit.brand, per100: hit.per100, serving: hit.serving, perMilliliter: hit.perMilliliter }, again);
  }
  assert.deepEqual(await foods.search('!!! ---'), []);
});
