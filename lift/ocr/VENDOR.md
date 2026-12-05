# Vendored: Tesseract.js 7.0.0 and the English data

Photo import's reader for LIFT web and Coach web. Every file below is the
upstream file unchanged, and each web app copies this folder (not the tests)
into its own `ocr/` and serves it from there: never a CDN. `photo-text.js`
sets every path Tesseract.js would otherwise fetch from jsDelivr
(`workerOptions`), and `photo-text.test.mjs` pins that.

- **Tesseract.js 7.0.0** (npm `tesseract.js`, Apache-2.0): the newest release
  at least two weeks old when vendored (published 2025-12-15). Tarball sha256
  `9a93bf51c3387f945d10a24bf8b3a4bf2e45c7c7161b8242aafbaf9d3c4b606a`, matching
  npm's `dist.integrity`. Files from its `dist/`.
- **tesseract.js-core 7.0.0** (npm `tesseract.js-core`, Apache-2.0): tarball
  sha256 `ba584355515eaff877552022853c0e71f2cb70466e759d1d6940484929718ee0`,
  matching npm's `dist.integrity`. Only the three LSTM cores, with the
  WebAssembly inlined (`.wasm.js`): the legacy engine is never used (OEM 1).
- **tessdata_fast 4.1.0 `eng`** (Apache-2.0): `../eng.traineddata`, the same
  bytes `dugcanlift-kit-android`'s `:liftocr` bundles, compressed here with
  `gzip -n -9` (no name, no timestamp, so the bytes are reproducible).

## All three cores, and why

`corePath` is this folder, so Tesseract.js 7 picks the core the browser can
run: relaxed SIMD, then SIMD, then plain. Pointing it at one file instead
would give up relaxed SIMD where it exists, and vendoring only two would ask
for a missing file on a browser that has relaxed SIMD. Doug chose all three
(2026-12-02). A browser downloads one of them, never all three.

| File | Version | Bytes | sha256 |
|---|---|---|---|
| `tesseract.min.js` | tesseract.js 7.0.0 | 62,961 | `000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e` |
| `worker.min.js` | tesseract.js 7.0.0 | 111,307 | `576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d` |
| `tesseract-core-lstm.wasm.js` | tesseract.js-core 7.0.0 | 3,896,484 | `eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680` |
| `tesseract-core-simd-lstm.wasm.js` | tesseract.js-core 7.0.0 | 3,899,472 | `c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38` |
| `tesseract-core-relaxedsimd-lstm.wasm.js` | tesseract.js-core 7.0.0 | 3,905,767 | `861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3` |
| `eng.traineddata.gz` | tessdata_fast 4.1.0 | 1,967,599 | `f1c22599ed6fd3eb821d87fdb43e09f98b61179a4abe38c43cfca2cdcb9f5ec2` |

Licences: `LICENSE-tesseract.txt` (Tesseract.js and its core), the bundled
third-party notices in `tesseract.min.js.LICENSE.txt` and
`worker.min.js.LICENSE.txt` (the minified files point to them by name), and
`../LICENSE-tessdata.txt`.

## Size

- In the folder: 13.8 MB (three cores of 3.9 MB, 1.97 MB of English data,
  174 KB of library).
- First use in one browser: about 6.0 MB (the library, one core, the data).
  Nothing is fetched until someone picks a picture, and none of it is in a
  service worker's `SHELL`; each app keeps it in a runtime cache named
  `lift-ocr-assets-c58b46a4` / `coach-ocr-assets-c58b46a4`, the first 8 hex of
  the SIMD core's sha256.

## Checked here

`quality.test.mjs` runs the vendored cores in Node (an Emscripten module needs
no npm package) over the shared pictures, prepared by `photo-text.js`'s own
`prepare()`: light, dark, page and the 1170 x 6000 tall capture each read at
0.90 word accuracy or better, and each of the three cores reads the light
picture where Node can run it. No `package.json`: nothing is installed.

## Updating

Take the newest release at least two weeks old, check both tarballs against
npm's `dist.integrity`, copy the same six files, update this table, run
`node ocr/write-checksum.mjs`, and tell both web apps the new cache name.
