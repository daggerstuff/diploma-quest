// Bump the release name when the shell list changes or when shipping a named release, and keep it
// stable otherwise: the install refreshes the cache this worker serves from in place, so a
// worker-only update never empties the shell the running release still answers from. The previous
// release keeps its own cache until this one activates.
const CACHE='dq-shell-v11';
const APP_SHELL='/?web=1';
const SHELL=[
  APP_SHELL,
  '/app.js',
  '/arcade.js',
  '/notifications.js',
  '/icons.js',
  '/birthday.js',
  '/newyear.js',
  '/intro.js',
  '/usci-schedule.js',
  '/usci-verify.js',
  '/style.css',
  '/manifest.webmanifest'
];
// Decorative assets ship with the shell but cannot cost it an offline launch.
const ASSETS=[
  '/favicon.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  // The lock theme's room and type: decorative, so a failed copy never fails the install.
  '/fonts/outfit-latin.woff2',
  '/fonts/plus-jakarta-sans-latin.woff2',
  '/fonts/press-start-2p-latin.woff2',
  '/fonts/pixelify-sans-latin.woff2',
  '/art/command-center-far.svg',
  '/art/command-center-near.svg',
  '/art/rpg-frame.svg',
  '/art/adventure-study.svg',
  '/art/reward-vault.svg',
  '/art/world-tiles.webp',
  '/art/ellie-welcome.webp',
  '/art/ellie-guide.webp',
  '/art/ellie-thinking.webp',
  '/art/ellie-celebrate.webp',
  '/art/ellie-jackpot.webp',
  '/art/ellie-encourage.webp',
  '/art/ellie-master.webp',
  '/art/newyear-pattern.webp',
  '/art/ellie-newyear-welcome.webp',
  '/art/ellie-newyear-guide.webp',
  '/art/ellie-newyear-thinking.webp',
  '/art/ellie-newyear-celebrate.webp',
  '/art/ellie-newyear-encourage.webp',
  '/art/ellie-newyear-master.webp'
];
const MUTABLE=new Set([...SHELL,...ASSETS]);
const CACHEABLE=/\.(?:js|css|png|webp|svg|woff2|webmanifest|json)$/;
// Art and fonts change between releases under stable urls, so they never take the
// cache-first path that would keep answering with the copy of an older release.
const REFRESH=/^\/(?:fonts\/|art\/|landing\.js$)/;

// A cache key arrives as a path in the tests and as a Request object in a browser.
const nameOf=key=>{const url=new URL(typeof key==='string'?key:key.url,location.origin);return `${url.pathname}${url.search}`};

// A shell file that cannot be cached fails the install: activating without /app.js would leave
// the next offline launch with nothing to boot from, and storage is counted per origin, so a
// second copy of the shell can exhaust a quota that fits one. The set therefore lands in the
// cache this worker serves from, and every entry the install replaces is held first: the cache
// the running release answers from is never empty and never half-updated, because a failed
// download puts the replaced entries back and drops only the keys this install introduced.
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const release=await caches.open(CACHE);
    const held=new Map();
    for(const key of await release.keys())held.set(nameOf(key),await release.match(key));
    try{
      await Promise.all([
        Promise.all(SHELL.map(url=>release.add(url))),
        Promise.all(ASSETS.map(url=>release.add(url).catch(()=>{})))
      ]);
    }catch(error){
      await Promise.all([...held].map(([key,response])=>response?release.put(key,response):release.delete(key)));
      const introduced=(await release.keys()).map(nameOf).filter(key=>!held.has(key));
      await Promise.all(introduced.map(key=>release.delete(key)));
      throw error;
    }
    await self.skipWaiting();
  })());
});

// Cache Storage belongs to the origin, not to this worker's scope: deleting every other name
// would take the lock surface's dq-lock-* release with it, so only this app's own releases are
// ours to remove.
const OWNED='dq-shell-';
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(OWNED)&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

// Storage can be refused outright (private mode, a full quota) and then open() or match()
// reject, which must never take the page down with it: the cache is a best effort here.
async function read(key){
  try{return await (await caches.open(CACHE)).match(key)}catch{return null}
}

async function keep(request,response){
  try{await (await caches.open(CACHE)).put(request,response)}catch{}
}

// Shell files, art and fonts ship under fixed URLs, so cache-first would keep serving the
// previous release; these refresh from the network and stay cached for the offline launch.
async function fresh(request){
  let response=null;
  try{response=await fetch(request)}catch{}
  if(response){if(response.ok)await keep(request,response.clone());return response}
  // Install caches the canonical shell url, so an offline navigation to the bare root falls back to it.
  const fallback=request.mode==='navigate'?APP_SHELL:null;
  return (await read(request))||(fallback?await read(fallback):null)||Response.error();
}

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==location.origin)return;
  if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/apk/'))return;
  // The installer and the sideload source are release metadata: never answer them from a cache.
  if(url.pathname.startsWith('/ipa/')||url.pathname==='/altstore.json')return;
  if(request.mode==='navigate'||MUTABLE.has(url.pathname)||REFRESH.test(url.pathname)){
    event.respondWith(fresh(request));
    return;
  }
  event.respondWith((async()=>{
    const cached=await read(request);
    if(cached)return cached;
    try{
      const response=await fetch(request);
      if(response.ok&&CACHEABLE.test(url.pathname))event.waitUntil(keep(request,response.clone()));
      return response;
    }catch{return Response.error()}
  })());
});
