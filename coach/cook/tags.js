/* Recipe tags' rules, shared by LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's cook/web/tags.js. Each app copies it
 * byte for byte and pins the copy to cook/web/cook-files.sha256. Never edit a
 * copy. The Swift kit's RecipeTags and the Kotlin kit's RecipeTags hold the
 * same rules under the same names.
 *
 * A tag is trimmed (JavaScript's \s, the set every ingredient parser already
 * treats as whitespace); a blank one is dropped; it keeps the case first
 * typed; two tags equal ignoring case (toLowerCase, no locale) are one tag,
 * the first kept; the order is the order entered. The rule never cuts a tag:
 * the editor field stops at EDITOR_MAX_LENGTH, and a tag arriving in a backup
 * is kept whole.
 *
 * Chips: All, then one per tag in use, most-used first, ties by the shown
 * spelling in code-point order; each shown in the spelling most recipes use,
 * ties the same way. Tags never reach a plan link, a total or a shopping list.
 *
 * Classic script, no build step: sets window.LiftRecipeTags. Pure.
 */
(function (window) {
  'use strict';

  var EDITOR_MAX_LENGTH = 40;
  var EDGES = /^[\s]+|[\s]+$/g;

  function fold(tag) { return tag.toLowerCase(); }

  /** Code-point order, not UTF-16 code units, so every build sorts alike. */
  function byCodePoint(a, b) {
    var x = Array.from(a);
    var y = Array.from(b);
    for (var i = 0; i < x.length && i < y.length; i++) {
      var d = x[i].codePointAt(0) - y[i].codePointAt(0);
      if (d !== 0) return d;
    }
    return x.length - y.length;
  }

  /** Trimmed, blank dropped, one per spelling ignoring case (the first kept), in order. */
  function normalize(tags) {
    var seen = {};
    var out = [];
    (tags || []).forEach(function (t) {
      if (typeof t !== 'string') return;
      var tag = t.replace(EDGES, '');
      if (!tag) return;
      var key = fold(tag);
      if (Object.prototype.hasOwnProperty.call(seen, key)) return;
      seen[key] = true;
      out.push(tag);
    });
    return out;
  }

  /** A backup's `tags`, read leniently: not an array is none; non-strings dropped. */
  function lenient(value) {
    return Array.isArray(value) ? normalize(value.filter(function (t) { return typeof t === 'string'; })) : [];
  }

  /** Local first, then the incoming tags not already there ignoring case. Nothing removed. */
  function union(local, incoming) {
    return normalize((local || []).concat(incoming || []));
  }

  /** The chips after All, from every recipe's tags. */
  function chips(tagsByRecipe) {
    var counts = {};
    var spellings = {};
    (tagsByRecipe || []).forEach(function (tags) {
      normalize(tags).forEach(function (tag) {
        var key = fold(tag);
        counts[key] = (counts[key] || 0) + 1;
        spellings[key] = spellings[key] || {};
        spellings[key][tag] = (spellings[key][tag] || 0) + 1;
      });
    });
    var shown = Object.keys(counts).map(function (key) {
      var forms = Object.keys(spellings[key]).sort(function (a, b) {
        return spellings[key][b] - spellings[key][a] || byCodePoint(a, b);
      });
      return { tag: forms[0], count: counts[key] };
    });
    shown.sort(function (a, b) { return b.count - a.count || byCodePoint(a.tag, b.tag); });
    return shown.map(function (s) { return s.tag; });
  }

  /** Whether a recipe's tags pass the chip; a null chip is All. */
  function matches(tags, chip) {
    if (chip == null) return true;
    var key = fold(chip);
    return normalize(tags).some(function (t) { return fold(t) === key; });
  }

  /** The chip still selected after the chips changed: its current spelling, or null (All). */
  function selection(chip, chipList) {
    if (chip == null) return null;
    var key = fold(chip);
    var found = (chipList || []).filter(function (c) { return fold(c) === key; });
    return found.length ? found[0] : null;
  }

  /** Chips containing what is typed, ignoring case, less the recipe's own tags, in chip order. */
  function suggestions(typed, existing, chipList) {
    var want = fold(String(typed == null ? '' : typed).replace(EDGES, ''));
    var have = normalize(existing).map(fold);
    return (chipList || []).filter(function (c) {
      return fold(c).indexOf(want) >= 0 && have.indexOf(fold(c)) < 0;
    });
  }

  window.LiftRecipeTags = {
    EDITOR_MAX_LENGTH: EDITOR_MAX_LENGTH,
    normalize: normalize,
    lenient: lenient,
    union: union,
    chips: chips,
    matches: matches,
    selection: selection,
    suggestions: suggestions,
  };
})(typeof window !== 'undefined' ? window : globalThis);
