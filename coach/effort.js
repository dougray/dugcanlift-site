/* Effort as RPE or RIR.
 *
 * A port of dugcanlift-kit's data/effort-reference.mjs, the rule every build
 * is checked against through the kit's effort-cases.json (copied unchanged
 * into fixtures/ with its .sha256; effort.test.mjs). The Swift and Kotlin kits
 * and LIFT web hold the same rule; change it in every build or in none. Spec:
 * LIFT superproject
 * docs/superpowers/specs/2026-12-02-train-from-alpha-progression-design.md,
 * rule 4 and item 27.
 *
 * RIR (reps in reserve) is 10 - RPE, rounded to 2 decimals half away from zero
 * on the value's shortest decimal string (CoachDough.roundText, the dough
 * rule), so 7.3 reads 2.7 and never 2.7000000000000002. An RPE outside 0 to 10
 * keeps its RPE text and label in either scale, so nothing is hidden or
 * invented.
 *
 * Only the screen changes. Storage, the backup, SHARE-FORMAT and PLAN-FORMAT
 * stay RPE: a typed RIR is stored as 10 - RIR, and a coach who switches the
 * setting changes no number anywhere.
 *
 * The scale is the coach's Connect setting ("Show effort as RIR"). app.js sets
 * it with setScale; every RPE text in this app (prescriptions.js, plan-log.js,
 * app.js's logged sets and the template editor) reads it through scale().
 *
 * Needs CoachDough (dough.js) loaded first.
 */
(function (global) {
  'use strict';

  var RPE = 'rpe';
  var RIR = 'rir';
  var current = RPE;

  var round2 = function (n) { return global.CoachDough.roundText(n, 2); };
  var inRange = function (rpe) { return rpe >= 0 && rpe <= 10; };
  var asRir = function (rpe, scale) { return scale === RIR && inRange(rpe); };

  /** "RPE" or "RIR". */
  function label(scale) { return scale === RIR ? 'RIR' : 'RPE'; }

  /** The number: "8.5" as RPE, "1.5" as RIR. */
  function text(rpe, scale) { return round2(asRir(rpe, scale) ? 10 - rpe : rpe); }

  /** "@8", or "RIR 2" -- an "@2" would read as RPE. */
  function inline(rpe, scale) {
    return asRir(rpe, scale) ? 'RIR ' + text(rpe, scale) : '@' + text(rpe, scale);
  }

  /** "RPE 8" or "RIR 2". */
  function labeled(rpe, scale) {
    return (asRir(rpe, scale) ? 'RIR' : 'RPE') + ' ' + text(rpe, scale);
  }

  /** The RPE to store from a typed value: a typed RIR stores 10 - RIR.
   *  Outside 0 to 10, or not a number, is refused (null). */
  function rpe(typed, scale) {
    if (typeof typed !== 'number' || !isFinite(typed) || !inRange(typed)) return null;
    return scale === RIR ? Number(round2(10 - typed)) : typed;
  }

  /** The coach's scale. Anything but "rir" is RPE, the default. */
  function scale() { return current; }
  function setScale(value) { current = value === RIR ? RIR : RPE; }

  global.CoachEffort = {
    RPE: RPE, RIR: RIR,
    label: label, text: text, inline: inline, labeled: labeled, rpe: rpe,
    scale: scale, setScale: setScale,
  };
})(typeof window !== 'undefined' ? window : globalThis);
