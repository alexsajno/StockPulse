const DEFAULT_APP_VERSION = 'v2';
const SW_CACHE_REVISION = 'r2';
const CACHE_PREFIX = 'stockpulse-';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/styles.css',
  './css/todo-wizard.css',
  './js/app.js',
  './js/config.js',
  './js/state.js',
  './js/i18n.js',
  './js/db.js',
  './js/firebase-sync.js',
  './js/actions.js',
  './js/render.js',
  './js/todo-wizard.js'
];

async function getAppVersion() {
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
}

async function getCacheName() {
  const version = await getAppVersion();
  return `${CACHE_PREFIX}${version}-${SW_CACHE_REVISION}`;
}

async function cleanupOldCaches(activeCacheName) {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== activeCacheName)
      .map((key) => caches.delete(key))
  );
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    getCacheName().then(async (cacheName) => {
      const cache = await caches.open(cacheName);
      await Promise.all(
        APP_SHELL.map(async (url) => {
          const req = new Request(url, { cache: 'no-store' });
          const res = await fetch(req);
          if (res.ok) {
            await cache.put(url, res);
          }
        })
      );
      await cleanupOldCaches(cacheName);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    getCacheName()
      .then((cacheName) => cleanupOldCaches(cacheName))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isAppAsset =
    event.request.mode === 'navigate' ||
    /\.(?:html|js|css|json|webmanifest)$/.test(url.pathname);

  // Network-first (bypassing browser HTTP cache) for HTML, JS, CSS, and manifest
  if (isAppAsset) {
    event.respondWith(
      fetch(new Request(event.request, { cache: 'no-store' }))
        .then(async (response) => {
          if (response && response.ok) {
            const cacheName = await getCacheName();
            const copy = response.clone();
            const cache = await caches.open(cacheName);
            await cache.put(event.request, copy);
            if (event.request.mode === 'navigate') {
              await cache.put('./index.html', response.clone());
            }
            await cleanupOldCaches(cacheName);
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          return cached || caches.match('./index.html');
        })
    );
    return;
  }

  // Cache-first for static icons/images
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