// Writes the tape share fixtures from LIFT web's own encoder (tape.js). Run
// once from the repo root: node lift/fixtures/generate-tape-share.mjs. Every
// other build -- the iPhone and Android apps and the three Coach builds --
// tests against its output, so it is never rerun to make a test pass.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
const w = {};
new Function('window', readFileSync('lift/train-numbers.js', 'utf8'))(w);
new Function('window', readFileSync('lift/tape.js', 'utf8'))(w);
const T = w.LiftTape;

const input = JSON.parse(readFileSync('lift/fixtures/tape-share-input.json', 'utf8'));
const tape = T.clean(input.tape);
const r = '2026-11-01';
const t = '2026-12-02';
const offset = (k) => Math.round((Date.parse(k) - Date.parse(r)) / 86400000);
const keys = [...new Set([...Object.keys(tape), ...Object.keys(input.weights)])].sort();

// A day as buildPayload writes one: k, then bw, then tm, each only when there.
const d = keys.map((key) => {
  const day = { k: offset(key) };
  if (input.weights[key] != null) day.bw = input.weights[key];
  const tm = T.shareDay(tape, key);
  if (tm) day.tm = tm;
  return day;
});
const payload = {
  v: 1,
  c: { i: 'tape-fixture', n: 'Tape Fixture', u: 'lb', p: 'web' },
  r, t, z: 1796169600, x: [], d,
};
const link = 'https://www.dugcanlift.com/coach/#1z' + deflateRawSync(Buffer.from(JSON.stringify(payload))).toString('base64url');
writeFileSync('lift/fixtures/tape-share-link.txt', link + '\n');

const expected = {
  note: 'What tape-share-link.txt holds, written by LIFT web\'s encoder (tape.js) from tape-share-input.json. Each day with a reading: k (days after r), its date, tm exactly as sent (wire code -> inches, site order), and tape, the same readings under BACKUP-FORMAT\'s names. 2026-11-17 and 2026-12-01 carry tm and no body weight: a tm-only day is still a day. 2026-11-28 has all thirteen sites. Inches always; a kilogram client shows centimeters (one decimal). Never regenerate from a native encoder.',
  r, t,
  days: keys.filter((k) => tape[k]).map((key) => ({
    k: offset(key), date: key, tm: T.shareDay(tape, key), tape: tape[key],
    ...(input.weights[key] != null ? { bw: input.weights[key] } : {}),
  })),
};
writeFileSync('lift/fixtures/tape-share-expected.json', JSON.stringify(expected, null, 1) + '\n');
console.log(JSON.stringify(payload.d), link.length);
