/* Starter splits picked by days a week and equipment. A port of
 * dugcanlift-kit's data/split-picks-reference.mjs (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, rule 5 and item 29),
 * checked case for case against lift/fixtures/split-picks-cases.json and the
 * kit's splits.json, which lift/splits.json is byte for byte.
 *
 * - A folder in splits.json's `splits` list is a strength split, with a range
 *   of days a week. Its needs are derived, never declared: the lowercased,
 *   non-empty equipment of its exercises ("body only" included), so the file
 *   can never claim less than it uses.
 * - A split fits (days, notOwned) when days is in its range and none of its
 *   needs is in notOwned. Fitting splits keep the file's order.
 * - A folder not in the list (Mobility & Recovery, Running) fits any week and
 *   is listed under its own heading whatever the answer.
 *
 * "Days a week" is stored as `lift.splitDays` (default 3); the equipment is
 * the current gym's (gyms.js).
 *
 * Plain script: sets window.LiftSplitPicks. Pure.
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

  var DAYS_KEY = 'lift.splitDays';
  var DAY_CHOICES = [2, 3, 4, 5, 6];
  var DEFAULT_DAYS = 3;

  /** The strength splits, in the list's order, each {folder, days: [from, to], needs}. */
  function splits(file) {
    var list = file && Array.isArray(file.splits) ? file.splits : [];
    var routines = file && Array.isArray(file.routines) ? file.routines : [];
    return list.filter(function (s) { return s && typeof s.folder === 'string' && Array.isArray(s.days); })
      .map(function (s) {
        var needs = {};
        routines.filter(function (r) { return r && r.folder === s.folder; }).forEach(function (r) {
          (r.exercises || []).forEach(function (e) {
            var v = String((e && e.equipment) || '').toLowerCase();
            if (v !== '') needs[v] = true;
          });
        });
        return { folder: s.folder, days: [s.days[0], s.days[1]], needs: Object.keys(needs).sort() };
      });
  }

  function fitting(list, days, notOwned) {
    var missing = {};
    (notOwned || []).forEach(function (n) { missing[String(n).toLowerCase()] = true; });
    return list.filter(function (s) {
      return days >= s.days[0] && days <= s.days[1]
        && !s.needs.some(function (n) { return missing[n]; });
    });
  }

  /** Folders in the file that are not strength splits, in first-seen order. */
  function otherFolders(file) {
    var strength = {};
    splits(file).forEach(function (s) { strength[s.folder] = true; });
    var out = [];
    ((file && file.routines) || []).forEach(function (r) {
      var f = r && typeof r.folder === 'string' ? r.folder : '';
      if (!strength[f] && out.indexOf(f) < 0) out.push(f);
    });
    return out;
  }

  function days(storage) {
    try {
      var v = Number(storage.getItem(DAYS_KEY));
      return DAY_CHOICES.indexOf(v) >= 0 ? v : DEFAULT_DAYS;
    } catch (e) { return DEFAULT_DAYS; }
  }

  function setDays(value, storage) {
    if (DAY_CHOICES.indexOf(value) >= 0) storage.setItem(DAYS_KEY, String(value));
  }

  /** "Add these 3 routines" / "Add this routine". */
  function addText(count) {
    return tn('Add this routine', 'Add these {count} routines', count);
  }

  global.LiftSplitPicks = {
    DAYS_KEY: DAYS_KEY,
    DAY_CHOICES: DAY_CHOICES,
    DEFAULT_DAYS: DEFAULT_DAYS,
    NOTHING_FITS: t('Nothing ready-made fits that.'),
    SHOW_ALL: t('Show all splits.'),
    OTHERS_HEADING: t('Mobility and runs'),
    splits: splits,
    fitting: fitting,
    otherFolders: otherFolders,
    days: days,
    setDays: setDays,
    addText: addText,
  };
})(typeof window !== 'undefined' ? window : globalThis);
