/* What you booked, and what they logged.
 *
 * Coach holds both halves -- it wrote the plan and it decoded the log -- and
 * until now joined them nowhere, so a coach could not see that Friday never
 * happened. This is the join, and the record that makes it possible.
 *
 * Two things live here, and nothing in either touches the DOM or
 * localStorage, so node tests them (plan-log.test.mjs) rather than an eye:
 *
 *   SentPlan   one row per send: the plan payload as JSON exactly as encoded,
 *              with the canonical hash of it, so re-sending the same week
 *              replaces rather than duplicates. Coach has never kept a record
 *              of what it sent -- the link was built fresh on every render and
 *              handed straight to the clipboard -- so editing "Lower A" after
 *              sending left the store no longer saying what the client got.
 *   compare()  the plan against the log, per sent week and per booked day.
 *
 * **Training is compared; meals are not matched.** A booked meal is a recipe
 * in a slot on a day. What comes back is a day's food entries -- free-typed
 * foods, barcode scans, a recipe logged as a meal -- with no id joining them
 * to anything, names drawn from the client's own food dictionary, and
 * itemisation a choice the client makes per send. Coach therefore says what
 * it booked and what the log holds at that meal, and never that the two are
 * the same dish. Matching a booked recipe to a logged entry by name would be
 * right most of the time, and the times it was wrong it would tell a coach
 * their client ate something they did not -- the one error this card exists
 * to avoid. `MEAL_NOTE` says so on screen, once, permanently.
 *
 * **Counting is allowed; grading is not.** This says how many days were booked
 * and how many were logged, side by side, and stops. There is no score, no
 * percentage, no colour on an absence, no roster column, nothing carried
 * across weeks and nothing comparing one client to another. The words are
 * `not logged`, never "missed" or "skipped": a client may have trained and not
 * sent, been ill, or been told to rest, and Coach cannot tell those apart.
 * `outside the log they sent` is a fourth state and exists so the third is
 * never claimed wrongly. The word "adherence" never reaches a screen.
 * `lines()` exists so both of those are testable as strings.
 *
 * **Nothing new travels.** SHARE-FORMAT and PLAN-FORMAT are unchanged; this
 * works from what Coach sent and the log the client already chose to send, so
 * it reads every LIFT build in the field, including ones that will never
 * update, and one a client never opened. The cost, stated: a session lifted
 * the day after it was booked is a booked day with nothing logged plus a
 * session of its own. They sit next to each other on screen where a coach can
 * read what happened, and Coach claims no connection between them -- that
 * join is the trainer's to make.
 *
 * Loaded after sides.js and prescriptions.js, whose side reading (`of`,
 * `countsIn`) and prescribed-side counting (`targets`) this reuses rather
 * than repeats.
 */
(function (global) {
  'use strict';

  var Sides = global.CoachSides;
  var Prescriptions = global.CoachPrescriptions;

  /* Words on screen go through i18n.js. Loaded without it, as the tests load
   * this file, they are the English below, byte for byte. */
  var t = function (s, v) {
    if (global.CoachI18n) return global.CoachI18n.t(s, v);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? String(v[k]) : m; });
  };
  var tn = function (n, one, other, v) {
    if (global.CoachI18n) return global.CoachI18n.tn(n, one, other, v);
    var vars = { n: n };
    Object.keys(v || {}).forEach(function (k) { vars[k] = v[k]; });
    return t(n === 1 ? one : other, vars);
  };
  /* The reader's locale, or the language they chose in Coach (i18n.js). */
  var dateLocale = function () { return global.CoachI18n ? global.CoachI18n.dateLocale() : undefined; };

  /* ---------------- dates ----------------
   *
   * Local day keys, like the rest of the app. Kept here rather than imported
   * because this file runs in node with no app.js around it, and the whole
   * point of it being its own file is that node can run it. */

  var pad2 = function (n) { return String(n).padStart(2, '0'); };
  var dateKey = function (d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };
  var parseKey = function (key) {
    var parts = String(key || '').split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  };
  function shiftKey(key, days) {
    var dt = parseKey(key);
    dt.setDate(dt.getDate() + days);
    return dateKey(dt);
  }

  /* "Oct", localised. Written day-then-month by hand rather than through
   * toLocaleDateString's own ordering, because "12–18 Oct" has to read as a
   * range and a US locale would put the month in the middle of it. */
  var monthName = function (key) {
    return parseKey(key).toLocaleDateString(dateLocale(), { month: 'short' });
  };
  var weekdayName = function (key) {
    return parseKey(key).toLocaleDateString(dateLocale(), { weekday: 'short' });
  };
  var dayOf = function (key) { return parseKey(key).getDate(); };

  /** "Mon 13 Oct". The head line above carries the range, but a day row is
   * read on its own -- and two sends in different months sit one above the
   * other, where a bare "Mon 13" says nothing about which. */
  var dayLabel = function (key) {
    return weekdayName(key) + ' ' + dayOf(key) + ' ' + monthName(key);
  };
  /** "13 Oct" -- for the by-lift view, where rows cross weeks. */
  var dayMonth = function (key) { return dayOf(key) + ' ' + monthName(key); };

  /** "12–18 Oct", "28 Sep–4 Oct", "12 Oct" for a single day. */
  function rangeText(from, to) {
    if (from === to) return dayMonth(from);
    var a = parseKey(from), b = parseKey(to);
    if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
      return dayOf(from) + '–' + dayMonth(to);
    }
    return dayMonth(from) + '–' + dayMonth(to);
  }


  /* ---------------- how a line reads aloud ----------------
   *
   * Everything on this card is written with ` · ` between its clauses, which
   * is a comma that takes no vertical space. Aloud it is not a comma: a
   * screen reader either names the character or passes over it, and either
   * way "Mon 21 Sep · Lower A · logged" arrives as three unrelated
   * fragments. So every line that reaches a screen also carries a spoken
   * form, composed here from the same parts the written one is composed
   * from -- never by a regex over the finished string, which would have to
   * guess whether the `x` in a name the client typed is a multiplication
   * sign.
   *
   * The rules: ` · ` becomes a comma, `×` becomes "by", `L`/`R` become
   * "left"/"right", `3/3` becomes "3 of 3", and an abbreviated date becomes
   * the words a person would say. **Nothing else.** No word is added that
   * the card does not draw, and `not logged` is as flat aloud as it is on
   * screen -- see the head of this file for why that is the whole point.
   */

  /** ` · ` is the only thing this may touch. Used for the lines built from
   *  parts this file no longer has in hand by the time a view asks. */
  var plainly = function (text) {
    return String(text == null ? '' : text).split(' · ').join(', ');
  };
  var said = function (parts) { return parts.filter(Boolean).join(', '); };

  var longMonth = function (key) {
    return parseKey(key).toLocaleDateString(dateLocale(), { month: 'long' });
  };
  var longWeekday = function (key) {
    return parseKey(key).toLocaleDateString(dateLocale(), { weekday: 'long' });
  };

  /** "Monday 13 October" -- `dayLabel` in the words a person says. The
   *  locale is the reader's, as everywhere else here. */
  function spokenDayLabel(key) {
    return longWeekday(key) + ' ' + dayOf(key) + ' ' + longMonth(key);
  }

  /** "13 to 18 October", "28 September to 4 October", "12 October" for one
   *  day. The en dash in `rangeText` is a range sighted and a dash aloud. */
  function spokenRange(from, to) {
    if (from === to) return dayOf(from) + ' ' + longMonth(from);
    var a = parseKey(from), b = parseKey(to);
    if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
      return t('{from} to {to}', { from: dayOf(from), to: dayOf(to) + ' ' + longMonth(to) });
    }
    return t('{from} to {to}', { from: dayOf(from) + ' ' + longMonth(from), to: dayOf(to) + ' ' + longMonth(to) });
  }

  /** "L" and "R" are a column heading, not a word. */
  var sideWord = function (label) {
    return label === Sides.label(Sides.LEFT) ? t('left')
      : label === Sides.label(Sides.RIGHT) ? t('right') : label ? label.toLowerCase() : '';
  };

  /** PLAN-FORMAT's `m.s`: 0 breakfast, 1 lunch, 2 dinner, 3 snack. The same
   *  four words, in the same order, that SHARE-FORMAT's `f` meal position
   *  indexes -- which is the only reason a booked slot and a logged entry can
   *  be put on the same line at all. */
  var MEAL_SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

  /* ---------------- SentPlan ---------------- */

  /** The newest sends kept per client. A backup must not grow without limit,
   *  and a coach reading eight weeks back has never needed more than this. */
  var CAP = 26;

  /**
   * JSON with every object's keys in sorted order, at every depth -- the same
   * canonical form LIFT iOS's `PlanImporter.hash(of:)` hashes, so the two
   * apps compute the same hash for the same plan. Arrays keep their order:
   * `k` is a list of bookings and reordering it would be a different plan.
   */
  function canonical(value) {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).sort().map(function (k) {
        return JSON.stringify(k) + ':' + canonical(value[k]);
      }).join(',') + '}';
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  /** SHA-256 of the canonical form, hex. Async because that is the only
   *  digest a browser offers; node's WebCrypto answers the same call. */
  async function hash(payload) {
    var bytes = new TextEncoder().encode(canonical(payload));
    var digest = await (global.crypto || globalThis.crypto).subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  /** This client's rows, newest first. */
  function forClient(rows, clientId) {
    return (Array.isArray(rows) ? rows : [])
      .filter(function (r) { return r && r.clientId === clientId; })
      .slice()
      .sort(function (a, b) { return (b.sentAt || 0) - (a.sentAt || 0); });
  }

  /**
   * `rows` with this send recorded, as a new array.
   *
   * A send whose hash matches this client's **newest** send replaces it: an
   * abandoned share sheet is re-shared identically a moment later, and that is
   * one plan, not two. An older matching send is left alone -- a coach who
   * went back to last week's plan after a week of something else did send it
   * again, and the two dates are both true.
   *
   * Pruned to the newest CAP per client, oldest first. Other clients' rows are
   * untouched and keep their order.
   */
  function record(rows, entry) {
    var all = (Array.isArray(rows) ? rows : []).filter(Boolean);
    var clientId = entry.clientId;
    var mine = forClient(all, clientId);
    var newest = mine[0];
    var others = all.filter(function (r) { return r.clientId !== clientId; });

    if (newest && newest.payloadHash && newest.payloadHash === entry.payloadHash) {
      // The same plan again. Its id stays, so a backup written before and one
      // written after merge as one row rather than two.
      mine = mine.slice();
      mine[0] = {
        id: newest.id,
        clientId: clientId,
        sentAt: entry.sentAt,
        payloadHash: entry.payloadHash,
        payload: entry.payload,
      };
    } else {
      mine = [{
        id: entry.id,
        clientId: clientId,
        sentAt: entry.sentAt,
        payloadHash: entry.payloadHash,
        payload: entry.payload,
      }].concat(mine);
    }
    return others.concat(mine.slice(0, CAP));
  }

  /**
   * Rows out of a backup folded in, by id, additively -- the library half's
   * rule, not the roster's: an older backup must never delete a newer send,
   * and a file written before sent plans existed has no key at all and changes
   * nothing. Ids are compared case-insensitively, as BACKUP-FORMAT asks
   * everywhere, because iOS writes UUIDs upper case and a browser lower.
   * The cap is applied after the merge, so restoring two files cannot leave a
   * client with more rows than sending would.
   */
  function mergeBackup(rows, incoming) {
    var all = (Array.isArray(rows) ? rows : []).filter(Boolean);
    if (!Array.isArray(incoming)) return { rows: all, added: 0 };
    var have = {};
    all.forEach(function (r) { if (r.id) have[String(r.id).toLowerCase()] = true; });

    var added = 0;
    incoming.forEach(function (row) {
      if (!row || !row.id || !row.clientId || !row.payload) return;
      var id = String(row.id).toLowerCase();
      if (have[id]) return;
      have[id] = true;
      added += 1;
      all.push({
        id: row.id,
        clientId: row.clientId,
        sentAt: Number(row.sentAt) || 0,
        payloadHash: row.payloadHash || '',
        payload: row.payload,
      });
    });

    var byClient = {};
    all.forEach(function (r) { byClient[r.clientId] = true; });
    var kept = [];
    Object.keys(byClient).forEach(function (clientId) {
      forClient(all, clientId).slice(0, CAP).forEach(function (r) { kept.push(r); });
    });
    return { rows: kept, added: added };
  }

  /* ---------------- reading a sent payload ---------------- */

  var exerciseKey = function (name, equipment) {
    return (String(name == null ? '' : name).trim()
      + '|' + String(equipment == null ? '' : equipment).trim()).toLowerCase();
  };
  var nameKey = function (name) {
    return String(name == null ? '' : name).trim().toLowerCase();
  };

  /**
   * Every day a payload books, as { date, name, workout, exercises, meals }.
   *
   * Training pools where a payload books two sessions on one date --
   * SHARE-FORMAT gives a day one `w` array, so the log has already merged two
   * sessions into one before Coach sees it, and the asked side has to be read
   * the same way. Meals do not pool: two dishes at one dinner are two dishes,
   * and a coach who booked both wants to see both.
   *
   * `r`/`m` and `w`/`k` are independent (PLAN-FORMAT). A day may book meals
   * with no training, training with no meals, or both, and a library send --
   * `r` or `w` with nothing scheduled -- books no day at all.
   */
  function bookingsIn(payload) {
    var workouts = Array.isArray(payload && payload.w) ? payload.w : [];
    var booked = Array.isArray(payload && payload.k) ? payload.k : [];
    var recipes = Array.isArray(payload && payload.r) ? payload.r : [];
    var meals = Array.isArray(payload && payload.m) ? payload.m : [];
    var byDate = {};
    var dayFor = function (date) {
      return byDate[date] || (byDate[date] = {
        date: date, names: [], exercises: [], meals: [], workout: false,
      });
    };

    booked.forEach(function (entry) {
      if (!entry || typeof entry.d !== 'string') return;
      var wire = workouts[entry.x];
      if (!wire) return;
      var workout = Prescriptions.decodeWorkout(wire);
      var day = dayFor(entry.d);
      day.workout = true;
      if (workout.name) day.names.push(workout.name);
      workout.exercises.forEach(function (ex) { day.exercises.push(ex); });
    });

    meals.forEach(function (entry) {
      if (!entry || typeof entry.d !== 'string') return;
      // A booking whose recipe is not inlined indexes nothing, exactly as a
      // session whose `x` misses `w` does. Skipped, not guessed at.
      var recipe = recipes[entry.x];
      if (!recipe) return;
      var slot = Number(entry.s);
      var label = MEAL_SLOTS[slot] || null;
      var servings = Number(entry.q);
      dayFor(entry.d).meals.push({
        slot: label === null ? -1 : slot,
        slotLabel: label,
        name: String(recipe.n == null ? '' : recipe.n) || t('Recipe'),
        servings: servings > 0 ? servings : 1,
      });
    });

    return Object.keys(byDate).sort().map(function (date) {
      var day = byDate[date];
      // Breakfast, lunch, dinner, snack -- the order a day is eaten in, not
      // the order the coach happened to book them. A slot Coach cannot read
      // sorts last rather than being dropped.
      var meals = day.meals.slice().sort(function (a, b) {
        return (a.slot < 0 ? 9 : a.slot) - (b.slot < 0 ? 9 : b.slot);
      }).map(mealBooking);
      return {
        date: date,
        name: day.names.join(' · '),
        workout: day.workout,
        exercises: pool(day.exercises),
        meals: meals,
      };
    });
  }

  /** One booked meal, as Coach's own record of it: the slot it was booked
   *  into, the dish, and how much of it. All three are what the coach wrote,
   *  so all three can be said without reservation. Macros are deliberately
   *  not here -- see `MEAL_NOTE`. */
  function mealBooking(meal) {
    return {
      slot: meal.slot,
      slotLabel: meal.slotLabel,
      name: meal.name,
      servings: meal.servings,
      title: [meal.slotLabel && t(meal.slotLabel), meal.name,
        tn(meal.servings, '{n} serving', '{n} servings')]
        .filter(Boolean).join(' · '),
      spokenTitle: said([meal.slotLabel && t(meal.slotLabel), meal.name,
        tn(meal.servings, '{n} serving', '{n} servings')]),
      logged: null,
      spokenLogged: null,
    };
  }

  /** Exercises pooled by name|equipment, keeping first-seen order. The same
   *  key prescribed twice in a day is one prescription of more sets. */
  function pool(list) {
    var order = [];
    var byKey = {};
    (list || []).forEach(function (ex) {
      if (!ex) return;
      var key = exerciseKey(ex.name, ex.equipment);
      if (!byKey[key]) {
        byKey[key] = { key: key, name: ex.name, equipment: ex.equipment || '',
          eachSide: ex.eachSide === true, sets: [] };
        order.push(key);
      }
      // Each side is a property of the lift, not of one booking of it: if
      // either says each side, the sets pooled under it are each side.
      if (ex.eachSide === true) byKey[key].eachSide = true;
      (ex.sets || []).forEach(function (s) { byKey[key].sets.push(s); });
    });
    return order.map(function (k) { return byKey[k]; });
  }

  /** A logged day's exercises, pooled the same way, warmups dropped. Warmups
   *  are excluded on both sides -- masked, never compared, because a left-side
   *  warmup arrives as 3 and `flags === 1` would read it as a working set. */
  function loggedIn(day) {
    return pool(((day && day.exercises) || []).map(function (ex) {
      return {
        name: ex.name, equipment: ex.equipment,
        sets: (ex.sets || []).filter(function (s) { return !(s && s.warmup); }),
      };
    }));
  }

  /* ---------------- how a set reads ---------------- */

  var LB_PER_KG = 2.2046226218;
  var fromLb = function (lb, unit) { return unit === 'kg' ? lb / LB_PER_KG : lb; };
  var num = function (n) { return Math.round(n).toLocaleString(); };

  /* "@8", or "RIR 2" when the coach reads effort as RIR (effort.js). The
   * stored and sent value is RPE either way. */
  var effortText = function (rpe) {
    return global.CoachEffort.inline(rpe, global.CoachEffort.scale());
  };

  /**
   * One set, asked or logged, in the same shape -- PLAN-FORMAT's set tuple and
   * SHARE-FORMAT's are deliberately the same six fields so nothing has to be
   * transposed to put one above the other, and this is what that was for.
   *
   * Both rows come from pounds: the stored payload's and the wire's, converted
   * once here. Never from a routine, which stores kilograms -- an asked row in
   * kg above a logged row in lb would be two units in one card, silently and
   * 2.2x wrong.
   *
   * Blank stays blank. `[null, 5]` is "5 reps", never "0 × 5".
   */
  function setText(set, unit) {
    var s = set || {};
    var bits = [];
    if (s.weightLb != null && s.reps != null) bits.push(num(fromLb(s.weightLb, unit)) + ' × ' + s.reps);
    else if (s.reps != null) bits.push(t('{n} reps', { n: s.reps }));
    else if (s.weightLb != null) bits.push(num(fromLb(s.weightLb, unit)) + ' ' + unit);
    if (s.distanceM != null) bits.push(num(s.distanceM) + ' m');
    if (s.durationSec != null) {
      var minutes = Math.floor(s.durationSec / 60);
      bits.push(minutes ? minutes + ':' + pad2(s.durationSec % 60) : s.durationSec + 's');
    }
    if (s.rpe != null) bits.push(effortText(s.rpe));
    return bits.join(' · ') || t('as written');
  }

  /** The same set, said. `×` is the only difference that matters: read
   *  literally it is the name of a character, and "225 by 5" is what a
   *  trainer says out loud anyway. */
  function spokenSetText(set, unit) {
    var s = set || {};
    var bits = [];
    if (s.weightLb != null && s.reps != null) {
      bits.push(t('{weight} by {reps}', { weight: num(fromLb(s.weightLb, unit)), reps: s.reps }));
    }
    else if (s.reps != null) bits.push(t('{n} reps', { n: s.reps }));
    else if (s.weightLb != null) bits.push(num(fromLb(s.weightLb, unit)) + ' ' + unit);
    if (s.distanceM != null) bits.push(num(s.distanceM) + ' m');
    if (s.durationSec != null) {
      var minutes = Math.floor(s.durationSec / 60);
      bits.push(minutes ? minutes + ':' + pad2(s.durationSec % 60) : s.durationSec + 's');
    }
    if (s.rpe != null) bits.push(effortText(s.rpe));
    return bits.join(', ') || t('as written');
  }

  var SERIES = [Sides.LEFT, Sides.RIGHT, null];

  /**
   * Sets as one group per side -- "L 40 × 8 · 40 × 8 · 40 × 5" beside
   * "R 40 × 8 · 40 × 8" -- or a single unlabelled group when nothing is sided.
   * Sets are listed, never paired one to one with the asked row: if they did
   * three of four sets, Coach cannot say which one they dropped, so it does
   * not.
   */
  function setGroups(sets, unit) {
    var list = sets || [];
    if (!Sides.anySided(list)) {
      return list.length
        ? [{ label: '', text: list.map(function (s) { return setText(s, unit); }).join(' · '),
             spoken: list.map(function (s) { return spokenSetText(s, unit); }).join(', ') }]
        : [];
    }
    var groups = [];
    SERIES.forEach(function (side) {
      var mine = Sides.onSide(list, side);
      if (!mine.length) return;
      groups.push({
        label: side ? Sides.label(side) : t('Both'),
        text: mine.map(function (s) { return setText(s, unit); }).join(' · '),
        spoken: mine.map(function (s) { return spokenSetText(s, unit); }).join(', '),
      });
    });
    return groups;
  }

  var groupsText = function (groups) {
    return groups.map(function (g) { return (g.label ? g.label + ' ' : '') + g.text; }).join('   ');
  };

  /** The groups said, one limb after the other. A semicolon rather than a
   *  comma between them, because the sets inside a group are already
   *  separated by commas and "right" has to land as a new column. */
  var groupsSpoken = function (groups) {
    return groups.map(function (g) {
      return (g.label ? sideWord(g.label) + ' ' : '') + g.spoken;
    }).join('; ');
  };

  /* ---------------- one exercise, asked against logged ---------------- */

  var title = function (ex) {
    return ex.equipment ? ex.name + ' (' + ex.equipment + ')' : ex.name;
  };
  var equipmentWord = function (equipment) { return equipment || t('no equipment'); };

  /**
   * The side counts LIFT already shows in its own header: "L 3/3 · R 2/3",
   * the logged count over what the prescription asks for. Over is shown as
   * over -- "L 4/3", never capped. An each-side exercise's ask is twice its
   * tuples, which `CoachPrescriptions.targets` already works out. An exercise
   * with no side on either half gets no line at all.
   *
   * Printed, not judged. Coach does no arithmetic on the difference between
   * the two numbers; "three reps short on the left every time" is what a coach
   * reads off the two rows, not a number this computes.
   */
  function sideLine(asked, logged) {
    var aim = Prescriptions.targets({ eachSide: asked.eachSide, sets: asked.sets });
    var c = Sides.countsIn(logged ? logged.sets : []);
    if (!aim.left && !aim.right && !c.left && !c.right) return null;
    var counts = { left: c.left, askedLeft: aim.left, right: c.right, askedRight: aim.right };
    var text = t('L {left}/{askedLeft} · R {right}/{askedRight}', counts);
    // "L 3/3 · R 2/3" is a column heading read literally, and this is the one
    // line on the card that states something about a person's body. Said from
    // the same two counts, never by picking the written line apart.
    var spoken = t('left {left} of {askedLeft}, right {right} of {askedRight}', counts);
    // Sets logged with no side are still real work. Saying so beats leaving
    // them out -- the same clause CoachSides.countsLabel already prints.
    if (c.both) {
      text += ' · ' + t('{n} both', { n: c.both });
      spoken += ', ' + t('{n} both', { n: c.both });
    }
    return { text: text, spoken: spoken };
  }

  /** `absentWord` is what a lift with nothing logged against it says: "not
   *  logged" on a day the client sent, "outside the log they sent" on a day
   *  they did not. The second exists so the first is never claimed wrongly. */
  function pairLines(asked, logged, unit, substituted, absentWord) {
    var sides = sideLine(asked, logged);
    var side = sides ? sides.text : null;
    var askedSets = asked.sets || [];
    var loggedSets = logged ? logged.sets : [];
    var lift = title(asked) + (asked.eachSide ? ' · ' + t('each side') : '');
    var out = {
      key: asked.key,
      // The lift on its own, for a heading that is about the lift and not
      // about one day of it.
      lift: lift,
      title: lift,
      state: logged ? 'logged' : 'notLogged',
      substitution: substituted && logged
        ? t('Asked {asked} · logged {logged}',
          { asked: equipmentWord(asked.equipment), logged: equipmentWord(logged.equipment) })
        : null,
      sideLine: side,
      spokenSideLine: sides ? sides.spoken : null,
      countLine: null,
      // A lift with nothing logged against it is one line and no rows: the
      // day row above already says the session was not logged, and repeating
      // the prescription under every lift of a missed day turns a fact into a
      // recital of what someone did not do.
      asked: logged && askedSets.length
        ? { label: t('Asked'), groups: setGroups(askedSets, unit) } : null,
      logged: logged
        ? { label: t('Logged'), groups: setGroups(loggedSets, unit) } : null,
    };
    // "each side" is a clause on the ask, not a set of its own, so it is its
    // own field rather than glued onto the last group's text -- a view that
    // draws the groups and forgets the clause would otherwise print a plan
    // that asks for half of what it asks for.
    if (out.asked) {
      out.asked.suffix = asked.eachSide ? ' ' + t('each side') : '';
      out.asked.text = groupsText(out.asked.groups) + out.asked.suffix;
      out.asked.spoken = t('Asked') + ' ' + groupsSpoken(out.asked.groups) + out.asked.suffix;
    }
    if (out.logged) {
      out.logged.suffix = '';
      out.logged.text = groupsText(out.logged.groups);
      out.logged.spoken = t('Logged') + ' ' + groupsSpoken(out.logged.groups);
    }
    // How many were asked for and how many came back, when they differ and
    // there is no side line already saying it per side.
    if (logged && !side && askedSets.length !== loggedSets.length) {
      out.countLine = tn(askedSets.length, 'Asked {n} set · logged {logged}',
        'Asked {n} sets · logged {logged}', { logged: loggedSets.length });
    }
    if (!logged) out.title += ' · ' + (absentWord || t('not logged'));
    // **The two rows are a comparison, and read apart they are two lists of
    // numbers with nothing between them.** One element carrying the lift and
    // both rows is what makes the relationship audible: a reader hears what
    // was asked and what came back in one breath, under the name of the lift
    // they are about. Full stops between the clauses, because they are
    // separate statements and a comma would run them together.
    // `spokenDetail` is the same sentence without the lift's name, for a
    // view that already announces the name as a heading of its own and would
    // otherwise say it twice.
    out.spokenDetail = [
      out.spokenSideLine,
      plainly(out.countLine),
      out.asked && out.asked.spoken,
      out.logged && out.logged.spoken,
      plainly(out.substitution),
    ].filter(Boolean).join('. ');
    out.spoken = [plainly(out.title), out.spokenDetail].filter(Boolean).join('. ');
    return out;
  }

  /**
   * The prescribed and the logged exercises of one day, joined.
   *
   * Two passes, in this order, so an exact match always wins:
   *   1. name and equipment -- a cable pulldown and a machine pulldown are not
   *      the same lift and a coach prescribing one of them meant it.
   *   2. name alone, over what is left on each side: the equipment
   *      substitution, paired and labelled.
   * Never by position: a client who skips the second exercise would shift
   * every pairing after it.
   */
  function joinExercises(asked, logged, unit) {
    var remaining = logged.slice();
    var take = function (predicate) {
      for (var i = 0; i < remaining.length; i++) {
        if (predicate(remaining[i])) return remaining.splice(i, 1)[0];
      }
      return null;
    };

    var pairs = asked.map(function (ex) {
      return { asked: ex, logged: take(function (l) { return l.key === ex.key; }), substituted: false };
    });
    pairs.forEach(function (pair) {
      if (pair.logged) return;
      var match = take(function (l) { return nameKey(l.name) === nameKey(pair.asked.name); });
      if (match) { pair.logged = match; pair.substituted = true; }
    });

    return {
      exercises: pairs.map(function (p) {
        return pairLines(p.asked, p.logged, unit, p.substituted, t('not logged'));
      }),
      // Working sets are the claim everywhere else here, so a lift nobody
      // asked for that came back as warmups alone is not "0 sets" on screen.
      alsoLogged: remaining.filter(function (ex) { return ex.sets.length; }).map(alsoLogged),
    };
  }

  /** A lift the log has and the plan does not: its name and how many working
   *  sets it carried, counted against nothing. */
  function alsoLogged(ex) {
    return {
      key: ex.key,
      title: title(ex),
      state: 'alsoLogged',
      text: title(ex) + ' · ' + tn(ex.sets.length, '{n} set', '{n} sets'),
      spoken: said([title(ex), tn(ex.sets.length, '{n} set', '{n} sets')]),
    };
  }

  /* ---------------- the card ---------------- */

  var FOOTER = 'This is what you shared. Whether it arrived, and whether they '
    + 'opened it, only they know.';

  /**
   * The one line that keeps the meal rows honest, shown once under a card
   * that has any, permanently.
   *
   * A booked meal is a dish in a slot. A logged day is a list of foods, named
   * out of the client's own food dictionary, with no id joining the two. Coach
   * therefore prints what it booked and what the log holds at that slot, side
   * by side, and stops -- the same move the day rows make with `not logged`
   * above `not booked`. The join is the trainer's, and this says so.
   */
  var MEAL_NOTE = 'A meal row says what the log holds at that meal. Whether it '
    + 'was this dish, only they know.';

  var hasTraining = function (day) { return !!(day && day.exercises && day.exercises.length); };

  var FOOD_TOTAL_KEYS = ['calories', 'proteinG', 'fatG', 'carbsG', 'fiberG'];

  /**
   * What a day's log can say about food at all, which is three different
   * things and not two:
   *
   *   items   the client itemised: Coach can see each entry and the meal it
   *           was stamped with, so it can say what the log holds at a slot.
   *   totals  the client sent the day's totals and not what was in them.
   *           Itemisation is a choice made per send (SHARE-FORMAT's `f` is
   *           optional), so this is a client's privacy choice and not an
   *           absence -- calling a booked dinner `not logged` here would
   *           contradict it.
   *   none    nothing at all, including a day opened and left empty, which
   *           SHARE-FORMAT writes as `ft: [0,0,0,0,0]`.
   */
  function foodIn(day) {
    var items = Array.isArray(day && day.food) ? day.food : [];
    if (items.length) return { state: 'items', items: items };
    var totals = (day && day.foodTotals) || null;
    var any = totals && FOOD_TOTAL_KEYS.some(function (k) { return Number(totals[k]) > 0; });
    return { state: any ? 'totals' : 'none', items: [] };
  }

  /**
   * What Coach can see of a day's food, said once above that day's meal rows.
   *
   * It is here so `Nothing logged at lunch` cannot be read as `they ate
   * nothing`: a day with seven foods on it, none of them stamped lunch, says
   * both facts one above the other. `not tied to a meal` is the same guard
   * for an entry the client's app recorded with no slot.
   */
  function foodContext(food) {
    if (food.state === 'totals') return t('Food logged that day, not itemized');
    if (food.state === 'none') return t('No food logged that day');
    var loose = food.items.filter(function (e) { return !e.meal; }).length;
    return tn(food.items.length, '{n} food logged that day', '{n} foods logged that day')
      + (loose ? ' · ' + tn(loose, '{n} not tied to a meal', '{n} not tied to a meal') : '');
  }

  /**
   * What the log holds at one slot -- the entries the client stamped with it,
   * named as they wrote them and in the order they logged them.
   *
   * Names are printed, never compared. A coach reading `Beef Chilli` under a
   * booked `Beef Chilli` has made the join themselves, from the same two
   * facts Coach has, and can see when it is not there; Coach asserting the
   * match would be right most nights and, the nights it was wrong, would tell
   * a coach their client ate something they did not.
   *
   * `null` when nothing can be said per slot: a day Coach cannot see inside,
   * or a booking whose slot the payload did not give.
   */
  function slotLine(meal, food) {
    if (food.state !== 'items' || !meal.slotLabel) return null;
    // The slot's word, lowercased: `slotLabel` itself is the wire's word and
    // is what a logged entry is matched on, so it is never translated.
    var where = t(meal.slotLabel).toLowerCase();
    var mine = food.items.filter(function (e) { return e.meal === meal.slotLabel; });
    if (!mine.length) return t('Nothing logged at {meal}', { meal: where });
    return t('Logged at {meal}', { meal: where }) + ' · '
      + mine.map(function (e) { return e.name; }).join(' · ');
  }

  /** Whether a date falls inside the window the client actually sent. A day
   *  with no log is not the same as a day the client did not send, and one of
   *  those is "not logged" while the other is "we do not know". */
  function covered(key, coverage) {
    if (!Array.isArray(coverage) || !coverage[0] || !coverage[1]) return false;
    return key >= coverage[0] && key <= coverage[1];
  }

  /**
   * The head of one send.
   *
   * A send with no meals reads exactly as it always has --
   * `Booked 4 days, 12–17 Oct · logged 2` -- so a training week's line, and
   * the fixture that pins it, are unchanged.
   *
   * A send with meals says how many it booked, and then names what the
   * `logged` figure counts: `logged 2` under `Booked 5 days` would read as
   * two days of five when three of them booked no training at all. The meal
   * count carries no logged figure beside it, because there is not one -- see
   * `MEAL_NOTE`.
   */
  function headLine(range, counts) {
    var head = tn(counts.booked, 'Booked {n} day, {range}', 'Booked {n} days, {range}', { range: range });
    if (counts.meals) head += ' · ' + tn(counts.meals, '{n} meal booked', '{n} meals booked');
    if (counts.outside === counts.booked) return head + ' · ' + t('no log covering them');
    if (!counts.meals) head += ' · ' + t('logged {n}', { n: counts.logged });
    else if (counts.training) {
      head += ' · ' + tn(counts.training, '{n} training day, {logged} logged',
        '{n} training days, {logged} logged', { logged: counts.logged });
    }
    if (counts.outside) head += ' · ' + t('{n} outside the log they sent', { n: counts.outside });
    if (counts.other) head += ' · ' + tn(counts.other, '{n} other day logged', '{n} other days logged');
    return head;
  }

  /**
   * One sent plan against the log.
   *
   * `sentPlans` are this client's rows, `days` their stored days, `coverage`
   * the [from, to] of what they have sent. The window is the Weeks table's
   * own eight weeks, so the card and the table look at the same stretch.
   *
   * Days join on date and nothing else. A group is one send, and its range is
   * the first and last day that send booked -- not a calendar week, because a
   * coach sends the days they book.
   */
  function compare(options) {
    var opts = options || {};
    var unit = opts.unit === 'kg' ? 'kg' : 'lb';
    var days = opts.days || {};
    var coverage = opts.coverage || null;
    var today = opts.today || dateKey(new Date());
    var from = shiftKey(today, -(7 * (opts.weeks || 8) - 1));

    var groups = [];
    forClient(opts.sentPlans, opts.clientId).forEach(function (row) {
      var booked = bookingsIn(row.payload).filter(function (b) {
        return b.date >= from && b.date <= today;
      });
      if (!booked.length) return;

      var first = booked[0].date;
      var last = booked[booked.length - 1].date;
      // Dates this send booked a SESSION for -- not merely booked. A send
      // that books meals across a week puts a booking on every date, and
      // testing against those below would swallow a session the client did on
      // a day they were booked to eat: the row would read `1 meal booked` and
      // say nothing about the training. Coach iOS and Android found this when
      // a day became one row; web can reach it too, whenever a send carries
      // both halves.
      var trainedDates = {};
      booked.forEach(function (b) { if (b.workout) trainedDates[b.date] = true; });

      var counts = { booked: booked.length, training: 0, logged: 0, notLogged: 0,
        outside: 0, other: 0, meals: 0 };
      var rows = booked.map(function (booking) {
        var day = days[booking.date];
        var isCovered = covered(booking.date, coverage);
        var state;
        if (booking.workout) counts.training += 1;
        counts.meals += booking.meals.length;
        if (!isCovered) { state = 'outside'; counts.outside += 1; }
        // A day that booked no training gets no training verdict. `not logged`
        // against a day nobody was asked to train would be Coach inventing a
        // booking to hold against them.
        else if (!booking.workout) { state = 'meals'; }
        else if (hasTraining(day)) { state = 'logged'; counts.logged += 1; }
        else { state = 'notLogged'; counts.notLogged += 1; }

        var joined = state === 'logged'
          ? joinExercises(booking.exercises, loggedIn(day), unit)
          : { exercises: [], alsoLogged: [] };

        var word = state === 'logged' ? t('logged')
          : state === 'notLogged' ? t('not logged')
          : state === 'outside' ? t('outside the log they sent') : '';
        var food = isCovered ? foodIn(day) : null;
        var meals = booking.meals.map(function (meal) {
          var out = mealBooking(meal);
          out.logged = food ? slotLine(meal, food) : null;
          out.spokenLogged = plainly(out.logged) || null;
          return out;
        });
        var mealsClause = meals.length
          ? tn(meals.length, '{n} meal booked', '{n} meals booked') : '';
        // The training word hugs the session it judges; the meal clause
        // follows it. A day that booked only meals has no session for it to
        // hug, so what is left -- `outside the log they sent`, or nothing --
        // goes last instead.
        var head = booking.name
          ? [dayLabel(booking.date), booking.name, word, mealsClause]
          : [dayLabel(booking.date), mealsClause, word];
        // The same clauses, in the same order, with the date said in words --
        // one sentence rather than four fragments. Built here beside `text`
        // rather than from it, so a clause can never be in one and not the
        // other.
        var spokenHead = [spokenDayLabel(booking.date)].concat(head.slice(1));
        return {
          key: booking.date,
          state: state,
          name: booking.name,
          text: head.filter(Boolean).join(' · '),
          spoken: said(spokenHead),
          exercises: joined.exercises,
          alsoLogged: joined.alsoLogged,
          meals: meals,
          // Said once above the meal rows, so `Nothing logged at lunch` is
          // read beside what the day's log does hold.
          foodContext: meals.length && food ? foodContext(food) : null,
          spokenFoodContext: meals.length && food ? plainly(foodContext(food)) : null,
          // What this day booked, whatever became of it. The day view does not
          // draw these on a day nobody logged -- the row above already says so,
          // and reciting the prescription under it turns a fact into a list of
          // what someone did not do. The by-lift view does need them: a lift
          // shown only on the weeks it was logged reads steadier than it was.
          booked: state === 'logged' ? [] : booking.exercises.map(function (ex) {
            return pairLines(ex, null, unit, false, word);
          }),
        };
      });

      // A day inside this send's span that was trained and that this send
      // booked no session for. Shown beside the bookings, saying nothing about
      // cause: a session lifted the day after the one it was booked for looks
      // exactly like this, and so does a session the client added themselves.
      //
      // Only when this send booked training at all. A food plan booked no
      // session for a logged one to be a displaced version of, and listing a
      // client's own training under it as `not booked` would be Coach holding
      // up work nobody set out to book.
      if (counts.training) Object.keys(days).sort().forEach(function (key) {
        if (key < first || key > last || trainedDates[key]) return;
        if (!hasTraining(days[key])) return;
        counts.other += 1;
        rows.push({
          key: key,
          state: 'notBooked',
          name: days[key].name || '',
          text: [dayLabel(key), days[key].name || '', t('not booked')].filter(Boolean).join(' · '),
          spoken: said([spokenDayLabel(key), days[key].name || '', t('not booked')]),
          exercises: [],
          meals: [],
          foodContext: null,
          spokenFoodContext: null,
          booked: [],
          alsoLogged: loggedIn(days[key])
            .filter(function (ex) { return ex.sets.length; }).map(alsoLogged),
        });
      });
      rows.sort(function (a, b) { return a.key.localeCompare(b.key); });

      groups.push({
        id: row.id,
        sentAt: row.sentAt,
        from: first,
        to: last,
        range: rangeText(first, last),
        counts: counts,
        head: headLine(rangeText(first, last), counts),
        // The same sentence, with the range said as a range: `12–17 Oct` is a
        // dash and an abbreviation aloud.
        spokenHead: plainly(headLine(spokenRange(first, last), counts)),
        days: rows,
      });
    });

    var anyMeal = groups.some(function (g) { return g.counts.meals > 0; });
    return {
      groups: groups,
      byLift: byLift(groups),
      // Only when there is a meal row for it to be about. A training-only
      // card is byte for byte what it was.
      mealFooter: anyMeal ? t(MEAL_NOTE) : null,
      footer: t(FOOTER),
    };
  }

  /**
   * The same lines grouped the other way: each prescribed lift across the sent
   * weeks, its asked and logged rows stacked by date. Same rules, same
   * strings -- this is a regrouping of what `compare` already decided, not a
   * second opinion about it, and it still carries nothing across weeks beyond
   * putting the days under one heading.
   */
  function byLift(groups) {
    var order = [];
    var byKey = {};
    groups.forEach(function (group) {
      group.days.forEach(function (day) {
        day.exercises.concat(day.booked || []).forEach(function (ex) {
          if (!byKey[ex.key]) {
            byKey[ex.key] = { key: ex.key, title: '', entries: [] };
            order.push(ex.key);
          }
          byKey[ex.key].entries.push({
            key: day.key, when: dayMonth(day.key),
            spokenWhen: dayOf(day.key) + ' ' + longMonth(day.key), exercise: ex,
          });
        });
      });
    });
    return order.map(function (key) {
      var lift = byKey[key];
      lift.entries.sort(function (a, b) { return a.key.localeCompare(b.key); });
      // The heading is the lift, without the per-day clause: whether one day
      // of it was logged belongs to that day and not to the lift.
      lift.title = lift.entries[0].exercise.lift;
      return lift;
    });
  }

  /**
   * Every sentence this card can produce, flattened, in the order a coach
   * reads them. The line-discipline tests run over this rather than over the
   * DOM, so a string that judges a client fails a test the day it is written
   * rather than the day someone notices it on screen.
   */
  function lines(result) {
    var out = [];
    (result.groups || []).forEach(function (group) {
      out.push(group.head);
      group.days.forEach(function (day) {
        out.push(day.text);
        day.exercises.forEach(function (ex) {
          out.push(ex.title);
          if (ex.sideLine) out.push(ex.sideLine);
          if (ex.countLine) out.push(ex.countLine);
          if (ex.asked) out.push(ex.asked.label + ' ' + ex.asked.text);
          if (ex.logged) out.push(ex.logged.label + ' ' + ex.logged.text);
          // Under the pair, as it sits on screen: the substitution line says
          // what the two rows above it are, and reads as nonsense above them.
          if (ex.substitution) out.push(ex.substitution);
        });
        if (day.alsoLogged.length) {
          out.push(t('Also logged'));
          day.alsoLogged.forEach(function (ex) { out.push(ex.text); });
        }
        // Meals last, under the training they sit beside, in the order a day
        // is eaten. Every sentence they can produce runs through here, so the
        // line-discipline tests cover them exactly as they cover a lift.
        if (day.meals.length) {
          out.push(t('Meals'));
          if (day.foodContext) out.push(day.foodContext);
          day.meals.forEach(function (meal) {
            out.push(meal.title);
            if (meal.logged) out.push(meal.logged);
          });
        }
      });
    });
    // The other way round. The same lines under a lift's heading rather than
    // a day's, so the second view is pinned by the same tests as the first
    // rather than being the one place a sentence could slip through.
    if ((result.byLift || []).length) {
      out.push(t('By lift'));
      result.byLift.forEach(function (lift) {
        out.push(lift.title);
        lift.entries.forEach(function (entry) {
          out.push(entry.when);
          var ex = entry.exercise;
          if (ex.state !== 'logged') out.push(ex.title);
          if (ex.sideLine) out.push(ex.sideLine);
          if (ex.countLine) out.push(ex.countLine);
          if (ex.asked) out.push(ex.asked.label + ' ' + ex.asked.text);
          if (ex.logged) out.push(ex.logged.label + ' ' + ex.logged.text);
          if (ex.substitution) out.push(ex.substitution);
        });
      });
    }
    if (out.length && result.mealFooter) out.push(result.mealFooter);
    if (out.length) out.push(result.footer);
    return out;
  }

  /**
   * Every sentence a screen reader can be handed, in the order it is read --
   * `lines`, said.
   *
   * Its own list rather than a widening of `lines`, because `lines` is
   * checked against `plan-log-expected.json`, a fixture written by hand from
   * the spec and shared with Coach iPhone and Coach Android. This exists so
   * the line-discipline tests -- nothing here tells a coach what to do,
   * nothing here aggregates a client into a score -- run over what is
   * announced as well as over what is drawn. An accessibility label is a
   * sentence a coach reads, and it is held to the same rule.
   */
  function spokenLines(result) {
    var out = [];
    (result.groups || []).forEach(function (group) {
      out.push(group.spokenHead);
      group.days.forEach(function (day) {
        out.push(day.spoken);
        day.exercises.forEach(function (ex) { out.push(ex.spoken); });
        if (day.alsoLogged.length) {
          out.push(t('Also logged'));
          day.alsoLogged.forEach(function (ex) { out.push(ex.spoken); });
        }
        if (day.meals.length) {
          out.push(t('Meals'));
          if (day.spokenFoodContext) out.push(day.spokenFoodContext);
          day.meals.forEach(function (meal) {
            out.push(meal.spokenTitle);
            if (meal.spokenLogged) out.push(meal.spokenLogged);
          });
        }
      });
    });
    if ((result.byLift || []).length) {
      out.push(t('By lift'));
      result.byLift.forEach(function (lift) {
        out.push(lift.title);
        lift.entries.forEach(function (entry) {
          out.push(entry.spokenWhen);
          out.push(entry.exercise.spoken);
        });
      });
    }
    if (out.length && result.mealFooter) out.push(result.mealFooter);
    if (out.length) out.push(result.footer);
    return out;
  }

  global.CoachPlanLog = {
    CAP: CAP,
    FOOTER: FOOTER,
    MEAL_NOTE: MEAL_NOTE,
    MEAL_SLOTS: MEAL_SLOTS,
    canonical: canonical,
    hash: hash,
    record: record,
    forClient: forClient,
    mergeBackup: mergeBackup,
    bookingsIn: bookingsIn,
    exerciseKey: exerciseKey,
    setText: setText,
    spokenSetText: spokenSetText,
    setGroups: setGroups,
    compare: compare,
    lines: lines,
    spokenLines: spokenLines,
    rangeText: rangeText,
    dayLabel: dayLabel,
    spokenDayLabel: spokenDayLabel,
    spokenRange: spokenRange,
    plainly: plainly,
  };
})(typeof window !== 'undefined' ? window : globalThis);
