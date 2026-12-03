/* Number text for the Train tools (warm-ups, lighter weeks, records, effort,
 * tape), ported from dugcanlift-kit's data/dough-reference.mjs, which every
 * build's case tables are checked against.
 *
 * - roundText: half away from zero on the value's shortest decimal string, so
 *   an exact binary tie rounds the same as Swift's Decimal and Kotlin's
 *   BigDecimal, and 10 - 7.3 reads "2.7". Trailing zeros and a bare point
 *   dropped: "185", "2.5", "1.25".
 * - grouped: "4050" -> "4,050", a comma in every locale (the dough rule).
 *
 * Plain script: sets window.LiftTrainNumbers. Pure.
 */
(function (global) {
  'use strict';

  function roundText(value, places) {
    if (!isFinite(value)) throw new Error('not a finite number: ' + value);
    var negative = value < 0;
    var s = String(Math.abs(value));
    if (/e/i.test(s)) {
      // Only a tiny or huge value reaches here; expand it without inventing digits.
      var parts = s.split(/e/i);
      var exp = Number(parts[1]);
      var m = parts[0].split('.');
      var mi = m[0], mf = m[1] || '';
      var digits = mi + mf;
      var point = mi.length + exp;
      s = point <= 0 ? '0.' + '0'.repeat(-point) + digits
        : point >= digits.length ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
    }
    var split = s.split('.');
    var intPart = split[0], fracPart = split[1] || '';
    var scaled = BigInt(intPart + fracPart.slice(0, places).padEnd(places, '0'));
    if ((fracPart.charAt(places) || '0') >= '5') scaled += BigInt(1);
    var text = scaled.toString().padStart(places + 1, '0');
    if (places > 0) {
      text = text.slice(0, text.length - places) + '.' + text.slice(text.length - places);
      text = text.replace(/0+$/, '').replace(/\.$/, '');
    }
    if (negative && text !== '0') text = '-' + text;
    return text;
  }

  function grouped(text) {
    var parts = String(text).split('.');
    var i = parts[0];
    var sign = i.charAt(0) === '-' ? '-' : '';
    var digits = sign ? i.slice(1) : i;
    var withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + withCommas + (parts.length > 1 ? '.' + parts[1] : '');
  }

  /** Two places, the trimmed text every Train line prints a weight with. */
  function text(value) { return roundText(value, 2); }

  global.LiftTrainNumbers = { roundText: roundText, grouped: grouped, text: text };
})(typeof window !== 'undefined' ? window : globalThis);
