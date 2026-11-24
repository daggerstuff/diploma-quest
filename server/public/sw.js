const CACHE='dq-shell-v2';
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
  '/manifest.webmanifest',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png'
];
const MUTABLE=new Set(SHELL);
const CACHEABLE=/^\/(?:fonts|art)\/|\.(?:js|css|png|webp|svg|woff2|webmanifest|json)$/;

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>Promise.all(SHELL.map(url=>cache.add(url).catch(()=>{})))).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

// Shell files ship under fixed URLs, so cache-first would keep serving the previous release.
async function fresh(request){
  const cache=await caches.open(CACHE);
  try{
    const response=await fetch(request);
    if(response.ok)await cache.put(request,response.clone()).catch(()=>{});
    return response;
  }catch{
    const cached=await cache.match(request);
    if(cached)return cached;
    // Install caches the canonical shell url, so an offline navigation to the bare root falls back to it.
    if(request.mode==='navigate')return (await cache.match(APP_SHELL))||Response.error();
    return Response.error();
  }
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
    const cached=await caches.match(request);
    if(cached)return cached;
    try{
      const response=await fetch(request);
      if(response.ok&&CACHEABLE.test(url.pathname)){
        const copy=response.clone();
        caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});
      }
      return response;
    }catch{return Response.error()}
  })());
});
