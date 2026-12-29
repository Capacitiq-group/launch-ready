// ============================================================================
// Our Little Space — Service Worker
//
// Security constraints (non-negotiable):
//   - Never cache HTML navigations. HTML may contain user-scoped data.
//   - Never cache cross-origin requests. Supabase lives on its own origin.
//   - Never cache any request carrying an Authorization header.
//   - Never cache /api/, /supabase/, or Supabase-style v1 data endpoints.
//   - Cache ONLY: the app shell ("/"), the offline page, and same-origin
//     static assets (.js, .css, fonts, icons, images).
//   - Bump CACHE_VERSION when changing shell behaviour.
// ============================================================================

const CACHE_VERSION = 'v1';
const SHELL_CACHE = `ols-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `ols-runtime-${CACHE_VERSION}`;
const CACHE_PREFIX = 'ols-';

// Precache only what cannot contain user data.
const SHELL_ASSETS = ['/', '/offline.html'];

// ---------------------------------------------------------------------------
// Install
// ---------------------------------------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          SHELL_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })))
        )
      )
      .then(() => self.skipWaiting())
  );
});

// ---------------------------------------------------------------------------
// Activate — drop caches from older versions
// ---------------------------------------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 1. Only GET requests.
  if (request.method !== 'GET') return;

  // 2. Same origin only. This alone keeps all Supabase data off the cache.
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 3. Never intercept anything carrying credentials.
  if (request.headers.get('authorization')) return;

  // 4. Skip API-shaped paths.
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/supabase/')) return;
  if (/\/(rest|auth|storage|realtime)\/v1(\/|$)/.test(url.pathname)) return;

  // 5. Navigations: network-first, fallback to the shell, then offline page.
  //    We deliberately do NOT cache the response — navigations may be
  //    personalised by the server and must not outlive a logout.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        return (
          (await cache.match('/')) ||
          (await cache.match('/offline.html')) ||
          new Response('You are offline.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          })
        );
      })
    );
    return;
  }

  // 6. Static assets: cache-first, fallback to network.
  event.respondWith(
    (async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        // Only cache clean same-origin responses.
        if (response.ok && response.type === 'basic') {
          cache.put(request, response.clone());
        }
        return response;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })()
  );
});

// ---------------------------------------------------------------------------
// Message channel — used by the client to purge caches on logout
// ---------------------------------------------------------------------------
self.addEventListener('message', (event) => {
  const data = event.data || {};

  if (data.type === 'CLEAR_ALL_CACHES') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ ok: true });
          }
        })
    );
  }
});
