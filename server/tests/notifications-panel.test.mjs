import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationCenter} from '../public/notifications.js';

// The panel is built out of DOM nodes, but every decision worth testing lives in the callbacks
// it registers: which reply is allowed to touch the screen, and which stream is still open. So
// this harness stubs just enough of the document to drive those callbacks by hand.
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));

function stubElement(){
  return {
    className:'',innerHTML:'',hidden:false,disabled:false,textContent:'',children:[],firstElementChild:null,
    dataset:{},classList:{add(){}},
    append(){},remove(){},setAttribute(){},addEventListener(){},replaceChildren(){},
    querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null
  };
}

function boot(){
  const listeners=new Map();
  const sources=[];
  const badge=stubElement();
  const memory=new Map();
  globalThis.document={
    hidden:false,
    body:{append(){}},
    createElement:()=>stubElement(),
    querySelector:selector=>(selector==='[data-note-badge]'?badge:null),
    querySelectorAll:()=>[],
    addEventListener:(type,fn)=>{listeners.set(type,fn)},
    removeEventListener(){}
  };
  globalThis.window={addEventListener(){}};
  globalThis.sessionStorage={getItem:()=>null,setItem(){},removeItem(){}};
  globalThis.localStorage={
    getItem:key=>(memory.has(key)?memory.get(key):null),
    setItem:(key,value)=>{memory.set(key,String(value))},
    removeItem:key=>{memory.delete(key)}
  };
  globalThis.CSS={escape:value=>String(value)};
  globalThis.EventSource=class{
    constructor(url){
      this.url=url;
      this.closed=false;
      this.handlers={};
      sources.push(this);
    }
    addEventListener(type,fn){this.handlers[type]=fn}
    close(){this.closed=true}
  };
  const click=selector=>listeners.get('click')({target:{closest:found=>(found===selector?{}:null)}});
  return {badge,sources,click};
}

// Every call parks until the test resolves it, which is how a slow reply is staged.
function stubApi(){
  const calls=[];
  const api=(path,body)=>{
    let resolve;
    let reject;
    const promise=new Promise((settle,fail)=>{resolve=settle;reject=fail});
    calls.push({path,body,promise,resolve,reject});
    return promise;
  };
  return {api,calls,last:path=>calls.filter(call=>call.path===path).at(-1)};
}

const note=(id,read=false)=>({id,title:`Note ${id}`,body:'Something happened',kind:'week-funded',tone:'good',action:'quests',created:'2026-01-01T00:00:00Z',read});

test('a refresh that started before a clear cannot put the notes back',async()=>{
  const {badge,click}=boot();
  const {api,last}=stubApi();
  const center=createNotificationCenter({api});

  center.setUser('u1');
  center.refresh();
  const slow=last('notifications');

  click('[data-notes-clear]');
  const clear=last('notifications/clear');
  assert.ok(clear,'the clear button asked the server');
  clear.resolve({items:[],unread:0,clearedAt:'2026-01-01T00:00:00Z'});
  await flush();
  assert.equal(badge.hidden,true,'the badge is clear once the server confirms');

  slow.resolve({items:[note('a')],unread:1,clearedAt:''});
  await flush();
  assert.equal(badge.hidden,true,'the cleared note does not come back');
  assert.equal(badge.textContent,'0','and the badge stays at zero');
});

test('an older snapshot cannot overwrite a newer one that already landed',async()=>{
  const {badge}=boot();
  const {api,last}=stubApi();
  const center=createNotificationCenter({api});

  center.setUser('u1');
  center.refresh();
  const first=last('notifications');
  center.refresh();
  const second=last('notifications');
  assert.notEqual(first,second,'each refresh is its own request');

  second.resolve({items:[note('a'),note('b')],unread:2,clearedAt:''});
  await flush();
  assert.equal(badge.hidden,false);
  assert.equal(badge.textContent,'2');

  first.resolve({items:[note('a')],unread:1,clearedAt:''});
  await flush();
  assert.equal(badge.textContent,'2','the newer snapshot is what stays on screen');
});

test('a different account closes the previous stream and opens its own',async()=>{
  const {sources}=boot();
  const {api}=stubApi();
  const center=createNotificationCenter({api});

  center.setUser('u1');
  assert.equal(sources.length,1,'the first account opened a stream');
  const previous=sources[0];

  center.setUser('u2');
  assert.equal(previous.closed,true,'the previous account is not left streaming');
  assert.equal(sources.length,2,'the account that signed in gets its own stream');
  assert.equal(sources[1].closed,false);
});

test('the same account keeps the stream it already has',async()=>{
  const {sources}=boot();
  const {api}=stubApi();
  const center=createNotificationCenter({api});

  center.setUser('u1');
  center.setUser('u1');
  assert.equal(sources.length,1,'the live stream is not torn down and rebuilt');
  assert.equal(sources[0].closed,false);
});
