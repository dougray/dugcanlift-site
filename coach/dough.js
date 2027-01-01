/* The Dough tool, and the plain text of a recipe and a shopping list.
 *
 * A port of dugcanlift-kit's data/dough-reference.mjs and
 * cook-text-reference.mjs, the rules every Cook build is checked against
 * through the kit's three shared fixtures (copied unchanged into fixtures/:
 * dough-cases.json, recipe-text-cases.json, shopping-text-cases.json). The
 * Swift and Kotlin kits and LIFT web hold the same rules; change them in every
 * build or in none. Spec: LIFT superproject
 * docs/superpowers/specs/2026-11-13-dough-and-shopping-list-design.md,
 * sections 1.5 and 2.
 *
 * Baker's percentages: flour is 100%, and every other row is its weight as a
 * percentage of the flour's. The total T = pieces x piece grams is the only
 * mass input, and it stays fixed when the yeast changes: yeast is in the
 * divisor, so flour and water move a few grams instead.
 *
 *   flour = T / (1 + (hydration + salt + oil + sugar + yeast) / 100)
 *
 * Rounded once, last, half away from zero on the value's shortest decimal
 * string, so Swift, Kotlin and JavaScript round an exact binary tie the same
 * way. Grams are canonical; ounces are only ever shown.
 *
 * No DOM here, so dough.test.mjs pins every string a coach reads; app.js only
 * draws them.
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

  var GRAMS_PER_OUNCE = 28.349523125;

  // The same sentinel parser.js groups a unitless line under ("2 eggs"). Kept
  // here too so this file loads on its own in the tests.
  var COUNT_UNIT = '\u0000count';

  /* The kit's table, copied from fixtures/dough-cases.json, which
   * dough.test.mjs checks it against. Seed values, not advice: the app does
   * the arithmetic on what the coach chose. */
  var STYLES = [
    { id: 'neapolitan', name: 'Neapolitan', pizza: true, hydration: 62, salt: 2.8, oil: 0, sugar: 0,
      yeast: 0.3, gramsPerSquareInch: 2.2, defaultPieces: 4, defaultDiameter: 12, defaultPieceGrams: 249 },
    { id: 'newYork', name: 'New York', pizza: true, hydration: 62, salt: 2.5, oil: 3, sugar: 2,
      yeast: 0.5, gramsPerSquareInch: 2.5, defaultPieces: 3, defaultDiameter: 16, defaultPieceGrams: 503 },
    { id: 'thinCrispy', name: 'Thin and crispy', pizza: true, hydration: 55, salt: 2, oil: 3, sugar: 1,
      yeast: 0.6, gramsPerSquareInch: 1.8, defaultPieces: 4, defaultDiameter: 12, defaultPieceGrams: 204 },
    { id: 'pan', name: 'Pan / Sicilian', pizza: false, hydration: 72, salt: 2.2, oil: 4, sugar: 0,
      yeast: 0.7, gramsPerSquareInch: null, defaultPieces: 1, defaultDiameter: null, defaultPieceGrams: 900 },
    { id: 'loaf', name: 'Sandwich loaf', pizza: false, hydration: 65, salt: 2, oil: 3, sugar: 4,
      yeast: 1, gramsPerSquareInch: null, defaultPieces: 1, defaultDiameter: null, defaultPieceGrams: 900 },
  ];

  var DIAMETERS = [10, 12, 14, 16, 18];

  var YEAST_TYPES = [
    { id: 'instant', name: 'Instant dry yeast', ingredient: 'instant dry yeast', factor: 1 },
    { id: 'activeDry', name: 'Active dry yeast', ingredient: 'active dry yeast', factor: 1.25 },
    { id: 'fresh', name: 'Fresh yeast', ingredient: 'fresh yeast', factor: 3 },
  ];

  var FERMENTATIONS = [
    { id: 'sameDay', name: 'Same day', factor: 1,
      line: 'Fermentation: same day, about 8 hours',
      step: 'Cover and leave at room temperature for about 8 hours.' },
    { id: 'overnight', name: 'Overnight', factor: 0.5,
      line: 'Fermentation: overnight in the fridge, about 24 hours',
      step: 'Cover and refrigerate for about 24 hours, then let it come to room temperature.' },
    { id: 'coldMulti', name: 'Two to three days', factor: 0.25,
      line: 'Fermentation: in the fridge for two to three days',
      step: 'Cover and refrigerate for two to three days, then let it come to room temperature.' },
  ];

  var STEPS = {
    mix: 'Mix the flour and water until no dry flour is left, then rest for 20 minutes.',
    knead: 'Add the rest of the ingredients and knead until smooth.',
    divide: 'Divide into {n} pieces and shape each one.',
    divideOne: 'Shape the dough.',
    bake: 'Shape and bake.',
  };

  var PERCENT_KEYS = ['hydration', 'salt', 'oil', 'sugar', 'yeast'];
  var MIN_PIECES = 1;
  var MAX_PIECES = 24;

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    throw new Error('no entry with id ' + JSON.stringify(id));
  }

  /* Half away from zero on the value's shortest decimal string, trailing
   * zeros dropped: "2.8", "100", "0". String(v) is that shortest string in
   * JavaScript, which is why this works on text and not on the binary value. */
  function roundText(value, places) {
    if (!isFinite(value)) throw new Error('not a finite number: ' + value);
    var negative = value < 0;
    var s = String(Math.abs(value));
    if (/e/i.test(s)) {
      // Only a tiny or huge value reaches here; expand it without inventing digits.
      var parts = s.split(/e/i);
      var exp = Number(parts[1]);
      var m = parts[0].split('.');
      var digits = m[0] + (m[1] || '');
      var point = m[0].length + exp;
      s = point <= 0 ? '0.' + '0'.repeat(-point) + digits
        : point >= digits.length ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
    }
    var split = s.split('.');
    var intPart = split[0];
    var fracPart = split[1] || '';
    var scaled = BigInt(intPart + fracPart.slice(0, places).padEnd(places, '0'));
    if ((fracPart[places] || '0') >= '5') scaled += BigInt(1);
    var text = scaled.toString().padStart(places + 1, '0');
    if (places > 0) {
      text = text.slice(0, text.length - places) + '.' + text.slice(text.length - places);
      text = text.replace(/0+$/, '').replace(/\.$/, '');
    }
    if (negative && text !== '0') text = '-' + text;
    return text;
  }

  /* "1545" -> "1,545". A comma in every locale, so the shared text is the
   * same wherever it is read. Saved recipe lines never come through here. */
  function grouped(text) {
    var split = text.split('.');
    var sign = split[0].charAt(0) === '-' ? '-' : '';
    var digits = sign ? split[0].slice(1) : split[0];
    return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      + (split.length > 1 ? '.' + split[1] : '');
  }

  function gramsFromOunces(oz) { return oz * GRAMS_PER_OUNCE; }
  function ouncesFromGrams(g) { return g / GRAMS_PER_OUNCE; }

  /* "958 g", "4.6 g" (yeast to a tenth), "33.79 oz", and "<0.01 oz" for a
   * real amount too small to show, never "0 oz". */
  function amountText(grams, unit, isYeast) {
    if (unit === 'oz') {
      var text = roundText(ouncesFromGrams(grams), 2);
      if (text === '0' && grams > 0) return '<0.01 oz';
      return grouped(text) + ' oz';
    }
    return grouped(roundText(grams, isYeast ? 1 : 0)) + ' g';
  }

  function percentText(percent, isYeast) {
    return roundText(percent, isYeast ? 2 : 1) + '%';
  }

  /* The style's percentages with its instant, same-day yeast converted:
   * (style yeast x type factor) x fermentation factor, in that order, because
   * floating-point multiplication is not associative. Edited percents replace
   * all five, yeast included. */
  function effectivePercents(input) {
    if (input.percents) {
      var copy = {};
      PERCENT_KEYS.forEach(function (k) { copy[k] = input.percents[k]; });
      return copy;
    }
    var style = byId(STYLES, input.style);
    return {
      hydration: style.hydration,
      salt: style.salt,
      oil: style.oil,
      sugar: style.sugar,
      yeast: convertedYeast(input.style, input.yeastType, input.fermentation),
    };
  }

  function convertedYeast(styleId, yeastTypeId, fermentationId) {
    return byId(STYLES, styleId).yeast * byId(YEAST_TYPES, yeastTypeId).factor
      * byId(FERMENTATIONS, fermentationId).factor;
  }

  /* The five "Edit percentages" fields read as numbers. Blank reads as 0, and
   * so does anything that is not a number or is below 0, so a cleared field
   * can never give NaN or a negative row. */
  function percentsFromFields(fields) {
    var out = {};
    PERCENT_KEYS.forEach(function (k) {
      var raw = fields && fields[k] != null ? String(fields[k]).trim() : '';
      var v = raw === '' ? 0 : Number(raw);
      out[k] = isFinite(v) && v > 0 ? v : 0;
    });
    return out;
  }

  function totalGrams(input) { return input.pieces * input.pieceGrams; }

  /* Unrounded rows: flour, water, salt, yeast, then olive oil and sugar only
   * above 0. */
  function rows(input) {
    var p = effectivePercents(input);
    var type = byId(YEAST_TYPES, input.yeastType);
    var divisor = 1 + (p.hydration + p.salt + p.oil + p.sugar + p.yeast) / 100;
    var flour = totalGrams(input) / divisor;
    var row = function (name, ingredient, percent, isYeast) {
      return { name: name, ingredient: ingredient, grams: flour * percent / 100, percent: percent,
        isYeast: !!isYeast };
    };
    var out = [
      // `name` is what a person reads; `ingredient` is the line Save writes,
      // which parseIngredient reads and the food lookup matches, so it stays.
      { name: t('Flour'), ingredient: 'bread flour', grams: flour, percent: 100, isYeast: false },
      row(t('Water'), 'water', p.hydration),
      row(t('Salt'), 'salt', p.salt),
      row(t(type.name), type.ingredient, p.yeast, true),
    ];
    if (p.oil > 0) out.push(row(t('Olive oil'), 'olive oil', p.oil));
    if (p.sugar > 0) out.push(row(t('Sugar'), 'sugar', p.sugar));
    return out;
  }

  /* "6 pieces · 425 g each · 2,550 g of dough", in the coach's unit. */
  function summary(input, unit) {
    return tn(input.pieces, '{n} piece · {each} each · {total} of dough',
      '{n} pieces · {each} each · {total} of dough', {
        each: amountText(input.pieceGrams, unit, false),
        total: amountText(totalGrams(input), unit, false),
      });
  }

  /* "Neapolitan dough, 6 × 425 g". */
  function recipeTitle(input, unit) {
    return t('{style} dough, {pieces} × {weight}', {
      style: t(byId(STYLES, input.style).name), pieces: input.pieces,
      weight: amountText(input.pieceGrams, unit, false),
    });
  }

  /* The Share and Print text: title, summary, a row a line, the fermentation.
   * No trailing newline. */
  function text(input, unit) {
    var lines = [recipeTitle(input, unit), summary(input, unit)];
    rows(input).forEach(function (r) {
      lines.push(r.name + ' ' + amountText(r.grams, unit, r.isYeast) + ' · ' + percentText(r.percent, r.isYeast));
    });
    lines.push(t(byId(FERMENTATIONS, input.fermentation).line));
    return lines.join('\n');
  }

  /* Grams always, with no grouping: these are the lines parseIngredient reads
   * back on Save, and "1,545 g" would read as 1. A row that rounds to nothing
   * is left out rather than saved as "0 g water". */
  function recipeLines(input) {
    var out = [];
    rows(input).forEach(function (r) {
      var n = roundText(r.grams, r.isYeast ? 1 : 0);
      if (n !== '0') out.push(n + ' g ' + r.ingredient);
    });
    return out;
  }

  function steps(input) {
    return [
      t(STEPS.mix),
      t(STEPS.knead),
      input.pieces === 1 ? t(STEPS.divideOne) : t(STEPS.divide, { n: String(input.pieces) }),
      t(byId(FERMENTATIONS, input.fermentation).step),
      t(STEPS.bake),
    ];
  }

  /* gramsPerSquareInch x the area of the round, to the gram. */
  function suggestedPieceGrams(style, diameter) {
    return Number(roundText(style.gramsPerSquareInch * Math.PI * Math.pow(diameter / 2, 2), 0));
  }

  /* What a fresh Dough section starts from, or a style change resets to. */
  function defaultInput(styleId, yeastType, fermentation) {
    var style = byId(STYLES, styleId || 'neapolitan');
    return {
      style: style.id,
      pieces: style.defaultPieces,
      pieceGrams: style.defaultPieceGrams,
      diameter: style.defaultDiameter,
      yeastType: yeastType || 'instant',
      fermentation: fermentation || 'sameDay',
      percents: null,
    };
  }

  /* The recipe Save as recipe writes: an ordinary recipe in every way, its
   * lines parsed by the same parseIngredient the editor's Save uses, and no
   * nutrition until the coach costs it. */
  function recipeBody(input, unit, parse) {
    return {
      name: recipeTitle(input, unit),
      servings: input.pieces,
      ingredients: recipeLines(input).map(parse),
      steps: steps(input),
      nutritionPerServing: null,
      totalWeightGrams: totalGrams(input),
    };
  }

  /* ---------------- recipe and shopping list text ---------------- */

  // CookFormat.trimmed's twin, as parser.js's trimNum is: "4", "2.5".
  function trimmed(v) {
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  }
  function servingsLabel(v) { return tn(v, '{n} serving', '{n} servings', { n: trimmed(v) }); }

  // The all-zero "macros not set" shape, or a missing figure, prints nothing.
  function macrosSet(m) {
    if (!m) return false;
    var four = [m.calories, m.proteinG, m.carbsG, m.fatG];
    return four.every(function (v) { return typeof v === 'number' && isFinite(v); })
      && four.some(function (v) { return v !== 0; });
  }

  /* Title, servings, the ingredients as written, numbered steps, and the
   * per-serving macros when the recipe has them. An empty section is left
   * out. No trailing newline. */
  function recipeText(recipe) {
    var out = [recipe.title, servingsLabel(recipe.servings)];
    var ingredients = recipe.ingredients || [];
    var steps = recipe.steps || [];
    if (ingredients.length) {
      out.push('', t('Ingredients'));
      ingredients.forEach(function (i) { out.push('- ' + i); });
    }
    if (steps.length) {
      out.push('', t('Steps'));
      steps.forEach(function (s, i) { out.push((i + 1) + '. ' + s); });
    }
    var m = recipe.perServing;
    if (macrosSet(m)) {
      var n = function (v) { return roundText(v, 0); };
      out.push('', t('Per serving: {kcal} kcal, {protein} g protein, {carbs} g carbs, {fat} g fat', {
        kcal: n(m.calories), protein: n(m.proteinG), carbs: n(m.carbsG), fat: n(m.fatG),
      }));
    }
    return out.join('\n');
  }

  /* A stored Coach recipe as recipeText reads it: the lines as the coach
   * wrote them, not as the parser read them. */
  function storedRecipeText(r) {
    return recipeText({
      title: r.name,
      servings: r.servings,
      ingredients: (r.ingredients || []).map(function (i) { return i.rawText; }),
      steps: r.steps || [],
      perServing: r.nutritionPerServing || null,
    });
  }

  /* Two decimals, half-up on the shortest decimal string, a count bare,
   * units sorted, " + " between: the kit's ShoppingAmountFormat. */
  function amountsLabel(amounts) {
    return Object.keys(amounts).sort().map(function (unit) {
      var v = roundText(amounts[unit], 2);
      return unit === COUNT_UNIT ? v : v + ' ' + unit;
    }).join(' + ');
  }

  /* Trimmed and lowercased: how a line's unparsed text is compared with its
   * own name. Unparsed text that only repeats the name is not printed again
   * -- a line that never parsed is named by its raw text, and "salt to taste,
   * salt to taste" says nothing twice. The kit's ShoppingListText.folded;
   * shopping.js's addedItemText and detail drop the same repeats. */
  function folded(text) {
    return String(text == null ? '' : text).trim().toLowerCase();
  }

  /* A line's unparsed text without the entries that repeat its name. */
  function unparsedBesidesName(name, unparsed) {
    var own = folded(name);
    return (unparsed || []).filter(function (u) { return folded(u) !== own; });
  }

  /* The shopping list as text. With grouped off there are no headings and no
   * indent; an empty section is skipped. */
  function shoppingListText(sections, isGrouped) {
    var out = [t('Shopping list')];
    var indent = isGrouped ? '  ' : '';
    (sections || []).forEach(function (section) {
      if (!section.lines.length) return;
      if (isGrouped) out.push(t(section.aisle));
      section.lines.forEach(function (line) {
        var parts = [];
        if (Object.keys(line.amounts || {}).length) parts.push(amountsLabel(line.amounts));
        unparsedBesidesName(line.name, line.unparsed).forEach(function (u) { parts.push(u); });
        var tail = parts.join(' + ');
        out.push(indent + '[' + (line.checked ? 'x' : ' ') + '] ' + line.name + (tail ? ', ' + tail : ''));
        if (line.note) out.push(indent + '    ' + t('note: {note}', { note: line.note }));
      });
    });
    return out.join('\n');
  }

  /* ---------------- recipe search ---------------- */

  /* Case-insensitive substring on the title or any ingredient as written. No
   * ranking and no fuzzy match: the list is the coach's own, and their own
   * words are what they search for. A blank query matches everything. */
  function recipeMatches(recipe, query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    if (String(recipe.name || '').toLowerCase().indexOf(q) >= 0) return true;
    return (recipe.ingredients || []).some(function (i) {
      return String((i && i.rawText) || '').toLowerCase().indexOf(q) >= 0;
    });
  }

  global.CoachDough = {
    GRAMS_PER_OUNCE: GRAMS_PER_OUNCE,
    COUNT_UNIT: COUNT_UNIT,
    STYLES: STYLES,
    DIAMETERS: DIAMETERS,
    YEAST_TYPES: YEAST_TYPES,
    FERMENTATIONS: FERMENTATIONS,
    STEPS: STEPS,
    PERCENT_KEYS: PERCENT_KEYS,
    MIN_PIECES: MIN_PIECES,
    MAX_PIECES: MAX_PIECES,
    style: function (id) { return byId(STYLES, id); },
    roundText: roundText,
    grouped: grouped,
    gramsFromOunces: gramsFromOunces,
    ouncesFromGrams: ouncesFromGrams,
    amountText: amountText,
    percentText: percentText,
    effectivePercents: effectivePercents,
    convertedYeast: convertedYeast,
    percentsFromFields: percentsFromFields,
    totalGrams: totalGrams,
    rows: rows,
    summary: summary,
    recipeTitle: recipeTitle,
    text: text,
    recipeLines: recipeLines,
    steps: steps,
    suggestedPieceGrams: suggestedPieceGrams,
    defaultInput: defaultInput,
    recipeBody: recipeBody,
    servingsLabel: servingsLabel,
    recipeText: recipeText,
    storedRecipeText: storedRecipeText,
    amountsLabel: amountsLabel,
    unparsedBesidesName: unparsedBesidesName,
    shoppingListText: shoppingListText,
    recipeMatches: recipeMatches,
  };
})(typeof window !== 'undefined' ? window : globalThis);
