/* What a food found by its barcode means on screen and in the log. Pure, so
 * node tests it; app.js draws it. The same rules as LIFT for Android.
 */
(function (global) {
  'use strict';

  /** What an amount is typed in: weight for food, volume for a drink listed
   *  per 100 ml. "Base" is grams or milliliters. Follows the grams/ounces
   *  setting. */
  function unit(unitKey, perMilliliter) {
    if (!perMilliliter) {
      var weight = global.FoodAmount.UNITS[unitKey] || global.FoodAmount.UNITS.g;
      return { abbreviation: weight.abbreviation, toBase: weight.toGrams, fromBase: weight.fromGrams };
    }
    var drink = global.FoodAmount.DRINK_UNITS[unitKey] || global.FoodAmount.DRINK_UNITS.g;
    return { abbreviation: drink.abbreviation, toBase: drink.toBase, fromBase: drink.fromBase };
  }

  /** The log entry for `amount` grams or milliliters, without its id, date or
   *  meal. A drink has no weight to record, so its volume is `amountMl` -- the
   *  macros are the totals for it, `servings` 1, as a weighed entry's are for its
   *  grams -- and the name still ends in it ("Cola, 355 ml"), as the person saw
   *  it, so a build that does not know the field still reads what was poured. */
  function entry(food) {
    var totals = global.FoodAmount.scaleFrom100g(food.per100, food.amount);
    if (!totals) return null;
    var out = { name: food.name, servings: 1 };
    if (food.perMilliliter) {
      out.name = global.FoodAmount.drinkName(food.name, food.amount, food.unitKey);
      out.amountMl = food.amount;
    } else {
      out.amountGrams = food.amount;
    }
    return Object.assign(out, totals);
  }

  /** What can be remembered from the typed fields, or null while one of the
   *  four required macros is missing. A blank optional one is left out. */
  function per100FromTyped(typed) {
    var usable = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };
    var required = ['calories', 'proteinG', 'carbsG', 'fatG'];
    if (!required.every(function (k) { return usable(typed[k]); })) return null;
    var out = {};
    required.concat(['fiberG', 'saturatedFatG', 'sugarG', 'sodiumMg']).forEach(function (k) {
      if (usable(typed[k])) out[k] = typed[k];
    });
    return out;
  }

  var displayName = function (name, brand) { return brand ? name + ' (' + brand + ')' : name; };

  /** "October 2026", from the database's release date. */
  function month(released, locale) {
    return new Date(released + 'T00:00:00Z').toLocaleDateString(locale,
      { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  global.LiftBarcodeFood = {
    unit: unit, entry: entry, per100FromTyped: per100FromTyped, displayName: displayName, month: month,
  };
})(typeof window !== 'undefined' ? window : globalThis);
