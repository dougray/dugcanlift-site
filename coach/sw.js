/* Service worker for LIFT Coach.
 *
 * Caches the app shell so it opens with no connection. Bump CACHE when any
 * shell file changes, or browsers will keep serving the old one.
 */

const CACHE = 'coach-v56';

// The street map's engine (MapLibre, 1 MB) and its glyph ranges are not in
// the install bundle: they are fetched the first time a map is shown and kept
// here, in a cache of their own so a shell bump does not drop them. The name
// carries the first 8 hex digits of the engine's sha256 (map/map-files.sha256),
// so a new engine starts a fresh cache and the old one is pruned. Change this
// with the engine, and map.test.mjs says when you forgot.
const MAP_ASSETS = 'coach-map-assets-45a9b07a';

// Import from a photo reads pictures with Tesseract.js 7, vendored in ocr/:
// the library, its worker, three WebAssembly cores (Tesseract.js picks the
// one the browser can run and fetches only that) and the English data, about
// 6 MB on first use. None of it is in the install bundle -- most coaches
// never import a photo and should not pay for a reader they never use -- and
// none of it is fetched until a picture is picked. Then each file is kept
// here, in a cache of its own so a shell bump does not drop it. The name
// carries the first 8 hex digits of the SIMD core's sha256
// (ocr/ocr-files.sha256), so a new reader starts a fresh cache and the old
// one is pruned. photo-text.js, the small script that loads the rest, is in
// SHELL. photo-import.test.mjs says when this is out of step with the files.
const OCR_ASSETS = 'coach-ocr-assets-c58b46a4';

const SHELL = [
  '/coach/',
  '/coach/index.html',
  '/coach/style.css',
  '/coach/fonts/source-sans-3-latin.woff2',
  '/coach/fonts/source-sans-3-latin-ext.woff2',
  // The words: i18n.js, and the Spanish table it reads (i18n/es.json).
  '/coach/i18n.js',
  '/coach/i18n/es.json',
  '/coach/parser.js',
  '/coach/recipe-import.js',
  '/coach/recipe-link.js',
  '/coach/appearance.js',
  '/coach/route.js',
  '/coach/nutrients.js',
  '/coach/sides.js',
  '/coach/dough.js',
  '/coach/effort.js',
  '/coach/prescriptions.js',
  '/coach/recipe-nutrition.js',
  '/coach/recipe-catalogue.js',
  '/coach/tape.js',
  '/coach/share-import.js',
  '/coach/client-removal.js',
  '/coach/road-picks.js',
  '/coach/chart-dates.js',
  '/coach/plan-log.js',
  '/coach/printout.js',
  '/coach/shopping.js',
  '/coach/plan-day-totals.js',
  // Cook week tools: moving a meal, Duplicate, Add all to the list, and
  // Coach's side of Fill this week.
  '/coach/plan-move.js',
  '/coach/duplicate.js',
  '/coach/add-all.js',
  '/coach/fill-week-plan.js',
  // The kit's Cook rules (aisles, Cook mode, tags, Fill my week, copy
  // names), Coach's side of tags, and Cook mode's screen hold.
  '/coach/cook/aisles.js',
  '/coach/cook/cook-mode.js',
  '/coach/cook/tags.js',
  '/coach/cook/fill-week.js',
  '/coach/cook/copy-name.js',
  '/coach/recipe-tags.js',
  '/coach/screen-hold.js',
  // Only the script that loads the photo reader. The reader itself is
  // fetched on first use and kept in OCR_ASSETS.
  '/coach/ocr/photo-text.js',
  // The street map's own script, css, styles and license text are small, so
  // they install with the shell. MapLibre itself (1 MB, 276 KB on the wire) and
  // the glyph ranges are not here: they are fetched the first time a map is
  // wanted and kept in MAP_ASSETS.
  '/coach/street-offer.js',
  '/coach/map/map.js',
  '/coach/map/maplibre-gl.css',
  '/coach/map/style-light.json',
  '/coach/map/style-dark.json',
  '/coach/map/LICENSE-maplibre.txt',
  '/coach/app.js',
  '/coach/foods.js',
  '/coach/exercises.json',
  // 4.7 KB, and Cook's "Send recipes from your browser" shows it, so it is in
  // the install bundle rather than fetched on first use like the big three.
  '/coach/bookmarklets.json',
  '/coach/manifest.webmanifest',
  '/coach/icon-180.png',
  '/coach/icon-192.png',
  '/coach/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

// Cache Storage is per origin, and this origin also serves LIFT at /lift/, so
// an update deletes only Coach's own old shell caches. `coach-map-tiles` holds
// what a coach downloaded on purpose and is never deleted here; the map assets
// cache is kept while it is the current engine's and pruned when it is not.
// Nothing that is not named `coach-` is ever touched, `lift-*` least of all.
function cachesToDelete(keys, current) {
  return keys.filter((k) => {
    if (!k.startsWith('coach-') || k === current) return false;
    if (k === 'coach-map-tiles') return false;
    if (k.startsWith('coach-map-assets-')) return k !== MAP_ASSETS;
    if (k.startsWith('coach-ocr-assets-')) return k !== OCR_ASSETS;
    return !k.startsWith('coach-map-');
  });
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        cachesToDelete(keys, CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only ever handle our own shell.
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/coach/')) {
    return;
  }

  // The ingredient database is 634 KB, so it is not in the install bundle —
  // but it is cached the first time it is actually used, which is what makes
  // the lookup work in a gym with no signal.
  // Road Food's menus are the same story, at 37 KB: fetched the first time
  // the Road section is opened, then kept. The recipe catalogue too, at 1 MB
  // (200 KB on the wire): fetched the first time the catalogue is opened,
  // never at install, since most coaches write their own recipes and should
  // not pay for 622 they never browse. All three are cache-first, so a new
  // copy of any reaches a coach only with a CACHE bump.
  if (url.pathname === '/coach/foods.json' || url.pathname === '/coach/road-food.json'
      || url.pathname === '/coach/recipes.json') {
    event.respondWith(
      caches.match(event.request).then((hit) => hit || fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }))
    );
    return;
  }

  // The map's files. The ones in SHELL come from the shell cache. The rest
  // (MapLibre, the glyph ranges) are cache-first in MAP_ASSETS and kept the
  // first time they are used. A miss with no connection is a 404 for that one
  // file, never the app's page: MapLibre would read the page as a style or a
  // font and the map would fail in a way that looks like a bug.
  if (url.pathname.startsWith('/coach/map/')) {
    const missing = () => new Response('', { status: 404 });
    if (SHELL.includes(url.pathname)) {
      event.respondWith(
        caches.match(event.request).then((hit) => hit || fetch(event.request).catch(missing))
      );
      return;
    }
    event.respondWith(
      caches.open(MAP_ASSETS).then((cache) => cache.match(event.request).then((hit) => {
        if (hit) return hit;
        return fetch(event.request).then((response) => {
          if (response.ok) cache.put(event.request, response.clone());
          return response;
        }).catch(missing);
      })).catch(missing)
    );
    return;
  }

  // The photo reader's files, the same way: photo-text.js from the shell,
  // the rest cache-first in OCR_ASSETS, kept the first time a picture is
  // read. Offline before that, a miss is a 404 for that file, so the reader
  // fails and the page says it could not read the photo, rather than
  // Tesseract being handed the app's page as a WebAssembly core.
  if (url.pathname.startsWith('/coach/ocr/')) {
    const missing = () => new Response('', { status: 404 });
    if (SHELL.includes(url.pathname)) {
      event.respondWith(
        caches.match(event.request).then((hit) => hit || fetch(event.request).catch(missing))
      );
      return;
    }
    event.respondWith(
      caches.open(OCR_ASSETS).then((cache) => cache.match(event.request).then((hit) => {
        if (hit) return hit;
        return fetch(event.request).then((response) => {
          if (response.ok) cache.put(event.request, response.clone());
          return response;
        }).catch(missing);
      })).catch(missing)
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((hit) => {
      if (hit) return hit;
      return fetch(event.request).catch(() => caches.match('/coach/index.html'));
    })
  );
});
