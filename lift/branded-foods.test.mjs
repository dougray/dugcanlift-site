// The loader against a small database, and the reader against the real one.
// The real one is not in git: `node script/fetch-branded-foods.mjs` puts it in
// lift/foods-db/. CI fetches it first, so there it must be present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fetchBrandedFoods } from '../script/fetch-branded-foods.mjs';

await import('./barcode.js');
await import('./sqlite-read.js');
await import('./branded-foods.js');
const F = globalThis.LiftBrandedFoods;

const sha = (b) => createHash('sha256').update(b).digest('hex');

function sample(applicationId = 0x4c494654, userVersion = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'lift-foods-'));
  const path = join(dir, 's.db');
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${userVersion}`);
  db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
  db.exec('CREATE TABLE brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.exec(`CREATE TABLE products (code INTEGER PRIMARY KEY, name TEXT NOT NULL, brand INTEGER,
    kcal INTEGER NOT NULL, protein INTEGER NOT NULL, carbs INTEGER NOT NULL, fat INTEGER NOT NULL,
    fiber INTEGER, sugar INTEGER, satfat INTEGER, sodium INTEGER, serving INTEGER, ml INTEGER NOT NULL DEFAULT 0)`);
  db.exec("INSERT INTO meta VALUES ('released', '2026-10-29'); INSERT INTO brands VALUES (1, 'Acme')");
  db.exec("INSERT INTO products VALUES (36000291452, 'Oat Rings', 1, 3750, 125, 735, 67, 90, NULL, 0, 5005, 280, 0)");
  db.exec("INSERT INTO products VALUES (49000000450, 'Cola', NULL, 0, 0, 0, 0, NULL, NULL, NULL, 110, 3550, 1)");
  db.close();
  const bytes = readFileSync(path);
  rmSync(dir, { recursive: true });
  return bytes;
}

const readAt = (bytes) => async (offset, length) => new Uint8Array(bytes.subarray(offset, offset + length));

function manifestFor(db, gz = gzipSync(db)) {
  return {
    release: 'branded-foods-9999-01.1',
    url: 'https://example.invalid/x.db.gz',
    gz: { file: 'branded-foods-9999-01.1.db.gz', bytes: gz.length, sha256: sha(gz) },
    db: { file: 'branded-foods-9999-01.1.db', bytes: db.length, sha256: sha(db) },
  };
}

/** Cache Storage, as far as the loader uses it. */
function fakeCaches() {
  const store = new Map();
  return {
    store,
    open: async () => ({
      match: async (key) => (store.has(key) ? new Response(store.get(key)) : undefined),
      put: async (key, response) => { store.set(key, new Uint8Array(await response.arrayBuffer())); },
      delete: async (key) => store.delete(typeof key === 'string' ? key : key.url),
      keys: async () => [...store.keys()].map((url) => ({ url })),
    }),
  };
}

function env(body, over = {}) {
  const db = sample();
  const calls = [];
  return {
    calls,
    manifest: manifestFor(db),
    caches: fakeCaches(),
    fetch: async (url) => { calls.push(url); return new Response(body === undefined ? gzipSync(db) : body); },
    ...over,
  };
}

test('a product reads as stored: tenths divided, unknown stays null', async () => {
  const foods = await F.open(readAt(sample()));
  assert.equal(foods.released, '2026-10-29');
  assert.deepEqual(await foods.find('36000291452'), {
    name: 'Oat Rings', brand: 'Acme', serving: 28, perMilliliter: false,
    per100: { calories: 375, proteinG: 12.5, carbsG: 73.5, fatG: 6.7, fiberG: 9, sugarG: null, saturatedFatG: 0, sodiumMg: 500.5 },
  });
  const cola = await foods.find('49000000450');
  assert.equal(cola.perMilliliter, true);
  assert.equal(cola.brand, null);
  assert.equal(await foods.find('4006381333931'), null);
});

test('a database that is not LIFT\'s, or a newer format, is refused', async () => {
  await assert.rejects(F.open(readAt(sample(1, 1))));
  await assert.rejects(F.open(readAt(sample(0x4c494654, 2))));
});

test('downloads once, then answers from what it kept', async () => {
  const e = env();
  let told = 0;
  const first = await F.load({ ...e, onDownload: () => { told += 1; } });
  assert.equal((await first.find('36000291452')).name, 'Oat Rings');
  const again = await F.load({ ...e, onDownload: () => { told += 1; } });
  assert.equal((await again.find('36000291452')).name, 'Oat Rings');
  assert.deepEqual(e.calls, ['foods-db/branded-foods-9999-01.1.db.gz']);
  assert.equal(told, 1);
});

test('a server that already unzipped the file is fine', async () => {
  const e = env(sample());
  assert.ok(await (await F.load(e)).find('36000291452'));
});

test('the app page, a short file or an error is never kept or read', async () => {
  const gz = gzipSync(sample());
  for (const body of ['<!doctype html><title>LIFT</title>', gz.subarray(0, 200), gzipSync('something else')]) {
    const e = env(body);
    await assert.rejects(F.load(e));
    assert.equal(e.caches.store.size, 0);
  }
  await assert.rejects(F.load(env(undefined, { fetch: async () => new Response('', { status: 404 }) })));
});

test('a kept copy that is damaged is fetched again', async () => {
  const e = env();
  const db = sample();
  e.caches.store.set('foods-db/branded-foods-9999-01.1.db', new Uint8Array(db.length));
  assert.ok(await (await F.load(e)).find('36000291452'));
  assert.equal(e.calls.length, 1);
});

test('an older release is thrown away once the new one is kept', async () => {
  const e = env();
  e.caches.store.set('foods-db/branded-foods-2000-01.1.db', new Uint8Array(4));
  await F.load(e);
  assert.deepEqual([...e.caches.store.keys()], ['foods-db/branded-foods-9999-01.1.db']);
});

test('a browser that will not keep it still answers', async () => {
  const e = env(undefined, { caches: { open: async () => { throw new Error('no storage'); } } });
  assert.ok(await (await F.load(e)).find('36000291452'));
});

test('the build step refuses a file that does not match the manifest, naming it', async () => {
  const db = sample();
  const manifest = manifestFor(db);
  const dir = mkdtempSync(join(tmpdir(), 'lift-fetch-'));
  const serve = (body) => async () => new Response(body);
  await assert.rejects(fetchBrandedFoods({ manifest, dir, fetch: serve(gzipSync('wrong')) }), /branded-foods\.json/);
  await assert.rejects(fetchBrandedFoods({
    manifest: { ...manifest, db: { ...manifest.db, sha256: sha(Buffer.from('x')) } }, dir, fetch: serve(gzipSync(db)),
  }), /branded-foods\.json/);
  assert.deepEqual(readdirSync(dir), []);
  writeFileSync(join(dir, 'branded-foods-2000-01.1.db.gz'), 'old');
  await fetchBrandedFoods({ manifest, dir, fetch: serve(gzipSync(db)) });
  assert.deepEqual(readdirSync(dir), [manifest.gz.file]);
  // Already there and right: nothing is fetched.
  await fetchBrandedFoods({ manifest, dir, fetch: async () => { throw new Error('fetched again'); } });
  rmSync(dir, { recursive: true });
});

const manifest = JSON.parse(readFileSync(new URL('./branded-foods.json', import.meta.url)));
const gzPath = new URL(`./foods-db/${manifest.gz.file}`, import.meta.url);
const real = existsSync(gzPath);

test('the real database is here to test', { skip: !real && !process.env.CI }, () => {
  assert.ok(real, 'run: node script/fetch-branded-foods.mjs');
});

test('the real database answers as SQLite does', { skip: !real }, async () => {
  const gz = readFileSync(gzPath);
  assert.equal(sha(gz), manifest.gz.sha256);
  const bytes = gunzipSync(gz);
  assert.equal(sha(bytes), manifest.db.sha256);

  const dir = mkdtempSync(join(tmpdir(), 'lift-real-'));
  writeFileSync(join(dir, 'real.db'), bytes);
  const sqlite = new DatabaseSync(join(dir, 'real.db'), { readOnly: true });
  const foods = await F.open(readAt(bytes));
  assert.equal(foods.released, '2026-10-29');

  const tenth = (v) => (v === null ? null : v / 10);
  const query = sqlite.prepare(`SELECT p.*, b.name AS brandName FROM products p
    LEFT JOIN brands b ON b.id = p.brand WHERE p.code = ?`);
  // Every 212th product, about 2,000, plus both ends of the key range.
  const codes = sqlite.prepare('SELECT code FROM (SELECT code, row_number() OVER (ORDER BY code) AS n FROM products) WHERE n % 212 = 0').all()
    .map((r) => r.code);
  codes.push(sqlite.prepare('SELECT min(code) AS c FROM products').get().c);
  codes.push(sqlite.prepare('SELECT max(code) AS c FROM products').get().c);
  assert.ok(codes.length > 1900);
  for (const code of codes) {
    const r = query.get(code);
    assert.deepEqual(await foods.find(String(code)), {
      name: r.name, brand: r.brandName, serving: tenth(r.serving), perMilliliter: r.ml === 1,
      per100: {
        calories: r.kcal / 10, proteinG: r.protein / 10, carbsG: r.carbs / 10, fatG: r.fat / 10,
        fiberG: tenth(r.fiber), sugarG: tenth(r.sugar), saturatedFatG: tenth(r.satfat), sodiumMg: tenth(r.sodium),
      },
    }, `code ${code}`);
  }
  sqlite.close();
  rmSync(dir, { recursive: true });

  // One drink, by every spelling of its code.
  const B = globalThis.LiftBarcode;
  for (const spelling of ['049000000450', '0049000000450', '00049000000450', '0 49000 00045 0']) {
    const hit = await foods.find(B.typed(spelling).code);
    assert.equal(hit.perMilliliter, true, spelling);
    assert.match(hit.name, /coke/i, spelling);
  }
});
