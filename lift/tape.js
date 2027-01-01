/* Tape measurements (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, item 25). The thirteen
 * sites are dugcanlift-kit's data/tape-sites.json, which
 * lift/fixtures/tape-sites.json is byte for byte and tape.test.mjs holds this
 * table to.
 *
 * **Inches, always**: stored, in the backup and on the wire, rounded to 0.01.
 * This build weighs in pounds, so it measures in inches and shows inches.
 *
 * - Stored as `lift.tape`: { "2026-12-01": { "waist": 32.5, "leftArm": 14.75 } },
 *   day key -> backup name -> inches. One reading a day and site: saving
 *   again replaces today's.
 * - Backup: `data.tape`, the same shape, omitted when empty. Restore is
 *   additive by (day, site) and the device's reading wins. Junk is skipped,
 *   never fatal.
 * - Send to Coach: a day's `tm`, wire code -> inches
 *   ({"wa": 32.5, "la": 14.75}), absent when the day has none. A day holding
 *   only `tm` is still a day. A reader drops a `tm` that is not an object, any
 *   value not a finite number above 0, and any code it does not know.
 *
 * Body data: it stays in this browser, goes in the backup file, and leaves
 * only inside a Send to Coach link the person sends. Shown, never graded: no
 * goal line, no colour, no "lost".
 *
 * Plain script: sets window.LiftTape. Reads window.LiftTrainNumbers.
 */
(function (global) {
  'use strict';

  // Words on screen go through i18n.js; without it (node tests), English.
  var t = function (s, v) {
    return global.LiftI18n ? global.LiftI18n.t(s, v)
      : String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? String(v[k]) : m; });
  };
  var tn = function (one, other, n, v) {
    return global.LiftI18n ? global.LiftI18n.tn(one, other, n, v) : t(n === 1 ? one : other, Object.assign({ count: n }, v));
  };

  var KEY = 'lift.tape';
  var SITES = [
    { backup: 'neck', label: t('Neck'), wire: 'n' },
    { backup: 'shoulders', label: t('Shoulders'), wire: 'sh' },
    { backup: 'chest', label: t('Chest'), wire: 'ch' },
    { backup: 'waist', label: t('Waist'), wire: 'wa' },
    { backup: 'hips', label: t('Hips'), wire: 'hi' },
    { backup: 'leftArm', label: t('Left arm'), wire: 'la' },
    { backup: 'rightArm', label: t('Right arm'), wire: 'ra' },
    { backup: 'leftForearm', label: t('Left forearm'), wire: 'lf' },
    { backup: 'rightForearm', label: t('Right forearm'), wire: 'rf' },
    { backup: 'leftThigh', label: t('Left thigh'), wire: 'lt' },
    { backup: 'rightThigh', label: t('Right thigh'), wire: 'rt' },
    { backup: 'leftCalf', label: t('Left calf'), wire: 'lc' },
    { backup: 'rightCalf', label: t('Right calf'), wire: 'rc' },
  ];
  var FOOTER = t('Measure the same way each time: relaxed, tape level, not pulled tight.');
  var DAY = /^\d{4}-\d{2}-\d{2}$/;

  var byBackup = {}, byWire = {};
  SITES.forEach(function (s) { byBackup[s.backup] = s; byWire[s.wire] = s; });

  var roundText = function (v, p) { return global.LiftTrainNumbers.roundText(v, p); };

  /** A reading as stored: a finite number above 0, to 0.01; otherwise null. */
  function reading(v) {
    if (typeof v !== 'number' || !isFinite(v) || !(v > 0)) return null;
    var r = Number(roundText(v, 2));
    return r > 0 ? r : null;
  }

  /** What a typed field holds: blank or junk is not measured (null). */
  function typed(text) {
    var s = String(text == null ? '' : text).trim();
    if (s === '' || !/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
    return reading(parseFloat(s));
  }

  function inches(centimeters) { return Number(roundText(centimeters / 2.54, 2)); }
  function centimeters(inchesValue) { return inchesValue * 2.54; }

  /** "32.5 in". */
  function text(value) { return roundText(value, 2) + ' in'; }

  /* ---------------- storage ---------------- */

  /** The map cleaned: real day keys, known sites, readings above 0. */
  function clean(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (day) {
      var sites = raw[day];
      if (!DAY.test(day) || !sites || typeof sites !== 'object' || Array.isArray(sites)) return;
      var kept = {};
      Object.keys(sites).forEach(function (name) {
        var r = byBackup[name] ? reading(sites[name]) : null;
        if (r != null) kept[name] = r;
      });
      if (Object.keys(kept).length) out[day] = kept;
    });
    return out;
  }

  function load(storage) {
    try { return clean(JSON.parse(storage.getItem(KEY) || '{}')); } catch (e) { return {}; }
  }

  function save(tape, storage) {
    var cleaned = clean(tape);
    if (Object.keys(cleaned).length) storage.setItem(KEY, JSON.stringify(cleaned));
    else storage.removeItem(KEY);
  }

  /** Today's reading, replaced by what the fields hold: `values` backup name
   *  -> inches or null. A day with nothing left is removed. */
  function setDay(tape, day, values) {
    var kept = {};
    SITES.forEach(function (s) {
      var r = reading(values[s.backup]);
      if (r != null) kept[s.backup] = r;
    });
    if (Object.keys(kept).length) tape[day] = kept;
    else delete tape[day];
    return tape;
  }

  /** Each measured site's newest reading, in site order: [{site, inches, day}]. */
  function latest(tape) {
    var days = Object.keys(tape).sort().reverse();
    var out = [];
    SITES.forEach(function (s) {
      for (var i = 0; i < days.length; i++) {
        var v = tape[days[i]][s.backup];
        if (v != null) { out.push({ site: s, inches: v, day: days[i] }); return; }
      }
    });
    return out;
  }

  /** One site's readings from `fromDay` on, oldest first: [{key, value}]. */
  function points(tape, siteName, fromDay) {
    return Object.keys(tape).sort()
      .filter(function (d) { return d >= fromDay && tape[d][siteName] != null; })
      .map(function (d) { return { key: d, value: tape[d][siteName] }; });
  }

  /* ---------------- the wire ---------------- */

  /** A day's `tm`, wire code -> inches in site order, or null for none. */
  function shareDay(tape, day) {
    var sites = tape[day];
    if (!sites) return null;
    var out = {};
    SITES.forEach(function (s) {
      var r = reading(sites[s.backup]);
      if (r != null) out[s.wire] = r;
    });
    return Object.keys(out).length ? out : null;
  }

  /** A received `tm`, read leniently: backup name -> inches, or null. */
  function fromWire(tm) {
    if (!tm || typeof tm !== 'object' || Array.isArray(tm)) return null;
    var out = {};
    Object.keys(tm).forEach(function (code) {
      var site = byWire[code];
      var v = tm[code];
      if (site && typeof v === 'number' && isFinite(v) && v > 0) out[site.backup] = v;
    });
    return Object.keys(out).length ? out : null;
  }

  /* ---------------- the backup ---------------- */

  /** `data.tape` for a backup, or null to leave the key out. */
  function backupOut(tape) {
    var cleaned = clean(tape);
    return Object.keys(cleaned).length ? cleaned : null;
  }

  /** Adds what the file has and this device does not, by (day, site); the
   *  device's reading wins. Returns how many readings were added. */
  function mergeBackup(tape, incoming) {
    var arriving = clean(incoming);
    var added = 0;
    Object.keys(arriving).forEach(function (day) {
      Object.keys(arriving[day]).forEach(function (name) {
        if (!tape[day]) tape[day] = {};
        if (tape[day][name] == null) { tape[day][name] = arriving[day][name]; added++; }
      });
    });
    return added;
  }

  global.LiftTape = {
    KEY: KEY,
    SITES: SITES,
    FOOTER: FOOTER,
    TITLE: t('Tape measurements'),
    site: function (name) { return byBackup[name] || null; },
    reading: reading,
    typed: typed,
    inches: inches,
    centimeters: centimeters,
    text: text,
    clean: clean,
    load: load,
    save: save,
    setDay: setDay,
    latest: latest,
    points: points,
    shareDay: shareDay,
    fromWire: fromWire,
    backupOut: backupOut,
    mergeBackup: mergeBackup,
  };
})(typeof window !== 'undefined' ? window : globalThis);
