/* USDA branded foods, for a typed barcode. Nothing about the code leaves the
 * browser: the whole database comes from this site once, is checked against
 * branded-foods.json (dugcanlift-kit's bytes), is kept in Cache Storage and is
 * read a few pages at a time (sqlite-read.js).
 *
 * The kept file is named for its release, so a new one is a new name and the
 * old one is dropped.
 */
(function (global) {
  'use strict';

  var APPLICATION_ID = 0x4C494654; // "LIFT"
  var FORMAT = 1;
  var CACHE = 'lift-branded-foods';
  var FOLDER = 'foods-db/';

  var tenth = function (v) { return v === null ? null : v / 10; };

  /** The database behind `readAt`, or a throw when it is not one of LIFT's. */
  async function open(readAt) {
    var db = await global.LiftSqlite.open(readAt);
    if (db.applicationId !== APPLICATION_ID || db.userVersion !== FORMAT) {
      throw new Error('not a LIFT food database');
    }
    var meta = new Map(await db.all('meta'));

    /** A `products` row (code, name, brand, kcal, protein, carbs, fat, fiber,
     *  sugar, satfat, sodium, serving, ml) as a food, `brandName` read already. */
    var product = function (r, brandName) {
      return {
        code: r[0],
        name: r[1],
        brand: brandName,
        per100: {
          calories: tenth(r[3]), proteinG: tenth(r[4]), carbsG: tenth(r[5]), fatG: tenth(r[6]),
          fiberG: tenth(r[7]), sugarG: tenth(r[8]), saturatedFatG: tenth(r[9]), sodiumMg: tenth(r[10]),
        },
        serving: tenth(r[11]),
        perMilliliter: r[12] === 1,
      };
    };
    var brandOf = async function (r) {
      var brand = r[2] === null ? null : await db.row('brands', r[2]);
      return brand ? brand[1] : null;
    };
    // The products table keeps its code as the rowid, so the row's own column
    // is empty: put it back.
    var withCode = function (r, code) { r[0] = code; return r; };

    var index = null;
    return {
      released: meta.get('released'),
      /** `code` as LiftBarcode normalizes it, or null when it is not listed. */
      find: async function (code) {
        var r = await db.row('products', Number(code));
        if (!r) return null;
        var found = product(withCode(r, Number(code)), await brandOf(r));
        return {
          name: found.name, brand: found.brand, per100: found.per100,
          serving: found.serving, perMilliliter: found.perMilliliter,
        };
      },
      /** The foods whose name or brand has every word of `query`, the last as the
       *  start of a word: at most `limit`, best first. [] for words that name
       *  nothing. Reads the search index and the few products it ranks; the
       *  rest of the file is not touched. */
      search: async function (query, limit) {
        var N = global.LiftNameSearch;
        if (!index) index = await N.openIndex(db);
        var codes = await N.candidates(index, query, N.CAP);
        var rows = [];
        for (var i = 0; i < codes.length; i++) {
          var r = await db.row('products', codes[i]);
          if (r) rows.push({ code: codes[i], name: r[1], row: withCode(r, codes[i]) });
        }
        var best = N.ranked(rows, query).slice(0, limit || N.LIMIT);
        var out = [];
        for (var j = 0; j < best.length; j++) {
          out.push(product(best[j].row, await brandOf(best[j].row)));
        }
        return out;
      },
    };
  }

  var fromBlob = function (blob) {
    return async function (offset, length) {
      return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
    };
  };

  async function hex(bytes) {
    var digest = await global.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  /** The database's bytes from this site, checked. Pages serves the gzip as it
   *  is; a server that unzips it on the way is fine too. */
  async function download(env) {
    var response = await env.fetch(FOLDER + env.manifest.gz.file);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    var blob = await response.blob();
    var head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] === 0x1f && head[1] === 0x8b) {
      blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
    }
    if (blob.size !== env.manifest.db.bytes || await hex(await blob.arrayBuffer()) !== env.manifest.db.sha256) {
      throw new Error('the food database arrived damaged');
    }
    return blob;
  }

  /**
   * `env`: { manifest, fetch, caches, onDownload }. Answers from the kept copy;
   * downloads only when there is none, calling `onDownload` first.
   */
  async function load(env) {
    var key = FOLDER + env.manifest.db.file;
    var cache = null;
    try { cache = await env.caches.open(CACHE); } catch (e) { cache = null; }

    if (cache) {
      var held = await cache.match(key);
      if (held) {
        try {
          var kept = await held.blob();
          if (kept.size !== env.manifest.db.bytes) throw new Error('cut short');
          return await open(fromBlob(kept));
        } catch (e) {
          await cache.delete(key);
        }
      }
    }

    if (env.onDownload) env.onDownload();
    var blob = await download(env);
    var foods = await open(fromBlob(blob));
    if (cache) {
      try {
        var old = await cache.keys();
        for (var i = 0; i < old.length; i++) await cache.delete(old[i]);
        await cache.put(key, new Response(blob));
      } catch (e) {
        // A full disk or a private window: this visit still has it.
      }
    }
    return foods;
  }

  /** Whether this release is already on this device, so a name search can read it
   *  without a download nobody asked for. Never throws. */
  async function isKept(env) {
    try {
      var cache = await env.caches.open(CACHE);
      var held = await cache.match(FOLDER + env.manifest.db.file);
      return !!held && (await held.blob()).size === env.manifest.db.bytes;
    } catch (e) {
      return false;
    }
  }

  global.LiftBrandedFoods = { open: open, load: load, isKept: isKept, CACHE: CACHE };
})(typeof window !== 'undefined' ? window : globalThis);
