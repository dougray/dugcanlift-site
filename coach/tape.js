/* Tape measurements: a client's `tm` (SHARE-FORMAT.md "Tape measurements"),
 * a Coach backup day's `tape` (BACKUP-FORMAT.md "The Coach backup's tape"),
 * and the lines of the client page's card.
 *
 * The thirteen sites are dugcanlift-kit's data/tape-sites.json, the table the
 * kits' TapeSite and LIFT web hold too; tape.test.mjs checks this copy
 * against the kit's bytes. Spec: LIFT superproject
 * docs/superpowers/specs/2026-12-02-train-from-alpha-progression-design.md,
 * item 25.
 *
 * A day stores its tape as { backupName: inches }, the backup's own names, so
 * a Coach backup writes it as it is. Inches always, as sent: a kilogram
 * reader sees centimeters at the point of display and nowhere else.
 *
 * Shown, never graded: no color, no arrow, no "lost", no roster column.
 *
 * Needs CoachDough (dough.js) loaded first.
 */
(function (global) {
  'use strict';

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };

  var CM_PER_INCH = 2.54;

  var SITES = [
    { backup: 'neck', label: 'Neck', wire: 'n' },
    { backup: 'shoulders', label: 'Shoulders', wire: 'sh' },
    { backup: 'chest', label: 'Chest', wire: 'ch' },
    { backup: 'waist', label: 'Waist', wire: 'wa' },
    { backup: 'hips', label: 'Hips', wire: 'hi' },
    { backup: 'leftArm', label: 'Left arm', wire: 'la' },
    { backup: 'rightArm', label: 'Right arm', wire: 'ra' },
    { backup: 'leftForearm', label: 'Left forearm', wire: 'lf' },
    { backup: 'rightForearm', label: 'Right forearm', wire: 'rf' },
    { backup: 'leftThigh', label: 'Left thigh', wire: 'lt' },
    { backup: 'rightThigh', label: 'Right thigh', wire: 'rt' },
    { backup: 'leftCalf', label: 'Left calf', wire: 'lc' },
    { backup: 'rightCalf', label: 'Right calf', wire: 'rc' },
  ];

  var isReading = function (v) { return typeof v === 'number' && isFinite(v) && v > 0; };
  var isObject = function (v) { return v !== null && typeof v === 'object' && !Array.isArray(v); };

  /* Keeps the sites `keyOf` names with a reading, in site order, under their
   * backup names; null when nothing is left. A value that is not a finite
   * number above 0, a key nobody knows, or a container that is not an object
   * drops only itself. */
  function read(raw, keyOf) {
    if (!isObject(raw)) return null;
    var out = {};
    var any = false;
    SITES.forEach(function (site) {
      var key = keyOf(site);
      if (Object.prototype.hasOwnProperty.call(raw, key) && isReading(raw[key])) {
        out[site.backup] = raw[key];
        any = true;
      }
    });
    return any ? out : null;
  }

  /** A day's `tm`, wire code to inches, as the day's tape. */
  function fromWire(tm) { return read(tm, function (s) { return s.wire; }); }

  /** A backup day's `tape`, read as leniently as the wire. */
  function fromBackup(tape) { return read(tape, function (s) { return s.backup; }); }

  /** Every stored day's tape, cleaned on restore; a day left with none has no key. */
  function normaliseClient(client) {
    var days = client && client.days;
    if (!isObject(days)) return;
    Object.keys(days).forEach(function (key) {
      var day = days[key];
      if (!isObject(day) || !('tape' in day)) return;
      var tape = fromBackup(day.tape);
      if (tape) day.tape = tape;
      else delete day.tape;
    });
  }

  /** "32.5 in" for a pound reader; "82.6 cm", one decimal, for a kilogram one. */
  function valueText(inches, unit) {
    var round = global.CoachDough.roundText;
    return unit === 'kg' ? round(inches * CM_PER_INCH, 1) + ' cm' : round(inches, 2) + ' in';
  }

  var defaultDate = function (key) {
    var p = key.split('-').map(Number);
    var locale = global.CoachI18n ? global.CoachI18n.dateLocale() : undefined;
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  };

  /**
   * The card: one line per site measured, in site order. "Waist 32.5 in ·
   * Nov 28", and when an earlier reading is in the log, the earliest beside
   * it: "Waist 32.5 in · Nov 28 (33.5 in · Oct 3)". Nothing says which way it
   * went. Empty when no day has tape.
   *
   * @param days      the client's stored days, { "YYYY-MM-DD": day }
   * @param unit      "lb" reads inches, "kg" centimeters
   * @param dateText  day key to words; the reader's locale by default
   */
  function lines(days, unit, dateText) {
    var date = dateText || defaultDate;
    var keys = Object.keys(days || {}).sort();
    var out = [];
    SITES.forEach(function (site) {
      var readings = keys.filter(function (k) {
        var t = days[k] && days[k].tape;
        return t && isReading(t[site.backup]);
      });
      if (!readings.length) return;
      var latestKey = readings[readings.length - 1];
      var line = t(site.label) + ' ' + valueText(days[latestKey].tape[site.backup], unit) + ' · ' + date(latestKey);
      if (readings.length > 1) {
        var firstKey = readings[0];
        line += ' (' + valueText(days[firstKey].tape[site.backup], unit) + ' · ' + date(firstKey) + ')';
      }
      out.push(line);
    });
    return out;
  }

  global.CoachTape = {
    SITES: SITES,
    fromWire: fromWire,
    fromBackup: fromBackup,
    normaliseClient: normaliseClient,
    valueText: valueText,
    lines: lines,
  };
})(typeof window !== 'undefined' ? window : globalThis);
