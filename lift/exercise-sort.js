/* Sort for the Add Exercise picker (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, item 26): Recent (the
 * default), Most done, A to Z, stored on this device as `lift.exerciseSort`.
 *
 * - A lift is `name|equipment`, trimmed and lowercased, as in every build.
 * - Recent: newest day logged first. Most done: most distinct days logged,
 *   ties by recent. Both put never-done lifts after, in library order.
 * - A to Z: by name, case-insensitive, then equipment.
 * - It applies to search results too, before the first 40 are taken, so a
 *   lift you do is never cut off below ones you never have.
 *
 * Plain script: sets window.LiftExerciseSort. Pure.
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

  var KEY = 'lift.exerciseSort';
  var SORTS = [
    { id: 'recent', label: t('Recent') },
    { id: 'most', label: t('Most done') },
    { id: 'az', label: t('A to Z') },
  ];

  var key = function (name, equipment) {
    return (String(name || '').trim() + '|' + String(equipment || '').trim()).toLowerCase();
  };

  /** Every lift logged: key -> { last: newest day, days: distinct days }. */
  function history(workouts) {
    var seen = new Map();
    (workouts || []).forEach(function (w) {
      if (!w || typeof w.date !== 'string') return;
      (w.exercises || []).forEach(function (e) {
        if (!e || !(e.sets || []).length) return;
        var k = key(e.name, e.equipment);
        if (!seen.has(k)) seen.set(k, { last: '', days: new Set() });
        var h = seen.get(k);
        h.days.add(w.date);
        if (w.date > h.last) h.last = w.date;
      });
    });
    var out = new Map();
    seen.forEach(function (h, k) { out.set(k, { last: h.last, days: h.days.size }); });
    return out;
  }

  /** `items` sorted by `mode`, a new array. `nameOf` / `equipmentOf` read an item. */
  function sort(items, mode, hist, nameOf, equipmentOf) {
    var rows = items.map(function (item, i) {
      return { item: item, i: i, h: hist.get(key(nameOf(item), equipmentOf(item))) || null };
    });
    var lower = function (v) { return String(v || '').trim().toLowerCase(); };
    var cmp;
    if (mode === 'az') {
      cmp = function (a, b) {
        var n = lower(nameOf(a.item)), m = lower(nameOf(b.item));
        if (n !== m) return n < m ? -1 : 1;
        var e = lower(equipmentOf(a.item)), f = lower(equipmentOf(b.item));
        if (e !== f) return e < f ? -1 : 1;
        return a.i - b.i;
      };
    } else {
      var byRecent = function (a, b) { return a.h.last === b.h.last ? 0 : a.h.last > b.h.last ? -1 : 1; };
      cmp = function (a, b) {
        if (!a.h || !b.h) return a.h ? -1 : b.h ? 1 : a.i - b.i;
        if (mode === 'most' && a.h.days !== b.h.days) return b.h.days - a.h.days;
        return byRecent(a, b) || a.i - b.i;
      };
    }
    return rows.sort(cmp).map(function (r) { return r.item; });
  }

  function load(storage) {
    try {
      var v = storage.getItem(KEY);
      return SORTS.some(function (s) { return s.id === v; }) ? v : 'recent';
    } catch (e) { return 'recent'; }
  }

  function save(mode, storage) {
    if (mode === 'recent') storage.removeItem(KEY);
    else storage.setItem(KEY, mode);
  }

  global.LiftExerciseSort = { KEY: KEY, SORTS: SORTS, key: key, history: history, sort: sort, load: load, save: save };
})(typeof window !== 'undefined' ? window : globalThis);
