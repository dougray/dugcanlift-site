/* Finding a food by its name in the bundled USDA database, on this device.
 *
 * The database's `search` table is FTS5 -- contentless, `detail=none`, the
 * `unicode61 remove_diacritics 2` tokenizer, one row per product whose text is
 * the product's name, a space and its brand. SQLite's own reader is not here, so
 * this reads the table's files the way FTS5 wrote them (sqlite.org/fts5.html,
 * "Segment b-tree leaf pages"), through sqlite-read.js, a page at a time:
 *
 *  - `search_idx` says which leaf page each run of terms starts on, so a word is
 *    found by reading that page and the few after it, not the whole index.
 *  - a leaf is `search_data` row `segid * 2^37 + page number`. It holds terms in
 *    byte order, each term's doclist after it as rowid deltas (the first rowid of
 *    a doclist and of a page is absolute), and, at the end of the block, the
 *    offsets of the terms on it. With detail=none there are no positions.
 *  - a main-index term is "0" and then the token.
 *
 * The rowid is the product's code. Names and figures come from `products` and
 * `brands`, as a barcode lookup reads them.
 *
 * A name typed is never a request: nothing here reaches for the network.
 */
(function (global) {
  'use strict';

  /** Results shown. The same cap as LIFT for Android. */
  var LIMIT = 25;
  /** Products read to rank. A search that matches more than this ranks the
   *  first CAP of them by code, so a one-word search stays cheap. */
  var CAP = 1500;
  var MAX_WORDS = 8;
  var MAX_WORD = 40;

  var utf8 = new TextEncoder();
  var SEGMENT_SHIFT = 137438953472; // 2^37

  function u16(b, i) { return (b[i] << 8) | b[i + 1]; }

  function varint(b, i) {
    var v = 0;
    for (var n = 0; n < 8; n++) {
      v = v * 128 + (b[i + n] & 0x7f);
      if (!(b[i + n] & 0x80)) return [v, n + 1];
    }
    return [v * 256 + b[i + 8], 9];
  }

  /** The words of `text` as the index has them: diacritics removed, lower case,
   *  anything that is not a letter or a digit a break. */
  function tokens(text) {
    if (typeof text !== 'string') return [];
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }

  /** The words worth searching: at most MAX_WORDS, each cut to MAX_WORD. */
  function words(query) {
    return tokens(query).slice(0, MAX_WORDS).map(function (w) { return w.slice(0, MAX_WORD); });
  }

  /** -1, 0, 1, byte by byte, as FTS5 orders terms. */
  function compare(a, b) {
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
  }

  function startsWith(term, key) {
    if (term.length < key.length) return false;
    for (var i = 0; i < key.length; i++) if (term[i] !== key[i]) return false;
    return true;
  }

  /** The index of `db`'s FTS5 `search` table, or a throw when it is not the
   *  shape LIFT's builder writes. */
  async function openIndex(db) {
    var idx = (await db.all('search_idx')).map(function (r) {
      return { segid: r[0], term: r[1], pgno: r[2] };
    });
    if (!idx.length) throw new Error('the search index is empty');
    var segid = idx[0].segid;
    if (idx.some(function (e) { return e.segid !== segid; })) throw new Error('the search index has several segments');
    var keys = idx;

    var held = new Map();
    /** Leaf `pgno`'s block, or null past the last page. */
    async function block(pgno) {
      if (held.has(pgno)) return held.get(pgno);
      var row = await db.row('search_data', segid * SEGMENT_SHIFT + pgno);
      var bytes = row && row[1] instanceof Uint8Array ? row[1] : null;
      held.set(pgno, bytes);
      if (held.size > 8) held.delete(held.keys().next().value);
      return bytes;
    }

    /** The page to start reading at for a term no smaller than `key`. */
    function startPage(key) {
      var lo = 0, hi = keys.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (compare(keys[mid].term, key) <= 0) lo = mid + 1;
        else hi = mid;
      }
      // FTS5 stores the page number doubled, the low bit saying whether the
      // page has a doclist index (which this never reads).
      return lo === 0 ? 1 : Math.max(1, keys[lo - 1].pgno >> 1);
    }

    /** Every rowid of every term that has `key` as its start (or is `key`, when
     *  `exact`), to `give`. `give` returns true to stop early. */
    async function scan(key, exact, give) {
      var term = new Uint8Array(0); // the last term seen
      var open = false;             // whether that term is one we want
      var stop = false;
      var pageEnd = false;

      var rowids = function (b, from, to, absoluteFirst) {
        var at = from, id = 0, first = absoluteFirst;
        while (at < to && !stop) {
          var v = varint(b, at);
          at += v[1];
          id = first ? v[0] : id + v[0];
          first = false;
          if (open && give(id)) stop = true;
        }
      };

      for (var pgno = startPage(key); !stop && !pageEnd; pgno++) {
        var b = await block(pgno);
        if (!b) break;
        var firstRowid = u16(b, 0), foot = u16(b, 2);
        var offsets = [];
        var acc = 0;
        for (var p = foot; p < b.length;) {
          var d = varint(b, p);
          acc += d[0];
          offsets.push(acc);
          p += d[1];
        }
        // A doclist that carried over from the page before.
        var carryEnd = offsets.length ? offsets[0] : foot;
        if (firstRowid) rowids(b, firstRowid, carryEnd, true);

        for (var i = 0; i < offsets.length && !stop; i++) {
          var at = offsets[i];
          var prefix = 0;
          if (i > 0) { var np = varint(b, at); prefix = np[0]; at += np[1]; }
          var sz = varint(b, at);
          at += sz[1];
          var next = new Uint8Array(prefix + sz[0]);
          next.set(term.subarray(0, prefix), 0);
          next.set(b.subarray(at, at + sz[0]), prefix);
          at += sz[0];
          term = next;
          if (compare(term, key) < 0) { open = false; continue; }
          open = exact ? compare(term, key) === 0 : startsWith(term, key);
          if (!open) { pageEnd = true; break; } // past every term that starts so
          rowids(b, at, i + 1 < offsets.length ? offsets[i + 1] : foot, true);
        }
      }
    }

    return {
      /** The rowids of the term `word` exactly, to `give` (see `scan`). */
      exact: function (word, give) { return scan(utf8.encode('0' + word), true, give); },
      /** The rowids of every term starting with `word`. */
      prefix: function (word, give) { return scan(utf8.encode('0' + word), false, give); },
    };
  }

  /**
   * The codes of the products whose text has every word of `query`, the last as
   * a start of a word. At most `cap`, in ascending order of code, and fewer
   * when the words go together in fewer.
   */
  async function candidates(index, query, cap) {
    var list = words(query);
    if (!list.length) return [];
    var last = list[list.length - 1];
    // One letter alone would be most of the index. With other words to narrow it
    // it is only a test of what they found.
    if (list.length === 1 && last.length < 2) return [];
    var whole = list.slice(0, -1).sort(function (a, b) { return b.length - a.length; });

    var found = null; // a Set once any word has been read
    for (var i = 0; i < whole.length; i++) {
      var next = new Set();
      var kept = found;
      await index.exact(whole[i], function (rowid) {
        if (!kept || kept.has(rowid)) next.add(rowid);
        return false;
      });
      found = next;
      if (!found.size) return [];
    }

    var out = new Set();
    if (found) {
      await index.prefix(last, function (rowid) {
        if (found.has(rowid)) out.add(rowid);
        return false;
      });
    } else {
      // Alone, the word as it is first, then what it starts, until there are
      // enough to rank.
      await index.exact(last, function (rowid) { out.add(rowid); return out.size >= cap; });
      if (out.size < cap) {
        await index.prefix(last, function (rowid) { out.add(rowid); return out.size >= cap; });
      }
    }
    return Array.from(out).sort(function (a, b) { return a - b; }).slice(0, cap);
  }

  /** The order a person expects: a name that starts with what was typed, then
   *  the shorter name, then the name itself, then the code. */
  function ranked(products, query) {
    var typed = words(query).join(' ');
    var key = function (p) {
      var name = tokens(p.name).join(' ');
      return [name.indexOf(typed) === 0 ? 0 : 1, p.name.length];
    };
    return products.map(function (p) { return { p: p, k: key(p) }; })
      .sort(function (a, b) {
        return (a.k[0] - b.k[0]) || (a.k[1] - b.k[1])
          || (a.p.name < b.p.name ? -1 : a.p.name > b.p.name ? 1 : 0) || (a.p.code - b.p.code);
      })
      .map(function (x) { return x.p; });
  }

  /** The remembered foods whose name and brand have every word, the last as a
   *  start of one, in the order they were last changed (newest first). */
  function remembered(foods, query) {
    var list = words(query);
    if (!list.length) return [];
    return foods.filter(function (f) {
      var have = tokens(f.name + ' ' + (f.brand || ''));
      return list.every(function (w, i) {
        return have.some(function (h) { return i === list.length - 1 ? h.indexOf(w) === 0 : h === w; });
      });
    }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0) || (a.name < b.name ? -1 : 1); });
  }

  global.LiftNameSearch = {
    LIMIT: LIMIT, CAP: CAP, tokens: tokens, words: words,
    openIndex: openIndex, candidates: candidates, ranked: ranked, remembered: remembered,
  };
})(typeof window !== 'undefined' ? window : globalThis);
