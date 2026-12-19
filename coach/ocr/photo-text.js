/* Photo import's reader for LIFT web and Coach web.
 *
 * The source of truth is dugcanlift-kit's ocr/web/photo-text.js. Each app
 * copies ocr/web/ (not package.json, the lock or the tests) into its own ocr/
 * folder and pins every file to ocr/ocr-files.sha256. Never edit a copy.
 *
 * Tesseract.js 7.0.0, its worker, its three LSTM WebAssembly cores and the
 * English data (ocr/web/VENDOR.md) are served from the app's own folder (configure({ base: '/lift/ocr/' }) or
 * '/coach/ocr/'), never a CDN: workerOptions sets every path, turns off the
 * blob worker and Tesseract's own cache, and a test pins it. The library is
 * loaded by a script tag the first time someone picks a picture, and not
 * before. The picture is read in memory and dropped; it is never stored and
 * never sent.
 *
 * Each picture is prepared as ocr/PREPARATION.md says (the numbers below are
 * preparation.json's, and a test checks they still are), read strip by strip
 * in one worker, and joined by the rule PhotoRecipeText holds in the Swift and
 * Kotlin kits.
 *
 * Classic script, no build step: sets window.LiftPhotoText.
 */
(function (window) {
  'use strict';

  // preparation.json, inlined.
  var LUMA = [0.299, 0.587, 0.114];
  var INVERT_BELOW_MEAN = 127.5;
  var MIN_SHORT_SIDE = 1200;
  var MAX_LONG_SIDE = 3000;
  var STRIP_ASPECT = 2.5;
  var STRIP_OVERLAP = 100;
  var STRETCH_LOW = 1;
  var STRETCH_HIGH = 99;
  var MAX_PICTURES = 4;

  var cfg = { base: '/lift/ocr/' };
  var loading = null;

  function configure(options) {
    if (options && typeof options.base === 'string') cfg.base = options.base;
    return cfg;
  }

  // MARK: - The join rule (PhotoRecipeText)

  var EDGES = /^\s+|\s+$/g;

  function cleaned(blocks) {
    return (blocks || []).map(function (block) {
      return (block || []).map(function (l) { return String(l).replace(EDGES, ''); })
        .filter(function (l) { return l !== ''; });
    }).filter(function (block) { return block.length; });
  }

  /** Pictures (blocks of lines) into the box's text. */
  function join(pictures) {
    var out = [];
    (pictures || []).forEach(function (p) { cleaned(p).forEach(function (b) { out.push(b.join('\n')); }); });
    return out.join('\n\n');
  }

  /** One tall picture's strips back into its blocks, a seam line kept once. */
  function joinStrips(strips) {
    var out = [];
    (strips || []).forEach(function (strip) {
      var blocks = cleaned(strip);
      var lastBlock = out[out.length - 1];
      if (lastBlock && blocks.length && blocks[0][0] === lastBlock[lastBlock.length - 1]) {
        var rest = blocks.shift().slice(1);
        Array.prototype.push.apply(lastBlock, rest);
      }
      Array.prototype.push.apply(out, blocks);
    });
    return out;
  }

  function wordsOf(text) {
    return String(text).toLowerCase().split(/\s+/).filter(function (w) { return w !== ''; });
  }

  /** 1 - word edit distance / reference words, lowercase, never below 0. */
  function wordAccuracy(reference, read) {
    var ref = wordsOf(reference);
    var got = wordsOf(read);
    if (!ref.length) return got.length ? 0 : 1;
    var prev = [];
    for (var j = 0; j <= got.length; j++) prev.push(j);
    for (var i = 0; i < ref.length; i++) {
      var row = [i + 1];
      for (var k = 0; k < got.length; k++) {
        row.push(Math.min(prev[k + 1] + 1, row[k] + 1, prev[k] + (ref[i] === got[k] ? 0 : 1)));
      }
      prev = row;
    }
    return Math.max(0, 1 - prev[got.length] / ref.length);
  }

  // MARK: - Preparation (ocr/PREPARATION.md)

  /** Step 2: round(0.299 R + 0.587 G + 0.114 B) per RGBA pixel. */
  function gray(rgba) {
    var n = rgba.length >> 2;
    var out = new Uint8ClampedArray(n);
    for (var i = 0; i < n; i++) {
      out[i] = Math.round(LUMA[0] * rgba[i * 4] + LUMA[1] * rgba[i * 4 + 1] + LUMA[2] * rgba[i * 4 + 2]);
    }
    return out;
  }

  /** Step 3: whether a picture this gray is dark enough to invert. */
  function shouldInvert(g) {
    if (!g.length) return false;
    var sum = 0;
    for (var i = 0; i < g.length; i++) sum += g[i];
    return sum / g.length < INVERT_BELOW_MEAN;
  }

  function isTall(w, h) { return h / w > STRIP_ASPECT; }

  /** Step 4: the size a w x h picture is scaled to, [outW, outH]. */
  function scaledSize(w, h) {
    var s = 1;
    var short = Math.min(w, h);
    if (short < MIN_SHORT_SIDE) s = MIN_SHORT_SIDE / short;
    if (isTall(w, h)) {
      if (w * s > MAX_LONG_SIDE) s = MAX_LONG_SIDE / w;
    } else if (Math.max(w, h) * s > MAX_LONG_SIDE) {
      s = MAX_LONG_SIDE / Math.max(w, h);
    }
    return [Math.round(w * s), Math.round(h * s)];
  }

  /** Step 6: the [top, bottom) rows of each strip of a w x h picture, once scaled. */
  function strips(w, h) {
    var outH = scaledSize(w, h)[1];
    if (!isTall(w, h)) return [[0, outH]];
    var out = [];
    var step = MAX_LONG_SIDE - STRIP_OVERLAP;
    for (var top = 0; ; top += step) {
      var bottom = Math.min(top + MAX_LONG_SIDE, outH);
      out.push([top, bottom]);
      if (bottom === outH) break;
    }
    return out;
  }

  /** Step 5: the 1st percentile to 0, the 99th to 255, clamped; flat is left alone. */
  function stretch(g) {
    var n = g.length;
    if (!n) return new Uint8ClampedArray(0);
    // The k-th smallest value, from a histogram: the same answer as sorting.
    var counts = new Array(256).fill(0);
    for (var c = 0; c < n; c++) counts[g[c]] += 1;
    function nth(k) {
      for (var v = 0, seen = 0; v < 256; v++) { seen += counts[v]; if (seen > k) return v; }
      return 255;
    }
    var lo = nth(Math.floor(((n - 1) * STRETCH_LOW) / 100));
    var hi = nth(Math.floor(((n - 1) * STRETCH_HIGH + 99) / 100));
    var out = new Uint8ClampedArray(n);
    for (var i = 0; i < n; i++) {
      out[i] = hi === lo ? g[i] : Math.max(0, Math.min(255, Math.round(((g[i] - lo) * 255) / (hi - lo))));
    }
    return out;
  }

  /** Bilinear scaling of a gray buffer. */
  function scale(g, w, h, outW, outH) {
    if (outW === w && outH === h) return g;
    var out = new Uint8ClampedArray(outW * outH);
    var sx = w / outW;
    var sy = h / outH;
    for (var y = 0; y < outH; y++) {
      var fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5));
      var y0 = Math.floor(fy);
      var y1 = Math.min(h - 1, y0 + 1);
      var dy = fy - y0;
      for (var x = 0; x < outW; x++) {
        var fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5));
        var x0 = Math.floor(fx);
        var x1 = Math.min(w - 1, x0 + 1);
        var dx = fx - x0;
        var top = g[y0 * w + x0] * (1 - dx) + g[y0 * w + x1] * dx;
        var bottom = g[y1 * w + x0] * (1 - dx) + g[y1 * w + x1] * dx;
        out[y * outW + x] = Math.round(top * (1 - dy) + bottom * dy);
      }
    }
    return out;
  }

  /**
   * A decoded, upright picture ({ width, height, data: RGBA }) prepared for
   * Tesseract: [{ width, height, data: gray }], one per strip.
   */
  function prepare(imageData) {
    var w = imageData.width;
    var h = imageData.height;
    var g = gray(imageData.data);
    if (shouldInvert(g)) for (var i = 0; i < g.length; i++) g[i] = 255 - g[i];
    var size = scaledSize(w, h);
    var s = stretch(scale(g, w, h, size[0], size[1]));
    return strips(w, h).map(function (r) {
      return { width: size[0], height: r[1] - r[0], data: s.subarray(r[0] * size[0], r[1] * size[0]) };
    });
  }

  // MARK: - Reading

  /**
   * Tesseract.js's options: everything from this app's own folder, nothing
   * cached by Tesseract. corePath is the folder, so Tesseract.js picks the
   * relaxed-SIMD, SIMD or plain LSTM core the browser can run; all three are
   * vendored. The worker adds its own "/" to corePath and langPath, so neither
   * ends in one ("/lift/ocr//eng.traineddata.gz" is a different cache key).
   */
  function workerOptions(base) {
    var folder = base.replace(/\/+$/, '');
    return {
      workerPath: folder + '/worker.min.js',
      corePath: folder,
      langPath: folder,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'none',
    };
  }

  function loadLibrary() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var script = window.document.createElement('script');
      script.src = cfg.base + 'tesseract.min.js';
      script.onload = function () { resolve(window.Tesseract); };
      script.onerror = function () { loading = null; reject(new Error('reader unavailable')); };
      window.document.head.appendChild(script);
    });
    return loading;
  }

  function stripCanvas(strip) {
    var canvas = new window.OffscreenCanvas(strip.width, strip.height);
    var rgba = new Uint8ClampedArray(strip.width * strip.height * 4);
    for (var i = 0; i < strip.data.length; i++) {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = strip.data[i];
      rgba[i * 4 + 3] = 255;
    }
    canvas.getContext('2d').putImageData(new window.ImageData(rgba, strip.width, strip.height), 0, 0);
    return canvas;
  }

  /** A Tesseract result's blocks as arrays of line texts. */
  function blocksOf(result) {
    var blocks = (result && result.data && result.data.blocks) || [];
    return blocks.map(function (b) {
      var lines = [];
      (b.paragraphs || []).forEach(function (p) {
        (p.lines || []).forEach(function (l) { lines.push(String(l.text || '')); });
      });
      return lines;
    });
  }

  /**
   * Reads up to four picked files in order and resolves to the box's text
   * ('' when nothing was read). onProgress(done, total) after each picture.
   */
  async function read(files, onProgress) {
    var list = Array.prototype.slice.call(files || [], 0, MAX_PICTURES);
    if (!list.length) return '';
    var Tesseract = await loadLibrary();
    var worker = await Tesseract.createWorker('eng', 1, workerOptions(cfg.base));
    try {
      // Automatic page layout (3): a caption's title, list and steps come
      // back as separate blocks, as Vision's do on iPhone.
      await worker.setParameters({ tessedit_pageseg_mode: '3' });
      var pictures = [];
      for (var i = 0; i < list.length; i++) {
        var bitmap = await window.createImageBitmap(list[i], { imageOrientation: 'from-image' });
        var canvas = new window.OffscreenCanvas(bitmap.width, bitmap.height);
        var ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        var pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var stripResults = [];
        var prepared = prepare(pixels);
        for (var k = 0; k < prepared.length; k++) {
          stripResults.push(blocksOf(await worker.recognize(stripCanvas(prepared[k]), {}, { blocks: true })));
        }
        pictures.push(joinStrips(stripResults));
        if (onProgress) onProgress(i + 1, list.length);
      }
      return join(pictures);
    } finally {
      await worker.terminate();
    }
  }

  window.LiftPhotoText = {
    MAX_PICTURES: MAX_PICTURES,
    configure: configure,
    join: join,
    joinStrips: joinStrips,
    wordAccuracy: wordAccuracy,
    gray: gray,
    shouldInvert: shouldInvert,
    scaledSize: scaledSize,
    strips: strips,
    stretch: stretch,
    prepare: prepare,
    workerOptions: workerOptions,
    blocksOf: blocksOf,
    read: read,
    // For the tests: the numbers above, to compare with preparation.json.
    constants: {
      lumaWeights: LUMA, invertBelowMean: INVERT_BELOW_MEAN, minShortSidePx: MIN_SHORT_SIDE,
      maxLongSidePx: MAX_LONG_SIDE, stripAspect: STRIP_ASPECT, stripOverlapPx: STRIP_OVERLAP,
      stretchLowPercentile: STRETCH_LOW, stretchHighPercentile: STRETCH_HIGH,
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
