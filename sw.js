const DEFAULT_APP_VERSION = 'v1';
const CACHE_PREFIX = 'stockpulse-';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/styles.css',
  './js/app.js',
  './js/config.js',
  './js/state.js',
  './js/i18n.js',
  './js/db.js',
  './js/firebase-sync.js',
  './js/actions.js',
  './js/render.js'
];

let resolvedVersionPromise = null;

async function getAppVersion() {
  if (!resolvedVersionPromise) {
    resolvedVersionPromise = (async () => {
      try {
        const res = await fetch('./js/config.js', { cache: 'no-store' });
        if (res.ok) {
          const text = await res.text();
          const match = text.match(/export\s+const\s+APP_VERSION\s*=\s*['"`]([^'"`]+)['"`]/);
          if (match && match[1]) return match[1].trim();
        }
      } catch (_) {
        // Fallback if offline or fetch fails
      }
      return DEFAULT_APP_VERSION;
    })();
  }
  return resolvedVersionPromise;
}

async function getCacheName() {
  const version = await getAppVersion();
  return `${CACHE_PREFIX}${version}`;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    getCacheName().then((cacheName) =>
      caches.open(cacheName).then((cache) => cache.addAll(APP_SHELL))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    getCacheName().then((cacheName) =>
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== cacheName)
            .map((key) => caches.delete(key))
        )
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for page navigations so HTML/entry updates aren't stuck on old cached pages
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(async (response) => {
          if (response && response.ok) {
            const cacheName = await getCacheName();
            const copy = response.clone();
            caches.open(cacheName).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((res) => res || caches.match('./index.html')))
    );
    return;
  }

  // Cache-first with network fallback & runtime cache population for static assets
  event.respondWith(
    caches.match(event.request).then(async (cached) => {
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response && response.status === 200 && response.type === 'basic') {
        const cacheName = await getCacheName();
        const copy = response.clone();
        caches.open(cacheName).then((cache) => cache.put(event.request, copy));
      }
      return response;
    })
  );
});