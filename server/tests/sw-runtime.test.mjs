import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SOURCE=fs.readFileSync(path.resolve(import.meta.dirname,'../public/sw.js'),'utf8');
// The release name a worker deployed today still serves; a new install bumps the name.
const PREVIOUS='dq-shell-v2';
const releaseOf=source=>/const CACHE='([^']+)'/.exec(source)[1];
const ORIGIN='https://dq.test';
// The two state-changing runtime routes, named as the bundle ships them: the static route
// serves art as .svg/.webp and fonts as .woff2, so a fixture with an invented name would
// assert caching for a request the server answers 404.
const ART='/art/ellie-welcome.webp',FONT='/fonts/press-start-2p-latin.woff2';
// A shipped asset that is neither a shell file nor release art takes the cache-first branch, which
// art and fonts never reach: the two paths need their own fixtures.
const PLAIN='/plain-asset.js';

class FakeResponse{
  constructor(body,{ok=true,status=200,type='basic'}={}){this.body=body;this.ok=ok;this.status=status;this.type=type}
  clone(){return new FakeResponse(this.body,{ok:this.ok,status:this.status,type:this.type})}
  text(){return Promise.resolve(this.body)}
  static error(){return new FakeResponse('',{ok:false,status:0,type:'error'})}
}

const keyOf=request=>{
  const raw=typeof request==='string'?request:request.url;
  const url=new URL(raw,ORIGIN);
  return `${url.pathname}${url.search}`;
};

function boot({store,fetchImpl,refuseStorage=false,entryBudget=Infinity,initial={},source=SOURCE}){
  const listeners=new Map();
  // Each cache name keeps its own entries while the budget is shared by all of them: browser
  // storage counts every cache of the origin, which is what makes a second copy expensive.
  const release=releaseOf(source);
  const named=new Map([[release,store]]);
  for(const [name,entries] of Object.entries(initial))named.set(name,new Map(entries));
  const used=()=>[...named.values()].reduce((total,data)=>total+data.size,0);
  const admit=(data,key)=>{
    if(used()>=entryBudget&&!data.has(key))throw Error('quota exceeded');
  };
  const cacheFor=name=>{
    if(!named.has(name))named.set(name,new Map());
    const data=named.get(name);
    return {
      add:async url=>{const response=await fetchImpl(url);admit(data,keyOf(url));data.set(keyOf(url),response)},
      put:async(request,response)=>{admit(data,keyOf(request));data.set(keyOf(request),response)},
      delete:async key=>data.delete(keyOf(key)),
      match:async request=>data.get(keyOf(request)),
      keys:async()=>[...data.keys()]
    };
  };
  const caches={
    open:async name=>{
      if(refuseStorage)throw Error('storage refused');
      return cacheFor(name);
    },
    keys:async()=>[...named.keys()],
    delete:async name=>{named.delete(name);return true},
    match:async request=>{
      if(refuseStorage)throw Error('storage refused');
      return store.get(keyOf(request));
    }
  };
  const self={addEventListener:(type,fn)=>listeners.set(type,fn),skipWaiting:async()=>{},clients:{claim:async()=>{}}};
  vm.runInContext(source,vm.createContext({self,caches,location:{origin:ORIGIN},URL,Response:FakeResponse,fetch:fetchImpl,console}));
  const dispatch=async(type,event)=>{
    const pending=[];
    listeners.get(type)({...event,waitUntil:p=>pending.push(p),respondWith:p=>pending.push(p)});
    return Promise.all(pending);
  };
  // An install starts by deleting its own cache name, so the entries it fills belong to the
  // map the name holds afterwards, never to the map handed in before the install ran: read
  // them with maps.get(release) after the install, never from the map passed in.
  return {dispatch,maps:named,release};
}

const online=body=>async()=>new FakeResponse(body);
const offline=async()=>{throw Error('offline')};

test('an installed worker serves the cached shell after a restart with no connection',async()=>{
  const first=boot({store:new Map(),fetchImpl:online('app-v1')});
  await first.dispatch('install',{});
  const store=first.maps.get(first.release);
  assert.ok(store.has('/app.js'),'install cached the shell');
  assert.ok(store.has('/?web=1'),'install cached the navigation shell');

  const restarted=boot({store,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(answered.length,1,'the worker answered the shell request itself');
  assert.equal(await (await answered[0]).text(),'app-v1','the reloaded app still starts offline');
});

test('mutations and binaries are never answered from the cache',async()=>{
  const first=boot({store:new Map(),fetchImpl:online('cached')});
  await first.dispatch('install',{});
  const restarted=boot({store:first.maps.get(first.release),fetchImpl:offline});
  for(const url of [`${ORIGIN}/api/notifications`,`${ORIGIN}/apk/app-debug.apk`]){
    const answered=await restarted.dispatch('fetch',{request:{url,method:'GET',mode:'cors'}});
    assert.equal(answered.length,0,`${url} stays on the network`);
  }
});

test('a release replaces pinned shell files without a new worker',async()=>{
  const first=boot({store:new Map(),fetchImpl:online('app-v1')});
  await first.dispatch('install',{});
  const store=first.maps.get(first.release);
  const release=boot({store,fetchImpl:online('app-v2')});
  const answered=await release.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'app-v2','the new release is served, not the cached copy');

  const later=boot({store,fetchImpl:offline});
  const offlineAnswered=await later.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await offlineAnswered[0]).text(),'app-v2','the refreshed copy is what survives offline');
});

test('a failed required download leaves the running release untouched',async()=>{
  // The worker deployed today installs and serves its own release name, so the next install
  // cannot reach it: the two are told apart by cache name.
  const deployed=SOURCE.replace(`const CACHE='${releaseOf(SOURCE)}'`,`const CACHE='${PREVIOUS}'`);
  const runningWorker=boot({store:new Map(),source:deployed,fetchImpl:online('app-v1')});
  await runningWorker.dispatch('install',{});
  const running=runningWorker.maps.get(PREVIOUS);
  assert.ok(running.has('/app.js'),'the deployed release is installed');

  const broken=async url=>{
    if(keyOf(url)==='/manifest.webmanifest')throw Error('download failed');
    return new FakeResponse('app-v2');
  };
  const candidate=boot({store:new Map(),initial:{[PREVIOUS]:running},fetchImpl:broken});
  await assert.rejects(candidate.dispatch('install',{}),/download failed/);
  assert.equal(candidate.maps.get(candidate.release)?.size??0,0,'the failed release removes its own cache');
  const kept=[...new Set([...candidate.maps.get(PREVIOUS).values()].map(response=>response.body))];
  assert.deepEqual(kept,['app-v1'],'no file of the failed release reached the running release');

  const restarted=boot({store:running,source:deployed,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/style.css`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'app-v1','the running release still boots offline');
});

test('a quota that fits one shell still activates the worker',async()=>{
  const measured=boot({store:new Map(),fetchImpl:online('shell')});
  await measured.dispatch('install',{});
  const shellEntries=measured.maps.get(measured.release).size;
  assert.ok(shellEntries>0,'the install cached the shell');

  // One fresh shell fits the origin quota and a second copy of it does not.
  const first=boot({store:new Map(),fetchImpl:online('shell'),entryBudget:shellEntries});
  await first.dispatch('install',{});
  const store=first.maps.get(first.release);
  assert.equal(store.size,shellEntries,'the release landed in the cache the worker serves');

  const restarted=boot({store,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'shell','a first visit can reopen the app offline');
});

test('activation keeps the lock surface release in the same origin',async()=>{
  const worker=boot({
    store:new Map(),
    fetchImpl:online('app-v1'),
    initial:{'dq-lock-v2':[['/lock/',new FakeResponse('lock')]],[PREVIOUS]:[['/app.js',new FakeResponse('old')]]}
  });
  await worker.dispatch('install',{});
  await worker.dispatch('activate',{});
  assert.ok(worker.maps.has('dq-lock-v2'),'the lock surface survives an app activation');
  assert.equal(worker.maps.has(PREVIOUS),false,'an older app release is still removed');
});

test('an offline navigation to the bare root opens the install cache',async()=>{
  const first=boot({store:new Map(),fetchImpl:online('shell-v1')});
  await first.dispatch('install',{});
  const store=first.maps.get(first.release);
  assert.ok(store.has('/?web=1'),'install cached the canonical shell url');
  assert.ok(!store.has('/'),'the bare root was never fetched');

  const restarted=boot({store,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/`,method:'GET',mode:'navigate'}});
  assert.equal(answered.length,1,'the worker answered the navigation itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'the fallback is a real response, not Response.error()');
  assert.equal(await response.text(),'shell-v1','the install cache opens the app at the bare root');
});

test('a refused cache still lets the shell load from the network',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:online('live'),refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}
  });
  assert.equal(answered.length,1,'the worker answered the shell request itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'the network response reaches the page');
  assert.equal(await response.text(),'live');
});

test('an offline navigation with no usable storage answers instead of crashing',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:offline,refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}/`,method:'GET',mode:'navigate'}
  });
  assert.equal(answered.length,1,'the worker answered the navigation itself');
  const response=await answered[0];
  assert.equal(response.ok,false,'nothing is left to serve');
  assert.equal(response.type,'error');
});

test('a plain asset is answered from its cached copy before the network',async()=>{
  const store=new Map([[PLAIN,new FakeResponse('cached')]]);
  const answered=await boot({store,fetchImpl:online('live')}).dispatch('fetch',{
    request:{url:`${ORIGIN}${PLAIN}`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the asset request itself');
  assert.equal(await (await answered[0]).text(),'cached','the cached copy wins over the network');
})

test('a refused cache still lets a plain asset load from the network',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:online('pixels'),refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}${PLAIN}`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the asset request itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'the asset is served straight from the network');
  assert.equal(await response.text(),'pixels');
})

test('a plain asset that cannot reach the network answers instead of crashing',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:offline,refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}${PLAIN}`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the asset request itself');
  const response=await answered[0];
  assert.equal(response.ok,false,'nothing is left to serve');
  assert.equal(response.type,'error');
});

test('the cached install guide cannot shadow the current landing module',async()=>{
  const store=new Map([['/landing.js',new FakeResponse('stale')]]);
  const answered=await boot({store,fetchImpl:online('current')}).dispatch('fetch',{
    request:{url:`${ORIGIN}/landing.js`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the landing module request itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'the network response reaches the page');
  assert.equal(await response.text(),'current','the current module wins over the cached copy');
  assert.equal(await store.get('/landing.js').text(),'current','the network copy replaces the stale cache entry');
});

test('a worker-only change refreshes the shell the running worker serves',async()=>{
  // The release name is stable, so this install lands in the cache the active worker reads.
  const deployed=boot({store:new Map(),fetchImpl:online('app-v1')});
  await deployed.dispatch('install',{});
  const store=deployed.maps.get(deployed.release);
  const before=store.size;

  const candidate=boot({store,fetchImpl:online('app-v2')});
  await candidate.dispatch('install',{});
  const refreshed=candidate.maps.get(candidate.release);
  assert.equal(refreshed.size,before,'the install kept the cache it refreshed');
  assert.equal(refreshed.get('/app.js').body,'app-v2','every shell file was refreshed in place');
  assert.ok(refreshed.has('/?web=1'),'the navigation shell survived the refresh');
});

test('a failed same-name install keeps the shell the running worker serves',async()=>{
  const deployed=boot({store:new Map(),fetchImpl:online('app-v1')});
  await deployed.dispatch('install',{});
  const store=deployed.maps.get(deployed.release);
  const before=[...store.keys()].sort();

  const broken=async url=>{
    if(keyOf(url)==='/manifest.webmanifest')throw Error('download failed');
    return new FakeResponse('app-v2');
  };
  const candidate=boot({store,fetchImpl:broken});
  await assert.rejects(candidate.dispatch('install',{}),/download failed/);
  // Read the release back by name: a worker that deletes its own cache leaves the map handed in
  // before the install detached from that name, so only maps.get(release) shows what is served.
  const running=candidate.maps.get(candidate.release)??new Map();
  assert.deepEqual([...running.keys()].sort(),before,'no shell file of the running release was dropped');
  const served=[...new Set([...running.values()].map(response=>response.body))];
  assert.ok(served.every(body=>body==='app-v1'),'the running release keeps serving whole responses');

  const restarted=boot({store:running,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'app-v1','the running release still boots offline');
});

test('art and fonts follow a release instead of sticking to the first copy',async()=>{
  // The cache assertions below are only worth something for urls the release really ships: the
  // static route answers 404 for a name that is not in public/, so a made-up fixture would prove
  // the worker caches a request that has no file behind it.
  for(const asset of [ART,FONT]){
    const shipped=path.resolve(import.meta.dirname,'../public',asset.slice(1));
    assert.ok(fs.existsSync(shipped),`${asset} ships with the bundle`);
  }
  const installed=boot({store:new Map(),fetchImpl:online('art-v1')});
  await installed.dispatch('install',{});
  const store=installed.maps.get(installed.release);
  for(const url of [`${ORIGIN}${ART}`,`${ORIGIN}${FONT}`]){
    const answered=await installed.dispatch('fetch',{request:{url,method:'GET',mode:'cors'}});
    assert.equal(await (await answered[0]).text(),'art-v1',`${url} loads from the network`);
  }
  for(const asset of [ART,FONT]){
    assert.ok(store.has(asset),`the visit kept ${asset} for the offline launch`);
  }

  const next=boot({store,fetchImpl:online('art-v2')});
  for(const asset of [ART,FONT]){
    const answered=await next.dispatch('fetch',{request:{url:`${ORIGIN}${asset}`,method:'GET',mode:'cors'}});
    assert.equal(await (await answered[0]).text(),'art-v2',`${asset} is not masked by the cached copy`);
  }

  const restarted=boot({store:next.maps.get(next.release),fetchImpl:offline});
  for(const asset of [ART,FONT]){
    const offlineAnswered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}${asset}`,method:'GET',mode:'cors'}});
    assert.equal(await (await offlineAnswered[0]).text(),'art-v2',`the refreshed ${asset} is what survives offline`);
  }
});

test('a refused cache still lets art load from the network',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:online('pixels'),refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}${ART}`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the art request itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'art is served straight from the network');
  assert.equal(await response.text(),'pixels');
});
