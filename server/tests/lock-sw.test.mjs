import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SOURCE=fs.readFileSync(path.resolve(import.meta.dirname,'../public/lock/sw.js'),'utf8');
const ORIGIN='https://dq.test';
// The lock worker and the main app ship under one origin, and Cache Storage is keyed by cache
// name alone: the two releases cannot be told apart by scope.
const LOCK='dq-lock-v4';
const SHELL='dq-shell-v10';
const OBSOLETE='dq-lock-v2';

class FakeResponse{
  constructor(body,{ok=true}={}){this.body=body;this.ok=ok;this.status=ok?200:503}
  clone(){return new FakeResponse(this.body,{ok:this.ok})}
  text(){return Promise.resolve(this.body)}
}

const keyOf=request=>{
  const url=new URL(typeof request==='string'?request:request.url,ORIGIN);
  return `${url.pathname}${url.search}`;
};

function boot({named=new Map(),fetchImpl=async()=>new FakeResponse('shell'),refuseStorage=false}={}){
  const listeners=new Map();
  const cacheFor=name=>{
    if(!named.has(name))named.set(name,new Map());
    const data=named.get(name);
    return {
      addAll:async urls=>{for(const url of urls)data.set(keyOf(url),await fetchImpl(url))},
      put:async(request,response)=>{data.set(keyOf(request),response)},
      match:async request=>data.get(keyOf(request))
    };
  };
  const caches={
    open:async name=>{
      if(refuseStorage)throw Error('storage refused');
      return cacheFor(name);
    },
    keys:async()=>[...named.keys()],
    delete:async name=>{named.delete(name);return true},
    match:async request=>named.get(LOCK)?.get(keyOf(request))
  };
  const self={addEventListener:(type,fn)=>listeners.set(type,fn),skipWaiting:async()=>{},clients:{claim:async()=>{}},location:{origin:ORIGIN}};
  vm.runInContext(SOURCE,vm.createContext({self,caches,location:{origin:ORIGIN},URL,Response:FakeResponse,fetch:fetchImpl,console}));
  const dispatch=async(type,event)=>{
    const pending=[];
    listeners.get(type)({...event,waitUntil:p=>pending.push(p),respondWith:p=>pending.push(p)});
    return pending;
  };
  return {dispatch,named};
}

test('activation keeps the caches of the main app in the same origin',async()=>{
  const named=new Map([
    [LOCK,new Map([['/lock/',new FakeResponse('lock')]])],
    [SHELL,new Map([['/app.js',new FakeResponse('app')]])],
    [OBSOLETE,new Map([['/lock/app.js',new FakeResponse('old')]])]
  ]);
  const worker=boot({named});
  await Promise.all(await worker.dispatch('activate',{}));
  assert.ok(worker.named.has(SHELL),'the app shell survives a lock install');
  assert.ok(worker.named.has(LOCK),'the running lock release survives');
  assert.equal(worker.named.has(OBSOLETE),false,'an obsolete lock release is removed');
});

test('a served countdown is written inside the fetch event and replays offline',async()=>{
  const worker=boot({fetchImpl:async()=>new FakeResponse('{"label":"T-1D"}')});
  const pending=await worker.dispatch('fetch',{request:{url:`${ORIGIN}/api/countdown`,method:'GET'}});
  const response=await pending[0];
  assert.equal(await response.text(),'{"label":"T-1D"}','the network answer still reaches the page');
  await pending[1];
  assert.equal(worker.named.get(LOCK).get('/api/countdown').body,'{"label":"T-1D"}','the answer was cached');

  const offline=boot({named:worker.named,fetchImpl:async()=>{throw Error('offline')}});
  const replay=await offline.dispatch('fetch',{request:{url:`${ORIGIN}/api/countdown`,method:'GET'}});
  assert.equal(await (await replay[0]).text(),'{"label":"T-1D"}','the last payload answers with no network');
});

test('a served shell file is written inside the fetch event',async()=>{
  const worker=boot({fetchImpl:async()=>new FakeResponse('app-v1')});
  const pending=await worker.dispatch('fetch',{request:{url:`${ORIGIN}/lock/app.js`,method:'GET'}});
  await pending[0];
  await pending[1];
  assert.equal(worker.named.get(LOCK).get('/lock/app.js').body,'app-v1');
});

test('an offline navigation that was never precached still opens the shell',async()=>{
  const named=new Map([[LOCK,new Map([['/lock/',new FakeResponse('lock-shell')]])]]);
  const worker=boot({named,fetchImpl:async()=>{throw Error('offline')}});
  const pending=await worker.dispatch('fetch',{request:{url:`${ORIGIN}/lock/index.html`,method:'GET',mode:'navigate'}});
  const response=await pending[0];
  assert.equal(response.ok,true,'a navigation gets a real response, not a rejection');
  assert.equal(await response.text(),'lock-shell');
});

test('a refused write still serves the response the network delivered',async()=>{
  const worker=boot({refuseStorage:true,fetchImpl:async()=>new FakeResponse('live')});
  const pending=await worker.dispatch('fetch',{request:{url:`${ORIGIN}/api/countdown`,method:'GET'}});
  assert.equal(await (await pending[0]).text(),'live');
  await pending[1];
});
