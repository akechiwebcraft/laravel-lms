/*
 * The service worker (E28) — installable, and honest about being offline.
 *
 * What it does: caches the offline page and the app's icon at install, then answers **navigations**
 * network-first and falls back to that page when the network is gone. That is the whole of it.
 *
 * What it deliberately does not do, and why each would be a bug rather than a feature:
 *
 *  - **It never caches an API response.** Every one of them is scoped to a signed-in person in one
 *    institute, and a cache is shared by every profile on the device. A stale answer here would be
 *    somebody else's data at worst and a wrong mark at best.
 *  - **It never caches an HTML page other than the offline one.** The pages are server-rendered
 *    per session; serving yesterday's copy of a dashboard would show one learner another's name.
 *  - **It does not sync in the background.** Offline progress already has a durable queue in
 *    IndexedDB that replays through `POST /learn/progress/sync` (E9.8), and a second mechanism
 *    doing the same job would be a second answer about what a learner has finished.
 */

const CACHE = 'akechi-shell-v1';
const OFFLINE_URL = '/offline';
const PRECACHE = [OFFLINE_URL, '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      // A failed precache must not leave a half-installed worker in charge of navigations.
      .then(() => self.skipWaiting())
      .catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Navigations only. Everything else — API calls, RSC payloads, media — goes to the network
  // untouched, which is the point above about not caching anybody's data.
  if (request.mode !== 'navigate' || request.method !== 'GET') return;

  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL);
      return (
        cached ??
        new Response('You are offline.', { status: 503, headers: { 'content-type': 'text/plain' } })
      );
    }),
  );
});
