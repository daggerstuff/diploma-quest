const CACHE='dq-shell-v1';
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
const CACHEABLE=/^\/(?:fonts|art)\/|\.(?:js|css|png|webp|svg|woff2|webmanifest|json)$/;

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>Promise.all(SHELL.map(url=>cache.add(url).catch(()=>{})))).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==location.origin)return;
  if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/apk/'))return;
  event.respondWith((async()=>{
    if(request.mode==='navigate'){
      try{return await fetch(request)}catch{return (await caches.match(APP_SHELL))||Response.error()}
    }
    const cached=await caches.match(request);
    if(cached)return cached;
    try{
      const response=await fetch(request);
      if(response.ok&&CACHEABLE.test(url.pathname)){
        const copy=response.clone();
        caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});
      }
      return response;
    }catch{return cached||Response.error()}
  })());
});
