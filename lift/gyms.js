/* More than one gym (LIFT superproject spec
 * 2026-12-02-train-from-alpha-progression-design.md, item 23).
 *
 * A gym is a name, its equipment (My equipment's list, still stored as what it
 * does *not* have), its plates and bars (plates.js's pound rack) and its
 * dumbbells: the weights owned, a sorted list, 5 to 100 lb by 5 unless changed.
 *
 * - Stored as one value, `lift.gyms`: { current, gyms: [{ id, name, notOwned,
 *   plates, dumbbells }] }. A preference about this device, like the keys it
 *   replaces, and not in the backup.
 * - **The first read builds "My gym"** from today's keys --
 *   `lift.equipmentNotOwned` and `lift.plateSetup.pounds` -- and the default
 *   dumbbells, so nothing changes for anyone. The old keys are left where they
 *   are and no longer read.
 * - Plate math, search's equipment filter, the next weight's step, the
 *   warm-ups and the split picker read the current gym. Train shows
 *   "Gym: Home" only when there are two or more.
 * - A day does not record its gym: history is the lifter's, wherever it was.
 *
 * Plain script: sets window.LiftGyms. Reads window.LiftEquipment and
 * window.LiftPlates, which load first.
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

  var KEY = 'lift.gyms';
  var FIRST_NAME = 'My gym';

  function defaultDumbbells() {
    var out = [];
    for (var w = 5; w <= 100; w += 5) out.push(w);
    return out;
  }

  function dumbbellList(raw) {
    if (!Array.isArray(raw)) return null;
    var seen = {};
    var out = raw.filter(function (v) { return typeof v === 'number' && isFinite(v) && v > 0; })
      .map(function (v) { return Math.round(v * 100) / 100; })
      .filter(function (v) { if (seen[v]) return false; seen[v] = true; return true; });
    return out.sort(function (a, b) { return a - b; });
  }

  /** A gym read back, or null when it is not one. */
  function validGym(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    var name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : FIRST_NAME;
    var notOwned = Array.isArray(raw.notOwned) ? raw.notOwned.filter(function (v) { return typeof v === 'string'; }) : [];
    var memory = { getItem: function () { return raw.plates ? JSON.stringify(raw.plates) : null; } };
    var dumbbells = dumbbellList(raw.dumbbells);
    return {
      id: raw.id,
      name: name,
      notOwned: notOwned.slice().sort(),
      plates: global.LiftPlates.load('lb', memory),
      dumbbells: dumbbells || defaultDumbbells(),
    };
  }

  /** "My gym", from the keys this build kept before gyms. */
  function fromOldKeys(storage, id) {
    return {
      id: id,
      name: FIRST_NAME,
      notOwned: Array.from(global.LiftEquipment.load(storage)).sort(),
      plates: global.LiftPlates.load('lb', storage),
      dumbbells: defaultDumbbells(),
    };
  }

  /** Every gym and which is current. The first read builds and keeps "My gym". */
  function load(storage, makeId) {
    var state = null;
    try {
      var raw = JSON.parse(storage.getItem(KEY) || 'null');
      if (raw && Array.isArray(raw.gyms)) {
        var gyms = raw.gyms.map(validGym).filter(Boolean);
        if (gyms.length) {
          var current = gyms.some(function (g) { return g.id === raw.current; }) ? raw.current : gyms[0].id;
          state = { current: current, gyms: gyms };
        }
      }
    } catch (e) { state = null; }
    if (state) return state;
    var first = fromOldKeys(storage, makeId ? makeId() : 'gym-1');
    state = { current: first.id, gyms: [first] };
    save(state, storage);
    return state;
  }

  function save(state, storage) {
    try { storage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* full: keep going */ }
  }

  function current(state) {
    return state.gyms.find(function (g) { return g.id === state.current; }) || state.gyms[0];
  }

  /** The current gym as the screens read it: notOwned a Set. */
  function now(storage, makeId) {
    var g = current(load(storage, makeId));
    return { id: g.id, name: g.name, notOwned: new Set(g.notOwned), plates: g.plates, dumbbells: g.dumbbells.slice() };
  }

  /** Changes one gym through `change(gym)` and saves. */
  function update(storage, id, change, makeId) {
    var state = load(storage, makeId);
    var gym = state.gyms.find(function (g) { return g.id === id; });
    if (!gym) return state;
    change(gym);
    save(state, storage);
    return state;
  }

  function setNotOwned(storage, id, notOwned) {
    return update(storage, id, function (g) { g.notOwned = Array.from(notOwned).sort(); });
  }

  function setPlates(storage, id, plates) {
    return update(storage, id, function (g) { g.plates = plates; });
  }

  function setDumbbells(storage, id, list) {
    return update(storage, id, function (g) { g.dumbbells = dumbbellList(list) || []; });
  }

  function rename(storage, id, name) {
    var n = String(name == null ? '' : name).trim();
    if (!n) return load(storage);
    return update(storage, id, function (g) { g.name = n; });
  }

  function choose(storage, id) {
    var state = load(storage);
    if (state.gyms.some(function (g) { return g.id === id; })) { state.current = id; save(state, storage); }
    return state;
  }

  /** A new gym with everything a commercial gym has, made current. */
  function add(storage, name, makeId) {
    var state = load(storage, makeId);
    var n = String(name == null ? '' : name).trim() || 'Gym ' + (state.gyms.length + 1);
    var gym = { id: makeId(), name: n, notOwned: [], plates: global.LiftPlates.standard('lb'), dumbbells: defaultDumbbells() };
    state.gyms.push(gym);
    state.current = gym.id;
    save(state, storage);
    return gym;
  }

  /** Never the last gym. The current one going makes the first left current. */
  function remove(storage, id) {
    var state = load(storage);
    if (state.gyms.length < 2) return state;
    state.gyms = state.gyms.filter(function (g) { return g.id !== id; });
    if (!state.gyms.some(function (g) { return g.id === state.current; })) state.current = state.gyms[0].id;
    save(state, storage);
    return state;
  }

  function deleteQuestion(name) {
    return t("Delete {name}? Its equipment, plates and dumbbells go with it. Your training log doesn't change.", { name: name });
  }

  /* ---------------- dumbbells and the next weight ---------------- */

  /** The next dumbbell owned above `top`, or null for none. */
  function nextUp(dumbbells, top) {
    var above = (dumbbells || []).filter(function (d) { return d > top + 1e-9; });
    return above.length ? Math.min.apply(null, above) : null;
  }

  /** The heaviest dumbbell owned at or under 90% of `top`, or null. */
  function backOff(dumbbells, top) {
    var under = (dumbbells || []).filter(function (d) { return d <= top * 0.9 + 1e-9 && d > 0; });
    return under.length ? Math.max.apply(null, under) : null;
  }

  global.LiftGyms = {
    KEY: KEY,
    FIRST_NAME: FIRST_NAME,
    defaultDumbbells: defaultDumbbells,
    dumbbellList: dumbbellList,
    load: load,
    save: save,
    current: current,
    now: now,
    setNotOwned: setNotOwned,
    setPlates: setPlates,
    setDumbbells: setDumbbells,
    rename: rename,
    choose: choose,
    add: add,
    remove: remove,
    deleteQuestion: deleteQuestion,
    nextUp: nextUp,
    backOff: backOff,
  };
})(typeof window !== 'undefined' ? window : globalThis);
