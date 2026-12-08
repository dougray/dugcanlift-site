/* A retail barcode read the one way every LIFT build reads it: digits only, the
 * GS1 check digit checked before anything is looked up, then leading zeros
 * stripped, so a product's UPC-A, EAN-13 and GTIN-14 spellings meet. All zeros
 * passes the arithmetic and fails by rule. A port of LIFT iPhone's
 * Barcode.swift; fixtures/barcodes.json is the shared fixture.
 *
 * `code` is what is stored and looked up; `printed` only shows the person the
 * digits as their packet prints them.
 */
(function (global) {
  'use strict';

  var RETAIL_LENGTHS = [8, 12, 13, 14];

  /** `raw` without spaces and dashes, or null when anything but digits is left. */
  function compact(raw) {
    var out = String(raw).replace(/[\s-]/g, '');
    return /^[0-9]*$/.test(out) ? out : null;
  }

  /** True when `digits` passes the GS1 check digit and is not all zeros. */
  function checksOut(digits) {
    if (!/^[0-9]+$/.test(digits) || /^0+$/.test(digits)) return false;
    var sum = 0;
    for (var i = digits.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) {
      sum += Number(digits[i]) * weight;
    }
    return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
  }

  /** UPC-E (number system, six digits, check) to UPC-A, or null. */
  function expandUpce(code) {
    if (!/^[01][0-9]{7}$/.test(code)) return null;
    var m = code.slice(1, 7);
    var body;
    if (m[5] <= '2') body = m[0] + m[1] + m[5] + '0000' + m[2] + m[3] + m[4];
    else if (m[5] === '3') body = m.slice(0, 3) + '00000' + m[3] + m[4];
    else if (m[5] === '4') body = m.slice(0, 4) + '00000' + m[4];
    else body = m.slice(0, 5) + '0000' + m[5];
    return code[0] + body + code[7];
  }

  function checked(digits, printed) {
    if (RETAIL_LENGTHS.indexOf(digits.length) === -1 || !checksOut(digits)) return null;
    return { code: digits.replace(/^0+/, ''), printed: printed };
  }

  /** `symbology` is 'upce' only when a scanner said so: a typed 8-digit code is
   *  EAN-8. Null means the code did not read cleanly. */
  function read(raw, symbology) {
    var digits = compact(raw);
    if (digits === null) return null;
    if (symbology === 'upce') {
      if (digits.length === 12 || digits.length === 13) return checked(digits, digits);
      var full = expandUpce(digits);
      return full ? checked(full, digits) : null;
    }
    return checked(digits, digits);
  }

  /** The barcode in what was typed into a search box, or null so it searches
   *  by name, as a mistyped number does on the phones. */
  function typed(query) {
    var digits = compact(query);
    if (digits === null || digits.length < 8 || digits.length > 14) return null;
    return read(digits);
  }

  global.LiftBarcode = { read: read, typed: typed, checksOut: checksOut, expandUpce: expandUpce };
})(typeof window !== 'undefined' ? window : globalThis);
