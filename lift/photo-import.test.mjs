import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import vm from 'node:vm';

// Import from a photo (LIFT superproject,
// docs/superpowers/plans/2026-11-12-recime-1-photo-import.md Task 9, as the
// 2026-11-30 plan settles it). The reader is the kit's ocr/web/ folder,
// vendored byte for byte into lift/ocr/; this file checks the copy, that it is
// asked for from this site only, that it stays out of the install bundle, and
// that a picture never reaches a backup. Run from the repo root:
// node --test lift/*.test.mjs

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (f) => readFileSync(f, 'utf8');

const OCR = 'lift/ocr';
const manifest = read(`${OCR}/ocr-files.sha256`).trim().split('\n').map((line) => {
  const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
  assert.ok(m, `ocr-files.sha256 line is not "<sha256>  <path>": ${line}`);
  return { hash: m[1], listed: m[2] };
});
// The kit's web/ files ship here, all but its tests, with the English data's
// licence beside them; the manifest's other lines (the fixtures, the
// preparation numbers, the raw traineddata) stay in the kit.
const KIT_ONLY = new Set(['web/photo-text.test.mjs', 'web/quality.test.mjs']);
const web = manifest
  .filter((m) => (m.listed.startsWith('web/') && !KIT_ONLY.has(m.listed)) || m.listed === 'LICENSE-tessdata.txt')
  .map((m) => ({ ...m, here: m.listed.replace(/^web\//, '') }));

const filesUnder = (dir, prefix = '') => readdirSync(dir).flatMap((name) => {
  const rel = prefix + name;
  return statSync(`${dir}/${name}`).isDirectory() ? filesUnder(`${dir}/${name}`, rel + '/') : [rel];
});

test("the reader files are the kit's, byte for byte", () => {
  assert.ok(web.length >= 6, 'the manifest lists the web reader');
  web.forEach(({ hash, here }) => {
    assert.equal(sha(readFileSync(`${OCR}/${here}`)), hash, `${OCR}/${here} does not match ocr-files.sha256`);
  });
  const listed = new Set(web.map((m) => m.here));
  const extra = filesUnder(OCR).filter((f) => f !== 'ocr-files.sha256' && !listed.has(f));
  assert.deepEqual(extra, [], 'nothing in lift/ocr that the kit manifest does not list under web/');
});

/* ---------------- the vendored library, and who may name a CDN ---------------- */

// VENDOR.md's table: | `file` | version | bytes | `sha256` |. These files
// are the library as its authors built it; they name CDN defaults inside,
// and they are exempt by their pinned hashes and nothing else.
const vendored = read(`${OCR}/VENDOR.md`).split('\n')
  .map((line) => /^\|\s*`([^`|]+)`\s*\|.*`([0-9a-f]{64})`\s*\|\s*$/.exec(line))
  .filter(Boolean)
  .map((m) => ({ file: m[1].trim(), hash: m[2] }));

test('the vendored files are the pinned release', () => {
  // All three Tesseract.js 7 cores: the browser's own feature test picks
  // relaxed SIMD, SIMD or neither, and each is exempt only by its own hash.
  ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-relaxedsimd-lstm.wasm.js', 'eng.traineddata.gz'].forEach((f) => assert.ok(vendored.some((v) => v.file === f), `VENDOR.md pins ${f}`));
  vendored.forEach(({ file, hash }) => assert.equal(sha(readFileSync(`${OCR}/${file}`)), hash, file));
});

const scripts = [
  ...readdirSync('lift').filter((f) => f.endsWith('.js')).map((f) => `lift/${f}`),
  ...readdirSync('lift/cook').filter((f) => f.endsWith('.js')).map((f) => `lift/cook/${f}`),
  ...readdirSync(OCR).filter((f) => f.endsWith('.js')).map((f) => `${OCR}/${f}`),
];
const exemptHashes = new Set(vendored.filter((v) => v.file.endsWith('.js')).map((v) => v.hash));

test('only the pinned library may name a CDN', () => {
  const cdn = /jsdelivr|unpkg|cdnjs|tessdata\.projectnaptha|githubusercontent/i;
  scripts.forEach((f) => {
    const bytes = readFileSync(f);
    if (exemptHashes.has(sha(bytes))) return;
    assert.ok(!cdn.test(bytes.toString('utf8')), `${f} names a CDN`);
  });
  // photo-text.js holds no address at all: every path it gives is the base.
  assert.ok(!/https?:/.test(read(`${OCR}/photo-text.js`)), 'photo-text.js holds an http address');
});

test('the exemption is the pinned library files and no other', () => {
  const exempt = scripts.filter((f) => exemptHashes.has(sha(readFileSync(f)))).sort();
  assert.deepEqual(exempt, vendored.filter((v) => v.file.endsWith('.js')).map((v) => `${OCR}/${v.file}`).sort());
  assert.ok(!exempt.includes(`${OCR}/photo-text.js`));
});

/* ---------------- asked for from this site only ---------------- */

const reader = (() => {
  const context = { console };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(read(`${OCR}/photo-text.js`)
    + '\n;this.__r = typeof LiftPhotoText !== "undefined" ? LiftPhotoText : window.LiftPhotoText;', context);
  return context.__r;
})();

test('the reader is asked for from this site only', () => {
  const options = reader.workerOptions('/lift/ocr/');
  ['workerPath', 'corePath', 'langPath'].forEach((k) => {
    const path = String(options[k]);
    assert.ok(path === '/lift/ocr' || path.startsWith('/lift/ocr/'), `${k} is ${path}`);
  });
  assert.equal(options.workerBlobURL, false, 'no blob worker that would pull its script from a CDN');
  assert.equal(options.cacheMethod, 'none');
  const app = read('lift/app.js');
  assert.match(app, /LiftPhotoText\.configure\(\{ base: '\/lift\/ocr\/' \}\);/);
  // Loaded by its own script tag, never import().
  ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'import('].forEach((word) => {
    assert.ok(!read(`${OCR}/photo-text.js`).includes(word), `photo-text.js: ${word}`);
  });
});

/* ---------------- the service worker ---------------- */

const swSource = read('lift/sw.js');
const sw = (() => {
  const context = { self: { addEventListener() {}, location: { origin: 'https://www.dugcanlift.com' } } };
  vm.createContext(context);
  vm.runInContext(swSource + '\n;this.cachesToDelete = cachesToDelete; this.CACHE = CACHE; this.SHELL = SHELL;'
    + ' this.OCR_ASSETS = OCR_ASSETS;', context);
  return context;
})();

test('the reader is not in the shell', () => {
  const ocr = sw.SHELL.filter((u) => u.startsWith('/lift/ocr/'));
  assert.deepEqual([...ocr], ['/lift/ocr/photo-text.js']);
  const html = read('lift/index.html');
  assert.ok(html.includes('<script src="ocr/photo-text.js">'));
  assert.ok(html.indexOf('<script src="ocr/photo-text.js">') < html.indexOf('<script src="app.js">'));
  assert.ok(!html.includes('tesseract'), 'the library loads on the first pick, not on every visit');
});

test("the reader's cache is named for the pinned SIMD core", () => {
  const core = readFileSync(`${OCR}/tesseract-core-simd-lstm.wasm.js`);
  assert.equal(sw.OCR_ASSETS, `lift-ocr-assets-${sha(core).slice(0, 8)}`);
});

test("the reader's cache survives an app update and an old one is pruned", () => {
  assert.deepEqual(
    [...sw.cachesToDelete(['lift-v1', 'lift-ocr-assets-deadbeef', sw.OCR_ASSETS, sw.CACHE], sw.CACHE)],
    ['lift-v1', 'lift-ocr-assets-deadbeef']);
  assert.deepEqual([...sw.cachesToDelete([sw.OCR_ASSETS, sw.CACHE], sw.CACHE)], []);
  // Coach web's reader cache, on the same origin, is Coach's to prune.
  assert.deepEqual([...sw.cachesToDelete(['coach-ocr-assets-deadbeef', 'coach-ocr-assets-c58b46a4'], sw.CACHE)], []);
});

test('reader files outside the shell are kept in their own cache, and a miss is a 404', () => {
  assert.match(swSource, /caches\.open\(OCR_ASSETS\)/);
  assert.match(swSource, /status: 404/);
  assert.match(swSource, /url\.pathname\.startsWith\('\/lift\/ocr\/'\) && !SHELL\.includes\(url\.pathname\)/);
});

/* ---------------- the page ---------------- */

test('a picked photo never reaches a backup', () => {
  const backup = read('lift/backup.js');
  assert.ok(!/rp-photo|ocr|LiftPhotoText/.test(backup));
  // The pictures are never written anywhere: no storage call near the reader.
  const app = read('lift/app.js');
  const i = app.indexOf("$('#rp-photo-input').addEventListener('change'");
  const body = app.slice(i, app.indexOf('\n});\n', i));
  assert.ok(i > 0);
  assert.ok(!/save\(|localStorage|indexedDB|IDB/.test(body), 'the change handler stores nothing');
});

test('the words are the spec\'s', () => {
  const html = read('lift/index.html');
  const app = read('lift/app.js');
  assert.ok(html.includes('>Import from a photo</button>'));
  assert.ok(app.includes("'Reading the photo\\u2026'"));
  assert.ok(app.includes("'Check the numbers. A photo can misread them.'"));
  assert.ok(app.includes("\"Couldn't read any text in that photo. Try a clearer or closer one.\""));
});

test('up to four pictures, and the input takes more than one', () => {
  assert.match(read('lift/index.html'), /<input type="file" id="rp-photo-input" accept="image\/\*" multiple/);
  assert.match(read('lift/app.js'), /\.slice\(0, LiftPhotoText\.MAX_PICTURES\)/);
});
