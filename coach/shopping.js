/* The shopping list you can write on: added items, notes, ticks, Clear ticks,
 * and the backup's two keys.
 *
 * The derived list -- what a client's planned meals need -- is still built by
 * parser.js on every render and never stored. What this file adds is what the
 * plan cannot produce: a line the coach typed or added from a recipe, a note
 * on any line, and a tick on any line. Every one belongs to one client, the
 * way road picks and planned meals do.
 *
 * Spec: LIFT superproject
 * docs/superpowers/specs/2026-11-13-dough-and-shopping-list-design.md section
 * 1 and "Storage"; plan docs/superpowers/plans/2026-11-29-dough-and-shopping-
 * list.md Phase B, whose "Shared details, settled 2026-11-30" are binding on
 * the words, the backup shape, the tick keys and the order. Five other Cook
 * builds follow the same rules; change them in all six or in none.
 *
 * Stored in localStorage by app.js, under three keys:
 *
 *   coach.shoppingItems  [{id, text, note?, addedAt, clientId}]
 *   coach.shoppingNotes  [{key, text, clientId}]   a note on a derived line
 *   coach.shoppingTicks  {clientId: [tickKey, ...]}
 *
 * A note on an added line is that item's own `note`. A derived line's tick and
 * note are keyed by the line's key exactly as parser.js derived it (lowercased,
 * trimmed), never re-normalised here; an added line's tick is
 * `added:<lowercase id>`, so two copies of "Spinach" tick apart and an added
 * line never ticks a derived one. Ticks are not in a backup: they mark one
 * week's shop (BACKUP-FORMAT.md).
 *
 * Nothing here reaches the plan link. planPayload in app.js reads none of
 * these stores, and shopping.test.mjs pins that the link's bytes do not move.
 *
 * No DOM and no storage here, so shopping.test.mjs can test every rule; app.js
 * draws and saves. Needs dough.js loaded first, for the amount formatter the
 * Share text uses, so the screen and the text cannot disagree.
 */
(function (global) {
  'use strict';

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

  var ADDED = 'added:';

  // A date nobody could have meant -- not a number, or past the range a Date
  // can hold -- is read as missing, as BACKUP-FORMAT says for every date.
  var MAX_EPOCH_MS = 8.64e15;

  function dough() { return global.CoachDough; }

  function aisles() { return global.LiftAisles; }

  function list(value) { return Array.isArray(value) ? value : []; }

  function lowerId(id) { return String(id).toLowerCase(); }

  /** An added line's tick: `added:` and its id, lowercase. */
  function addedTickKey(id) { return ADDED + lowerId(id); }

  function isAddedTick(key) { return String(key).indexOf(ADDED) === 0; }

  function validDate(ms) {
    return typeof ms === 'number' && isFinite(ms) && Math.abs(ms) <= MAX_EPOCH_MS;
  }

  function trimmedText(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  /* ---------------- adding ---------------- */

  /** A new item, or null when the text is blank: an empty field adds nothing. */
  function newItem(text, clientId, now, id) {
    var t = trimmedText(text);
    if (!t) return null;
    return { id: lowerId(id), text: t, addedAt: now, clientId: clientId };
  }

  /** The text an added ingredient is stored as -- the kit's
   *  ShoppingList.addedItemText. "Chicken thigh, 600 g". A line with no
   *  amounts is its name alone, which for a line that never parsed is the raw
   *  text as written. Unparsed text under a parsed name follows the amounts,
   *  joined with " + ", as the list prints it -- except text that only
   *  repeats the name, which the list leaves out too: "1 tbsp olive oil" and
   *  a bare "olive oil" read "olive oil, 1 tbsp" (kit 1.19.1). */
  function addedItemText(line) {
    if (!Object.keys(line.amounts || {}).length) return line.displayName;
    var parts = [dough().amountsLabel(line.amounts)]
      .concat(dough().unparsedBesidesName(line.displayName, line.unparsed));
    return line.displayName + ', ' + parts.join(' + ');
  }

  /** One item per line of a recipe's list at the servings asked for -- the
   *  lines come from parser.js's buildRecipeShoppingList, the aggregate the
   *  plan's list uses. Adding a recipe twice adds its lines twice: the list
   *  merges nothing with anything (spec 1.1). `ids` gives each new id. */
  function addLines(items, lines, clientId, now, ids) {
    var added = (lines || []).map(function (line) {
      return newItem(addedItemText(line), clientId, now, ids());
    }).filter(Boolean);
    return { items: list(items).concat(added), added: added.length };
  }

  /** "Added 1 item to the list" / "Added 3 items to the list". */
  function addedMessage(n) {
    return tn(n, 'Added {n} item to the list', 'Added {n} items to the list');
  }

  /* ---------------- aisles ---------------- */

  /* Which aisle a line is shopped in. The rules are the kit's
   * (cook/aisles.js, LiftAisles, checked against the kit's aisles-cases.json,
   * the same in all six Cook builds); this is the one place in Coach web that
   * feeds them, and the screen, Share and Print all read the answer from the
   * row. Nothing is stored: the aisle is worked out each time the list is
   * drawn, so a better table needs no migration.
   *
   * Derived: the line's key, when any ingredient behind it had a parsed item;
   * a can or jar unit on any of them files it as canned whatever its name
   * ("1 can (14 oz) tomatoes" is not produce); a line nothing parsed is
   * Other. Added: what the parser reads in the typed text -- the whole text,
   * or the "Name, amounts" shape Add ingredients writes; nothing read is
   * Other. Notes never decide an aisle. "Other is fine, a wrong aisle is
   * not." */
  function aisleOfLine(line) {
    return aisles().aisleForLine(line.key, line.ingredients || []);
  }

  /** `parse` is parser.js's parseIngredient; without it nothing reads. */
  function aisleOfText(text, parse) {
    return typeof parse === 'function' ? aisles().aisleForAddedText(text, parse) : 'other';
  }

  /** The list in sections, for the screen and for Share and Print. Grouped:
   *  one section per aisle that has a line, in the aisles' own order, each
   *  keeping the list's order inside it. Not grouped: one section, no
   *  heading. Grouping moves lines and changes nothing on them -- not a
   *  tick, an amount or a note. */
  function sections(rowsShown, grouped) {
    var all = rowsShown || [];
    if (!grouped) return [{ aisle: null, title: null, rows: all }];
    return aisles().group(all).map(function (section) {
      return { aisle: section.aisle, title: section.title, rows: section.lines };
    });
  }

  /** "Group by aisle" is on unless this device turned it off: the stored
   *  value is the string 'false' or nothing (coach.shoppingByAisle). */
  function groupingOn(stored) { return stored !== 'false'; }

  /* ---------------- the list on screen ---------------- */

  function itemsFor(items, clientId) {
    return list(items).filter(function (i) { return i && i.clientId === clientId; });
  }

  function ticksFor(ticks, clientId) {
    var mine = ticks && typeof ticks === 'object' ? ticks[clientId] : null;
    return Array.isArray(mine) ? mine : [];
  }

  function noteFor(notes, clientId, key) {
    var found = list(notes).find(function (n) {
      return n && n.clientId === clientId && n.key === key;
    });
    return found ? found.text : null;
  }

  /** One client's list as the screen shows it and the text prints it: the
   *  derived lines and the added ones together, sorted by lowercased name.
   *  When two names are equal the derived line comes first, then added lines
   *  by `addedAt`. A note on a derived line the plan no longer produces is
   *  simply not shown -- it is kept, and comes back with the line. Each row
   *  carries its aisle; `parse` is parser.js's parseIngredient, which reads
   *  an added line's item (without it every added line is Other). */
  function rows(derived, items, notes, ticks, clientId, parse) {
    var ticked = ticksFor(ticks, clientId);
    var out = (derived || []).map(function (line) {
      return {
        added: false,
        tickKey: line.key,
        name: line.displayName,
        amounts: line.amounts || {},
        unparsed: line.unparsed || [],
        note: noteFor(notes, clientId, line.key),
        checked: ticked.indexOf(line.key) !== -1,
        sortName: String(line.displayName).toLowerCase(),
        addedAt: -Infinity,
        aisle: aisleOfLine(line),
      };
    });
    itemsFor(items, clientId).forEach(function (item) {
      var key = addedTickKey(item.id);
      out.push({
        added: true,
        id: item.id,
        tickKey: key,
        name: item.text,
        amounts: {},
        unparsed: [],
        note: item.note || null,
        checked: ticked.indexOf(key) !== -1,
        sortName: String(item.text).toLowerCase(),
        addedAt: validDate(item.addedAt) ? item.addedAt : 0,
        aisle: aisleOfText(item.text, parse),
      });
    });
    // Array.prototype.sort is stable, so equal names and times keep the
    // order they were added in.
    return out.sort(function (a, b) {
      if (a.sortName !== b.sortName) return a.sortName < b.sortName ? -1 : 1;
      if (a.added !== b.added) return a.added ? 1 : -1;
      return a.addedAt - b.addedAt;
    });
  }

  /** What follows a line's name on screen: its amounts, then any text that
   *  never parsed and does not repeat the name, joined with " + " --
   *  exactly the tail the Share text prints after ", ". Empty when the line
   *  has neither. */
  function detail(row) {
    var parts = [];
    if (Object.keys(row.amounts || {}).length) parts.push(dough().amountsLabel(row.amounts));
    dough().unparsedBesidesName(row.name, row.unparsed).forEach(function (u) { parts.push(u); });
    return parts.join(' + ');
  }

  /** The list as plain text, for Share and Print: the kit's
   *  ShoppingListText, following the "Group by aisle" switch -- grouped, one
   *  section per aisle with a line, headed by the aisle's title; not grouped,
   *  the lines in the order the screen shows them. */
  function text(rowsShown, grouped) {
    var parts = sections(rowsShown, !!grouped).map(function (section) {
      return { aisle: section.title ? t(section.title) : section.title, lines: section.rows };
    });
    return dough().shoppingListText(parts, !!grouped);
  }

  /* ---------------- ticks ---------------- */

  /** The tick map with one line ticked or unticked for one client. A client
   *  with no ticks has no key at all. A new object; the one passed in is not
   *  changed. */
  function setTick(ticks, clientId, key, on) {
    var next = copyMap(ticks);
    var mine = ticksFor(next, clientId).filter(function (k) { return k !== key; });
    if (on) mine.push(key);
    if (mine.length) next[clientId] = mine;
    else delete next[clientId];
    return next;
  }

  function copyMap(ticks) {
    var next = {};
    if (ticks && typeof ticks === 'object') {
      Object.keys(ticks).forEach(function (id) {
        if (Array.isArray(ticks[id])) next[id] = ticks[id].slice();
      });
    }
    return next;
  }

  /** Clear ticks, for one client: unticks every line of theirs and deletes the
   *  items they added that were ticked -- those are bought, with nothing to
   *  come back to. A derived line cannot be deleted; the plan makes it. Every
   *  other client's ticks and items are untouched. */
  function clearTicks(items, ticks, clientId) {
    var ticked = ticksFor(ticks, clientId);
    var removed = 0;
    var kept = list(items).filter(function (item) {
      var gone = item && item.clientId === clientId
        && ticked.indexOf(addedTickKey(item.id)) !== -1;
      if (gone) removed += 1;
      return !gone;
    });
    var next = copyMap(ticks);
    delete next[clientId];
    return { items: kept, ticks: next, removed: removed };
  }

  /** The Remove button: the item goes, and its tick with it. */
  function removeItem(items, ticks, id) {
    var target = lowerId(id);
    var gone = list(items).find(function (i) { return i && lowerId(i.id) === target; });
    if (!gone) return { items: list(items), ticks: copyMap(ticks) };
    return {
      items: list(items).filter(function (i) { return i !== gone; }),
      ticks: setTick(ticks, gone.clientId, addedTickKey(gone.id), false),
    };
  }

  /* ---------------- notes ---------------- */

  /** A note on a derived line, for one client. Blank removes it. */
  function setNote(notes, clientId, key, value) {
    var t = trimmedText(value);
    var next = list(notes).filter(function (n) {
      return !(n && n.clientId === clientId && n.key === key);
    });
    if (t) next.push({ key: key, text: t, clientId: clientId });
    return next;
  }

  /** A note on an added line is part of that line. Blank removes it. */
  function setItemNote(items, id, value) {
    var t = trimmedText(value);
    var target = lowerId(id);
    return list(items).map(function (item) {
      if (!item || lowerId(item.id) !== target) return item;
      var next = { id: item.id, text: item.text, addedAt: item.addedAt, clientId: item.clientId };
      if (t) next.note = t;
      return next;
    });
  }

  /* ---------------- backup ---------------- */

  /** `shoppingItems` as BACKUP-FORMAT.md writes it: lowercase ids, `note`
   *  only when there is one, `addedAt` in epoch ms, and `clientId`. Null when
   *  there are none, so the key is left out of the file. */
  function backupItems(items) {
    var out = list(items).filter(function (i) { return i && i.id && trimmedText(i.text); })
      .map(function (i) {
        var row = { id: lowerId(i.id), text: i.text };
        if (trimmedText(i.note)) row.note = i.note;
        row.addedAt = i.addedAt;
        if (i.clientId != null) row.clientId = i.clientId;
        return row;
      });
    return out.length ? out : null;
  }

  /** `shoppingNotes`: `{key, text, clientId}`. Null when there are none. */
  function backupNotes(notes) {
    var out = list(notes).filter(function (n) { return n && trimmedText(n.key) && trimmedText(n.text); })
      .map(function (n) {
        var row = { key: n.key, text: n.text };
        if (n.clientId != null) row.clientId = n.clientId;
        return row;
      });
    return out.length ? out : null;
  }

  /** A file's items merged into this device's, by id, case aside. When both
   *  have one, this device's copy wins; nothing here is ever deleted because
   *  the file lacks it. A junk entry -- no id, or blank text -- is skipped,
   *  never a failed import, and a missing `addedAt` reads as the time of the
   *  restore. A file written before added items has no key and changes
   *  nothing. */
  function mergeItems(local, incoming, now) {
    var rows = list(local).slice();
    var have = {};
    rows.forEach(function (r) { if (r && r.id != null) have[lowerId(r.id)] = true; });
    var added = 0;
    list(incoming).forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      if (typeof entry.id !== 'string' || !entry.id.trim()) return;
      var t = trimmedText(entry.text);
      if (!t) return;
      var id = lowerId(entry.id.trim());
      if (have[id]) return;
      var row = { id: id, text: t, addedAt: validDate(entry.addedAt) ? entry.addedAt : now };
      var note = trimmedText(entry.note);
      if (note) row.note = note;
      if (typeof entry.clientId === 'string' && entry.clientId) row.clientId = entry.clientId;
      rows.push(row);
      have[id] = true;
      added += 1;
    });
    return { rows: rows, added: added };
  }

  /** A file's notes merged into this device's on (key, clientId), this
   *  device's text winning. A blank key or text is skipped. */
  function mergeNotes(local, incoming) {
    var rows = list(local).slice();
    var added = 0;
    var same = function (a, key, clientId) {
      return a && a.key === key && (a.clientId || null) === clientId;
    };
    list(incoming).forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      var key = typeof entry.key === 'string' ? entry.key : '';
      var t = trimmedText(entry.text);
      if (!key.trim() || !t) return;
      var clientId = typeof entry.clientId === 'string' && entry.clientId ? entry.clientId : null;
      if (rows.some(function (r) { return same(r, key, clientId); })) return;
      var row = { key: key, text: t };
      if (clientId) row.clientId = clientId;
      rows.push(row);
      added += 1;
    });
    return { rows: rows, added: added };
  }

  /** What a restore ends with: items, notes and ticks whose client is not on
   *  this device go, and so does an `added:` tick whose item is gone. Without
   *  it a list made for nobody would ride in every backup from then on. */
  function sweep(items, notes, ticks, clientIds) {
    var here = {};
    (clientIds || []).forEach(function (id) { here[id] = true; });
    var keptItems = list(items).filter(function (i) { return i && here[i.clientId]; });
    var itemTicks = {};
    keptItems.forEach(function (i) { itemTicks[i.clientId + '\u0000' + addedTickKey(i.id)] = true; });
    var keptTicks = {};
    Object.keys(copyMap(ticks)).forEach(function (clientId) {
      if (!here[clientId]) return;
      var mine = ticks[clientId].filter(function (key) {
        return !isAddedTick(key) || itemTicks[clientId + '\u0000' + key];
      });
      if (mine.length) keptTicks[clientId] = mine;
    });
    return {
      items: keptItems,
      notes: list(notes).filter(function (n) { return n && here[n.clientId]; }),
      ticks: keptTicks,
    };
  }

  global.CoachShopping = {
    ADDED: ADDED,
    addedTickKey: addedTickKey,
    isAddedTick: isAddedTick,
    newItem: newItem,
    addedItemText: addedItemText,
    addLines: addLines,
    addedMessage: addedMessage,
    itemsFor: itemsFor,
    ticksFor: ticksFor,
    rows: rows,
    aisleOfLine: aisleOfLine,
    aisleOfText: aisleOfText,
    sections: sections,
    groupingOn: groupingOn,
    detail: detail,
    text: text,
    setTick: setTick,
    clearTicks: clearTicks,
    removeItem: removeItem,
    setNote: setNote,
    setItemNote: setItemNote,
    backupItems: backupItems,
    backupNotes: backupNotes,
    mergeItems: mergeItems,
    mergeNotes: mergeNotes,
    sweep: sweep,
  };
})(typeof window !== 'undefined' ? window : globalThis);
