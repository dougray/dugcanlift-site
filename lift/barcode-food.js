/* What a food found by its barcode means on screen and in the log. Pure, so
 * node tests it; app.js draws it. The same rules as LIFT for Android.
 */
(function (global) {
  'use strict';

  var ML_PER_FLUID_OUNCE = 29.5735295625;

  /** What an amount is typed in: weight for food, volume for a drink listed
   *  per 100 ml. "Base" is grams or milliliters. Follows the grams/ounces
   *  setting. */
  function unit(unitKey, perMilliliter) {
    if (!perMilliliter) {
      var weight = global.FoodAmount.UNITS[unitKey] || global.FoodAmount.UNITS.g;
      return { abbreviation: weight.abbreviation, toBase: weight.toGrams, fromBase: weight.fromGrams };
    }
    var size = unitKey === 'oz' ? ML_PER_FLUID_OUNCE : 1;
    return {
      abbreviation: unitKey === 'oz' ? 'fl oz' : 'ml',
      toBase: function (v) { return v * size; },
      fromBase: function (ml) { return ml / size; },
    };
  }

  /** The log entry for `amount` grams or milliliters, without its id, date or
   *  meal. A drink has no weight to record, so its amount lives in the name
   *  and the macros are the totals for one serving of what was poured. */
  function entry(food) {
    var totals = global.FoodAmount.scaleFrom100g(food.per100, food.amount);
    if (!totals) return null;
    var out = { name: food.name, servings: 1 };
    if (food.perMilliliter) {
      var u = unit(food.unitKey, true);
      out.name += ', ' + global.FoodAmount.trim(u.fromBase(food.amount)) + ' ' + u.abbreviation;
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
