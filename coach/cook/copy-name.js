/* A duplicate's name, shared by LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's cook/web/copy-name.js. Each app copies
 * it byte for byte and pins the copy to cook/web/cook-files.sha256. Never edit a
 * copy. The Swift kit's CopyName and the Kotlin kit's CopyName hold the same
 * rule, and data/copy-name-cases.json pins all three. Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
 * section 31, "The name".
 *
 * 1. Trim the name (JavaScript's \s, the kit's whitespace rule). Blank reads
 *    "Untitled".
 * 2. Drop one trailing " copy" or " copy N": a single space, the word copy in
 *    any ASCII case, and optionally a single space and ASCII digits. Trim what
 *    is left. So a copy of "Chili copy" is "Chili copy 2", not "Chili copy copy".
 * 3. The first of "base copy", "base copy 2", "base copy 3", ... that no
 *    existing name equals, each existing name trimmed and both lowercased
 *    (toLowerCase, no locale).
 *
 * Classic script, no build step: sets window.LiftCopyName. Pure.
 */
(function (window) {
  'use strict';

  var EDGES = /^[\s]+|[\s]+$/g;
  var SUFFIX = / [Cc][Oo][Pp][Yy](?: [0-9]+)?$/;

  function trim(s) { return String(s == null ? '' : s).replace(EDGES, ''); }

  function next(name, existing) {
    var base = trim(name);
    if (!base) base = 'Untitled';
    base = trim(base.replace(SUFFIX, '')) || base;
    var taken = {};
    (existing || []).forEach(function (e) {
      if (typeof e === 'string') taken[trim(e).toLowerCase()] = true;
    });
    var candidate = base + ' copy';
    for (var n = 2; Object.prototype.hasOwnProperty.call(taken, candidate.toLowerCase()); n++) {
      candidate = base + ' copy ' + n;
    }
    return candidate;
  }

  window.LiftCopyName = { next: next };
})(typeof window !== 'undefined' ? window : globalThis);
