/* The shopping list you can write on: its rules, with no page in them.
 *
 * The list on screen is two things in one: the lines the week's planned meals
 * produce (derived, never stored, they come and go with the plan) and the
 * lines a person adds -- typed, or a recipe's ingredients through "Add
 * ingredients to the list". Added items and notes stay until the person
 * removes them; a plan change never touches them. Spec: LIFT superproject,
 * docs/superpowers/specs/2026-11-13-dough-and-shopping-list-design.md section
 * 1, and the plan's "Shared details, settled 2026-11-30", which every Cook
 * build follows word for word.
 *
 * Kept apart from app.js so node can test it (shopping.test.mjs). It reads
 * `cookTextAmountsLabel` and `shoppingListText` from dough.js, which loads
 * first: the screen, the added text and Share/Print all use the one amount
 * formatter, so a printed list never disagrees with the screen. It reads
 * `LiftAisles` from cook/aisles.js (the kit's bytes), which loads before it
 * too: this file is the one place a line's aisle is decided, and the screen
 * and Share/Print read it from here.
 *
 * Stored in localStorage (app.js): `lift.shoppingItems`, an array of
 * {id, text, note?, addedAt}, and `lift.shoppingNotes`, an array of
 * {key, text} for notes on derived lines. Ticks stay in `lift.shopping`, the
 * existing check table: a derived line's tick is its key, an added line's is
 * `added:<lowercase id>`, so two "Spinach" lines tick separately.
 */
const LiftShopping = (() => {
  'use strict';

  // Words on screen go through i18n.js; without it (node tests), English.
  var t = function (s, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.t(s, v)
      : String(s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? String(v[k]) : m; });
  };
  var tn = function (one, other, n, v) {
    return globalThis.LiftI18n ? globalThis.LiftI18n.tn(one, other, n, v) : t(n === 1 ? one : other, Object.assign({ count: n }, v));
  };

  const ADDED_PREFIX = 'added:';

  /* Aggregates recipe portions into list lines: each portion is
   * { recipe, servings }, scaled by servings over the recipe's own serving
   * count. The plan's list and "Add ingredients to the list" both come through
   * here, so a recipe added at two servings gives exactly the lines a meal
   * planned at two servings does -- the kit's ShoppingList.aggregate. An
   * ingredient marked optional is left off, as the kit leaves it off. Lines
   * sort by key; an ingredient that never parsed is listed under its raw text,
   * verbatim, so nothing silently drops off the list. */
  function aggregate(portions) {
    const amounts = {}, names = {}, unparsed = {}, made = {};

    (portions || []).forEach(({ recipe, servings }) => {
      if (!recipe) return;
      const factor = servings / (recipe.servings > 0 ? recipe.servings : 1);

      (recipe.ingredients || []).forEach((ing) => {
        if (!ing || ing.optional === true) return;
        const name = (ing.item && ing.item.trim()) || ing.rawText || '';
        const key = name.trim().toLowerCase();
        if (!key) return;
        if (!names[key]) names[key] = name;
        // The ingredients behind each line, which its aisle is read from.
        (made[key] = made[key] || []).push(ing);

        if (ing.qty != null && ing.unit) {
          amounts[key] = amounts[key] || {};
          amounts[key][ing.unit] = (amounts[key][ing.unit] || 0) + ing.qty * factor;
        } else {
          unparsed[key] = unparsed[key] || [];
          unparsed[key].push(ing.rawText);
        }
      });
    });

    return Object.keys(names).sort().map((key) => ({
      key,
      displayName: names[key],
      amounts: amounts[key] || {},
      unparsed: unparsed[key] || [],
      aisle: LiftAisles.aisleForLine(key, made[key]),
    }));
  }

  /* The aisle a derived line goes under: the kit's rule (cook/aisles.js,
   * LiftAisles.aisleForLine) on the ingredients that made it -- Other unless
   * one had a parsed item, Canned & jarred when one had a can, jar or tin unit,
   * so "1 can (14 oz) tomatoes" is not Produce; otherwise the line's key. An
   * added line is the kit's aisleForAddedText on its text, read by the parser
   * the app passes in (app.js's parseIngredient, the one Save runs). Nothing
   * here re-derives the table. "Other is fine, a wrong aisle is not." */
  const aisleOfAdded = (text, parse) => LiftAisles.aisleForAddedText(text, parse);

  /* One recipe at a servings number: what "Add ingredients to the list" adds. */
  const forRecipe = (recipe, servings) => aggregate([{ recipe, servings }]);

  /* The text an added item is stored as, the kit's addedItemText: "Chicken
   * thigh, 600 g". A line with no amounts is its name alone, which for a line
   * that never parsed is the raw text as written. Unparsed text under a parsed
   * name follows the amounts after " + ", except text that only repeats the
   * name, which the list leaves out too: "1 tbsp olive oil" and a bare "olive
   * oil" read "olive oil, 1 tbsp" (kit 1.19.1). */
  function addedItemText(line) {
    if (!Object.keys(line.amounts || {}).length) return line.displayName;
    const parts = [cookTextAmountsLabel(line.amounts), ...cookTextNewUnparsed(line.displayName, line.unparsed)];
    return `${line.displayName}, ${parts.join(' + ')}`;
  }

  /* The servings stepper: 0.5 at a time, never under 0.5. */
  const SERVINGS_STEP = 0.5;
  const SERVINGS_MIN = 0.5;
  const stepServings = (value, by) => Math.max(SERVINGS_MIN, value + by * SERVINGS_STEP);
  const startServings = (recipe) => (recipe && recipe.servings >= SERVINGS_MIN ? recipe.servings : 1);

  const idKey = (id) => String(id).toLowerCase();
  const tickKey = (item) => ADDED_PREFIX + idKey(item.id);

  /* A typed item, or null for an empty field: an empty field adds nothing. */
  function newItem(text, now, id) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return null;
    return { id: idKey(id), text: t, addedAt: now };
  }

  /* The added items a set of portions makes: one aggregate over all of them,
   * so "Add all to the list" (several recipes) and "Add ingredients to the
   * list" (one) come through the same rule, and each line becomes one added
   * item in the kit's words. One addedAt per line, a millisecond apart, so
   * lines of one add keep the order they were made in wherever two share a
   * name. Added lines never merge with what the list already holds. */
  function addedItems(portions, now, makeId) {
    return aggregate(portions).map((line, i) => newItem(addedItemText(line), now + i, makeId())).filter(Boolean);
  }

  /* Add all to the list: shown with a tag chip selected (a collection is a
   * tag), over every recipe the list shows. Spec: LIFT superproject,
   * docs/superpowers/specs/2026-12-02-cook-fill-week-drag-collections-duplicate-design.md,
   * section 30. */
  const ADD_ALL = t('Add all to the list');
  const NO_INGREDIENTS = t('No ingredients');
  const addAllHeading = (tag, n) => tn('{tag} \u00b7 {count} recipe', '{tag} \u00b7 {count} recipes', n, { tag });

  /* "Added 1 item to the list", "Added 3 items to the list". */
  const addedMessage = (n) => tn('Added {count} item to the list', 'Added {count} items to the list', n);

  /* The list as the screen shows it: derived and added lines together, sorted
   * by lowercased name. On equal names the derived line comes first, then the
   * added ones by when they were added. Code-unit order, as the kit's Swift
   * `<` sorts, so every build puts the same line first.
   *
   * A row is { kind, tick, name, amounts, unparsed, note, checked } plus `id`
   * for an added one. A note on a derived line is found by the line's key; a
   * note whose line the plan no longer makes is not shown, and not deleted. */
  function rows(derived, items, notes, ticks, parse) {
    const ticked = new Set(ticks || []);
    const noteFor = new Map((notes || []).map((n) => [n.key, n.text]));
    const out = [];
    (derived || []).forEach((line) => out.push({
      kind: 'derived',
      tick: line.key,
      name: line.displayName,
      amounts: line.amounts,
      unparsed: line.unparsed,
      note: noteFor.get(line.key) || null,
      checked: ticked.has(line.key),
      aisle: line.aisle || 'other',
      sortName: line.key,
      addedAt: null,
    }));
    (items || []).forEach((item) => out.push({
      kind: 'added',
      id: item.id,
      tick: tickKey(item),
      name: item.text,
      amounts: {},
      unparsed: [],
      note: item.note || null,
      checked: ticked.has(tickKey(item)),
      aisle: parse ? aisleOfAdded(item.text, parse) : 'other',
      sortName: item.text.toLowerCase(),
      addedAt: item.addedAt,
    }));
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    out.sort((a, b) => cmp(a.sortName, b.sortName)
      || (a.kind === b.kind ? 0 : a.kind === 'derived' ? -1 : 1)
      || cmp(a.addedAt || 0, b.addedAt || 0)
      || cmp(idKey(a.id || ''), idKey(b.id || '')));
    return out.map(({ sortName, addedAt, ...row }) => row);
  }

  /* The list under its aisles: one section per aisle that has a line, in the
   * aisles' own order, each section keeping the list's order (lowercased name,
   * derived first, then when added). Grouping moves lines and nothing else: no
   * amount, tick or note changes, and a note stays with its line. */
  const byAisle = (screenRows) => LiftAisles.group(screenRows)
    .map((section) => ({ aisle: section.aisle, heading: section.title, rows: section.lines }));

  /* Share and Print: the kit's text, the lines in the order the screen shows
   * them, ticks and notes included. Grouped, it is one section per aisle with a
   * line, headed by the aisle's title, as the screen shows it; flat, one
   * section, ungrouped. */
  function listText(screenRows, grouped) {
    const lines = (rs) => rs.map((r) => ({
      name: r.name, amounts: r.amounts, unparsed: r.unparsed, checked: r.checked, note: r.note,
    }));
    if (grouped) {
      return shoppingListText(byAisle(screenRows).map((s) => ({ aisle: s.heading, lines: lines(s.rows) })), true);
    }
    return shoppingListText([{ aisle: null, lines: lines(screenRows) }], false);
  }

  /* "Group by aisle" is on unless this device turned it off: stored per
   * device as lift.shoppingByAisle, never in a backup, 'false' is off. */
  const GROUP_KEY = 'lift.shoppingByAisle';
  const groupsByAisle = (storage) => {
    try { return storage.getItem(GROUP_KEY) !== 'false'; } catch (e) { return true; }
  };

  /* A note on a derived line, by its key. Blank removes it. */
  function setNote(notes, key, text) {
    const t = String(text == null ? '' : text).trim();
    const rest = (notes || []).filter((n) => n.key !== key);
    return t ? [...rest, { key, text: t }] : rest;
  }

  /* A note on an added line, which is part of the line. Blank removes it. */
  function setItemNote(items, id, text) {
    const t = String(text == null ? '' : text).trim();
    return (items || []).map((item) => {
      if (idKey(item.id) !== idKey(id)) return item;
      const { note, ...rest } = item;
      return t ? { ...rest, note: t } : rest;
    });
  }

  /* Remove: the item and its tick, so a tick never outlives its line. */
  function removeItem(items, ticks, id) {
    const gone = ADDED_PREFIX + idKey(id);
    return {
      items: (items || []).filter((item) => idKey(item.id) !== idKey(id)),
      ticks: (ticks || []).filter((k) => k !== gone),
    };
  }

  /* Clear ticks: every line unticked, and the added items that were ticked
   * deleted -- they are bought; there is nothing to come back to. A derived
   * line cannot be deleted, because the plan makes it, so it is only
   * unticked. */
  function clearTicks(items, ticks) {
    const ticked = new Set(ticks || []);
    return { items: (items || []).filter((item) => !ticked.has(tickKey(item))), ticks: [] };
  }

  return {
    ADDED_PREFIX,
    SERVINGS_STEP,
    SERVINGS_MIN,
    aggregate,
    forRecipe,
    addedItemText,
    stepServings,
    startServings,
    tickKey,
    newItem,
    addedItems,
    ADD_ALL,
    NO_INGREDIENTS,
    addAllHeading,
    addedMessage,
    rows,
    aisleOfAdded,
    byAisle,
    listText,
    GROUP_KEY,
    groupsByAisle,
    setNote,
    setItemNote,
    removeItem,
    clearTicks,
  };
})();
