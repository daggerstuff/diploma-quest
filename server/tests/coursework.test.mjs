import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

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

async function harness(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-coursework-'));
  const port=await freePort();
  const env={...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_TEST:'0'};
  const base='http://127.0.0.1:'+port;
  const cookies={master:'',player:''};
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env,stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  for(let i=0;i<100;i++){
    try{const r=await fetch(base+'/api/bootstrap');if(r.ok)break}catch{}
    await sleep(35);
  }
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{
      method,
      headers:{
        ...(payload===undefined?{}:{'Content-Type':'application/json'}),
        ...(cookies[who]?{Cookie:cookies[who]}:{})
      },
      body:payload===undefined?undefined:JSON.stringify(payload)
    });
    const set=r.headers.get('set-cookie');
    if(set)cookies[who]=set.split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password'},'player')).status,201);
  // Storing coursework text is behind the consent gate (DIP-57), so every draft test starts
  // from a player who has agreed to it.
  assert.equal((await req('POST','consent',{category:'coursework',granted:true},'player')).status,200);
  return {req};
}

test('drafts autosave with revisions, survive listing, and conflict visibly',async t=>{
  const {req}=await harness(t);
  const created=await req('POST','drafts',{assignment_ref:'usci:assignment:42',assignment_version:'v3',title:'Essay draft',body:'First paragraph.',attachments:[{name:'notes.txt',sha256:'a'.repeat(64),bytes:12}]},'player');
  assert.equal(created.status,201);
  const draft=created.body.draft;
  assert.equal(draft.revision,1);

  // Idempotent resave: identical content is a no-op even without a revision.
  const same=await req('POST','drafts',{assignment_ref:'usci:assignment:42',title:'Essay draft',body:'First paragraph.',attachments:[{name:'notes.txt',sha256:'a'.repeat(64),bytes:12}],assignment_version:'v3'},'player');
  assert.equal(same.status,200);
  assert.equal(same.body.unchanged,true);
  assert.equal(same.body.draft.revision,1);

  // A stale write loses to the revision check and reports the current state.
  const stale=await req('POST','drafts',{assignment_ref:'usci:assignment:42',title:'Essay draft',body:'Stale overwrite.',revision:0},'player');
  assert.equal(stale.status,409);
  assert.equal(stale.body.revision,1);
  assert.equal(stale.body.draft.title,'Essay draft');

  // A mismatched draft id is also a conflict, and a revision-bearing save for
  // a missing draft cannot silently recreate it.
  const wrongId=await req('POST','drafts',{assignment_ref:'usci:assignment:42',draft_id:'other-id',title:'Essay draft',body:'Stale overwrite.',revision:1},'player');
  assert.equal(wrongId.status,409);
  const ghost=await req('POST','drafts',{assignment_ref:'usci:assignment:99',body:'resurrected',revision:3},'player');
  assert.equal(ghost.status,409,'a revisioned save cannot recreate a discarded draft');

  // Current-revision write lands and bumps.
  const saved=await req('POST','drafts',{assignment_ref:'usci:assignment:42',title:'Essay draft',body:'First paragraph. Second.',revision:1},'player');
  assert.equal(saved.status,200);
  assert.equal(saved.body.draft.revision,2);

  // Cross-device read: the list and the full body agree.
  const list=await req('GET','drafts',undefined,'player');
  assert.equal(list.body.drafts.length,1);
  assert.equal(list.body.drafts[0].excerpt,'First paragraph. Second.');
  const full=await req('GET','drafts/'+draft.id,undefined,'player');
  assert.equal(full.body.body,'First paragraph. Second.');
  assert.equal(full.body.assignment_version,'v3');

  // Master cannot read or write the player's drafts.
  assert.equal((await req('GET','drafts',undefined,'master')).status,403);
  assert.equal((await req('POST','drafts',{assignment_ref:'x',body:'y'},'master')).status,403);
});

test('checkpoints upsert per scope and drafts export without implying submission',async t=>{
  const {req}=await harness(t);
  assert.equal((await req('PUT','checkpoints',{scope:'lesson',ref:'usci:lesson:7',position:'{"block":3,"offset":140}'},'player')).status,200);
  assert.equal((await req('PUT','checkpoints',{scope:'lesson',ref:'usci:lesson:7',position:'{"block":4,"offset":0}'},'player')).status,200);
  assert.equal((await req('PUT','checkpoints',{scope:'course',ref:'usci:course:9',position:'module-2'},'player')).status,200);
  assert.equal((await req('PUT','checkpoints',{scope:'bogus',ref:'x',position:'y'},'player')).status,400);

  const list=await req('GET','drafts',undefined,'player');
  assert.equal(list.body.checkpoints.length,2,'same lesson ref upserts, not duplicates');

  const created=await req('POST','drafts',{assignment_ref:'a1',body:'draft body'},'player');
  const exported=await req('GET','drafts/'+created.body.draft.id+'/export',undefined,'player');
  assert.equal(exported.status,200);
  assert.equal(exported.body.format,'diploma-quest-draft/v1');
  assert.equal(exported.body.body,'draft body');
  assert.match(exported.body.notice,/Not submitted to USCI/);
  // Exporting does not discard: the draft is still listed.
  const after=await req('GET','drafts',undefined,'player');
  assert.equal(after.body.drafts.length,1);

  // Discard requires the current revision: missing or stale revisions are refused.
  assert.equal((await req('DELETE','drafts/'+created.body.draft.id,undefined,'player')).status,400);
  assert.equal((await req('DELETE','drafts/'+created.body.draft.id+'?revision=99',undefined,'player')).status,409);
  assert.equal((await req('DELETE','drafts/'+created.body.draft.id+'?revision=1',undefined,'player')).status,200);
  const gone=await req('GET','drafts/'+created.body.draft.id,undefined,'player');
  assert.equal(gone.status,404);
  assert.equal((await req('GET','drafts',undefined,'player')).body.drafts.length,0);
  // A delayed autosave carrying the old revision cannot resurrect the draft.
  const zombie=await req('POST','drafts',{assignment_ref:'a1',body:'zombie write',revision:1},'player');
  assert.equal(zombie.status,409);
  // A fresh create resurrects the tombstone and keeps the revision lineage.
  const reborn=await req('POST','drafts',{assignment_ref:'a1',body:'brand new draft'},'player');
  assert.equal(reborn.status,200);
  assert.equal(reborn.body.draft.revision,2,'resurrection bumps past the tombstone revision');
  const staleAgain=await req('POST','drafts',{assignment_ref:'a1',body:'old device write',revision:1},'player');
  assert.equal(staleAgain.status,409,'the pre-discard revision no longer matches after edits');
});
