#!/usr/bin/env node
// Puts the food database lift/branded-foods.json names into lift/foods-db/,
// where Jekyll copies it into the built site. The file is in no repository:
// it is a release asset of dugcanlift-kit, and both of its hashes are checked
// here. Run by pages.yml, ci.yml and script/jekyll.
//
//   node script/fetch-branded-foods.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function fetchBrandedFoods({ manifest, dir, fetch = globalThis.fetch }) {
  const target = join(dir, manifest.gz.file);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(target) || sha256(readFileSync(target)) !== manifest.gz.sha256) {
    const response = await fetch(manifest.url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for the file lift/branded-foods.json names`);
    const gz = Buffer.from(await response.arrayBuffer());
    if (sha256(gz) !== manifest.gz.sha256) {
      throw new Error('The download does not match gz.sha256 in lift/branded-foods.json');
    }
    if (sha256(gunzipSync(gz)) !== manifest.db.sha256) {
      throw new Error('The database does not match db.sha256 in lift/branded-foods.json');
    }
    writeFileSync(`${target}.part`, gz);
    renameSync(`${target}.part`, target);
  } else if (sha256(gunzipSync(readFileSync(target))) !== manifest.db.sha256) {
    throw new Error('The database does not match db.sha256 in lift/branded-foods.json');
  }
  // One release in the site at a time.
  for (const name of readdirSync(dir)) {
    if (name !== manifest.gz.file) rmSync(join(dir, name));
  }
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const manifest = JSON.parse(readFileSync(join(root, 'lift/branded-foods.json'), 'utf8'));
  await fetchBrandedFoods({ manifest, dir: join(root, 'lift/foods-db') });
  console.log(`lift/foods-db/${manifest.gz.file}`);
}
