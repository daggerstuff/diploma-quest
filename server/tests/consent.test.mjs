import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// DIP-57: consent is captured per data category, the copy the player agreed to is server-owned,
// and the one category that stores content today (coursework drafts) is actually gated by it.
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function freePort(){
  return new Promise(resolve=>{
    const server=net.createServer();
    server.listen(0,'127.0.0.1',()=>{
      const port=server.address().port;
      server.close(()=>resolve(port));
    });
  });
}

test('consent is per category, gates new draft writes, and never traps stored work',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-consent-'));
  const port=await freePort();
  const base='http://127.0.0.1:'+port;
  const cookies={master:'',player:''};
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_TEST:'0'},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  for(let i=0;i<100;i++){
    try{const r=await fetch(base+'/api/bootstrap');if(r.ok)break}catch{}
    await sleep(35);
  }
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{
      method,
      headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},
      body:payload===undefined?undefined:JSON.stringify(payload)
    });
    const set=r.headers.get('set-cookie');
    if(set)cookies[who]=set.split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tay',username:'tailer',password:'player-strong-password'},'player')).status,201);

  // Nothing is granted by default, and the copy is server-owned so every client shows the same words.
  const boot=(await req('GET','bootstrap',undefined,'player')).body;
  assert.equal(boot.consent.length,5,'bootstrap carries every category for the first paint');
  assert.ok(boot.consent.every(c=>c.granted===false),'consent starts off');
  assert.ok(boot.consent.every(c=>c.detail.length>20),'each category carries its own explanation');
  assert.equal(boot.consent.find(c=>c.key==='coursework').enforced,true,'only the live category is enforced');
  assert.equal((await req('GET','consent',undefined,'master')).status,403,'consent is player-only');

  // Without consent, a draft cannot be stored.
  const refused=await req('POST','drafts',{assignment_ref:'usci:a1',title:'t',body:'b'},'player');
  assert.equal(refused.status,403);
  assert.match(refused.body.error,/coursework consent/i);

  // Granting it opens the gate, and the response shows the new state.
  const granted=await req('POST','consent',{category:'coursework',granted:true},'player');
  assert.equal(granted.status,200);
  assert.equal(granted.body.categories.find(c=>c.key==='coursework').granted,true);
  assert.ok(granted.body.categories.find(c=>c.key==='coursework').updated,'the decision is timestamped');
  assert.equal((await req('POST','consent',{category:'nope',granted:true},'player')).status,400,'only known categories exist');

  const created=await req('POST','drafts',{assignment_ref:'usci:a1',title:'t',body:'first'},'player');
  assert.equal(created.status,201);
  const draftId=created.body.draft.id;

  // Withdrawing stops new writes but must not hide or destroy what was already stored.
  assert.equal((await req('POST','consent',{category:'coursework',granted:false},'player')).status,200);
  assert.equal((await req('POST','drafts',{assignment_ref:'usci:a2',title:'t',body:'second'},'player')).status,403,'a withdrawn category refuses new writes');
  assert.equal((await req('GET','drafts',undefined,'player')).body.drafts.length,1,'stored work is still readable');
  const detail=await req('GET','drafts/'+draftId,undefined,'player');
  assert.equal(detail.status,200);
  assert.equal(detail.body.body,'first');
  assert.equal((await req('DELETE','drafts/'+draftId+'?revision=1',undefined,'player')).status,200,'a player can always remove their own work');

  // Consent survives a reload, and bootstrap is where the client reads it.
  const after=(await req('GET','bootstrap',undefined,'player')).body;
  assert.equal(after.consent.find(c=>c.key==='coursework').granted,false);
});
