import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SOURCE=fs.readFileSync(path.resolve(import.meta.dirname,'../public/sw.js'),'utf8');
const CACHE='dq-shell-v2';
const ORIGIN='https://dq.test';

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

function boot({store,fetchImpl,refuseStorage=false}){
  const listeners=new Map();
  // Each cache name keeps its own entries: install stages a release before it publishes it.
  const named=new Map([[CACHE,store]]);
  const cacheFor=name=>{
    if(!named.has(name))named.set(name,new Map());
    const data=named.get(name);
    return {
      add:async url=>{data.set(keyOf(url),await fetchImpl(url))},
      put:async(request,response)=>{data.set(keyOf(request),response)},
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
  vm.runInContext(SOURCE,vm.createContext({self,caches,location:{origin:ORIGIN},URL,Response:FakeResponse,fetch:fetchImpl,console}));
  const dispatch=async(type,event)=>{
    const pending=[];
    listeners.get(type)({...event,waitUntil:p=>pending.push(p),respondWith:p=>pending.push(p)});
    return Promise.all(pending);
  };
  return {dispatch};
}

const online=body=>async()=>new FakeResponse(body);
const offline=async()=>{throw Error('offline')};

test('an installed worker serves the cached shell after a restart with no connection',async()=>{
  const store=new Map();
  await boot({store,fetchImpl:online('app-v1')}).dispatch('install',{});
  assert.ok(store.has('/app.js'),'install cached the shell');
  assert.ok(store.has('/?web=1'),'install cached the navigation shell');

  const restarted=boot({store,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(answered.length,1,'the worker answered the shell request itself');
  assert.equal(await (await answered[0]).text(),'app-v1','the reloaded app still starts offline');
});

test('mutations and binaries are never answered from the cache',async()=>{
  const store=new Map();
  await boot({store,fetchImpl:online('cached')}).dispatch('install',{});
  const restarted=boot({store,fetchImpl:offline});
  for(const url of [`${ORIGIN}/api/notifications`,`${ORIGIN}/apk/app-debug.apk`]){
    const answered=await restarted.dispatch('fetch',{request:{url,method:'GET',mode:'cors'}});
    assert.equal(answered.length,0,`${url} stays on the network`);
  }
});

test('a release replaces pinned shell files without a new worker',async()=>{
  const store=new Map();
  await boot({store,fetchImpl:online('app-v1')}).dispatch('install',{});
  const release=boot({store,fetchImpl:online('app-v2')});
  const answered=await release.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'app-v2','the new release is served, not the cached copy');

  const later=boot({store,fetchImpl:offline});
  const offlineAnswered=await later.dispatch('fetch',{request:{url:`${ORIGIN}/app.js`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await offlineAnswered[0]).text(),'app-v2','the refreshed copy is what survives offline');
});

test('a failed required download leaves the running release untouched',async()=>{
  const store=new Map();
  await boot({store,fetchImpl:online('app-v1')}).dispatch('install',{});
  const broken=async url=>{
    if(keyOf(url)==='/manifest.webmanifest')throw Error('download failed');
    return new FakeResponse('app-v2');
  };
  await assert.rejects(boot({store,fetchImpl:broken}).dispatch('install',{}),/download failed/);
  const served=[...new Set([...store.values()].map(response=>response.body))];
  assert.deepEqual(served,['app-v1'],'no file of the failed release reached the live cache');

  const restarted=boot({store,fetchImpl:offline});
  const answered=await restarted.dispatch('fetch',{request:{url:`${ORIGIN}/style.css`,method:'GET',mode:'no-cors'}});
  assert.equal(await (await answered[0]).text(),'app-v1','the running release still boots offline');
});

test('an offline navigation to the bare root opens the install cache',async()=>{
  const store=new Map();
  await boot({store,fetchImpl:online('shell-v1')}).dispatch('install',{});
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

test('a refused cache still lets a plain asset load from the network',async()=>{
  const answered=await boot({store:new Map(),fetchImpl:online('pixels'),refuseStorage:true}).dispatch('fetch',{
    request:{url:`${ORIGIN}/art/ellie.png`,method:'GET',mode:'cors'}
  });
  assert.equal(answered.length,1,'the worker answered the asset request itself');
  const response=await answered[0];
  assert.equal(response.ok,true,'the asset is served straight from the network');
  assert.equal(await response.text(),'pixels');
});