const CACHE_NAME = 'chaayaco-v21';
const PRECACHE_URLS = [
  '/icon-192.png?v=3',
  '/icon-512.png?v=3',
  '/apple-touch-icon.png?v=3',
  '/chaayaco-logo.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        PRECACHE_URLS.map((url) => cache.add(url).catch(() => undefined))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys
        .filter((k) => k !== CACHE_NAME)
        .map((k) => caches.delete(k).catch(() => false)))
    ).then(() => self.clients.claim())
  );
});

function normalizedUrlString(url) {
  const parsed = new URL(url);
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }
  return parsed.toString();
}

function matchCached(request) {
  return caches.match(request)
    .then((match) => match || caches.match(normalizedUrlString(
      typeof request === 'string' ? request : request.url
    )))
    .catch(() => null);
}

function isPageRequest(request) {
  if (request.mode === 'navigate') return true;
  const lastSegment = new URL(request.url).pathname.split('/').pop() || '';
  return !lastSegment.includes('.');
}

function offlineResponse(request) {
  if (isPageRequest(request)) {
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
  return typeof Response.error === 'function'
    ? Response.error()
    : new Response('', { status: 503, statusText: 'Offline' });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Never cache cross-origin, API, auth, setup, manifests, or service worker updates.
  if (
    url.hostname !== self.location.hostname ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/auth') ||
    url.pathname.startsWith('/setup') ||
    url.pathname === '/sw.js' ||
    url.pathname.endsWith('manifest.json')
  ) return;

  // Hashed Next.js build assets are immutable: serve instantly from phone cache!
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request)
            .then((response) => {
              if (response.ok) {
                cache.put(event.request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => offlineResponse(event.request));
        }),
      ),
    );
    return;
  }

  // Brand icons and static images: instant stale-while-revalidate.
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const net = fetch(event.request).then((response) => {
            if (response.ok) {
              cache.put(event.request, response.clone()).catch(() => undefined);
            }
            return response;
          }).catch(() => cached || offlineResponse(event.request));
          return cached || net;
        })
      )
    );
    return;
  }

  // HTML navigations and RSC payloads: network-first with offline fallback.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(event.request, clone))
              .catch(() => undefined)
          );
        }
        if (event.request.mode !== 'navigate' || response.ok || response.status < 500) {
          return response;
        }
        return matchCached(event.request)
          .then((cached) => cached || matchCached('/dashboard'))
          .then((cached) => cached || response);
      })
      .catch(() => matchCached(event.request)
        .then((cached) => cached || (
          isPageRequest(event.request) ? matchCached('/dashboard') : null
        ))
        .then((cached) => cached || offlineResponse(event.request))
      )
  );
});
