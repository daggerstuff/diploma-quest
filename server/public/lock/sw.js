// The lock surface must open with no network: the shell is precached and the last countdown
// payload is replayed. The countdown itself keeps ticking from the cached target instant.
const CACHE = 'dq-lock-v1';
const SHELL = [
  '/lock/',
  '/lock/app.js',
  '/lock/style.css',
  '/lock/manifest.webmanifest',
  '/lock/icon-192.png',
  '/lock/icon-512.png',
  '/fonts/press-start-2p-latin.woff2',
  '/fonts/pixelify-sans-latin.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/api/countdown') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put('/api/countdown', copy));
          return response;
        })
        .catch(() => caches.match('/api/countdown'))
    );
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/apk/') || url.pathname.startsWith('/ipa/')) return;

  event.respondWith(
    caches.match(request).then(hit => hit || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
