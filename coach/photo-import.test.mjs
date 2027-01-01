import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import vm from 'node:vm';

// Import from a photo: the vendored reader in coach/ocr/ (dugcanlift-kit's
// ocr/web/, byte for byte), where it may be fetched from, how the service
// worker keeps it, and the page around it. Test names follow LIFT superproject
// docs/superpowers/plans/2026-11-12-recime-1-photo-import.md Task 9.
// Run from the repo root: node --test coach/*.test.mjs

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const OCR = 'coach/ocr';

/* ---------------- the kit's bytes ---------------- */

// The kit's manifest, unedited: it lists every file under the kit's ocr/
// (fixtures, the preparation recipe, the raw traineddata) as well as web/.
// Coach ships only the web/ files, in coach/ocr/, so only those lines are
// checked here, each against the file of the same name.
const manifest = readFileSync(`${OCR}/ocr-files.sha256`, 'utf8').trim().split('\n').map((line) => {
  const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
  assert.ok(m, `ocr-files.sha256 line is not "<sha256>  <path>": ${line}`);
  return { hash: m[1], listed: m[2] };
});
// Plus the English data's license, which the kit keeps beside web/ rather
// than in it; Coach ships it in coach/ocr/ with the rest.
const shipped = manifest.filter((m) => m.listed.startsWith('web/'))
  .map((m) => ({ ...m, here: m.listed.slice('web/'.length) }))
  .filter((m) => !/(^|\/)(package(-lock)?\.json|[^/]+\.test\.mjs)$/.test(m.here))
  .concat(manifest.filter((m) => m.listed === 'LICENSE-tessdata.txt').map((m) => ({ ...m, here: m.listed })));

const filesUnder = (dir, prefix = '') => readdirSync(dir).flatMap((name) => {
  const rel = prefix + name;
  return statSync(`${dir}/${name}`).isDirectory() ? filesUnder(`${dir}/${name}`, rel + '/') : [rel];
});

test("the reader files are the kit's, byte for byte", () => {
  assert.ok(shipped.length >= 7, 'the library, its worker, three cores, the English data and photo-text.js');
  assert.ok(shipped.some((m) => m.here === 'LICENSE-tessdata.txt'));
  shipped.forEach(({ hash, here }) => {
    assert.equal(sha(readFileSync(`${OCR}/${here}`)), hash, `${OCR}/${here} does not match ocr-files.sha256`);
  });
});

test('nothing sits in coach/ocr that the kit manifest does not list', () => {
  const listed = new Set(shipped.map((m) => m.here).concat(['ocr-files.sha256']));
  filesUnder(OCR).forEach((f) => assert.ok(listed.has(f), `${OCR}/${f} is not in the kit's manifest`));
});

/* ---------------- where it may come from ---------------- */

// The vendored Tesseract.js, its worker and its cores carry CDN addresses and
// network calls by nature (the library's defaults, which photo-text.js
// overrides). They are exempt by the hashes VENDOR.md pins, and nothing else
// is.
const vendor = readFileSync(`${OCR}/VENDOR.md`, 'utf8');
const pinned = new Set([...vendor.matchAll(/\b([0-9a-f]{64})\b/g)].map((m) => m[1]));
const ocrScripts = filesUnder(OCR).filter((f) => f.endsWith('.js'));
const isVendored = (f) => pinned.has(sha(readFileSync(`${OCR}/${f}`)));

// The exemption, spelled out: the five vendored scripts by hash (VENDOR.md's
// table, Tesseract.js 7.0.0 and all three of its LSTM cores). Change these
// only with a new vendored release from the kit.
const EXEMPT = {
  'tesseract.min.js': '000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e',
  'worker.min.js': '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d',
  'tesseract-core-lstm.wasm.js': 'eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680',
  'tesseract-core-simd-lstm.wasm.js': 'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38',
  'tesseract-core-relaxedsimd-lstm.wasm.js': '861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3',
};

test('the no-network exemption is exactly the five vendored scripts, by hash', () => {
  Object.entries(EXEMPT).forEach(([f, hash]) => {
    assert.equal(sha(readFileSync(`${OCR}/${f}`)), hash, f);
    assert.ok(pinned.has(hash), `${f} is in VENDOR.md`);
  });
  assert.deepEqual(ocrScripts.filter(isVendored).sort(), Object.keys(EXEMPT).sort());
});

test('the vendored files are the pinned release', () => {
  ['tesseract.min.js', 'worker.min.js'].forEach((f) => {
    assert.ok(isVendored(f), `${f}'s hash is not in VENDOR.md`);
  });
  const cores = ocrScripts.filter((f) => /core.*\.wasm\.js$/.test(f));
  assert.deepEqual(cores.sort(), ['tesseract-core-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js'], 'all three Tesseract.js 7 LSTM cores (Doug, 2026-12-02)');
  cores.forEach((f) => assert.ok(isVendored(f), `${f}'s hash is not in VENDOR.md`));
});

test('only the pinned library may name a CDN', () => {
  const cdn = /jsdelivr|unpkg|cdnjs|githubusercontent|https?:\/\//i;
  ocrScripts.filter((f) => !isVendored(f)).forEach((f) => {
    assert.ok(!cdn.test(readFileSync(`${OCR}/${f}`, 'utf8')), `${OCR}/${f} names an address beyond this site`);
  });
  assert.deepEqual(ocrScripts.filter((f) => !isVendored(f)), ['photo-text.js'], 'the exemption is the pinned files and no other');
  ['app.js', 'index.html', 'sw.js', 'recipe-tags.js', 'screen-hold.js'].forEach((f) => {
    assert.ok(!/jsdelivr|unpkg|tessdata|projectnaptha/i.test(readFileSync(`coach/${f}`, 'utf8')), `${f} names the CDN`);
  });
});

test('the reader is asked for from this site only', () => {
  const app = readFileSync('coach/app.js', 'utf8');
  assert.match(app, /LiftPhotoText\.configure\(\{ base: '\/coach\/ocr\/' \}\)/);
});

/* ---------------- the service worker ---------------- */

const swSource = readFileSync('coach/sw.js', 'utf8');
const sw = (() => {
  const context = { self: { addEventListener() {}, location: { origin: 'https://www.dugcanlift.com' } } };
  vm.createContext(context);
  vm.runInContext(`${swSource}\n;this.cachesToDelete = cachesToDelete; this.CACHE = CACHE; this.SHELL = SHELL; this.OCR_ASSETS = OCR_ASSETS; this.MAP_ASSETS = MAP_ASSETS;`, context);
  return context;
})();

test('the reader is not in the shell', () => {
  const ocrInShell = sw.SHELL.filter((u) => u.startsWith('/coach/ocr/'));
  assert.deepEqual([...ocrInShell], ['/coach/ocr/photo-text.js'], 'only the small loader installs with the app');
});

test("the reader's cache is named for the pinned core", () => {
  // The SIMD core's hash, as the kit's VENDOR.md names it for both web apps.
  const core = 'tesseract-core-simd-lstm.wasm.js';
  assert.ok(vendor.includes(`coach-ocr-assets-${sha(readFileSync(`${OCR}/${core}`)).slice(0, 8)}`));
  assert.equal(sw.OCR_ASSETS, `coach-ocr-assets-${sha(readFileSync(`${OCR}/${core}`)).slice(0, 8)}`);
});

test("the reader's cache survives an app update and an old one is pruned", () => {
  assert.deepEqual(
    sw.cachesToDelete(['coach-ocr-assets-deadbeef', sw.OCR_ASSETS, sw.MAP_ASSETS, 'coach-map-tiles', sw.CACHE], sw.CACHE),
    ['coach-ocr-assets-deadbeef']);
  assert.deepEqual(sw.cachesToDelete([sw.OCR_ASSETS, 'coach-v1'], sw.CACHE), ['coach-v1']);
  // LIFT's reader cache lives on the same origin and is never Coach's to delete.
  assert.deepEqual(sw.cachesToDelete(['lift-ocr-assets-deadbeef', 'lift-v90'], sw.CACHE), []);
});

test('reader files are kept in their own cache on first use, and a miss is a 404', () => {
  const handler = swSource.slice(swSource.indexOf("url.pathname.startsWith('/coach/ocr/')"));
  assert.match(handler, /caches\.open\(OCR_ASSETS\)/);
  assert.match(handler, /status: 404/);
});

/* ---------------- the page ---------------- */

const html = readFileSync('coach/index.html', 'utf8');
const app = readFileSync('coach/app.js', 'utf8');

test('the words are the approved ones', () => {
  assert.match(html, /<button class="wide ghost" id="rp-photo">Import from a photo<\/button>/);
  assert.ok(app.includes("'Reading the photo…'"));
  assert.ok(app.includes(`"Couldn't read any text in that photo. Try a clearer or closer one."`));
  assert.ok(app.includes("'Check the numbers. A photo can misread them.'"));
});

test('pictures come from the picker, up to four, and there is no camera button', () => {
  assert.match(html, /<input type="file" id="rp-photo-input" accept="image\/\*" multiple class="hidden">/);
  assert.ok(!/capture=/.test(html), 'no camera: the picker only');
  assert.match(app, /\.slice\(0, LiftPhotoText\.MAX_PICTURES\)/);
});

test('the text lands in the paste box, and nothing is saved from a photo', () => {
  const handler = app.slice(app.indexOf("$('#rp-photo-input').onchange"), app.indexOf("$('#rp-go').onclick"));
  assert.match(handler, /\$\('#rp-text'\)\.value = text;/);
  assert.ok(!/save\(|localStorage|addLibraryRecipe/.test(handler));
  // Cancelling the picker fires no change; an empty pick changes nothing.
  assert.match(handler, /if \(!files\.length\) return;/);
  // While a read runs, the row cannot be used again.
  assert.match(handler, /button\.disabled = true;/);
});

test('a picked photo never reaches a backup', () => {
  const backup = app.slice(app.indexOf('function saveBackup'), app.indexOf('function loadBackup'));
  assert.ok(!/rp-photo|LiftPhotoText|ocr/i.test(backup));
});

test('photo-text.js loads before app.js', () => {
  const at = (s) => html.indexOf(s);
  assert.ok(at('src="ocr/photo-text.js"') > 0 && at('src="ocr/photo-text.js"') < at('src="app.js"'));
  assert.ok(!/src="ocr\/tesseract/.test(html), 'the library loads on first pick, not on every visit');
});

test('the reader and its license are credited', () => {
  assert.match(readFileSync('NOTICE', 'utf8'), /Tesseract\.js/);
  assert.ok(filesUnder(OCR).some((f) => /^LICENSE/.test(f)), 'the license text ships beside the library');
});
