/* A read-only SQLite reader, as small as the barcode lookup needs: one row of
 * a rowid table by its rowid, and a small table read whole. It reads single
 * pages through `readAt(offset, length)`, so a lookup in the 47 MB food
 * database touches a handful of them and never loads the file.
 *
 * Format: https://www.sqlite.org/fileformat2.html. No writing, no SQL, no
 * indexes, no WAL, UTF-8 only. Anything unexpected throws.
 */
(function (global) {
  'use strict';

  var MAGIC = 'SQLite format 3\u0000';
  var INDEX_INTERIOR = 2, TABLE_INTERIOR = 5, INDEX_LEAF = 10, TABLE_LEAF = 13;

  var utf8 = new TextDecoder('utf-8');

  function u16(b, i) { return (b[i] << 8) | b[i + 1]; }
  function u32(b, i) { return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; }

  /** [value, bytes used]. Exact up to 2^53, which covers a 14-digit rowid. */
  function varint(b, i) {
    var v = 0;
    for (var n = 0; n < 8; n++) {
      v = v * 128 + (b[i + n] & 0x7f);
      if (!(b[i + n] & 0x80)) return [v, n + 1];
    }
    return [v * 256 + b[i + 8], 9];
  }

  function signed(b, i, length) {
    var v = b[i] & 0x80 ? b[i] - 256 : b[i];
    for (var n = 1; n < length; n++) v = v * 256 + b[i + n];
    return v;
  }

  /** A record's values, in column order. */
  function record(payload) {
    var head = varint(payload, 0);
    var at = head[1];
    var types = [];
    while (at < head[0]) {
      var t = varint(payload, at);
      types.push(t[0]);
      at += t[1];
    }
    var body = head[0];
    return types.map(function (type) {
      var size = type === 0 ? 0 : type <= 4 ? type : type === 5 ? 6 : type <= 7 ? 8
        : type <= 9 ? 0 : Math.floor((type - 12) / 2);
      if (body + size > payload.length) throw new Error('record runs past its end');
      var start = body;
      body += size;
      if (type === 0) return null;
      if (type <= 6) return signed(payload, start, size);
      if (type === 7) return new DataView(payload.buffer, payload.byteOffset + start, 8).getFloat64(0);
      if (type === 8) return 0;
      if (type === 9) return 1;
      var bytes = payload.subarray(start, start + size);
      return type % 2 ? utf8.decode(bytes) : bytes.slice();
    });
  }

  async function open(readAt) {
    var header = await readAt(0, 100);
    if (header.length < 100 || utf8.decode(header.subarray(0, 16)) !== MAGIC) {
      throw new Error('not a SQLite database');
    }
    var pageSize = u16(header, 16) === 1 ? 65536 : u16(header, 16);
    var usable = pageSize - header[20];
    if (u32(header, 56) !== 1) throw new Error('not a UTF-8 database');

    var cache = new Map();
    async function page(number) {
      var held = cache.get(number);
      if (held) return held;
      var bytes = await readAt((number - 1) * pageSize, pageSize);
      if (bytes.length !== pageSize) throw new Error('page ' + number + ' is missing');
      var at = number === 1 ? 100 : 0;
      var type = bytes[at];
      var interior = type === TABLE_INTERIOR || type === INDEX_INTERIOR;
      if (!interior && type !== TABLE_LEAF && type !== INDEX_LEAF) throw new Error('page ' + number + ' is not a tree page');
      var count = u16(bytes, at + 3);
      var pointers = at + (interior ? 12 : 8);
      var cells = [];
      for (var i = 0; i < count; i++) cells.push(u16(bytes, pointers + 2 * i));
      var node = { bytes: bytes, type: type, cells: cells, right: interior ? u32(bytes, at + 8) : 0 };
      cache.set(number, node);
      if (cache.size > 64) cache.delete(cache.keys().next().value);
      return node;
    }

    /** A cell's whole payload, following overflow pages. `maxLocal` differs
     *  between table leaves and index pages. */
    async function payload(bytes, at, length, maxLocal) {
      if (length <= maxLocal) {
        if (at + length > bytes.length) throw new Error('cell runs off its page');
        return bytes.subarray(at, at + length);
      }
      var minLocal = Math.floor(((usable - 12) * 32) / 255) - 23;
      var k = minLocal + ((length - minLocal) % (usable - 4));
      var local = k <= maxLocal ? k : minLocal;
      var out = new Uint8Array(length);
      out.set(bytes.subarray(at, at + local), 0);
      var filled = local;
      var next = u32(bytes, at + local);
      while (filled < length) {
        if (!next) throw new Error('overflow chain ends early');
        var over = await readAt((next - 1) * pageSize, pageSize);
        if (over.length !== pageSize) throw new Error('page ' + next + ' is missing');
        var take = Math.min(usable - 4, length - filled);
        out.set(over.subarray(4, 4 + take), filled);
        filled += take;
        next = u32(over, 0);
      }
      return out;
    }

    async function seek(root, rowid) {
      var number = root;
      for (var depth = 0; depth < 40; depth++) {
        var node = await page(number);
        var b = node.bytes;
        if (node.type === TABLE_INTERIOR) {
          // The first child whose key is not below the rowid, else the right one.
          var low = 0, high = node.cells.length;
          while (low < high) {
            var mid = (low + high) >> 1;
            if (varint(b, node.cells[mid] + 4)[0] < rowid) low = mid + 1;
            else high = mid;
          }
          number = low === node.cells.length ? node.right : u32(b, node.cells[low]);
        } else if (node.type === TABLE_LEAF) {
          var lo = 0, hi = node.cells.length - 1;
          while (lo <= hi) {
            var m = (lo + hi) >> 1;
            var size = varint(b, node.cells[m]);
            var key = varint(b, node.cells[m] + size[1]);
            if (key[0] === rowid) {
              var start = node.cells[m] + size[1] + key[1];
              return record(await payload(b, start, size[0], usable - 35));
            }
            if (key[0] < rowid) lo = m + 1;
            else hi = m - 1;
          }
          return null;
        } else {
          throw new Error('not a rowid table');
        }
      }
      throw new Error('tree is too deep');
    }

    /** Every record of a table, in key order. For the few-row tables only. */
    async function walk(number, out, depth) {
      if (depth > 40) throw new Error('tree is too deep');
      var node = await page(number);
      var b = node.bytes;
      var indexMax = Math.floor(((usable - 12) * 64) / 255) - 23;
      for (var i = 0; i < node.cells.length; i++) {
        var at = node.cells[i];
        if (node.type === TABLE_INTERIOR) {
          await walk(u32(b, at), out, depth + 1);
          continue;
        }
        if (node.type === INDEX_INTERIOR) {
          await walk(u32(b, at), out, depth + 1);
          at += 4;
        }
        var size = varint(b, at);
        at += size[1];
        var max = indexMax;
        if (node.type === TABLE_LEAF) {
          at += varint(b, at)[1];
          max = usable - 35;
        }
        out.push(record(await payload(b, at, size[0], max)));
      }
      if (node.right) await walk(node.right, out, depth + 1);
      return out;
    }

    // sqlite_schema: type, name, tbl_name, rootpage, sql.
    var roots = new Map();
    (await walk(1, [], 0)).forEach(function (row) {
      if (row[0] === 'table' && row[3]) roots.set(row[1], row[3]);
    });
    function rootOf(table) {
      var root = roots.get(table);
      if (!root) throw new Error('no table ' + table);
      return root;
    }

    return {
      applicationId: u32(header, 68),
      userVersion: u32(header, 60),
      row: async function (table, rowid) { return seek(rootOf(table), rowid); },
      all: async function (table) { return walk(rootOf(table), [], 0); },
    };
  }

  global.LiftSqlite = { open: open };
})(typeof window !== 'undefined' ? window : globalThis);
