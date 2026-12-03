/* Effort as RPE or RIR. A port of dugcanlift-kit's data/effort-reference.mjs
 * (LIFT superproject spec 2026-12-02-train-from-alpha-progression-design.md,
 * rule 4), checked case for case against lift/fixtures/effort-cases.json.
 *
 * RIR is reps in reserve, 10 - RPE. **Only the words change**: a set, a
 * routine, the backup, the CSV and Send to Coach all keep RPE, so a lifter
 * flipping the setting changes nothing stored and their coach reads the same.
 *
 * - label: "RPE" / "RIR".
 * - text: 8.5 reads "1.5" under RIR. An RPE outside 0...10 keeps its RPE text
 *   and label in either scale, so nothing is hidden or invented.
 * - inline: "@8" / "RIR 2" ("@2" would read as RPE).
 * - labeled: "RPE 8" / "RIR 2".
 * - rpe(typed, scale): what to store from a typed value. RIR 2 stores RPE 8;
 *   outside 0...10 is refused (null), like any invalid number.
 *
 * The setting is "Show effort as RIR" (Home -> Training settings), stored as
 * `lift.effortScale` = "rir" only while on, like "Suggest the next weight".
 * A preference about this screen, not in the backup.
 *
 * Plain script: sets window.LiftEffort. Reads window.LiftTrainNumbers.
 */
(function (global) {
  'use strict';

  var KEY = 'lift.effortScale';
  var roundText = function (v, p) { return global.LiftTrainNumbers.roundText(v, p); };
  var inRange = function (rpe) { return rpe >= 0 && rpe <= 10; };
  var asRir = function (rpe, scale) { return scale === 'rir' && inRange(rpe); };

  function label(scale) { return scale === 'rir' ? 'RIR' : 'RPE'; }
  function text(rpe, scale) { return roundText(asRir(rpe, scale) ? 10 - rpe : rpe, 2); }
  function inline(rpe, scale) { return asRir(rpe, scale) ? 'RIR ' + text(rpe, scale) : '@' + text(rpe, scale); }
  function labeled(rpe, scale) { return (asRir(rpe, scale) ? 'RIR' : 'RPE') + ' ' + text(rpe, scale); }

  function rpe(typed, scale) {
    if (typeof typed !== 'number' || !isFinite(typed) || !inRange(typed)) return null;
    return scale === 'rir' ? Number(roundText(10 - typed, 2)) : typed;
  }

  function scale(storage) {
    try { return storage.getItem(KEY) === 'rir' ? 'rir' : 'rpe'; } catch (e) { return 'rpe'; }
  }

  function setScale(value, storage) {
    if (value === 'rir') storage.setItem(KEY, 'rir');
    else storage.removeItem(KEY);
  }

  global.LiftEffort = {
    KEY: KEY,
    label: label,
    text: text,
    inline: inline,
    labeled: labeled,
    rpe: rpe,
    scale: scale,
    setScale: setScale,
  };
})(typeof window !== 'undefined' ? window : globalThis);
