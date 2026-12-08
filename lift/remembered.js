/* Foods the person entered once against a barcode, so the next lookup finds
 * them. The person's answer beats the food database. The stored shape is the
 * backup's `data.rememberedBarcodes[]` (coach/BACKUP-FORMAT.md), the same rules
 * as LIFT for Android and iPhone. Never part of a share to a coach.
 */
(function (global) {
  'use strict';

  var MAX_DATE_MS = 8.64e15;
  var REQUIRED = ['calories', 'proteinG', 'carbsG', 'fatG'];
  var OPTIONAL = ['fiberG', 'saturatedFatG', 'sugarG', 'sodiumMg'];

  var amount = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? v : null; };
  var date = function (v) {
    return typeof v === 'number' && isFinite(v) && Math.abs(v) <= MAX_DATE_MS ? Math.trunc(v) : null;
  };
  var words = function (v) { return typeof v === 'string' ? v.trim() : ''; };

  /** One food, or null for a row that cannot be one. */
  function read(row) {
    if (!row || typeof row !== 'object' || typeof row.code !== 'string') return null;
    if (!global.LiftBarcode.checksOut(row.code) || !words(row.name)) return null;
    var per = row.per100g;
    if (!per || typeof per !== 'object') return null;
    var per100g = {};
    for (var i = 0; i < REQUIRED.length; i++) {
      var needed = amount(per[REQUIRED[i]]);
      if (needed === null) return null;
      per100g[REQUIRED[i]] = needed;
    }
    OPTIONAL.forEach(function (k) { if (amount(per[k]) !== null) per100g[k] = per[k]; });

    var food = { code: row.code.replace(/^0+/, ''), name: words(row.name), per100g: per100g };
    if (words(row.brand)) food.brand = words(row.brand);
    if (amount(row.servingGrams)) food.servingGrams = row.servingGrams;
    var updated = date(row.updatedAt);
    var remembered = date(row.rememberedAt);
    food.rememberedAt = remembered !== null ? remembered : (updated !== null ? updated : 0);
    food.updatedAt = updated !== null ? updated : 0;
    return food;
  }

  function rows(list) {
    return Array.isArray(list) ? list.map(read).filter(Boolean) : [];
  }

  function find(foods, code) {
    return foods.find(function (f) { return f.code === code; }) || null;
  }

  var forget = function (foods, code) {
    return foods.filter(function (f) { return f.code !== code; });
  };

  /** By code, newest `updatedAt` wins, a tie keeps the device's. */
  function merge(device, file) {
    var byCode = new Map(device.map(function (f) { return [f.code, f]; }));
    file.forEach(function (f) {
      var held = byCode.get(f.code);
      if (!held || f.updatedAt > held.updatedAt) byCode.set(f.code, f);
    });
    return Array.from(byCode.values());
  }

  /** Adds or corrects one. A held brand and serving stay with it. */
  function remember(foods, food) {
    var held = find(foods, food.code);
    var next = { code: food.code, name: words(food.name), per100g: food.per100g };
    var brand = held && held.brand;
    var serving = (held && held.servingGrams) || food.servingGrams;
    if (brand) next.brand = brand;
    if (serving) next.servingGrams = serving;
    next.rememberedAt = held ? held.rememberedAt : food.now;
    next.updatedAt = food.now;
    var valid = read(next);
    return valid ? forget(foods, food.code).concat([valid]) : foods;
  }

  global.LiftRemembered = { rows: rows, find: find, forget: forget, merge: merge, remember: remember };
})(typeof window !== 'undefined' ? window : globalThis);
