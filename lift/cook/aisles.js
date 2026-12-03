/* The shopping list's aisles, shared by LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's cook/web/aisles.js. Each app copies
 * it byte for byte and pins the copy to cook/web/cook-files.sha256. Never edit
 * a copy. The Swift kit's ShoppingAisle and the Kotlin kit's ShoppingAisle
 * carry the same table and the same rule; data/aisles-cases.json is the case
 * table all of them are tested against, and data/aisle-reference.mjs loads
 * this very file to check that table. Change the table in all three or none.
 *
 * The rule (LIFT superproject spec 2026-11-11-recipe-features-from-recime-
 * design.md, section 3):
 *
 * - A unit of can, cans, jar, jars, tin or tins is canned, checked first.
 * - Otherwise the name is NFC-normalized, lowercased and split on runs of
 *   anything that is not a letter or a digit. A table phrase matches a
 *   contiguous run of those words, an input word matching a table word when
 *   equal, or equal after dropping a trailing "s" or "es".
 * - The match with the most words wins; a tie goes to the one that starts
 *   latest (the head noun of "chicken stock" is "stock"). No match is other.
 * - "Other is fine, a wrong aisle is not." A word that could mean two aisles
 *   ("beans", "tuna", "peppers", "coriander") stays out of the table.
 *
 * Classic script, no build step: sets window.LiftAisles. Pure: it reads and
 * writes nothing. An added line is read with the app's own ingredient parser,
 * passed in as `parse` (parser.js's / app.js's parseIngredient: it returns an
 * object whose `item` is missing when the line does not parse).
 */
(function (window) {
  'use strict';

  var ORDER = ['produce', 'meat', 'dairy', 'bakery', 'frozen', 'canned', 'pantry', 'spices', 'drinks', 'other'];

  // The approved headings (2026-11-30), in ORDER.
  var TITLES = {
    produce: 'Produce',
    meat: 'Meat & seafood',
    dairy: 'Dairy & eggs',
    bakery: 'Bakery',
    frozen: 'Frozen',
    canned: 'Canned & jarred',
    pantry: 'Pantry',
    spices: 'Spices',
    drinks: 'Drinks',
    other: 'Other',
  };

  var CANNED_UNITS = ['can', 'cans', 'jar', 'jars', 'tin', 'tins'];

  // One phrase a line: words in their base form, lowercase, NFC, one space
  // between. A phrase that only an irregular plural reaches ("berries",
  // "bay leaves") is written out. The Swift and Kotlin kits hold this table
  // entry for entry, and the Swift kit's tests read this block to prove it.
  // TABLE BEGIN
  var TABLE = {
    // Produce
    'apple': 'produce',
    'apricot': 'produce',
    'artichoke': 'produce',
    'arugula': 'produce',
    'asparagus': 'produce',
    'aubergine': 'produce',
    'avocado': 'produce',
    'banana': 'produce',
    'basil': 'produce',
    'bean sprout': 'produce',
    'beet': 'produce',
    'beetroot': 'produce',
    'bell pepper': 'produce',
    'berries': 'produce',
    'berry': 'produce',
    'blackberries': 'produce',
    'blackberry': 'produce',
    'blueberries': 'produce',
    'blueberry': 'produce',
    'bok choy': 'produce',
    'broccoli': 'produce',
    'broccolini': 'produce',
    'cabbage': 'produce',
    'cantaloupe': 'produce',
    'capsicum': 'produce',
    'carrot': 'produce',
    'cauliflower': 'produce',
    'cauliflower rice': 'produce',
    'celery': 'produce',
    'chard': 'produce',
    'cherries': 'produce',
    'cherry': 'produce',
    'chile': 'produce',
    'chili': 'produce',
    'chilli': 'produce',
    'chive': 'produce',
    'chives': 'produce',
    'cilantro': 'produce',
    'collard': 'produce',
    'corn': 'produce',
    'courgette': 'produce',
    'cranberries': 'produce',
    'cranberry': 'produce',
    'cucumber': 'produce',
    'dill': 'produce',
    'eggplant': 'produce',
    'endive': 'produce',
    'fennel': 'produce',
    'fig': 'produce',
    'fresh herb': 'produce',
    'fresh oregano': 'produce',
    'fresh rosemary': 'produce',
    'fresh sage': 'produce',
    'fresh thyme': 'produce',
    'fruit': 'produce',
    'garlic': 'produce',
    'garlic clove': 'produce',
    'ginger': 'produce',
    'grape': 'produce',
    'grapefruit': 'produce',
    'green bean': 'produce',
    'green pepper': 'produce',
    'habanero': 'produce',
    'jalapeno': 'produce',
    'jalapeño': 'produce',
    'kale': 'produce',
    'kiwi': 'produce',
    'leek': 'produce',
    'lemon': 'produce',
    'lemon juice': 'produce',
    'lemongrass': 'produce',
    'lettuce': 'produce',
    'lime': 'produce',
    'lime juice': 'produce',
    'mango': 'produce',
    'melon': 'produce',
    'mint': 'produce',
    'mushroom': 'produce',
    'mustard green': 'produce',
    'nectarine': 'produce',
    'okra': 'produce',
    'onion': 'produce',
    'orange': 'produce',
    'papaya': 'produce',
    'parsley': 'produce',
    'parsnip': 'produce',
    'pea': 'produce',
    'peach': 'produce',
    'pear': 'produce',
    'pineapple': 'produce',
    'plantain': 'produce',
    'plum': 'produce',
    'poblano': 'produce',
    'pomegranate': 'produce',
    'potato': 'produce',
    'pumpkin': 'produce',
    'radish': 'produce',
    'raspberries': 'produce',
    'raspberry': 'produce',
    'red pepper': 'produce',
    'romaine': 'produce',
    'salad': 'produce',
    'scallion': 'produce',
    'serrano': 'produce',
    'shallot': 'produce',
    'snap pea': 'produce',
    'snow pea': 'produce',
    'spinach': 'produce',
    'sprout': 'produce',
    'squash': 'produce',
    'strawberries': 'produce',
    'strawberry': 'produce',
    'tomato': 'produce',
    'turnip': 'produce',
    'vegetable': 'produce',
    'watercress': 'produce',
    'watermelon': 'produce',
    'yam': 'produce',
    'yellow pepper': 'produce',
    'zucchini': 'produce',
    // Meat & seafood
    'bacon': 'meat',
    'beef': 'meat',
    'bratwurst': 'meat',
    'brisket': 'meat',
    'calamari': 'meat',
    'chicken': 'meat',
    'chorizo': 'meat',
    'clam': 'meat',
    'cod': 'meat',
    'crab': 'meat',
    'duck': 'meat',
    'fish': 'meat',
    'haddock': 'meat',
    'halibut': 'meat',
    'ham': 'meat',
    'kielbasa': 'meat',
    'lamb': 'meat',
    'lobster': 'meat',
    'meatball': 'meat',
    'mince': 'meat',
    'mussel': 'meat',
    'mutton': 'meat',
    'octopus': 'meat',
    'oyster': 'meat',
    'pancetta': 'meat',
    'pepperoni': 'meat',
    'pork': 'meat',
    'prawn': 'meat',
    'prosciutto': 'meat',
    'salami': 'meat',
    'salmon': 'meat',
    'sausage': 'meat',
    'scallop': 'meat',
    'shrimp': 'meat',
    'sirloin': 'meat',
    'snapper': 'meat',
    'squid': 'meat',
    'steak': 'meat',
    'swordfish': 'meat',
    'tilapia': 'meat',
    'trout': 'meat',
    'tuna steak': 'meat',
    'turkey': 'meat',
    'veal': 'meat',
    'venison': 'meat',
    // Dairy & eggs
    'brie': 'dairy',
    'butter': 'dairy',
    'buttermilk': 'dairy',
    'cheddar': 'dairy',
    'cheese': 'dairy',
    'cream': 'dairy',
    'creamer': 'dairy',
    'creme fraiche': 'dairy',
    'crème fraîche': 'dairy',
    'egg': 'dairy',
    'feta': 'dairy',
    'gouda': 'dairy',
    'gruyere': 'dairy',
    'gruyère': 'dairy',
    'half and half': 'dairy',
    'halloumi': 'dairy',
    'kefir': 'dairy',
    'margarine': 'dairy',
    'mascarpone': 'dairy',
    'milk': 'dairy',
    'mozzarella': 'dairy',
    'parmesan': 'dairy',
    'parmigiano': 'dairy',
    'pecorino': 'dairy',
    'provolone': 'dairy',
    'ricotta': 'dairy',
    'yoghurt': 'dairy',
    'yogurt': 'dairy',
    // Bakery
    'bagel': 'bakery',
    'baguette': 'bakery',
    'bread': 'bakery',
    'bread roll': 'bakery',
    'brioche': 'bakery',
    'bun': 'bakery',
    'ciabatta': 'bakery',
    'croissant': 'bakery',
    'dinner roll': 'bakery',
    'flatbread': 'bakery',
    'focaccia': 'bakery',
    'muffin': 'bakery',
    'naan': 'bakery',
    'pita': 'bakery',
    'sourdough': 'bakery',
    'tortilla': 'bakery',
    // Frozen
    'edamame': 'frozen',
    'filo': 'frozen',
    'frozen': 'frozen',
    'frozen berries': 'frozen',
    'frozen berry': 'frozen',
    'frozen blueberries': 'frozen',
    'frozen blueberry': 'frozen',
    'frozen broccoli': 'frozen',
    'frozen cauliflower rice': 'frozen',
    'frozen chicken': 'frozen',
    'frozen corn': 'frozen',
    'frozen fish': 'frozen',
    'frozen fruit': 'frozen',
    'frozen mango': 'frozen',
    'frozen mixed vegetable': 'frozen',
    'frozen pea': 'frozen',
    'frozen raspberries': 'frozen',
    'frozen shrimp': 'frozen',
    'frozen spinach': 'frozen',
    'frozen strawberries': 'frozen',
    'frozen strawberry': 'frozen',
    'frozen vegetable': 'frozen',
    'frozen yogurt': 'frozen',
    'gelato': 'frozen',
    'ice': 'frozen',
    'ice cream': 'frozen',
    'phyllo': 'frozen',
    'popsicle': 'frozen',
    'puff pastry': 'frozen',
    'sorbet': 'frozen',
    // Canned & jarred
    'adobo': 'canned',
    'anchovies': 'canned',
    'anchovy': 'canned',
    'apple sauce': 'canned',
    'applesauce': 'canned',
    'artichoke heart': 'canned',
    'baked bean': 'canned',
    'bamboo shoot': 'canned',
    'black bean': 'canned',
    'broth': 'canned',
    'butter bean': 'canned',
    'can diced tomato': 'canned',
    'can tomato': 'canned',
    'canned': 'canned',
    'canned chicken': 'canned',
    'canned corn': 'canned',
    'canned diced tomato': 'canned',
    'canned fruit': 'canned',
    'canned green bean': 'canned',
    'canned mushroom': 'canned',
    'canned pea': 'canned',
    'canned peach': 'canned',
    'canned pear': 'canned',
    'canned pineapple': 'canned',
    'canned pumpkin': 'canned',
    'canned salmon': 'canned',
    'canned tomato': 'canned',
    'cannellini bean': 'canned',
    'caper': 'canned',
    'chickpea': 'canned',
    'chili bean': 'canned',
    'coconut cream': 'canned',
    'coconut milk': 'canned',
    'condensed milk': 'canned',
    'cranberry sauce': 'canned',
    'crushed tomato': 'canned',
    'evaporated milk': 'canned',
    'fire roasted tomato': 'canned',
    'garbanzo bean': 'canned',
    'jarred': 'canned',
    'kidney bean': 'canned',
    'marinara': 'canned',
    'marinara sauce': 'canned',
    'navy bean': 'canned',
    'olive': 'canned',
    'passata': 'canned',
    'pasta sauce': 'canned',
    'pickle': 'canned',
    'pinto bean': 'canned',
    'pumpkin puree': 'canned',
    'refried bean': 'canned',
    'roasted red pepper': 'canned',
    'salsa': 'canned',
    'sardine': 'canned',
    'sauerkraut': 'canned',
    'soup': 'canned',
    'stock': 'canned',
    'sun dried tomato': 'canned',
    'tinned': 'canned',
    'tinned tomato': 'canned',
    'tomato paste': 'canned',
    'tomato puree': 'canned',
    'tomato sauce': 'canned',
    'water chestnut': 'canned',
    'white bean': 'canned',
    // Pantry
    'agave': 'pantry',
    'almond': 'pantry',
    'almond butter': 'pantry',
    'apple butter': 'pantry',
    'baking powder': 'pantry',
    'baking soda': 'pantry',
    'barley': 'pantry',
    'bouillon': 'pantry',
    'bread crumb': 'pantry',
    'breadcrumb': 'pantry',
    'bulgur': 'pantry',
    'cashew': 'pantry',
    'cashew butter': 'pantry',
    'cereal': 'pantry',
    'chip': 'pantry',
    'chocolate': 'pantry',
    'cocoa': 'pantry',
    'cocoa butter': 'pantry',
    'coconut flake': 'pantry',
    'cookie': 'pantry',
    'cooking spray': 'pantry',
    'cooking wine': 'pantry',
    'corn flake': 'pantry',
    'corn starch': 'pantry',
    'cornflakes': 'pantry',
    'cornmeal': 'pantry',
    'cornstarch': 'pantry',
    'couscous': 'pantry',
    'cracker': 'pantry',
    'cream of tartar': 'pantry',
    'curry paste': 'pantry',
    'desiccated coconut': 'pantry',
    'dressing': 'pantry',
    'dried': 'pantry',
    'dried apricot': 'pantry',
    'dried bean': 'pantry',
    'dried cherries': 'pantry',
    'dried cranberries': 'pantry',
    'dried cranberry': 'pantry',
    'dried fruit': 'pantry',
    'dried mango': 'pantry',
    'dried mushroom': 'pantry',
    'dry bean': 'pantry',
    'farro': 'pantry',
    'fettuccine': 'pantry',
    'flaxseed': 'pantry',
    'flour': 'pantry',
    'fusilli': 'pantry',
    'gelatin': 'pantry',
    'granola': 'pantry',
    'grits': 'pantry',
    'hazelnut': 'pantry',
    'hoisin': 'pantry',
    'honey': 'pantry',
    'jam': 'pantry',
    'jelly': 'pantry',
    'jerky': 'pantry',
    'ketchup': 'pantry',
    'lentil': 'pantry',
    'linguine': 'pantry',
    'macadamia': 'pantry',
    'macaroni': 'pantry',
    'marshmallow': 'pantry',
    'mayo': 'pantry',
    'mayonnaise': 'pantry',
    'milk powder': 'pantry',
    'mirin': 'pantry',
    'molasses': 'pantry',
    'mustard': 'pantry',
    'noodle': 'pantry',
    'nut': 'pantry',
    'nut butter': 'pantry',
    'oat': 'pantry',
    'oatmeal': 'pantry',
    'oil': 'pantry',
    'olive oil': 'pantry',
    'orzo': 'pantry',
    'panko': 'pantry',
    'pasta': 'pantry',
    'peanut': 'pantry',
    'peanut butter': 'pantry',
    'pecan': 'pantry',
    'pectin': 'pantry',
    'penne': 'pantry',
    'pistachio': 'pantry',
    'polenta': 'pantry',
    'popcorn': 'pantry',
    'powdered milk': 'pantry',
    'pretzel': 'pantry',
    'protein powder': 'pantry',
    'prune': 'pantry',
    'quinoa': 'pantry',
    'raisin': 'pantry',
    'ramen': 'pantry',
    'rice': 'pantry',
    'rice wine': 'pantry',
    'rigatoni': 'pantry',
    'sauce': 'pantry',
    'seed': 'pantry',
    'sesame': 'pantry',
    'shortening': 'pantry',
    'shredded coconut': 'pantry',
    'soba': 'pantry',
    'spaghetti': 'pantry',
    'split pea': 'pantry',
    'sriracha': 'pantry',
    'starch': 'pantry',
    'stevia': 'pantry',
    'stock cube': 'pantry',
    'sugar': 'pantry',
    'syrup': 'pantry',
    'tahini': 'pantry',
    'tamari': 'pantry',
    'udon': 'pantry',
    'vanilla': 'pantry',
    'vinegar': 'pantry',
    'walnut': 'pantry',
    'worcestershire': 'pantry',
    'yeast': 'pantry',
    // Spices
    'allspice': 'spices',
    'anise': 'spices',
    'bay leaf': 'spices',
    'bay leaves': 'spices',
    'black pepper': 'spices',
    'caraway seed': 'spices',
    'cardamom': 'spices',
    'cayenne': 'spices',
    'celery seed': 'spices',
    'chile powder': 'spices',
    'chili flake': 'spices',
    'chili powder': 'spices',
    'chipotle powder': 'spices',
    'cinnamon': 'spices',
    'clove': 'spices',
    'coriander seed': 'spices',
    'crushed red pepper': 'spices',
    'cumin': 'spices',
    'cumin seed': 'spices',
    'curry powder': 'spices',
    'dried basil': 'spices',
    'dried chile': 'spices',
    'dried chili': 'spices',
    'dried dill': 'spices',
    'dried herb': 'spices',
    'dried mint': 'spices',
    'dried parsley': 'spices',
    'dry mustard': 'spices',
    'fennel seed': 'spices',
    'garam masala': 'spices',
    'garlic powder': 'spices',
    'ground coriander': 'spices',
    'ground ginger': 'spices',
    'herbes de provence': 'spices',
    'lemon pepper': 'spices',
    'mustard powder': 'spices',
    'mustard seed': 'spices',
    'nutmeg': 'spices',
    'onion powder': 'spices',
    'oregano': 'spices',
    'paprika': 'spices',
    'pepper flake': 'spices',
    'peppercorn': 'spices',
    'red pepper flake': 'spices',
    'rosemary': 'spices',
    'saffron': 'spices',
    'sage': 'spices',
    'salt': 'spices',
    'seasoning': 'spices',
    'spice': 'spices',
    'sumac': 'spices',
    'thyme': 'spices',
    'turmeric': 'spices',
    'white pepper': 'spices',
    'za atar': 'spices',
    // Drinks
    'beer': 'drinks',
    'bourbon': 'drinks',
    'cider': 'drinks',
    'coconut water': 'drinks',
    'coffee': 'drinks',
    'drink': 'drinks',
    'espresso': 'drinks',
    'gin': 'drinks',
    'ginger ale': 'drinks',
    'hot chocolate': 'drinks',
    'juice': 'drinks',
    'kombucha': 'drinks',
    'lemonade': 'drinks',
    'mineral water': 'drinks',
    'rum': 'drinks',
    'seltzer': 'drinks',
    'soda': 'drinks',
    'sparkling water': 'drinks',
    'tea': 'drinks',
    'tequila': 'drinks',
    'tonic water': 'drinks',
    'vermouth': 'drinks',
    'vodka': 'drinks',
    'whiskey': 'drinks',
    'whisky': 'drinks',
    'wine': 'drinks',
  };
  // TABLE END

  // [{ words, aisle }], built once.
  var PHRASES = Object.keys(TABLE).map(function (k) { return { words: k.split(' '), aisle: TABLE[k] }; });

  /** The words of a name: NFC, lowercase, split on anything not a letter or digit. */
  function words(name) {
    return String(name == null ? '' : name).normalize('NFC').toLowerCase()
      .split(/[^\p{L}\p{N}]+/u).filter(function (w) { return w !== ''; });
  }

  /** An input word matches a table word when equal, or equal less a trailing "s" or "es". */
  function wordMatches(input, word) {
    if (input === word) return true;
    if (input.length > 1 && input.slice(-1) === 's' && input.slice(0, -1) === word) return true;
    return input.length > 2 && input.slice(-2) === 'es' && input.slice(0, -2) === word;
  }

  /** Whether `unit` is a can, jar or tin. */
  function isCannedUnit(unit) {
    return typeof unit === 'string' && CANNED_UNITS.indexOf(unit.toLowerCase()) >= 0;
  }

  /** The aisle id for a parsed item name and, when there is one, its parsed unit. */
  function aisleFor(name, unit) {
    if (isCannedUnit(unit)) return 'canned';
    var w = words(name);
    var best = null;
    var bestLength = 0;
    var bestStart = -1;
    for (var p = 0; p < PHRASES.length; p++) {
      var phrase = PHRASES[p].words;
      var n = phrase.length;
      if (n < bestLength) continue;
      for (var start = w.length - n; start >= 0; start--) {
        if (n === bestLength && start <= bestStart) break;
        var all = true;
        for (var k = 0; k < n && all; k++) all = wordMatches(w[start + k], phrase[k]);
        if (all) {
          best = PHRASES[p].aisle;
          bestLength = n;
          bestStart = start;
          break;
        }
      }
    }
    return best || 'other';
  }

  /**
   * The aisle of a derived shopping line: other unless some ingredient behind
   * it had a parsed item; canned when any had a can or jar unit; otherwise
   * the line's key through aisleFor. `ingredients` are parser results.
   */
  function aisleForLine(key, ingredients) {
    var list = ingredients || [];
    var parsed = list.filter(function (i) { return i && i.item; });
    if (!parsed.length) return 'other';
    if (parsed.some(function (i) { return isCannedUnit(i.unit); })) return 'canned';
    return aisleFor(key);
  }

  /**
   * What an added line's text reads as, { item, unit }, or null. First the
   * parser on the whole text ("2 lemons"); then the shape Add ingredients
   * writes, "Name, amounts" ("Chicken thigh, 600 g"): the text before the
   * first comma, trimmed of spaces, when the parser reads a quantity from the
   * rest put in front of it; the unit is the one that parse finds.
   */
  function addedItem(text, parse) {
    var s = String(text == null ? '' : text);
    var whole = parse(s);
    if (whole && whole.item) return { item: whole.item, unit: whole.unit };
    var comma = s.indexOf(',');
    if (comma < 0) return null;
    var name = s.slice(0, comma).replace(/^ +| +$/g, '');
    if (!name) return null;
    var turned = parse(s.slice(comma + 1) + ' ' + name);
    if (!turned || !turned.item || turned.qty == null) return null;
    return { item: name, unit: turned.unit };
  }

  /** The aisle id for an added line's text; other when it reads as nothing. */
  function aisleForAddedText(text, parse) {
    var read = addedItem(text, parse);
    return read ? aisleFor(read.item, read.unit) : 'other';
  }

  /**
   * [{ aisle, title, lines }] in ORDER, one per aisle with lines, each keeping
   * its lines' incoming order. `aisleOf(line)` defaults to `line.aisle`; an
   * unknown id is other.
   */
  function group(lines, aisleOf) {
    var of = aisleOf || function (line) { return line.aisle; };
    var buckets = {};
    ORDER.forEach(function (a) { buckets[a] = []; });
    (lines || []).forEach(function (line) {
      var a = of(line);
      (Object.prototype.hasOwnProperty.call(buckets, a) ? buckets[a] : buckets.other).push(line);
    });
    return ORDER.filter(function (a) { return buckets[a].length; })
      .map(function (a) { return { aisle: a, title: TITLES[a], lines: buckets[a] }; });
  }

  window.LiftAisles = {
    ORDER: ORDER,
    TITLES: TITLES,
    CANNED_UNITS: CANNED_UNITS,
    TABLE: TABLE,
    words: words,
    aisleFor: aisleFor,
    aisleForLine: aisleForLine,
    addedItem: addedItem,
    aisleForAddedText: aisleForAddedText,
    group: group,
  };
})(typeof window !== 'undefined' ? window : globalThis);
