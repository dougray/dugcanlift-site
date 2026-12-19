// For i18n.test.mjs: every English string Coach web says, read out of the
// source the way i18n.js will look it up. Not a test file itself and not
// shipped (sw.js does not list it).
//
//  - scriptKeys(): each t('…') / tn(n, '…', '…') / foodsText('…') whose words
//    are string literals (joined with + where a line was long), in every
//    coach/*.js this repo writes. The vendored kit folders (cook/, map/, ocr/)
//    are not ours to change and are left out.
//  - pageKeys(): index.html's own words, keyed exactly as i18n.js's
//    `collect` keys them in a browser: an element's text, or its inner HTML
//    when it holds markup, whitespace collapsed; the bare text beside a form
//    control; and every placeholder, aria-label and title.
import { readFileSync, readdirSync } from 'node:fs';

const SKIP_FILES = new Set(['sw.js', 'i18n.js']);

export const scriptFiles = () => readdirSync('coach')
  .filter((f) => f.endsWith('.js') && !SKIP_FILES.has(f))
  .sort();

/* ---------------- script literals ---------------- */

/** Splits the argument list that starts at `open` (the index of "(") into
 *  its top-level arguments' source text. */
function argumentsAt(src, open) {
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; continue; }
    if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) { args.push(src.slice(start, i)); return args; }
      continue;
    }
    if (c === ',' && depth === 1) { args.push(src.slice(start, i)); start = i + 1; }
  }
  return args;
}

const LITERAL = String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`\\\\$]|\\\\.)*`)';
const CONCAT = new RegExp(`^${LITERAL}(?:\\s*\\+\\s*${LITERAL})*$`);

/** The string an argument spells, when it is nothing but string literals;
 *  otherwise null. Comments between the pieces are dropped first. */
export function literalValue(arg) {
  const text = arg.replace(/^\s*\/\/[^\n]*\n/gm, '').trim();
  if (!CONCAT.test(text)) return null;
  // eslint-disable-next-line no-new-func
  return new Function(`return (${text});`)();
}

/** Every key in one source text: { key, one?, file } for each call. */
export function keysIn(src, file) {
  const out = [];
  const call = /(?<![\w.$])(tn|t|foodsText)\(/g;
  let m;
  while ((m = call.exec(src))) {
    if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
    const args = argumentsAt(src, m.index + m[1].length);
    if (m[1] === 'tn') {
      const one = args[1] != null ? literalValue(args[1]) : null;
      const other = args[2] != null ? literalValue(args[2]) : null;
      if (one != null && other != null) out.push({ key: other, one, file });
    } else {
      const text = args[0] != null ? literalValue(args[0]) : null;
      if (text != null) out.push({ key: text, file });
    }
  }
  return out;
}

export function scriptKeys() {
  return scriptFiles().flatMap((f) => keysIn(readFileSync(`coach/${f}`, 'utf8'), f));
}

/* ---------------- index.html ---------------- */

export const TEXT_TAGS = 'h2,h3,p,strong,button,label,li,legend,summary,th,td,span,option,b,a'.split(',');
export const ATTRS = ['placeholder', 'aria-label', 'title'];
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const CONTROLS = new Set(['input', 'select', 'textarea']);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', mdash: '—', ndash: '–', minus: '−', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', times: '×' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e] != null ? ENTITIES[e] : m;
});
export const collapse = (s) => String(s).replace(/\s+/g, ' ').trim();

/** A tree of index.html's body: { tag, attrs: [[name, value]], children } and text strings. */
function parseBody(html) {
  const body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
  const root = { tag: '#root', attrs: [], children: [] };
  const stack = [root];
  const token = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let at = body.indexOf('>') + 1;
  token.lastIndex = at;
  let m;
  const text = (s) => { if (s) stack[stack.length - 1].children.push(decode(s)); };
  while ((m = token.exec(body))) {
    text(body.slice(at, m.index));
    at = token.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const name = m[1].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === name) { stack.length = i; break; }
      }
      continue;
    }
    const tag = m[2].toLowerCase();
    const attrs = [];
    (m[3] || '').replace(/([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g, (x, n, a, b, c) => {
      attrs.push([n.toLowerCase(), decode(a != null ? a : b != null ? b : c != null ? c : '')]);
      return '';
    });
    const node = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (VOID.has(tag)) continue;
    if (RAW.has(tag)) {
      const close = body.toLowerCase().indexOf(`</${tag}`, at);
      node.children.push(decode(body.slice(at, close)));
      at = close;
      token.lastIndex = close;
      continue;
    }
    stack.push(node);
  }
  return root;
}

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/ /g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/ /g, '&nbsp;').replace(/"/g, '&quot;');

/** What a browser's innerHTML says for these children. */
function serialize(children) {
  return children.map((c) => {
    if (typeof c === 'string') return escapeText(c);
    const attrs = c.attrs.map(([n, v]) => ` ${n}="${escapeAttr(v)}"`).join('');
    if (VOID.has(c.tag)) return `<${c.tag}${attrs}>`;
    return `<${c.tag}${attrs}>${serialize(c.children)}</${c.tag}>`;
  }).join('');
}

const textOf = (node) => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const hasControl = (node) => node.children.some((c) => typeof c !== 'string' && (CONTROLS.has(c.tag) || hasControl(c)));

/** { text: [key], attrs: [{ name, key }] }, in document order. */
export function pageKeys(html = readFileSync('coach/index.html', 'utf8')) {
  const out = { text: [], attrs: [] };
  const walk = (node) => {
    node.children.forEach((c) => {
      if (typeof c === 'string') return;
      if (TEXT_TAGS.includes(c.tag)) {
        if (hasControl(c)) {
          c.children.filter((x) => typeof x === 'string' && collapse(x)).forEach((x) => out.text.push(collapse(x)));
        } else {
          const html = c.children.some((x) => typeof x !== 'string');
          out.text.push(collapse(html ? serialize(c.children) : textOf(c)));
        }
      }
      c.attrs.forEach(([n, v]) => { if (ATTRS.includes(n)) out.attrs.push({ name: n, key: v.trim() }); });
      if (!RAW.has(c.tag)) walk(c);
    });
  };
  walk(parseBody(html));
  return out;
}
