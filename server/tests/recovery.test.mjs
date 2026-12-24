import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from './testkit.mjs';

test('registration, progress and evidence survive server restart and isolated backup restoration', async t => {
  const root=mkdtempSync(join(tmpdir(),'dq-recovery-'));
  const live=join(root,'live'),restored=join(root,'restored');
  mkdirSync(restored);
  let stderr='';
  const srv=await startServer(t,{prefix:'dq-recovery-',tmp:live,env:{DQ_TEST:'0',HOST:'127.0.0.1'},onOutput:(s,which)=>{if(which==='stderr')stderr+=s}});
  const base=srv.base+'/api/',cookies={};
  t.after(()=>{srv.kill();rmSync(root,{recursive:true,force:true})});
  async function req(path,who='player',payload){
    const r=await fetch(base+path,{method:payload===undefined?'GET':'POST',headers:{cookie:cookies[who]||'','content-type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload)});
    if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
    const body=await r.json();assert.ok(r.ok,`${path}: ${r.status} ${JSON.stringify(body)}`);return body;
  }
  function python(script,args){const result=spawnSync('python3',['-c',script,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout}
  await req('setup','master',{username:'master',password:'recovery-test-password'});
  const {invite}=await req('invite','master',{});
  await req('register','player',{acceptPolicy:true,username:'tailer',name:'Test adventurer',password:'recovery-test-password',invite});
  await req('onboarding/complete','player',{});
  await req('fund','master',{});await req('focus','player',{});
  const {id}=await req('evidence','player',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:Buffer.from('89504e470d0a1a0a'+'00'.repeat(100),'hex').toString('base64')});
  await req('evidence/review','master',{id,decision:'accept'});
  const snapshot=await req('bootstrap');
  assert.ok(Number.isInteger(snapshot.casino?.spins),'the snapshot carries the ticket count');
  function assertRestoredState(actual,message){
    const {spins,...casino}=actual.casino;
    const {spins:snapshotSpins,...originalCasino}=snapshot.casino;
    assert.equal(spins,snapshotSpins,'tickets do not drift across restart or restore');
    assert.deepEqual({...actual,casino},{...snapshot,casino:originalCasino},message);
  }
  assert.equal(snapshot.player.xp,280);assert.equal(snapshot.player.coins,10);assert.equal(snapshot.player.credits,0.5);
  const proof=await fetch(base+`evidence/${id}/file`,{headers:{cookie:cookies.master}});assert.ok(proof.ok);
  const originalBytes=Buffer.from(await proof.arrayBuffer());
  // SQLite's backup API includes committed WAL pages while the live server runs.
  python('import sqlite3,sys\na=sqlite3.connect(sys.argv[1]);b=sqlite3.connect(sys.argv[2]);a.backup(b);assert b.execute("PRAGMA integrity_check").fetchone()[0]=="ok";b.close();a.close()', [join(live,'quest.sqlite'),join(restored,'quest.sqlite')]);
  cpSync(join(live,'evidence'),join(restored,'evidence'),{recursive:true});
  await srv.restart();
  const beforeRestart=performance.now();
  assertRestoredState(await req('bootstrap'),'session and complete account state survive a real process restart');
  await req('practice','player',{course_id:'HS002',index:0});
  assert.equal((await req('bootstrap')).player.xp,320,'live database changes independently after backup');
  await srv.restart({tmp:restored});
  const beforeRestore=performance.now();
  assertRestoredState(await req('bootstrap'),'restored database returns exactly to its snapshot');
  const recovered=await fetch(base+`evidence/${id}/file`,{headers:{cookie:cookies.master}});assert.ok(recovered.ok);
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()),originalBytes,'restored evidence remains accessible with original bytes');
  await req('logout','player',{});
  await req('login','player',{username:'tailer',password:'recovery-test-password'});
  const beforeLogin=performance.now();
  assertRestoredState(await req('bootstrap'),'password login still works after restore');
});
