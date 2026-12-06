/* The Dough tool's maths and words, and the plain-text forms of a recipe and
 * a shopping list (Share and Print).
 *
 * A port of dugcanlift-kit's data/dough-reference.mjs and
 * cook-text-reference.mjs, the rules every Cook build is checked against.
 * dough.test.mjs runs every case in fixtures/dough-cases.json,
 * recipe-text-cases.json and shopping-text-cases.json through this file, so a
 * gram that differs from LIFT iPhone or Coach Android fails here rather than
 * in someone's kitchen. Spec: LIFT superproject,
 * docs/superpowers/specs/2026-11-13-dough-and-shopping-list-design.md
 * sections 1.5 and 2.
 *
 * Plain globals, as foods.js is. Every name starts with `dough` or names the
 * text it writes, because app.js declares `servingsLabel`, `amountsLabel` and
 * `trimNum` itself and a second top-level declaration would stop it loading.
 */

/* Words on screen go through i18n.js's LiftI18n; without it (the node tests)
 * English. The table's own words (a style's name, a step) are their own keys,
 * so the saved text, the fixtures and the English screen are unchanged. */
const doughT = (s, v) => (typeof LiftI18n !== 'undefined' ? LiftI18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? String(v[k]) : m)));
const doughTn = (one, other, n, v) => (typeof LiftI18n !== 'undefined' ? LiftI18n.tn(one, other, n, v)
  : doughT(n === 1 ? one : other, Object.assign({ count: n }, v)));

const DOUGH_GRAMS_PER_OUNCE = 28.349523125;

/* The shared table, copied from fixtures/dough-cases.json. dough.test.mjs
 * holds it equal to the fixture's, so an edit here alone fails. */
const DOUGH_STYLES = [
  { id: 'neapolitan', name: 'Neapolitan', pizza: true, hydration: 62, salt: 2.8, oil: 0, sugar: 0, yeast: 0.3,
    gramsPerSquareInch: 2.2, defaultPieces: 4, defaultDiameter: 12, defaultPieceGrams: 249 },
  { id: 'newYork', name: 'New York', pizza: true, hydration: 62, salt: 2.5, oil: 3, sugar: 2, yeast: 0.5,
    gramsPerSquareInch: 2.5, defaultPieces: 3, defaultDiameter: 16, defaultPieceGrams: 503 },
  { id: 'thinCrispy', name: 'Thin and crispy', pizza: true, hydration: 55, salt: 2, oil: 3, sugar: 1, yeast: 0.6,
    gramsPerSquareInch: 1.8, defaultPieces: 4, defaultDiameter: 12, defaultPieceGrams: 204 },
  { id: 'pan', name: 'Pan / Sicilian', pizza: false, hydration: 72, salt: 2.2, oil: 4, sugar: 0, yeast: 0.7,
    gramsPerSquareInch: null, defaultPieces: 1, defaultDiameter: null, defaultPieceGrams: 900 },
  { id: 'loaf', name: 'Sandwich loaf', pizza: false, hydration: 65, salt: 2, oil: 3, sugar: 4, yeast: 1,
    gramsPerSquareInch: null, defaultPieces: 1, defaultDiameter: null, defaultPieceGrams: 900 },
];

const DOUGH_DIAMETERS = [10, 12, 14, 16, 18];

const DOUGH_YEAST_TYPES = [
  { id: 'instant', name: 'Instant dry yeast', ingredient: 'instant dry yeast', factor: 1 },
  { id: 'activeDry', name: 'Active dry yeast', ingredient: 'active dry yeast', factor: 1.25 },
  { id: 'fresh', name: 'Fresh yeast', ingredient: 'fresh yeast', factor: 3 },
];

const DOUGH_FERMENTATIONS = [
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

const DOUGH_STEPS = {
  mix: 'Mix the flour and water until no dry flour is left, then rest for 20 minutes.',
  knead: 'Add the rest of the ingredients and knead until smooth.',
  divide: 'Divide into {n} pieces and shape each one.',
  divideOne: 'Shape the dough.',
  bake: 'Shape and bake.',
};

const DOUGH_MAX_PIECES = 24;

function doughById(list, id) {
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`no entry with id ${JSON.stringify(id)}`);
  return found;
}

/* Half away from zero on the value's shortest decimal string, trailing zeros
 * dropped ("2.8", "100", "0"). Rounding the string rather than the double is
 * what makes an exact binary tie (1.005) round the way Swift's Decimal and
 * Kotlin's BigDecimal do; Math.round(v * 100) would give 1, not 1.01. */
function doughRoundText(value, places) {
  if (!Number.isFinite(value)) throw new Error(`not a finite number: ${value}`);
  const negative = value < 0;
  let s = String(Math.abs(value));
  if (/e/i.test(s)) {
    // Only a tiny or huge value reaches here; expand it without inventing digits.
    const [mantissa, expText] = s.split(/e/i);
    const exp = Number(expText);
    const [mi, mf = ''] = mantissa.split('.');
    const digits = mi + mf;
    const point = mi.length + exp;
    s = point <= 0 ? '0.' + '0'.repeat(-point) + digits
      : point >= digits.length ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
  }
  const [intPart, fracPart = ''] = s.split('.');
  let scaled = BigInt(intPart + fracPart.slice(0, places).padEnd(places, '0'));
  if ((fracPart[places] ?? '0') >= '5') scaled += 1n;
  let text = scaled.toString().padStart(places + 1, '0');
  if (places > 0) {
    text = text.slice(0, text.length - places) + '.' + text.slice(text.length - places);
    text = text.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (negative && text !== '0') text = '-' + text;
  return text;
}

/* "1545" -> "1,545". A comma in every locale, so the shared text is the same
 * on every phone and the fixture can pin it. */
function doughGrouped(text) {
  const [i, f] = text.split('.');
  const sign = i.startsWith('-') ? '-' : '';
  const digits = sign ? i.slice(1) : i;
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f === undefined ? '' : '.' + f);
}

const doughGramsFromOunces = (oz) => oz * DOUGH_GRAMS_PER_OUNCE;
const doughOuncesFromGrams = (g) => g / DOUGH_GRAMS_PER_OUNCE;

/* Grams to 1 g (yeast 0.1 g), ounces to 0.01 oz. A pinch of yeast that rounds
 * to nothing in ounces says "<0.01 oz", never "0 oz": zero would read as
 * "leave it out". */
function doughAmountText(grams, unit, isYeast) {
  if (unit === 'oz') {
    const text = doughRoundText(doughOuncesFromGrams(grams), 2);
    if (text === '0' && grams > 0) return '<0.01 oz';
    return `${doughGrouped(text)} oz`;
  }
  return `${doughGrouped(doughRoundText(grams, isYeast ? 1 : 0))} g`;
}

function doughPercentText(percent, isYeast) {
  return `${doughRoundText(percent, isYeast ? 2 : 1)}%`;
}

/* The style's percentages with its yeast converted, multiplied in this order:
 * (style yeast x type factor) x fermentation factor. The order is part of the
 * rule, because floating-point multiplication is not associative. Edited
 * percents replace all five, yeast included. */
function doughEffectivePercents(input) {
  if (input.percents) return { ...input.percents };
  const style = doughById(DOUGH_STYLES, input.style);
  return {
    hydration: style.hydration,
    salt: style.salt,
    oil: style.oil,
    sugar: style.sugar,
    yeast: doughConvertedYeast(input.style, input.yeastType, input.fermentation),
  };
}

/* The style's yeast for a yeast type and fermentation: (style yeast x type
 * factor) x fermentation factor, in that order. */
function doughConvertedYeast(styleId, yeastTypeId, fermentationId) {
  return doughById(DOUGH_STYLES, styleId).yeast * doughById(DOUGH_YEAST_TYPES, yeastTypeId).factor
    * doughById(DOUGH_FERMENTATIONS, fermentationId).factor;
}

/* Edited percents after the yeast type or fermentation changes, `input`
 * carrying the new choice. Water, salt, oil and sugar keep their edits; the
 * yeast goes back to the style's figure converted for the new choice, never an
 * edited figure carried or scaled across, so every build gives the same yeast
 * for the same choices (Coach web's doughYeastChanged). Null stays null: an
 * unedited dough already follows the style. */
function doughYeastChanged(percents, input) {
  if (!percents) return null;
  return { ...percents, yeast: doughConvertedYeast(input.style, input.yeastType, input.fermentation) };
}

/* A percentage field as typed. Blank reads as 0 -- an oil row cleared to
 * nothing means no oil -- and so does anything that is not a number of zero
 * or more, so a field can never put NaN or a negative weight in the table. */
function doughPercentFromField(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (text === '') return 0;
  const v = Number(text);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/* The unrounded rows: flour, water, salt, yeast, then olive oil and sugar only
 * above 0. Flour is T / (1 + sum of the others / 100), so the dough weighs T
 * whatever the yeast: a change of yeast moves flour and water by a few grams. */
function doughRows(input) {
  const p = doughEffectivePercents(input);
  const type = doughById(DOUGH_YEAST_TYPES, input.yeastType);
  const total = input.pieces * input.pieceGrams;
  const divisor = 1 + (p.hydration + p.salt + p.oil + p.sugar + p.yeast) / 100;
  const flour = total / divisor;
  const row = (name, ingredient, percent, isYeast = false) =>
    ({ name, ingredient, grams: flour * percent / 100, percent, isYeast });
  const out = [
    { name: doughT('Flour'), ingredient: 'bread flour', grams: flour, percent: 100, isYeast: false },
    row(doughT('Water'), 'water', p.hydration),
    row(doughT('Salt'), 'salt', p.salt),
    row(doughT(type.name), type.ingredient, p.yeast, true),
  ];
  if (p.oil > 0) out.push(row(doughT('Olive oil'), 'olive oil', p.oil));
  if (p.sugar > 0) out.push(row(doughT('Sugar'), 'sugar', p.sugar));
  return out;
}

const doughTotalGrams = (input) => input.pieces * input.pieceGrams;

function doughSummary(input, unit) {
  return doughTn('{count} piece · {each} each · {total} of dough', '{count} pieces · {each} each · {total} of dough',
    input.pieces, { each: doughAmountText(input.pieceGrams, unit, false),
      total: doughAmountText(doughTotalGrams(input), unit, false) });
}

function doughRecipeTitle(input, unit) {
  const style = doughById(DOUGH_STYLES, input.style);
  return doughT('{style} dough, {pieces} × {weight}',
    { style: doughT(style.name), pieces: input.pieces, weight: doughAmountText(input.pieceGrams, unit, false) });
}

function doughText(input, unit) {
  const ferment = doughById(DOUGH_FERMENTATIONS, input.fermentation);
  return [
    doughRecipeTitle(input, unit),
    doughSummary(input, unit),
    ...doughRows(input).map((r) =>
      `${r.name} ${doughAmountText(r.grams, unit, r.isYeast)} · ${doughPercentText(r.percent, r.isYeast)}`),
    doughT(ferment.line),
  ].join('\n');
}

/* The saved recipe's lines: grams always, no digit grouping, in the shape
 * parseIngredient reads back -- "1545 g bread flour", never "1,545 g", which
 * it would read as 1. A row that rounds to nothing is left out rather than
 * saved as "0 g water". */
function doughRecipeLines(input) {
  return doughRows(input)
    .map((r) => ({ r, n: doughRoundText(r.grams, r.isYeast ? 1 : 0) }))
    .filter(({ n }) => n !== '0')
    .map(({ r, n }) => `${n} g ${r.ingredient}`);
}

function doughSteps(input) {
  const ferment = doughById(DOUGH_FERMENTATIONS, input.fermentation);
  const s = DOUGH_STEPS;
  return [
    doughT(s.mix),
    doughT(s.knead),
    input.pieces === 1 ? doughT(s.divideOne) : doughT(s.divide, { n: String(input.pieces) }),
    doughT(ferment.step),
    doughT(s.bake),
  ];
}

/* A pizza's piece weight from its diameter: grams per square inch times the
 * area, to the gram. Only the three pizza styles have a figure. */
function doughSuggestedPieceGrams(style, diameter) {
  return Number(doughRoundText(style.gramsPerSquareInch * Math.PI * (diameter / 2) ** 2, 0));
}

/* ---------------- Share and Print text ---------------- */

/* Counts carry no unit, but still need a key to add up under; it is never
 * printed. The same sentinel app.js's parser writes. */
const COOK_TEXT_COUNT_UNIT = '\u0000count';

/* CookFormat.trimmed's twin, as app.js's trimNum is. */
const cookTextTrimmed = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const cookTextServingsLabel = (v) => doughTn('{count} serving', '{count} servings', v, { count: cookTextTrimmed(v) });

/* ShoppingAmountFormat: two decimals, half-up on the shortest decimal string,
 * a count printed bare, units sorted, " + " between. */
const cookTextAmountsLabel = (amounts) => Object.keys(amounts).sort()
  .map((unit) => (unit === COOK_TEXT_COUNT_UNIT
    ? doughRoundText(amounts[unit], 2)
    : `${doughRoundText(amounts[unit], 2)} ${unit}`))
  .join(' + ');

// All four at zero is "macros not set", not a zero-calorie dish.
const cookTextMacrosSet = (m) => !!m && [m.calories, m.proteinG, m.carbsG, m.fatG].some((v) => v !== 0);

/* A recipe as text: title, servings, the ingredients as written, numbered
 * steps, and a per-serving line only when the macros are set. A section with
 * nothing in it is left out. No trailing newline. */
function recipeText({ title, servings, ingredients, steps, perServing }) {
  const out = [title, cookTextServingsLabel(servings)];
  if (ingredients.length) out.push('', doughT('Ingredients'), ...ingredients.map((i) => `- ${i}`));
  if (steps.length) out.push('', doughT('Steps'), ...steps.map((s, i) => `${i + 1}. ${s}`));
  if (cookTextMacrosSet(perServing)) {
    const n = (v) => doughRoundText(v, 0);
    out.push('', doughT('Per serving: {kcal} kcal, {protein} g protein, {carbs} g carbs, {fat} g fat',
      { kcal: n(perServing.calories), protein: n(perServing.proteinG), carbs: n(perServing.carbsG), fat: n(perServing.fatG) }));
  }
  return out.join('\n');
}

/* Unparsed text that only repeats a line's own name, compared trimmed and
 * case-insensitively: a line that never parsed is named by its raw text, and
 * "salt to taste, salt to taste" says nothing twice. The kit's
 * ShoppingListText.folded; the list and addedItemText both drop it. */
const cookTextFolded = (t) => String(t).trim().toLowerCase();
const cookTextNewUnparsed = (name, unparsed) =>
  (unparsed || []).filter((u) => cookTextFolded(u) !== cookTextFolded(name));

/* A shopping list as text. Each section is { aisle, lines }, aisles given
 * rather than matched; with grouping off there are no headings and no indent.
 * A line is { name, amounts, unparsed, checked, note }. An unparsed line reads
 * once: text that repeats the name is not printed after it. */
function shoppingListText(sections, grouped) {
  const out = [doughT('Shopping list')];
  const indent = grouped ? '  ' : '';
  for (const section of sections) {
    if (!section.lines.length) continue;
    if (grouped) out.push(section.aisle);
    for (const line of section.lines) {
      const parts = [Object.keys(line.amounts).length ? cookTextAmountsLabel(line.amounts) : null,
        ...cookTextNewUnparsed(line.name, line.unparsed)]
        .filter((p) => p !== null).join(' + ');
      out.push(`${indent}[${line.checked ? 'x' : ' '}] ${line.name}${parts ? `, ${parts}` : ''}`);
      if (line.note) out.push(`${indent}    ${doughT('note:')} ${line.note}`);
    }
  }
  return out.join('\n');
}
