// The reader is checked against SQLite itself: node:sqlite writes a database
// shaped to exercise every page kind, and both read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await import('./sqlite-read.js');
const S = globalThis.LiftSqlite;

function build(fill) {
  const dir = mkdtempSync(join(tmpdir(), 'lift-sqlite-'));
  const path = join(dir, 't.db');
  const db = new DatabaseSync(path);
  db.exec('PRAGMA page_size = 512; PRAGMA application_id = 1279870548; PRAGMA user_version = 1');
  fill(db);
  db.close();
  const bytes = new Uint8Array(readFileSync(path));
  rmSync(dir, { recursive: true });
  return bytes;
}
const readAt = (bytes) => async (offset, length) => bytes.subarray(offset, offset + length);

const rows = [];
for (let i = 1; i <= 4000; i++) {
  rows.push([i * 7919, `Product ${i}`, i % 5 ? i % 40 : null, i % 3 ? i * 11 : null, -i, i * 1.5]);
}
rows.push([99999999999999, 'Fourteen digits', 0, 1, 2, 3.25]);
rows.push([5, 'Crème brûlée ' + 'x'.repeat(3000), 70000, 5000000000, 0, 0.5]);

const bytes = build((db) => {
  db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
  db.exec('CREATE TABLE products (code INTEGER PRIMARY KEY, name TEXT NOT NULL, a INTEGER, b INTEGER, c INTEGER, d REAL)');
  const meta = db.prepare('INSERT INTO meta VALUES (?, ?)');
  meta.run('released', '2026-10-29');
  for (let i = 0; i < 60; i++) meta.run(`key${i}`, 'v'.repeat(40));
  const insert = db.prepare('INSERT INTO products VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  for (const r of rows) insert.run(...r);
  db.exec('COMMIT');
});

test('header', async () => {
  const db = await S.open(readAt(bytes));
  assert.equal(db.applicationId, 1279870548);
  assert.equal(db.userVersion, 1);
});

test('every row comes back as SQLite stored it', async () => {
  const db = await S.open(readAt(bytes));
  for (const [code, ...rest] of rows) {
    const got = await db.row('products', code);
    // The rowid column is stored as NULL in the record; the reader hands back the record.
    assert.deepEqual(got, [null, ...rest], `rowid ${code}`);
  }
});

test('a rowid that is not there is null', async () => {
  const db = await S.open(readAt(bytes));
  for (const code of [1, 7918, 7920, 4000 * 7919 + 1, 100000000000000]) {
    assert.equal(await db.row('products', code), null, `rowid ${code}`);
  }
});

test('a WITHOUT ROWID table is read whole, across several pages', async () => {
  const db = await S.open(readAt(bytes));
  const meta = new Map(await db.all('meta'));
  assert.equal(meta.get('released'), '2026-10-29');
  assert.equal(meta.size, 61);
});

test('a file that is not a database is refused', async () => {
  await assert.rejects(S.open(readAt(new TextEncoder().encode('<!doctype html>'.repeat(100)))));
});

test('a file cut short fails rather than answering', async () => {
  const half = bytes.subarray(0, bytes.length >> 1);
  const db = await S.open(readAt(half));
  await assert.rejects(async () => { for (const [code] of rows) await db.row('products', code); });
});
