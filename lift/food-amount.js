/* Logging food by weight.
 *
 * The native apps switched to gram-based logging; this is the browser build
 * catching up, and the contract is theirs rather than a new one:
 *
 *   When `amountGrams` is set, `servings` is always 1 and the stored
 *   calories/proteinG/etc are already the TOTALS for that amount.
 *
 * That matters because `totals()` multiplies every entry by its servings. An
 * entry logged by weight has servings 1, so its stored totals pass through
 * untouched — which is exactly why the two representations can live in one
 * list without a flag anywhere else in the app.
 *
 * Kept as its own script, the way watch-scan.js is, so the arithmetic can be
 * tested by node instead of only by eye. Someone's calorie log is the output.
 */
(function (global) {
  'use strict';

  var GRAMS_PER_OUNCE = 28.3495;
  var ML_PER_FLUID_OUNCE = 29.5735295625;

  /** Mirrors ServingUnit in LIFT iOS and LIFT Android. Grams are canonical. */
  var UNITS = {
    g: { abbreviation: 'g', toGrams: function (v) { return v; },
         fromGrams: function (g) { return g; } },
    oz: { abbreviation: 'oz', toGrams: function (v) { return v * GRAMS_PER_OUNCE; },
          fromGrams: function (g) { return g / GRAMS_PER_OUNCE; } },
  };

  /** The same two choices for a drink listed per 100 ml, under the same keys:
   *  the person's grams/ounces setting reads as milliliters/fluid ounces. The
   *  base is milliliters, always. Same shape as a weight's unit, with `toBase`
   *  and `fromBase`. */
  var DRINK_UNITS = {
    g: { abbreviation: 'ml', toBase: function (v) { return v; }, fromBase: function (ml) { return ml; } },
    oz: { abbreviation: 'fl oz', toBase: function (v) { return v * ML_PER_FLUID_OUNCE; },
          fromBase: function (ml) { return ml / ML_PER_FLUID_OUNCE; } },
  };

  var FIELDS = ['calories', 'proteinG', 'fatG', 'carbsG', 'fiberG'];

  /* Saturated fat, sugar and sodium (see nutrients.js). Scaled by the same
   * rules as the macros, with two differences that both follow from them being
   * optional: they round to one decimal (sodium to a whole milligram) rather
   * than to whole grams, because 0.4 g of saturated fat is not 0; and an
   * unknown one stays absent everywhere -- it is never filled in as 0, not even
   * when a field that had a value is cleared. */
  var DETAILS = ['saturatedFatG', 'sugarG', 'sodiumMg'];

  function roundDetail(field, value) {
    return field === 'sodiumMg' ? Math.round(value) : Math.round(value * 10) / 10;
  }

  /** A finite, non-negative detail value, or null. */
  function detailValue(value) {
    if (!isNumber(value)) return null;
    var n = Number(value);
    return n >= 0 ? n : null;
  }

  /**
   * Totals for `grams` of a food whose macros are given per 100 g.
   *
   * Rounded once, at the end, the way a label would read. Rounding each
   * field's per-gram value first and multiplying after drifts by enough to
   * matter over a day of entries.
   *
   * A non-finite or non-positive amount returns null rather than zeroes: a
   * zero nobody entered is worse than no entry at all, and the caller's job
   * is to refuse to save.
   */
  function scaleFrom100g(per100, grams) {
    if (!per100 || !isFinite(grams) || grams <= 0) return null;
    var factor = grams / 100;
    var out = {};
    FIELDS.forEach(function (field) {
      var value = Number(per100[field]);
      out[field] = Math.round((isFinite(value) ? value : 0) * factor);
    });
    DETAILS.forEach(function (field) {
      var value = detailValue(per100[field]);
      if (value != null) out[field] = roundDetail(field, value * factor);
    });
    return out;
  }

  /**
   * What a logged entry's amount reads as. Entries logged by weight show the
   * weight; older serving-based ones keep showing their multiplier, because
   * there is no honest way to turn a serving into grams after the fact. A drink
   * shows its volume, unless its name already says so (see `drinkName`).
   */
  function amountText(entry, unitKey) {
    if (!entry) return '';
    if (isDrink(entry)) {
      return nameCarriesAmount(entry) ? '' : drinkAmountText(entry.amountMl, unitKey);
    }
    var unit = UNITS[unitKey] || UNITS.g;
    if (entry.amountGrams == null) {
      return entry.servings === 1 ? '' : 'x' + trim(entry.servings);
    }
    return trim(unit.fromGrams(entry.amountGrams)) + ' ' + unit.abbreviation;
  }

  /* A drink's amount.
   *
   * A drink listed per 100 ml has no weight, so before `amountMl` its amount
   * lived only in its name ("Cola, 355 ml"). Now it is `amountMl` (BACKUP-FORMAT):
   * a number above 0, milliliters always, `servings` 1 and the figures the totals
   * for that volume, exactly as `amountGrams` is for a weight, and never beside
   * it. The name still ends in the amount as the person saw it, so a build that
   * does not know the field still shows what was poured. A drink logged before
   * this has no field and stays as it is. */

  var NAME_AMOUNT = /, (\d+(?:\.\d+)?) (ml|fl oz|g|oz)$/;

  /** Whether `entry` is a drink with a volume to correct: `amountMl` above 0,
   *  `servings` 1, no `amountGrams` (a weight, if both were there, wins). */
  function isDrink(entry) {
    return !!entry && !(Number(entry.amountGrams) > 0)
      && typeof entry.amountMl === 'number' && isFinite(entry.amountMl) && entry.amountMl > 0
      && (entry.servings == null || Number(entry.servings) === 1);
  }

  /** The amount an entry holds, in grams or milliliters, or 0 for neither. */
  function baseAmount(entry) {
    if (!entry) return 0;
    if (Number(entry.amountGrams) > 0) return Number(entry.amountGrams);
    return isDrink(entry) ? Number(entry.amountMl) : 0;
  }

  /** "250 ml" or "8.5 fl oz", per the person's setting. */
  function drinkAmountText(ml, unitKey) {
    var unit = DRINK_UNITS[unitKey] || DRINK_UNITS.g;
    return trim(unit.fromBase(ml)) + ' ' + unit.abbreviation;
  }

  /** `name` with the amount the way a drink is logged: "Cola, 250 ml". */
  function drinkName(name, ml, unitKey) {
    return String(name) + ', ' + drinkAmountText(ml, unitKey);
  }

  /** A name without one trailing amount: ", 250 ml", ", 8.5 fl oz", ", 40 g" or ", 1.4 oz". */
  function stripAmount(name) {
    return String(name).replace(NAME_AMOUNT, '');
  }

  /** Whether a name already ends in the entry's own amount -- a drink's volume
   *  or a weighed food's weight, in either unit of that kind and to the one
   *  decimal the apps write it at. A size that is not the amount ("Bar, 60 g"
   *  eaten as 30 g) is part of the name. */
  function nameCarriesAmount(entry) {
    var m = NAME_AMOUNT.exec(String(entry.name == null ? '' : entry.name));
    var base = baseAmount(entry);
    if (!m || !(base > 0)) return false;
    var volume = m[2] === 'ml' || m[2] === 'fl oz';
    if (volume !== isDrink(entry)) return false;
    var size = m[2] === 'fl oz' ? ML_PER_FLUID_OUNCE : m[2] === 'oz' ? GRAMS_PER_OUNCE : 1;
    return Math.abs(Number(m[1]) * size - base) <= 0.05 * size + 1e-6;
  }

  /** The name an edit saves. `typed` is the name field, which openFoodEdit shows
   *  without the amount; `amount` is the new grams or milliliters. Where the
   *  entry's name ended in its amount, the new one is written back, in the
   *  person's unit. An untouched name and amount give the name back as it was. */
  function savedName(entry, typed, amount, unitKey) {
    if (!nameCarriesAmount(entry)) return typed;
    if (typed === stripAmount(entry.name) && Math.abs(amount - baseAmount(entry)) < 1e-9) {
      return String(entry.name);
    }
    if (isDrink(entry)) return drinkName(typed, amount, unitKey);
    var unit = UNITS[unitKey] || UNITS.g;
    return typed + ', ' + trim(unit.fromGrams(amount)) + ' ' + unit.abbreviation;
  }

  /* Editing a logged entry.
   *
   * A weighed entry stores totals, and the form reads per 100 g, so opening
   * one for editing has to run the arithmetic backwards -- and the stored
   * totals are already rounded, so going back and forth is not exact. 175 g of
   * chicken at 125 kcal per 100 g is stored as 219; 219 back to per 100 g is
   * 125.1, shown as 125, which is 219 again here but is not always.
   *
   * So a field left as it was prefilled is scaled from the entry's own stored
   * total, never from the rounded per-100 g figure on screen: pressing Save on
   * an untouched entry changes nothing, and changing only the amount scales
   * each total by exactly the ratio of the weights. A field the person actually
   * changed is read as per 100 g, the same as the add form.
   *
   * Blank stays blank. A macro the entry never had -- fibre is the usual one,
   * from a food whose label did not say -- prefills blank and saves absent,
   * not as a zero nobody measured. A field that had a value and was cleared
   * saves as 0, which is what a blank means on the add form. Calories blank
   * refuses the save, also as the add form does.
   *
   * Saturated fat, sugar and sodium follow the same scaling, but blank always
   * saves absent: they are optional on the add form too, where blank means
   * "the label did not say", and a cleared one means the same.
   */

  function isNumber(value) {
    return value !== null && value !== undefined && value !== ''
      && isFinite(Number(value));
  }

  /** Per-100 g (per 100 ml, for a drink) values to prefill for a weighed entry,
   *  whole numbers the way the form reads them, null where the entry has no
   *  value. Null for an entry that was not logged by weight or volume. */
  function per100From(entry) {
    var amount = baseAmount(entry);
    if (!(amount > 0)) return null;
    var out = {};
    FIELDS.forEach(function (field) {
      out[field] = isNumber(entry[field])
        ? Math.round(Number(entry[field]) * 100 / amount)
        : null;
    });
    // Only the details the entry has: an absent one is absent here too, and
    // the form treats a missing key as blank.
    DETAILS.forEach(function (field) {
      var stored = detailValue(entry[field]);
      if (stored != null) out[field] = roundDetail(field, stored * 100 / amount);
    });
    return out;
  }

  /** The macro fields to write back for a weighed entry, or a drink with its
   *  volume (`grams` is then milliliters: the arithmetic is the same). `typed`
   *  holds the form's per-100 values, null where blank. Null when the save must
   *  be refused. */
  function editWeighed(entry, typed, grams) {
    var before = per100From(entry);
    if (!before || !typed || typed.calories == null
        || !isFinite(grams) || grams <= 0) return null;
    var ratio = grams / baseAmount(entry);
    var out = {};
    FIELDS.forEach(function (field) {
      var value = typed[field];
      var stored = entry[field];
      if (value == null) {
        out[field] = isNumber(stored) ? 0 : stored;
      } else if (isNumber(stored) && value === before[field]) {
        out[field] = Math.round(Number(stored) * ratio);
      } else {
        out[field] = Math.round(value * grams / 100);
      }
    });
    DETAILS.forEach(function (field) {
      var value = detailValue(typed[field]);
      var stored = detailValue(entry[field]);
      // A cleared value is written as undefined, not left out: the caller
      // spreads this over the entry, and a missing key would keep it.
      if (value == null) { if (entry[field] !== undefined) out[field] = undefined; }
      else if (stored != null && value === before[field]) out[field] = roundDetail(field, stored * ratio);
      else out[field] = roundDetail(field, value * grams / 100);
    });
    return out;
  }

  /** The amount an edit form's amount means, in grams or (for a drink)
   *  milliliters, through `unit`'s `toBase`/`fromBase`. Amounts show at one
   *  decimal, so 350 g reads as 12.3 oz, and 12.3 oz is 348.7 g: an ounce
   *  user who opens an entry and saves it untouched would quietly lose two
   *  calories. So while the amount still reads exactly as the entry's own
   *  amount would in that unit, it IS the entry's amount. Null when the text
   *  is not a positive number. */
  function editedAmount(entry, text, unit) {
    var entered = parseFloat(text);
    if (!isFinite(entered) || entered <= 0) return null;
    var stored = baseAmount(entry);
    if (stored > 0 && String(text).trim() === trim(unit.fromBase(stored))) return stored;
    return unit.toBase(entered);
  }

  /** The weight an edit form's amount means, in grams. */
  function editedGrams(entry, text, unitKey) {
    var unit = UNITS[unitKey] || UNITS.g;
    return editedAmount(entry, text, { toBase: unit.toGrams, fromBase: unit.fromGrams });
  }

  /** The volume an edit form's amount means, in milliliters. */
  function editedMilliliters(entry, text, unitKey) {
    return editedAmount(entry, text, DRINK_UNITS[unitKey] || DRINK_UNITS.g);
  }

  /** The same for an older serving-based entry, whose fields are already per
   *  serving and whose amount is a count of servings, not a weight. Nothing
   *  is converted; there is no honest way to turn a serving into grams. */
  function editServings(entry, typed, servings) {
    if (!entry || !typed || typed.calories == null
        || !isFinite(servings) || servings <= 0) return null;
    var out = { servings: servings };
    FIELDS.forEach(function (field) {
      var value = typed[field];
      var stored = entry[field];
      if (value == null) out[field] = isNumber(stored) ? 0 : stored;
      else out[field] = value;
    });
    DETAILS.forEach(function (field) {
      var value = detailValue(typed[field]);
      if (value != null) out[field] = value;
      else if (entry[field] !== undefined) out[field] = undefined;
    });
    return out;
  }

  /** One decimal at most, and never a trailing ".0". */
  function trim(value) {
    var n = Number(value);
    if (!isFinite(n)) return '0';
    var rounded = Math.round(n * 10) / 10;
    return String(rounded);
  }

  global.FoodAmount = {
    GRAMS_PER_OUNCE: GRAMS_PER_OUNCE,
    ML_PER_FLUID_OUNCE: ML_PER_FLUID_OUNCE,
    UNITS: UNITS,
    DRINK_UNITS: DRINK_UNITS,
    FIELDS: FIELDS,
    DETAILS: DETAILS,
    scaleFrom100g: scaleFrom100g,
    amountText: amountText,
    per100From: per100From,
    editWeighed: editWeighed,
    editedGrams: editedGrams,
    editedMilliliters: editedMilliliters,
    isDrink: isDrink,
    baseAmount: baseAmount,
    drinkAmountText: drinkAmountText,
    drinkName: drinkName,
    stripAmount: stripAmount,
    nameCarriesAmount: nameCarriesAmount,
    savedName: savedName,
    editServings: editServings,
    trim: trim,
  };
})(typeof window !== 'undefined' ? window : globalThis);
