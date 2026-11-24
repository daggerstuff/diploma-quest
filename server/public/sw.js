// Bump the release name whenever the shell list changes. The install fills the cache this
// worker serves from directly and a failed install deletes it, so the release the running
// worker still serves (an older name) is never touched until this one activates.
const CACHE='dq-shell-v3';
const APP_SHELL='/?web=1';
const SHELL=[
  APP_SHELL,
  '/app.js',
  '/notifications.js',
  '/icons.js',
  '/birthday.js',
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
  '/icon-512.png'
];
const MUTABLE=new Set([...SHELL,...ASSETS]);
const CACHEABLE=/^\/(?:fonts|art)\/|\.(?:js|css|png|webp|svg|woff2|webmanifest|json)$/;

// A shell file that cannot be cached fails the install: activating without /app.js
// would leave the next offline launch with nothing to boot from. The set lands in the cache
// this worker serves from, because storage is counted per origin and a second copy of the
// shell can exhaust a quota that fits one: a first visit would then install nothing at all.
// A failed download removes the half-written release and leaves the running one serving.
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    await caches.delete(CACHE);
    const release=await caches.open(CACHE);
    try{
      await Promise.all([
        Promise.all(SHELL.map(url=>release.add(url))),
        Promise.all(ASSETS.map(url=>release.add(url).catch(()=>{})))
      ]);
    }catch(error){
      await caches.delete(CACHE);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

// Storage can be refused outright (private mode, a full quota) and then open() or match()
// reject, which must never take the page down with it: the cache is a best effort here.
async function read(key){
  try{return await (await caches.open(CACHE)).match(key)}catch{return null}
}

async function keep(request,response){
  try{await (await caches.open(CACHE)).put(request,response)}catch{}
}

// Shell files ship under fixed URLs, so cache-first would keep serving the previous release.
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
  if(request.mode==='navigate'||MUTABLE.has(url.pathname)){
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
