/* Lighter weeks (deloads). A port of dugcanlift-kit's
 * data/deload-reference.mjs (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, rule 2 and item 22),
 * checked case for case against lift/fixtures/deload-cases.json.
 *
 * - A lift is eligible with at least 4 sessions and one in the 14 days
 *   ending today (today and the 13 before).
 * - An eligible lift is stalled when the best estimated max of its newest 3
 *   sessions is not above the best of every session before them, both
 *   rounded to hundredths, half away from zero, first.
 * - A lighter week is suggested when at least 2 eligible lifts are stalled
 *   and they are at least half the eligible ones, today is not before
 *   "Not now"'s snooze, and no lighter week ended in the 28 days before today.
 * - In a lighter week the next weight is floor(top x 9 / 10 / step) x step,
 *   shown only above 0 and below top, and the sets are half the routine's
 *   straight sets, rounded up. "Use" fills the weight; the set count is words.
 *
 * A session is a day: two workouts on one date are one session, as
 * progression.js reads them. A day's best is the Epley estimate of its best
 * working set -- warm-ups, drop and rest-pause sets and sets logged on one
 * side left out. **Never a coach's session**: those numbers are the coach's,
 * so a lift there is not counted and its line is unchanged. Sessions inside a
 * lighter week are left out, here and by the next weight.
 *
 * State, on this device only and not in the backup: `lift.deloadWeeks` (the
 * last 8 `{from, to}` day keys) and `lift.deloadSnoozedUntil`. "Start a lighter
 * week" writes {today, today + 6}; "End it now" sets `to` to yesterday, and a
 * week started today and ended at once is removed. The setting is "Suggest a
 * lighter week" (`lift.suggestsLighterWeek`, stored only when off).
 *
 * Day arithmetic is on day keys read as UTC dates, so no daylight-saving
 * change can repeat or skip a day.
 *
 * Plain script: sets window.LiftDeload. Reads window.LiftTrainNumbers.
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

  var LENGTH_DAYS = 7, SNOOZE_DAYS = 14, GAP_DAYS = 28, STALL_SESSIONS = 3;
  var ELIGIBLE_SESSIONS = 4, RECENT_DAYS = 14, KEPT_WEEKS = 8;
  var WEEKS_KEY = 'lift.deloadWeeks';
  var SNOOZE_KEY = 'lift.deloadSnoozedUntil';
  var ENABLED_KEY = 'lift.suggestsLighterWeek';

  var num = function (v) { return global.LiftTrainNumbers.text(v); };

  /** Whole days from a to b, day keys read as UTC dates. */
  function daysBetween(a, b) {
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  }

  function addDays(key, days) {
    var d = new Date(Date.parse(key + 'T00:00:00Z') + days * 86400000);
    return d.toISOString().slice(0, 10);
  }

  /** Hundredths, half away from zero. */
  var hundredths = function (v) { return Math.sign(v) * Math.round(Math.abs(v) * 100); };

  function names(list) {
    if (list.length <= 2) return list.join(t(' and '));
    if (list.length === 3) return t('{a}, {b} and {c}', { a: list[0], b: list[1], c: list[2] });
    return t('{a}, {b} and {n} more', { a: list[0], b: list[1], n: list.length - 2 });
  }

  /** `lifts`: [{name, sessions: [{dayKey, bestE1RM}] newest first}]. */
  function suggestion(lifts, today, lastDeloadEnd, snoozedUntil) {
    if (snoozedUntil != null && today < snoozedUntil) return null;
    if (lastDeloadEnd != null && daysBetween(lastDeloadEnd, today) < GAP_DAYS) return null;
    var eligible = lifts.filter(function (l) {
      return l.sessions.length >= ELIGIBLE_SESSIONS && l.sessions.some(function (s) {
        var d = daysBetween(s.dayKey, today);
        return d >= 0 && d < RECENT_DAYS;
      });
    });
    var best = function (list) { return Math.max.apply(null, list.map(function (s) { return s.bestE1RM; })); };
    var stalled = eligible.filter(function (l) {
      return hundredths(best(l.sessions.slice(0, STALL_SESSIONS)))
        <= hundredths(best(l.sessions.slice(STALL_SESSIONS)));
    }).map(function (l) { return l.name; });
    if (stalled.length < 2 || stalled.length * 2 < eligible.length) return null;
    return {
      stalled: stalled,
      lines: [t("{lifts} haven't beaten their best in {n} sessions.", { lifts: names(stalled), n: STALL_SESSIONS }),
        t('A lighter week is about 10% less weight and half the sets, for {n} days.', { n: LENGTH_DAYS })],
    };
  }

  function weight(top, step) {
    if (!(top > 0) || !(step > 0)) return null;
    var w = Math.floor((top * 9) / 10 / step) * step;
    return w > 0 && w < top ? w : null;
  }

  function sets(straight) { return Math.ceil(straight / 2); }

  function line(w, from, n, reps, unit) {
    return t('Lighter week: {weight} {unit}, {sets} of {reps}. About 10% under {from} {unit}.', {
      weight: num(w), unit: unit, sets: tn('{count} set', '{count} sets', n), reps: reps, from: num(from) });
  }

  /* ---------------- the log, read ---------------- */

  var liftKey = function (name, equipment) {
    return (String(name || '').trim() + '|' + String(equipment || '').trim()).toLowerCase();
  };
  var kinded = function (v) {
    var k = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return k === 'drop' || k === 'restpause';
  };
  var sided = function (s) {
    var v = s && typeof s.side === 'string' ? s.side.trim().toLowerCase() : '';
    return v === 'left' || v === 'right';
  };
  var epley = function (s) { return s.weightLb * (1 + s.reps / 30); };

  /** "Bench Press (Barbell)", as Progress titles a lift. */
  function liftName(name, equipment) {
    var n = String(name || '').trim();
    var e = String(equipment || '').trim();
    return e ? n + ' (' + e + ')' : n;
  }

  /** Every lift in `sessions` (the lifter's own, coach's left out by the
   *  caller) as DeloadRule's input, days up to and including `today`, days
   *  for which `skip(dayKey)` is true left out. Lifts in first-seen order,
   *  newest day first. */
  function lifts(sessions, today, skip) {
    var byLift = new Map();
    (sessions || []).slice()
      .sort(function (a, b) { return (b.date < a.date ? -1 : b.date > a.date ? 1 : (b.startedAt || 0) - (a.startedAt || 0)); })
      .forEach(function (w) {
        if (!w || typeof w.date !== 'string' || w.date > today) return;
        if (skip && skip(w.date)) return;
        (w.exercises || []).forEach(function (e) {
          var best = (e.sets || [])
            .filter(function (s) { return s && !s.warmup && !kinded(s.kind) && !sided(s) && s.weightLb > 0 && s.reps > 0; })
            .map(epley);
          if (!best.length) return;
          var key = liftKey(e.name, e.equipment);
          if (!byLift.has(key)) byLift.set(key, { name: liftName(e.name, e.equipment), days: new Map() });
          var days = byLift.get(key).days;
          var top = Math.max.apply(null, best);
          days.set(w.date, Math.max(days.has(w.date) ? days.get(w.date) : 0, top));
        });
      });
    return Array.from(byLift.values()).map(function (l) {
      var keys = Array.from(l.days.keys()).sort().reverse();
      return { name: l.name, sessions: keys.map(function (k) { return { dayKey: k, bestE1RM: l.days.get(k) }; }) };
    });
  }

  /* ---------------- state ---------------- */

  function readWeeks(storage) {
    try {
      var raw = JSON.parse(storage.getItem(WEEKS_KEY) || '[]');
      return (Array.isArray(raw) ? raw : []).filter(function (w) {
        return w && /^\d{4}-\d{2}-\d{2}$/.test(w.from) && /^\d{4}-\d{2}-\d{2}$/.test(w.to);
      }).map(function (w) { return { from: w.from, to: w.to }; });
    } catch (e) { return []; }
  }

  function writeWeeks(weeks, storage) {
    var kept = weeks.slice(-KEPT_WEEKS);
    if (kept.length) storage.setItem(WEEKS_KEY, JSON.stringify(kept));
    else storage.removeItem(WEEKS_KEY);
  }

  function snoozedUntil(storage) {
    try {
      var v = storage.getItem(SNOOZE_KEY);
      return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    } catch (e) { return null; }
  }

  /** The lighter week today is in, or null. */
  function active(weeks, today) {
    for (var i = weeks.length - 1; i >= 0; i--) {
      if (weeks[i].from <= today && today <= weeks[i].to) return weeks[i];
    }
    return null;
  }

  /** The newest end of any lighter week, for the 28-day gap. */
  function lastEnd(weeks) {
    return weeks.reduce(function (newest, w) { return newest == null || w.to > newest ? w.to : newest; }, null);
  }

  function inside(weeks, dayKey) {
    return weeks.some(function (w) { return w.from <= dayKey && dayKey <= w.to; });
  }

  function start(storage, today) {
    var weeks = readWeeks(storage);
    weeks.push({ from: today, to: addDays(today, LENGTH_DAYS - 1) });
    writeWeeks(weeks, storage);
  }

  function endNow(storage, today) {
    var weeks = readWeeks(storage);
    var now = active(weeks, today);
    if (!now) return;
    if (now.from === today) weeks.splice(weeks.indexOf(now), 1);
    else now.to = addDays(today, -1);
    writeWeeks(weeks, storage);
  }

  function snooze(storage, today) {
    storage.setItem(SNOOZE_KEY, addDays(today, SNOOZE_DAYS));
  }

  function enabled(storage) {
    try { return storage.getItem(ENABLED_KEY) !== 'false'; } catch (e) { return true; }
  }

  function setEnabled(on, storage) {
    if (on) storage.removeItem(ENABLED_KEY);
    else storage.setItem(ENABLED_KEY, 'false');
  }

  /** "Lighter week until Tue, Dec 9", in the reader's own locale. */
  function untilText(week, locale) {
    var p = week.to.split('-').map(Number);
    if (locale === undefined && global.LiftI18n) locale = global.LiftI18n.dateLocale();
    return t('Lighter week until {date}', { date: new Date(p[0], p[1] - 1, p[2])
      .toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' }) });
  }

  global.LiftDeload = {
    LENGTH_DAYS: LENGTH_DAYS,
    SNOOZE_DAYS: SNOOZE_DAYS,
    GAP_DAYS: GAP_DAYS,
    STALL_SESSIONS: STALL_SESSIONS,
    WEEKS_KEY: WEEKS_KEY,
    SNOOZE_KEY: SNOOZE_KEY,
    ENABLED_KEY: ENABLED_KEY,
    TITLE: t('A lighter week?'),
    daysBetween: daysBetween,
    addDays: addDays,
    suggestion: suggestion,
    weight: weight,
    sets: sets,
    line: line,
    liftName: liftName,
    lifts: lifts,
    readWeeks: readWeeks,
    snoozedUntil: snoozedUntil,
    active: active,
    lastEnd: lastEnd,
    inside: inside,
    start: start,
    endNow: endNow,
    snooze: snooze,
    enabled: enabled,
    setEnabled: setEnabled,
    untilText: untilText,
  };
})(typeof window !== 'undefined' ? window : globalThis);
