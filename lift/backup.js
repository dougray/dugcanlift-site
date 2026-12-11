/* The rules for writing and restoring a LIFT backup file.
 *
 * The file format is coach/BACKUP-FORMAT.md, shared by every LIFT client. This
 * is the browser build's half of it, kept as its own script the way
 * food-amount.js is so the rules are tested by node rather than by eye. A
 * backup is the only way someone's log survives a cleared browser; a merge
 * that quietly drops or duplicates records is the worst bug this app can have.
 *
 * Three rules live here because the format says so and app.js broke two of
 * them before this file existed:
 *
 *   1. Ids compare case-insensitively. iOS writes UUIDs upper case and the
 *      browser generates them lower case, so the same record arrives spelled
 *      both ways. Comparing strings exactly duplicated food and workouts on
 *      every round trip between a phone and this app.
 *
 *   2. A `data` section this build does not store is kept and written back out
 *      unchanged, exactly like `ext`. That is what lets the format grow without
 *      a version bump -- and what stops a future section being lost the moment
 *      this build re-saves a file from a newer client.
 *
 *   3. A planned meal whose recipe is on neither side is skipped. It would
 *      render as a meal with nothing behind it.
 *
 *   4. Sugar and sodium come from `ext.ios` when the common field is missing.
 *      Before BACKUP-FORMAT gave saturatedFatG, sugarG and sodiumMg common
 *      names, an iPhone wrote sugar and sodium only there -- keyed by record
 *      id, upper case -- so an older phone file restored here would otherwise
 *      arrive with none. The common field wins whenever both exist. iOS never
 *      recorded saturated fat, so there is nothing to fall back to for it.
 *
 *   6. A warm-up set is `isWarmup: true` in the file (BACKUP-FORMAT's common
 *      shape), omitted when false; this build keeps it as `warmup: true` on
 *      the set. Read back from `isWarmup`, from an older web file's own
 *      `warmup`, or from `ext.ios.sets[id].isWarmup`, where an iPhone kept it
 *      before the common field existed.
 *
 *   7. Tape measurements are `tape`, day -> site -> inches, written only when
 *      there are some and merged by (day, site), the device winning (tape.js).
 *
 *   5. The shopping list's added items and notes, `shoppingItems`
 *      [{id, text, note?, addedAt}] and `shoppingNotes` [{key, text}], each
 *      left out when empty. Items merge by id and notes by key, the device's
 *      copy winning, and an older file never deletes one. Junk is skipped
 *      rather than failing the import. Ticks are still never written.
 *
 *   6. A recipe's `tags`, an array of strings left out when empty, read
 *      leniently and unioned on restore, ignoring case: a recipe already here
 *      keeps its tags and gains the file's; nothing is ever removed. A file
 *      written before tags restores unchanged. Tags never reach a plan, a
 *      total or the shopping list.
 *
 *   9. A drink's volume is `food[].amountMl`: a number above 0, milliliters
 *      always, only on an entry logged from a per-100 ml product, with
 *      `servings: 1` and figures that are the totals for that volume, never
 *      beside `amountGrams`, and omitted otherwise -- never `0`, `null` or a
 *      string. Read and written so; a file that spells it any other way reads as
 *      an entry with no volume, which is how a drink logged before the field
 *      reads, and is not failed. See food-amount.js.
 *
 *   8. A food's figures are for one serving and `servings` multiplies them. An
 *      iPhone record under `ext.ios.food` with no `quantity` is from a build
 *      that wrote its typed amount as `servings` (140 for 140 g) beside
 *      figures that were already totals, so it is read as one serving.
 */
(function (global) {
  'use strict';

  /** Sections this build stores and writes from its own data. Everything else
   *  it reads is preserved. Order is the order they appear in the file. */
  var STORED = ['goal', 'food', 'workouts', 'settings', 'steps', 'coach', 'profile',
                'weights', 'recipes', 'plan', 'routines', 'outdoor'];

  /** Deliberately not stored, by the format: ticks mark one week's shop, and
   *  restoring last month's would show this week's list as already bought. */
  var NEVER_BACKED_UP = ['shopping'];

  /** Sections this build stores but writes only when it has some: the
   *  shopping list's added items and notes (rule 5) and the foods remembered
   *  against barcodes (remembered.js). Never kept as unknown sections, or a
   *  stale copy would ride back out over the device's own. */
  var OPTIONAL = ['shoppingItems', 'shoppingNotes', 'tape', 'rememberedBarcodes'];

  var handled = function (k) {
    return STORED.indexOf(k) !== -1 || NEVER_BACKED_UP.indexOf(k) !== -1 || OPTIONAL.indexOf(k) !== -1;
  };

  var idKey = function (id) { return String(id).toLowerCase(); };

  /**
   * Adds the arriving records whose id this list does not already have.
   * Returns how many were added. `current` is changed in place, matching how
   * app.js holds its arrays.
   */
  function addMissing(current, arriving) {
    var seen = new Set(current.filter(Boolean).map(function (r) { return idKey(r.id); }));
    var added = 0;
    (arriving || []).forEach(function (r) {
      if (!r || r.id == null || r.id === '') return;
      var key = idKey(r.id);
      if (seen.has(key)) return;
      seen.add(key); // a file listing the same record twice adds it once
      current.push(r);
      added += 1;
    });
    return added;
  }

  /**
   * Planned meals, restored after recipes so the check sees both sides.
   * A meal pointing at a recipe that exists nowhere is left out.
   */
  function addMissingPlan(currentPlan, arrivingPlan, recipes) {
    var known = new Set((recipes || []).filter(Boolean).map(function (r) { return idKey(r.id); }));
    var usable = (arrivingPlan || []).filter(function (m) {
      return m && m.recipeId != null && known.has(idKey(m.recipeId));
    });
    return addMissing(currentPlan, usable);
  }

  /** The `data` sections a file carries that this build does not store. */
  function unknownSections(data) {
    var out = {};
    Object.keys(data || {}).forEach(function (k) {
      if (!handled(k)) out[k] = data[k];
    });
    return out;
  }

  /**
   * Builds the file's `data`. Stored sections come from this device; preserved
   * unknown sections go back out as they came in, and can never overwrite a
   * section this build owns. The shopping sections are written only when
   * they hold something.
   */
  function buildData(stored, preserved) {
    var data = {};
    Object.keys(preserved || {}).forEach(function (k) {
      if (!handled(k)) data[k] = preserved[k];
    });
    STORED.forEach(function (k) { data[k] = stored[k] === undefined ? null : stored[k]; });
    OPTIONAL.forEach(function (k) {
      var v = stored[k];
      if (Array.isArray(v) ? v.length : v && typeof v === 'object' && Object.keys(v).length) data[k] = v;
    });
    return data;
  }

  // MARK: - Rule 6: warm-ups

  /** Workouts as the file writes them: a warm-up is `isWarmup: true`. A copy;
   *  the stored workouts are not touched. */
  function workoutsOut(workouts) {
    return (workouts || []).map(function (w) {
      if (!w || !Array.isArray(w.exercises)) return w;
      var copy = Object.assign({}, w);
      copy.exercises = w.exercises.map(function (e) {
        if (!e || !Array.isArray(e.sets)) return e;
        var ex = Object.assign({}, e);
        ex.sets = e.sets.map(function (st) {
          if (!st || typeof st !== 'object') return st;
          var set = Object.assign({}, st);
          var warm = set.warmup === true;
          delete set.warmup;
          if (warm) set.isWarmup = true;
          return set;
        });
        return ex;
      });
      return copy;
    });
  }

  /** Workouts from a file, warm-ups as this build keeps them, in place. */
  function workoutsIn(workouts, ext) {
    var iosSets = ext && ext.ios && ext.ios.sets && typeof ext.ios.sets === 'object' ? ext.ios.sets : {};
    var byId = {};
    Object.keys(iosSets).forEach(function (k) { byId[idKey(k)] = iosSets[k]; });
    (workouts || []).forEach(function (w) {
      ((w && w.exercises) || []).forEach(function (e) {
        ((e && e.sets) || []).forEach(function (st) {
          if (!st || typeof st !== 'object') return;
          var fromIos = st.id != null && byId[idKey(st.id)] && byId[idKey(st.id)].isWarmup === true;
          var warm = st.isWarmup === true || st.warmup === true || fromIos;
          delete st.isWarmup;
          if (warm) st.warmup = true;
          else delete st.warmup;
        });
      });
    });
    return workouts;
  }

  // MARK: - Rule 5: the shopping list's added items and notes

  var text = function (v) { return typeof v === 'string' ? v.trim() : ''; };
  var usableId = function (id) {
    return (typeof id === 'string' && id.trim() !== '') || (typeof id === 'number' && isFinite(id));
  };

  /** An added item as BACKUP-FORMAT spells it, {id, text, note?, addedAt},
   *  or null for junk: no id, or blank text. Ids are lower case. */
  function shoppingItem(raw, now) {
    if (!raw || typeof raw !== 'object' || !usableId(raw.id) || !text(raw.text)) return null;
    var item = { id: idKey(String(raw.id).trim()), text: text(raw.text) };
    if (text(raw.note)) item.note = text(raw.note);
    // A missing addedAt reads as the time of the restore.
    item.addedAt = typeof raw.addedAt === 'number' && isFinite(raw.addedAt) ? raw.addedAt : now;
    return item;
  }

  /** A note on a derived line, {key, text}, or null for a blank key or text.
   *  The key is the line's, stored as derived and never re-normalised. */
  function shoppingNote(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.key !== 'string' || raw.key.trim() === '' || !text(raw.text)) {
      return null;
    }
    return { key: raw.key, text: text(raw.text) };
  }

  /** What a backup writes for the two sections, junk left out. */
  function shoppingItemsOut(items) {
    return (items || []).map(function (i) { return shoppingItem(i, Date.now()); }).filter(Boolean);
  }
  function shoppingNotesOut(notes) {
    return (notes || []).map(shoppingNote).filter(Boolean);
  }

  /**
   * Adds the arriving items whose id this device does not have. The device's
   * copy wins when both have one, and an older file never deletes anything.
   * Junk entries are skipped, never failing the import. `current` is changed
   * in place; returns how many were added.
   */
  function mergeShoppingItems(current, arriving, now) {
    var usable = (Array.isArray(arriving) ? arriving : [])
      .map(function (r) { return shoppingItem(r, now); }).filter(Boolean);
    return addMissing(current, usable);
  }

  /** Notes merge on their key, the device's note winning. */
  function mergeShoppingNotes(current, arriving) {
    var seen = new Set(current.filter(Boolean).map(function (n) { return n.key; }));
    var added = 0;
    (Array.isArray(arriving) ? arriving : []).forEach(function (raw) {
      var note = shoppingNote(raw);
      if (!note || seen.has(note.key)) return;
      seen.add(note.key);
      current.push(note);
      added += 1;
    });
    return added;
  }

  var IOS_DETAILS = ['sugarG', 'sodiumMg'];

  /** A finite, non-negative number, or null. */
  function nutrient(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
  }

  /** `section[id]`, matching the id case-insensitively. */
  function extrasFor(section, id) {
    if (!section || typeof section !== 'object' || id == null) return null;
    if (section[id] && typeof section[id] === 'object') return section[id];
    var want = idKey(id);
    var key = Object.keys(section).find(function (k) { return idKey(k) === want; });
    return key && section[key] && typeof section[key] === 'object' ? section[key] : null;
  }

  function fillFrom(target, extras) {
    var out = target;
    IOS_DETAILS.forEach(function (f) {
      if (nutrient(out[f]) != null) return;
      var v = nutrient(extras[f]);
      if (v == null) return;
      if (out === target) out = Object.assign({}, target);
      out[f] = v;
    });
    return out;
  }

  /**
   * Food entries with sugar and sodium filled from `ext.ios.food` where the
   * common field is missing (rule 4). Returns new records; the file's own
   * objects are left as they were.
   */
  function foodWithIosDetails(food, ext) {
    var section = ext && ext.ios && ext.ios.food;
    return (food || []).map(function (e) {
      var extras = e && extrasFor(section, e.id);
      return extras ? fillFrom(e, extras) : e;
    });
  }

  /**
   * Rule 8. Returns the arriving food with an older iPhone record read as one
   * serving. Two things are changed in place:
   *
   * - `ext.ios.food[id]` gains `quantity`, which is what a newer iPhone writes,
   *   so the preserved `ext` no longer claims the old meaning for a record
   *   whose servings may be changed here later.
   * - `held`, this device's own food: an untouched copy of an old record, from
   *   a restore made before this rule, is repaired. One changed since is the
   *   person's, and is left alone.
   */
  function foodFromIos(food, held, ext) {
    var section = ext && ext.ios && ext.ios.food;
    var at = new Map();
    (held || []).forEach(function (h, i) { if (h && h.id != null) at.set(idKey(h.id), i); });
    return (food || []).map(function (e) {
      var extras = e && extrasFor(section, e.id);
      if (!extras || extras.quantity !== undefined) return e;
      var wrote = typeof e.servings === 'number' && isFinite(e.servings) && e.servings > 0 ? e.servings : 1;
      var i = at.get(idKey(e.id));
      if (i !== undefined && held[i].servings === e.servings && held[i].calories === e.calories) {
        held[i] = Object.assign({}, held[i], { servings: 1 });
      }
      if (i === undefined || held[i].servings === 1) extras.quantity = wrote;
      return Object.assign({}, e, { servings: 1 });
    });
  }

  /** Whether `entry` has an `amountMl` the format allows, as it stands. */
  function amountMlHeld(entry) {
    if (!entry || typeof entry !== 'object' || !('amountMl' in entry)) return null;
    var ml = entry.amountMl;
    return typeof ml === 'number' && isFinite(ml) && ml > 0
      && !(Number(entry.amountGrams) > 0)
      && (entry.servings == null || Number(entry.servings) === 1);
  }

  /**
   * Rule 9. The food with `amountMl` only where the format allows it: a number
   * above 0, `servings` 1, no `amountGrams`. Anywhere else the key is left out
   * rather than the record refused. New objects where one changes; the file's
   * own are left as they were, and the same array's other records are shared.
   */
  function foodAmountMl(food) {
    return (food || []).map(function (e) {
      var held = amountMlHeld(e);
      if (held === null || held) return e;
      var copy = Object.assign({}, e);
      delete copy.amountMl;
      return copy;
    });
  }

  /**
   * The same for recipes, from `ext.ios.recipes`, into nutritionPerServing. A
   * recipe with no macros has nowhere to hold them -- nutrition cannot exist
   * without calories -- so it is left as it is.
   */
  function recipesWithIosDetails(recipes, ext) {
    var section = ext && ext.ios && ext.ios.recipes;
    return (recipes || []).map(function (r) {
      var extras = r && extrasFor(section, r.id);
      if (!extras || !r.nutritionPerServing || typeof r.nutritionPerServing !== 'object') return r;
      var nutrition = fillFrom(r.nutritionPerServing, extras);
      return nutrition === r.nutritionPerServing ? r : Object.assign({}, r, { nutritionPerServing: nutrition });
    });
  }

  /**
   * Rule 6, recipe tags. `tags` on a recipe is an array of strings, left out
   * when empty. Read leniently -- not an array is none, a non-string is
   * dropped, then the tag rule (trimmed, blank dropped, one tag per spelling
   * ignoring case) -- so a hand-edited file never fails an import over them.
   * `rules` is the kit's LiftRecipeTags (cook/tags.js), passed in so this file
   * holds no second copy of the rule.
   */
  function tagsField(raw, rules) {
    var tags = rules.normalize(rules.lenient(raw));
    return tags.length ? { tags: tags } : { tags: undefined };
  }

  /**
   * A recipe this device already has (same id, any case) keeps its tags and
   * gains the file's that it does not have, ignoring case: "Dinner" here and
   * "dinner", "meal prep" in the file is "Dinner", "meal prep". Nothing is
   * removed, so an older file never takes a tag away. A recipe the device
   * lacks is left to addMissing, which brings it with its own tags. `current`
   * is changed in place; returns how many recipes gained a tag.
   */
  function mergeRecipeTags(current, arriving, rules) {
    var byId = new Map();
    (arriving || []).forEach(function (r) {
      if (r && r.id != null && r.id !== '' && !byId.has(idKey(r.id))) byId.set(idKey(r.id), r);
    });
    var changed = 0;
    current.forEach(function (r, i) {
      if (!r || r.id == null) return;
      var from = byId.get(idKey(r.id));
      if (!from) return;
      var mine = rules.normalize(rules.lenient(r.tags));
      var theirs = rules.normalize(rules.lenient(from.tags));
      var both = rules.union(mine, theirs);
      if (both.length === mine.length) return;
      var next = {};
      Object.keys(r).forEach(function (k) { next[k] = r[k]; });
      next.tags = both;
      current[i] = next;
      changed += 1;
    });
    return changed;
  }

  global.LiftBackup = {
    tagsField: tagsField,
    mergeRecipeTags: mergeRecipeTags,
    STORED: STORED,
    NEVER_BACKED_UP: NEVER_BACKED_UP,
    OPTIONAL: OPTIONAL,
    shoppingItemsOut: shoppingItemsOut,
    shoppingNotesOut: shoppingNotesOut,
    mergeShoppingItems: mergeShoppingItems,
    mergeShoppingNotes: mergeShoppingNotes,
    addMissing: addMissing,
    workoutsOut: workoutsOut,
    workoutsIn: workoutsIn,
    addMissingPlan: addMissingPlan,
    unknownSections: unknownSections,
    buildData: buildData,
    foodWithIosDetails: foodWithIosDetails,
    foodFromIos: foodFromIos,
    foodAmountMl: foodAmountMl,
    recipesWithIosDetails: recipesWithIosDetails,
  };
})(typeof window !== 'undefined' ? window : globalThis);
