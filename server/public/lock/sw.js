// The lock surface must open with no network: the shell is precached and the last countdown
// payload is replayed. The countdown itself keeps ticking from the cached target instant.
const CACHE = 'dq-lock-v5';
// Required for the surface to boot offline; a miss here fails the install on purpose.
const SHELL = [
  '/lock/',
  '/lock/app.js',
  '/lock/style.css',
  '/lock/manifest.webmanifest',
  '/lock/icon-192.png',
  '/lock/icon-512.png'
];
// The room scene, crest and type are decorative: like the main app's asset list, a failed
// copy must not cost the countdown an offline launch, so each is cached best-effort.
const ASSETS = [
  '/fonts/press-start-2p-latin.woff2',
  '/fonts/outfit-latin.woff2',
  '/fonts/plus-jakarta-sans-latin.woff2',
  '/art/ellie-welcome.webp',
  '/art/ellie-newyear-welcome.webp',
  '/art/newyear-pattern.webp',
  '/art/command-center-far.svg'
];

self.addEventListener('install', event => {
  // `addAll` resolves to `undefined`, so the asset pass must read the cache from the closure,
  // not from the promise chain.
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      cache.addAll(SHELL)
        .then(() => Promise.all(ASSETS.map(url => cache.add(url).catch(() => {}))))
    ).then(() => self.skipWaiting())
  );
});

// Cache Storage belongs to the origin, not to this worker's scope, so deleting every other
// name would take the main app's `dq-shell-*` release with it and leave the PWA unable to boot
// offline. Only obsolete releases of this surface are ours to remove.
const OWNED = 'dq-lock-';

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(OWNED) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// A worker may be stopped as soon as the response settles, so a write that is not registered
// with event.waitUntil is not guaranteed to happen. A refused write must not cost the page a
// response the network did deliver.
function persist(key, response) {
  return caches.open(CACHE).then(cache => cache.put(key, response)).catch(() => {});
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/api/countdown') {
    event.respondWith(
      fetch(request)
        .then(response => {
          event.waitUntil(persist('/api/countdown', response.clone()));
          return response;
        })
        .catch(() => caches.match('/api/countdown'))
    );
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/apk/') || url.pathname.startsWith('/ipa/')) return;

  event.respondWith(
    caches.match(request)
      .then(hit => hit || fetch(request).then(response => {
        if (response.ok) event.waitUntil(persist(request, response.clone()));
        return response;
      }))
      .catch(error => {
        if (request.mode !== 'navigate') throw error;
        return caches.match('/lock/');
      })
  );
});
