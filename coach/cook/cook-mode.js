/* Cook mode's rules, shared by LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's cook/web/cook-mode.js. Each app
 * copies it byte for byte and pins the copy to cook/web/cook-files.sha256.
 * Never edit a copy. The Swift kit's CookMode and the Kotlin kit's CookMode
 * hold the same rules under the same names.
 *
 * One step a page; blank steps dropped; Back and Next stop at the ends (no
 * wrap); "Step 3 of 8". The Ingredients sheet has a servings stepper by 1,
 * floor 1, starting at the recipe's own servings (0, missing, or below
 * 0.001, the iPhones' stand-in for blank, reads as 1);
 * a parsed line reads its quantity times servings / recipe servings, its unit
 * (the count unit dropped) and its item; an unparsed line is its raw text.
 * Numbers written inside a step never scale.
 *
 * A state is a plain object and every function returns a new one, so a page
 * can keep it wherever it keeps state. `screen` holds the screen awake with
 * the Screen Wake Lock API while Cook mode is open (Coach web uses it; LIFT
 * web keeps its own one owner, syncScreenHold, for workouts and Cook mode).
 *
 * Classic script, no build step: sets window.LiftCookMode.
 */
(function (window) {
  'use strict';

  var NO_STEPS = 'This recipe has no steps yet.';
  // A recipe's servings below this is "not set", read as 1.
  var LEAST_RECIPE_SERVINGS = 0.001;
  // IngredientParser's count unit: NUL then "count". A stored count can come
  // back as "", which is a count too.
  var COUNT_UNIT = '\u0000count';

  function isCount(unit) { return unit === COUNT_UNIT || unit === ''; }

  /** A new state at the first step, at the recipe's own servings. */
  function create(steps, recipeServings) {
    var kept = (steps || []).filter(function (s) { return typeof s === 'string' && s.trim() !== ''; });
    var own = recipeServingsOf(recipeServings);
    return { steps: kept, index: 0, servings: Math.max(1, own), recipeServings: own };
  }

  function recipeServingsOf(value) {
    var n = Number(value);
    // Below 0.001 is "not set": the iPhones store a blank as 0.0001.
    return isFinite(n) && n >= LEAST_RECIPE_SERVINGS ? n : 1;
  }

  function copy(s, changes) {
    var out = { steps: s.steps, index: s.index, servings: s.servings, recipeServings: s.recipeServings };
    Object.keys(changes).forEach(function (k) { out[k] = changes[k]; });
    return out;
  }

  function hasSteps(s) { return s.steps.length > 0; }
  function canGoBack(s) { return s.index > 0; }
  function canGoNext(s) { return s.index < s.steps.length - 1; }
  function next(s) { return canGoNext(s) ? copy(s, { index: s.index + 1 }) : s; }
  function back(s) { return canGoBack(s) ? copy(s, { index: s.index - 1 }) : s; }
  /** The step on screen, or null when the recipe has none. */
  function step(s) { return hasSteps(s) ? s.steps[s.index] : null; }
  /** "Step 3 of 8"; empty when there are no steps. */
  function stepLabel(s) { return hasSteps(s) ? 'Step ' + (s.index + 1) + ' of ' + s.steps.length : ''; }
  /** Servings moved by `delta`, never below 1. */
  function stepServings(s, delta) { return copy(s, { servings: Math.max(1, s.servings + delta) }); }
  /** servings / the recipe's own servings. */
  function factor(s) { return s.servings / s.recipeServings; }

  /** C's %g: six significant digits, trailing zeros dropped. */
  function g(v) {
    if (v !== v) return 'nan';
    if (v === Infinity) return 'inf';
    if (v === -Infinity) return '-inf';
    var exp = Number(v.toExponential(5).split('e')[1]);
    var text;
    if (exp < -4 || exp >= 6) {
      var parts = v.toExponential(5).split('e');
      var mantissa = parts[0].indexOf('.') >= 0 ? parts[0].replace(/0+$/, '').replace(/\.$/, '') : parts[0];
      var e = Number(parts[1]);
      text = mantissa + 'e' + (e < 0 ? '-' : '+') + (Math.abs(e) < 10 ? '0' : '') + Math.abs(e);
    } else {
      text = v.toFixed(Math.max(0, 5 - exp));
      if (text.indexOf('.') >= 0) text = text.replace(/0+$/, '').replace(/\.$/, '');
    }
    return text;
  }

  /** CookFormat.trimmed: "4" rather than "4.0"; "2.5" stays "2.5". */
  function trimmed(v) {
    if (!isFinite(v) || Math.abs(v) >= 1e15) return g(v);
    return v === Math.round(v) ? String(Math.round(v) === 0 ? 0 : Math.round(v)) : g(v);
  }

  /**
   * The Ingredients sheet's lines, in the order given. Each ingredient is a
   * parser result ({ rawText, qty, unit, item }): with a quantity and an item,
   * "qty unit item" scaled (the count unit left out); otherwise its rawText.
   */
  function ingredientLines(s, ingredients) {
    var f = factor(s);
    return (ingredients || []).map(function (i) {
      if (i && i.item && typeof i.qty === 'number' && isFinite(i.qty)) {
        var unit = i.unit == null || isCount(i.unit) ? '' : ' ' + i.unit;
        return trimmed(i.qty * f) + unit + ' ' + i.item;
      }
      return i ? String(i.rawText == null ? '' : i.rawText) : '';
    });
  }

  /**
   * A screen hold: hold() keeps the screen awake, release() lets it sleep.
   * The browser drops a wake lock when the page is hidden; while held, the
   * lock is asked for again when the page is visible. Without the API, both
   * do nothing.
   */
  function screenHold(nav, doc) {
    var held = false;
    var lock = null;
    var asking = false;
    var listening = false;

    function ask() {
      if (!held || lock || asking || !nav || !nav.wakeLock) return;
      if (doc && doc.visibilityState && doc.visibilityState !== 'visible') return;
      asking = true;
      Promise.resolve().then(function () { return nav.wakeLock.request('screen'); }).then(function (l) {
        asking = false;
        if (!held) { l.release(); return; }
        lock = l;
        if (l.addEventListener) l.addEventListener('release', function () { if (lock === l) lock = null; });
      }, function () { asking = false; });
    }

    return {
      hold: function () {
        held = true;
        if (!listening && doc && doc.addEventListener) {
          listening = true;
          doc.addEventListener('visibilitychange', function () { if (held && doc.visibilityState === 'visible') ask(); });
        }
        ask();
      },
      release: function () {
        held = false;
        if (lock) { var l = lock; lock = null; l.release(); }
      },
      get held() { return held; },
    };
  }

  window.LiftCookMode = {
    NO_STEPS: NO_STEPS,
    LEAST_RECIPE_SERVINGS: LEAST_RECIPE_SERVINGS,
    create: create,
    hasSteps: hasSteps,
    canGoBack: canGoBack,
    canGoNext: canGoNext,
    next: next,
    back: back,
    step: step,
    stepLabel: stepLabel,
    stepServings: stepServings,
    factor: factor,
    trimmed: trimmed,
    ingredientLines: ingredientLines,
    screenHold: screenHold,
    screen: screenHold(window.navigator, window.document),
  };
})(typeof window !== 'undefined' ? window : globalThis);
