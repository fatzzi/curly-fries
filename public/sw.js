/* Curly Fries service worker: makes the installed web app open offline.
 *  - /proxy/* (Sakai traffic: sessions, personal data) is NEVER cached: network only.
 *  - Hashed build files under /_expo/ are immutable: cache-first.
 *  - Page navigations: network first, falling back to the cached app shell when offline.
 *  - Everything else on this origin (icons, wasm, manifest): stale-while-revalidate.
 * Bump VERSION to drop old caches after changing this file. */
const VERSION = 'v1';
const CACHE = `curly-fries-${VERSION}`;
const SHELL = ['/', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('curly-fries-') && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function put(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/proxy/')) return; // never touch Sakai traffic

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => put('/', res))
        .catch(async () => (await caches.match('/')) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/_expo/')) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((res) => put(request, res))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request).then((res) => put(request, res));
      return hit || network;
    }),
  );
});
