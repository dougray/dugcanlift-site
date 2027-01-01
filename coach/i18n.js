/* The words on screen, in English or Spanish.
 *
 * English is the key: `t('Remove this client')` returns those words in
 * English, and in Spanish the entry `i18n/es.json` holds under that English.
 * A missing entry shows the English, so a string nobody translated yet is
 * still a working screen. Placeholders are `{name}`, filled from `vars`, so a
 * sentence is one string and Spanish can put its parts in its own order.
 *
 *   t('Remove {name}?', { name })
 *   tn(count, '{n} set', '{n} sets')      English: one when the count is 1
 *
 * A plural entry in es.json is `{ "one": ..., "other": ..., "reviewed": false }`
 * keyed by the English plural; the form is chosen by Spanish's own rule
 * (`Intl.PluralRules('es')`). Every entry carries `reviewed`, false until one
 * of Doug's testers has read it (LIFT superproject,
 * `docs/superpowers/specs/2026-12-05-languages-design.md`).
 *
 * index.html's own text is translated in place when the page loads: an
 * element's text, or its inner HTML when it holds markup, whitespace
 * collapsed, is the key (see `translate`).
 *
 * The choice is Connect's "Language": System, English or Español, kept in
 * `coach.language`, a setting of this browser and never in a backup. System
 * reads `navigator.languages` and takes the first one Coach has.
 *
 * **Why the table is cached in localStorage.** Every script here runs at
 * parse time and much of the page is drawn then, so the table has to be in
 * hand before app.js runs, and a fetch cannot be waited on from a classic
 * script. The table is fetched (the service worker keeps it) and its entries
 * kept under `coach.i18n.es`; a later load reads them synchronously. The very
 * first Spanish load draws English, then redraws when the table arrives;
 * choosing Español in Connect fetches it before reloading, so that path never
 * shows English. A newer es.json replaces the cached one in the background and
 * applies on the next load.
 *
 * Wire formats, backups, day keys, exercise keys, parsers and what a person
 * typed never pass through here.
 */
(function (global) {
  'use strict';

  var KEY = 'coach.language';
  var CACHE_KEY = 'coach.i18n.es';
  var TABLE_URL = '/coach/i18n/es.json';
  var CHOICES = ['system', 'en', 'es'];
  var SUPPORTED = ['en', 'es'];
  var has = Object.prototype.hasOwnProperty;

  var table = null;     // es entries: { english: { text } | { one, other } }
  var listeners = [];

  function storage() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  function choice() {
    var store = storage();
    var stored = null;
    try { stored = store && store.getItem(KEY); } catch (e) { stored = null; }
    return CHOICES.indexOf(stored) === -1 ? 'system' : stored;
  }

  /** The first of the browser's languages Coach has, else English. */
  function fromSystem(list) {
    var langs = (list || []).filter(Boolean);
    for (var i = 0; i < langs.length; i++) {
      var primary = String(langs[i]).toLowerCase().split('-')[0];
      if (SUPPORTED.indexOf(primary) !== -1) return primary;
    }
    return 'en';
  }

  function systemLanguages() {
    var nav = global.navigator || {};
    if (nav.languages && nav.languages.length) return nav.languages;
    return nav.language ? [nav.language] : [];
  }

  function resolve() {
    var c = choice();
    return c === 'system' ? fromSystem(systemLanguages()) : c;
  }

  var lang = resolve();

  function fill(text, vars) {
    return String(text).replace(/\{(\w+)\}/g, function (m, k) {
      return vars && has.call(vars, k) && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m;
    });
  }

  function entry(key) {
    if (lang === 'en' || !table || !has.call(table, key)) return null;
    return table[key];
  }

  /** Spanish's plural category, reduced to the two forms the table has. */
  function category(count) {
    try {
      return new Intl.PluralRules(lang).select(Number(count)) === 'one' ? 'one' : 'other';
    } catch (e) {
      return Number(count) === 1 ? 'one' : 'other';
    }
  }

  function t(text, vars) {
    var e = entry(text);
    var out = e ? (typeof e.text === 'string' ? e.text : e.other) : null;
    return fill(typeof out === 'string' && out ? out : text, vars);
  }

  /** `one` when count is 1, `other` otherwise, in English; Spanish's own
   *  rule in Spanish. `{n}` is the count unless `vars` gives one, so a view
   *  can pass a count it formatted itself. */
  function tn(count, one, other, vars) {
    var v = { n: count };
    if (vars) Object.keys(vars).forEach(function (k) { v[k] = vars[k]; });
    var e = entry(other);
    if (e) {
      var form = typeof e.text === 'string' ? e.text
        : category(count) === 'one' ? e.one : e.other;
      if (typeof form === 'string' && form) return fill(form, v);
    }
    return fill(Number(count) === 1 ? one : other, v);
  }

  /** Strip the `reviewed` flags: the cache holds only what is shown. */
  function compact(raw) {
    var out = {};
    Object.keys(raw || {}).forEach(function (k) {
      var e = raw[k];
      if (!e || typeof e !== 'object') return;
      if (typeof e.text === 'string') out[k] = { text: e.text };
      else if (typeof e.other === 'string') out[k] = { one: e.one, other: e.other };
    });
    return out;
  }

  function readCache() {
    var store = storage();
    try {
      var raw = store && store.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeCache(entries) {
    var store = storage();
    try { if (store) store.setItem(CACHE_KEY, JSON.stringify(entries)); } catch (e) { /* full: next load fetches again */ }
  }

  /** Fetches es.json and caches it. Resolves to the entries, or null. */
  function fetchTable() {
    if (typeof global.fetch !== 'function') return Promise.resolve(null);
    return global.fetch(TABLE_URL).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (raw) {
        if (!raw) return null;
        var entries = compact(raw);
        writeCache(entries);
        return entries;
      })
      .catch(function () { return null; });
  }

  /* ---------------- the page's own text ---------------- */

  var collapse = function (s) { return String(s).replace(/\s+/g, ' ').trim(); };

  /* The tags whose text index.html writes, and the attributes. */
  var TEXT_TAGS = 'h2,h3,p,strong,button,label,li,legend,summary,th,td,span,option,b,a';
  var ATTRS = ['placeholder', 'aria-label', 'title'];

  /** The page's own words: every element of TEXT_TAGS whose text -- or inner
   *  HTML, when it holds markup -- has an entry; the bare words beside a
   *  checkbox in a label; and every placeholder, aria-label and title that
   *  does (those keyed as written, trimmed). index.html carries no markers, so its
   *  English stays exactly as written; `i18n.test.mjs` reads the same strings
   *  out of it and fails on any without an entry.
   *
   *  Only the elements index.html itself wrote: they are collected once, when
   *  this file runs at the foot of the body and before app.js has drawn
   *  anything, so a later pass can never translate a client's or a recipe's
   *  name that happens to be an English word. */
  var pageNodes = null;
  function collect() {
    var doc = global.document;
    if (pageNodes || !doc || !doc.body || !doc.body.querySelectorAll) return;
    pageNodes = { text: [], attrs: [] };
    Array.prototype.forEach.call(doc.body.querySelectorAll(TEXT_TAGS), function (node) {
      // A label around a checkbox: only its own words change, so the control
      // inside it stays the element app.js finds.
      if (node.querySelector('input,select,textarea')) {
        Array.prototype.forEach.call(node.childNodes, function (child) {
          if (child.nodeType === 3 && collapse(child.nodeValue)) {
            pageNodes.text.push({ node: child, bare: true, english: collapse(child.nodeValue) });
          }
        });
        return;
      }
      var html = node.children.length > 0;
      pageNodes.text.push({ node: node, html: html, english: collapse(html ? node.innerHTML : node.textContent) });
    });
    ATTRS.forEach(function (name) {
      Array.prototype.forEach.call(doc.body.querySelectorAll('[' + name + ']'), function (node) {
        pageNodes.attrs.push({ node: node, name: name, english: String(node.getAttribute(name)).trim() });
      });
    });
  }

  function shown(key) {
    var e = entry(key);
    return e ? (typeof e.text === 'string' ? e.text : e.other) || null : null;
  }

  function translate() {
    collect();
    if (!pageNodes || lang === 'en' || !table) return;
    pageNodes.text.forEach(function (item) {
      var out = shown(item.english);
      if (!out) return;
      if (item.bare) item.node.nodeValue = ' ' + out + ' ';
      else if (item.html) item.node.innerHTML = out;
      else item.node.textContent = out;
    });
    pageNodes.attrs.forEach(function (item) {
      var out = shown(item.english);
      if (out) item.node.setAttribute(item.name, out);
    });
  }

  function applyLang() {
    var doc = global.document;
    if (doc && doc.documentElement) doc.documentElement.setAttribute('lang', lang);
  }

  /** Dates a person reads: the reader's own locale, as every Coach build
   *  has it, except where they chose a language their browser does not
   *  speak -- then that language's, so a Spanish screen does not say "Oct". */
  function dateLocale() {
    if (lang === 'en') return undefined;
    var primary = String((systemLanguages()[0]) || '').toLowerCase().split('-')[0];
    return primary === lang ? undefined : lang;
  }

  /** Sets the choice. Spanish's table is fetched first, so the reload that
   *  follows draws Spanish from its first paint. */
  function set(next) {
    if (CHOICES.indexOf(next) === -1) return Promise.resolve();
    var store = storage();
    try { if (store) store.setItem(KEY, next); } catch (e) { /* private mode */ }
    var wanted = next === 'system' ? fromSystem(systemLanguages()) : next;
    var ready = wanted === 'en' ? Promise.resolve() : fetchTable();
    return ready.then(function () {
      if (global.location && typeof global.location.reload === 'function') global.location.reload();
    });
  }

  /** Called when a table arrives that the page was not drawn with. */
  function onChange(fn) { listeners.push(fn); }

  /** For the tests: put a table in place without a fetch or a cache. */
  function use(language, raw) {
    lang = SUPPORTED.indexOf(language) === -1 ? 'en' : language;
    table = raw ? compact(raw) : null;
    applyLang();
  }

  /* ---------------- boot ---------------- */

  applyLang();
  if (lang !== 'en') {
    collect();
    table = readCache();
    var drawnWith = table;
    // Fetched on every Spanish load: a newer es.json replaces the cache and
    // applies on the next load. With no cache at all, the page redraws now.
    fetchTable().then(function (entries) {
      if (!entries || drawnWith) return;
      table = entries;
      translate();
      listeners.forEach(function (fn) { try { fn(lang); } catch (e) { /* one listener must not stop the rest */ } });
    });
    // Loaded at the foot of the body, before every other script there, so
    // the page's own text is in place and app.js has not yet touched it.
    translate();
  }

  global.CoachI18n = {
    CHOICES: CHOICES,
    choice: choice,
    language: function () { return lang; },
    set: set,
    t: t,
    tn: tn,
    translate: translate,
    dateLocale: dateLocale,
    onChange: onChange,
    fromSystem: fromSystem,
    use: use,
  };
  global.t = t;
  global.tn = tn;
})(typeof window !== 'undefined' ? window : globalThis);
