/* The words LIFT web says, read from its own source: every `t('...')` and
 * `tn('one', 'other', ...)` with literal text in app.js and the modules, and
 * the text index.html shows. i18n.test.mjs checks each has an entry in
 * i18n/es.json. Node only; the page never loads this. */
import { readFileSync, readdirSync } from 'node:fs';

// The kit's bytes (map/, cook/, ocr/) are not here: their words are said
// through app.js. jsqr.js is a vendored library.
const SKIP = new Set(['jsqr.js', 'sw.js', 'i18n.js']);
export const sourceFiles = (dir = 'lift') => readdirSync(dir)
  .filter((f) => f.endsWith('.js') && !SKIP.has(f)).map((f) => `${dir}/${f}`);

const SINGLE = ['t', 'doughT', 'foodsT'];
const PLURAL = ['tn', 'doughTn'];
const CONTEXT = ['tc'];

/* One string literal at `i`, or null: '...', "..." or a `...` with no ${}. */
function literal(src, i) {
  const q = src[i];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  let j = i + 1;
  while (j < src.length && src[j] !== q) {
    if (src[j] === '\\') j++;
    else if (q === '`' && src[j] === '$' && src[j + 1] === '{') return null;
    j++;
  }
  const raw = src.slice(i, j + 1);
  // eslint-disable-next-line no-new-func
  return { value: Function(`return ${raw}`)(), end: j + 1 };
}

const space = (src, i) => { while (/\s/.test(src[i] || '')) i++; return i; };

/* Literals joined by +, as one string: 'a ' + 'b'. Null when the argument
 * is anything else (a variable, a call), which is not a key. */
function joined(src, i) {
  let at = space(src, i);
  let out = '';
  for (;;) {
    const lit = literal(src, at);
    if (!lit) return null;
    out += lit.value;
    at = space(src, lit.end);
    if (src[at] !== '+') return { value: out, end: at };
    at = space(src, at + 1);
  }
}

export function keysIn(src) {
  const single = [];
  const plural = [];
  const call = new RegExp(`(?<![\\w$.])(${[...SINGLE, ...PLURAL, ...CONTEXT].join('|')})\\(`, 'g');
  for (const m of src.matchAll(call)) {
    const first = joined(src, m.index + m[0].length);
    if (!first) continue;
    if (CONTEXT.includes(m[1])) {
      const comma = space(src, first.end);
      const context = src[comma] === ',' ? joined(src, comma + 1) : null;
      if (context) single.push(`${first.value} (${context.value})`);
    } else if (PLURAL.includes(m[1])) {
      const comma = space(src, first.end);
      if (src[comma] !== ',') continue;
      const second = joined(src, comma + 1);
      if (second) plural.push({ one: first.value, other: second.value });
    } else {
      single.push(first.value);
    }
  }
  return { single, plural };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—',
  ndash: '–', minus: '−', copy: '©', middot: '·', hellip: '…', times: '×',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', rarr: '→', larr: '←', deg: '°' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e] !== undefined ? ENTITIES[e] : whole;
});
const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/* index.html's body as i18n.js's translatePage reads it: each text node, and
 * the placeholder, aria-label, title and alt attributes, white space collapsed. */
// Removes every match, again until none is left, so a removal can't join two
// halves into a new one.
const removeAll = (s, re) => {
  for (let prev; prev !== s;) { prev = s; s = s.replace(re, ''); }
  return s;
};

export function pageKeys(html) {
  let body = html.slice(html.indexOf('<body'));
  body = removeAll(body, /<!--[\s\S]*?-->/g);
  body = removeAll(body, /<(script|style|pre|noscript)\b[\s\S]*?<\/\1>/gi)
    // A text box's own text is the person's; its placeholder is a parser's
    // English sample. Only its other attributes are words to translate.
    .replace(/(<textarea\b[^>]*?)\splaceholder="[^"]*"([^>]*>)[\s\S]*?<\/textarea>/gi, '$1$2</textarea>')
    .replace(/(<textarea\b[^>]*>)[\s\S]*?<\/textarea>/gi, '$1</textarea>');
  const out = [];
  for (const m of body.matchAll(/<[^>]*>/g)) {
    for (const a of m[0].matchAll(/\s(placeholder|aria-label|title|alt)="([^"]*)"/g)) {
      const v = collapse(decode(a[2]));
      if (v) out.push(v);
    }
  }
  for (const text of body.split(/<[^>]*>/)) {
    const v = collapse(decode(text));
    if (v) out.push(v);
  }
  return out;
}

/* Words that need no entry: names, symbols and numbers, the same in Spanish. */
export const SAME_IN_SPANISH = new Set(['LIFT', 'English', 'Español', 'Strong', 'Hevy', 'FitNotes',
  'OpenStreetMap', 'OpenFreeMap', 'MapLibre', 'Road Food', 'RPE', 'RIR', 'kg', 'lb', 'g', 'oz', 'km', 'mi']);
export const needsEntry = (s) => /[A-Za-z]{2,}/.test(s) && !SAME_IN_SPANISH.has(s)
  && !/^(https?:|\/|[\w.-]+\.(org|com|txt|json)$)/.test(s);

export function allKeys(dir = 'lift') {
  const single = new Set();
  const plural = new Map();
  for (const f of sourceFiles(dir)) {
    const k = keysIn(readFileSync(f, 'utf8'));
    k.single.forEach((s) => single.add(s));
    k.plural.forEach((p) => plural.set(p.other, p.one));
  }
  pageKeys(readFileSync(`${dir}/index.html`, 'utf8')).forEach((s) => single.add(s));
  return { single: [...single].filter(needsEntry), plural };
}

/* Words said through t() from a table rather than a literal, so the scan
 * above cannot see them: Dough's styles, yeasts, fermentations and steps
 * (dough.js), and the kit's map words (map/map.js's copy, said through
 * app.js's mapCopy) and Cook mode's empty step, whose files are the kit's
 * bytes and cannot carry a t(). */
export function dynamicKeys(dir = 'lift') {
  const dough = new Function(`${readFileSync(`${dir}/dough.js`, 'utf8')}
    return { DOUGH_STYLES, DOUGH_YEAST_TYPES, DOUGH_FERMENTATIONS, DOUGH_STEPS };`)();
  const out = [];
  dough.DOUGH_STYLES.forEach((s) => out.push(s.name));
  dough.DOUGH_YEAST_TYPES.forEach((y) => out.push(y.name));
  dough.DOUGH_FERMENTATIONS.forEach((f) => out.push(f.name, f.line, f.step));
  Object.values(dough.DOUGH_STEPS).forEach((s) => out.push(s));
  const map = readFileSync(`${dir}/map/map.js`, 'utf8');
  const copy = /var copy = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(map)[1];
  for (const m of copy.matchAll(/^\s*(\w+): ('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"),?$/gm)) {
    // eslint-disable-next-line no-new-func
    if (m[1] !== 'attribution') out.push(Function(`return ${m[2]}`)());
  }
  out.push(/var NO_STEPS = '([^']*)';/.exec(readFileSync(`${dir}/cook/cook-mode.js`, 'utf8'))[1]);
  return out;
}
