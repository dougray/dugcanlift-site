/* The words on screen, in the reader's language.
 *
 * English is the source: every user-facing string is written in English and
 * passed through `t('English text', vars)`, or `tn(one, other, count, vars)`
 * where a count decides the form. `i18n/es.json` is the Spanish table, keyed by
 * that English text:
 *
 *   "Today":          { "text": "Hoy", "reviewed": false }
 *   "{count} sets":   { "one": "{count} serie", "other": "{count} series", "reviewed": false }
 *
 * A plural entry is keyed by the English *other* form. `reviewed` is false
 * until one of Doug's testers has read the entry (the languages design's
 * Decisions, LIFT superproject docs/superpowers/specs/2026-12-05-languages-
 * design.md); nothing here reads it. A missing entry shows the English, so a
 * string added without a translation is English on a Spanish screen, never
 * blank. i18n.test.mjs fails when any `t('...')` in the source has no entry.
 *
 * Placeholders are `{name}`, filled from `vars`. `tn` adds `{count}` itself.
 * Numbers are formatted by the caller, with the formatters the code already
 * had: a translation never changes how a number is written or parsed.
 *
 * The language is the Settings choice, stored under `lift.language` beside
 * `lift.appearance` -- 'system' (the default, `navigator.languages`), 'en' or
 * 'es' -- so a tester can read Spanish without changing their phone. Changing
 * it reloads the page: every string is read once, as the screen is built.
 *
 * Loaded in <head>, before anything renders, so the table has to be here
 * synchronously: a Spanish page reads `i18n/es.json` with a synchronous
 * request (the service worker caches it, like the rest of the shell). An
 * English page reads nothing. If the table cannot be read, the page is English.
 *
 * Not loaded at all in node tests, which run in English: each module falls
 * back to its own English formatter, and tests that lift code out of app.js
 * load this file with no window, which is English.
 */
(function (global) {
  'use strict';

  var KEY = 'lift.language';
  var CHOICES = ['system', 'en', 'es'];
  var SUPPORTED = ['en', 'es'];
  var table = {};
  var language = 'en';

  function choice() {
    try {
      var stored = global.localStorage && global.localStorage.getItem(KEY);
      return CHOICES.indexOf(stored) === -1 ? 'system' : stored;
    } catch (e) {
      return 'system';
    }
  }

  /** The language a choice comes to, given the browser's preferred list. */
  function resolve(picked, languages) {
    if (picked === 'en' || picked === 'es') return picked;
    var list = languages || [];
    for (var i = 0; i < list.length; i++) {
      var primary = String(list[i] || '').toLowerCase().split('-')[0];
      if (SUPPORTED.indexOf(primary) !== -1) return primary;
    }
    return 'en';
  }

  function format(text, vars) {
    if (!vars) return text;
    return String(text).replace(/\{(\w+)\}/g, function (whole, name) {
      return Object.prototype.hasOwnProperty.call(vars, name) && vars[name] != null ? String(vars[name]) : whole;
    });
  }

  function t(text, vars) {
    var entry = table[text];
    var said = entry && typeof entry.text === 'string' ? entry.text : text;
    return format(said, vars);
  }

  /** One English word that says two things: tc('Light', 'activity level') is
   * the table's "Light (activity level)", so the activity level and the
   * appearance can be told apart. English shows the word alone. */
  function tc(text, context, vars) {
    var entry = table[text + ' (' + context + ')'];
    return format(entry && typeof entry.text === 'string' ? entry.text : text, vars);
  }

  // English and Spanish both say "one" for exactly 1 and "other" for the rest.
  function isOne(count) { return Number(count) === 1; }

  function tn(one, other, count, vars) {
    var all = { count: count };
    if (vars) Object.keys(vars).forEach(function (k) { all[k] = vars[k]; });
    var entry = table[other];
    var form = isOne(count) ? 'one' : 'other';
    var said = entry && typeof entry[form] === 'string' ? entry[form] : (form === 'one' ? one : other);
    return format(said, all);
  }

  /** Replace the table and language: the page does it once; tests do it to read Spanish. */
  function use(lang, entries) {
    language = lang;
    table = entries || {};
  }

  /** For toLocaleDateString: a month or weekday name reads in the chosen
   * language. Undefined -- the browser's own, exactly as before -- unless the
   * reader picked a language their browser is not already in. es-US, because
   * the glossary's Spanish is Latin American for US readers. */
  function dateLocale() {
    if (choice() === 'system') return undefined;
    var nav = global.navigator && (global.navigator.language || '');
    var browser = String(nav).toLowerCase().split('-')[0];
    if (browser === language) return undefined;
    return language === 'es' ? 'es-US' : 'en-US';
  }

  function set(picked) {
    if (CHOICES.indexOf(picked) === -1) return;
    try { global.localStorage.setItem(KEY, picked); } catch (e) { /* private mode */ }
    if (global.location && global.location.reload) global.location.reload();
  }

  var script = global.document && global.document.currentScript;

  var SKIP = { SCRIPT: 1, STYLE: 1, PRE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
  var ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

  /** index.html's own words. Runs once, at the top of app.js, before app.js
   * puts anything a person typed on the page -- a recipe called "Dinner" must
   * never become "Cena". Each text node is looked up by its text with the
   * white space collapsed; the space around it is kept. */
  function translatePage(root) {
    if (language === 'en' || !root || !global.document) return;
    var walk = function (node) {
      if (node.nodeType === 3) {
        var raw = node.nodeValue;
        var key = raw.replace(/\s+/g, ' ').trim();
        if (key && table[key] && typeof table[key].text === 'string') {
          var lead = /^\s*/.exec(raw)[0] ? ' ' : '';
          var tail = /\s*$/.exec(raw)[0] ? ' ' : '';
          node.nodeValue = lead + table[key].text + tail;
        }
        return;
      }
      if (node.nodeType !== 1 || (SKIP[node.nodeName] && node.nodeName !== 'TEXTAREA')) return;
      ATTRS.forEach(function (name) {
        // A text box's placeholder is a sample for a parser that reads English
        // ("2 tbsp olive oil", "Ingredients:"), so it stays as written.
        if (node.nodeName === 'TEXTAREA' && name === 'placeholder') return;
        var value = node.getAttribute(name);
        if (!value) return;
        var key = value.replace(/\s+/g, ' ').trim();
        var entry = table[key] || table[value];
        if (entry && typeof entry.text === 'string') node.setAttribute(name, entry.text);
      });
      if (SKIP[node.nodeName]) return;
      for (var child = node.firstChild; child; child = child.nextSibling) walk(child);
    };
    walk(root);
  }

  // The page's language: decided once, here, before anything is drawn.
  if (global.document) {
    language = resolve(choice(), global.navigator && (global.navigator.languages || [global.navigator.language]));
    if (language !== 'en') {
      try {
        var request = new XMLHttpRequest();
        var base = script && script.src ? script.src : global.location.href;
        request.open('GET', new URL('i18n/' + language + '.json', base).href, false);
        request.send(null);
        if (request.status === 200) table = JSON.parse(request.responseText);
        else language = 'en';
      } catch (e) {
        language = 'en';
        table = {};
      }
    }
    document.documentElement.lang = language;
  }

  global.LiftI18n = {
    KEY: KEY,
    CHOICES: CHOICES,
    choice: choice,
    language: function () { return language; },
    resolve: resolve,
    format: format,
    t: t,
    tn: tn,
    tc: tc,
    use: use,
    set: set,
    dateLocale: dateLocale,
    translatePage: translatePage,
  };
  global.t = t;
  global.tn = tn;
  global.tc = tc;
})(typeof window !== 'undefined' ? window : globalThis);
