/* Service worker for LIFT.
 *
 * Caches the app shell so it opens with no connection. Bump CACHE when any
 * shell file changes, or browsers will keep serving the old one.
 */

const CACHE = 'lift-v75';

const SHELL = [
  '/lift/',
  '/lift/index.html',
  '/lift/style.css',
  '/lift/fonts/source-sans-3-latin.woff2',
  '/lift/fonts/source-sans-3-latin-ext.woff2',
  '/lift/appearance.js',
  '/lift/app.js',
  '/lift/nutrients.js',
  '/lift/foods.js',
  '/lift/food-amount.js',
  '/lift/backup.js',
  '/lift/routines.js',
  '/lift/my-equipment.js',
  '/lift/rotation.js',
  '/lift/train-numbers.js',
  '/lift/effort.js',
  '/lift/deload.js',
  '/lift/progression.js',
  '/lift/sides.js',
  '/lift/set-types.js',
  '/lift/plates.js',
  '/lift/gyms.js',
  '/lift/warmup.js',
  '/lift/personal-bests.js',
  '/lift/split-picks.js',
  '/lift/exercise-sort.js',
  '/lift/tape.js',
  '/lift/cook/copy-name.js',
  '/lift/live-session.js',
  '/lift/plan-log.js',
  '/lift/outdoor.js',
  '/lift/workout-csv.js',
  '/lift/progress.js',
  '/lift/road-food.js',
  '/lift/recipe-import.js',
  '/lift/recipe-link.js',
  '/lift/bookmarklets.json',
  '/lift/recipe-catalog.js',
  '/lift/dough.js',
  '/lift/shopping.js',
  '/lift/plan-day-totals.js',
  '/lift/splits.json',
  '/lift/jsqr.js',
  '/lift/watch-scan.js',
  '/lift/exercises.json',
  '/lift/manifest.webmanifest',
  '/lift/icon-192.png',
  '/lift/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

/* The caches an update deletes: LIFT's own old shells, and nothing else.
 * Cache Storage is per origin, and www.dugcanlift.com serves Coach at /coach/
 * beside LIFT at /lift/, so Coach web's caches (coach-*) live next to LIFT's.
 * Deleting every cache that was not the current shell emptied Coach's offline
 * copy and its downloaded map files whenever LIFT updated. */
function cachesToDelete(keys, current) {
  return keys.filter((k) => k !== current && /^lift-v\d+$/.test(k));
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

  // Only ever handle our own shell. Open Food Facts requests must go straight
  // to the network — caching food lookups would serve stale nutrition data,
  // and a cached failure would look like the feature is broken.
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/lift/')) {
    return;
  }

  // The ingredient database is 718 KB, so it is not in the install bundle —
  // but it is cached the first time it is actually used, which is what makes
  // the lookup work in a gym with no signal. Road Food's menus are the same:
  // fetched when Road Food first opens, then kept for the interstate. So is the
  // recipe catalogue (1 MB): most people never open it, and an install that
  // fetched it for everyone would be the largest file in the app. All three
  // are cache-first, so a new copy reaches people only with a CACHE bump.
  if (url.pathname === '/lift/foods.json' || url.pathname === '/lift/road-food.json'
      || url.pathname === '/lift/recipes.json') {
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

  event.respondWith(
    caches.match(event.request).then((hit) => {
      if (hit) return hit;
      return fetch(event.request).catch(() => caches.match('/lift/index.html'));
    })
  );
});
