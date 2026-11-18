import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

test('registration, progress and evidence survive server restart and isolated backup restoration', async t => {
  const root=mkdtempSync(join(tmpdir(),'dq-recovery-'));
  const live=join(root,'live'),restored=join(root,'restored');
  mkdirSync(restored);
  const socket=net.createServer(); await new Promise(r=>socket.listen(0,'127.0.0.1',r));
  const port=socket.address().port;await new Promise(r=>socket.close(r));
  const base=`http://127.0.0.1:${port}/api/`,cookies={};let child,stderr='';
  async function stop(){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done}child=null}
  t.after(async()=>{await stop();rmSync(root,{recursive:true,force:true})});
  async function start(directory){
    child=spawn(process.execPath,['server.mjs'],{cwd:resolve(import.meta.dirname,'..'),env:{...process.env,DQ_TEST:'0',HOST:'127.0.0.1',PORT:String(port),DQ_DATA_DIR:directory},stdio:'pipe'});
    child.stderr.on('data',b=>stderr+=b);
    for(let i=0;i<100;i++){try{if((await fetch(base+'bootstrap')).ok)return}catch{}await delay(40)}
    assert.fail('Server did not start: '+stderr);
  }
  async function req(path,who='player',payload){
    const r=await fetch(base+path,{method:payload===undefined?'GET':'POST',headers:{cookie:cookies[who]||'','content-type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload)});
    if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
    const body=await r.json();assert.ok(r.ok,`${path}: ${r.status} ${JSON.stringify(body)}`);return body;
  }
  function python(script,args){const result=spawnSync('python3',['-c',script,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout}
  await start(live);
  await req('setup','master',{username:'master',password:'recovery-test-password'});
  const {invite}=await req('invite','master',{});
  await req('register','player',{username:'tailer',name:'Test adventurer',password:'recovery-test-password',invite});
  await req('onboarding/complete','player',{});
  await req('fund','master',{});await req('focus','player',{});
  const {id}=await req('evidence','player',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:Buffer.from('89504e470d0a1a0a'+'00'.repeat(100),'hex').toString('base64')});
  await req('evidence/review','master',{id,decision:'accept'});
  const snapshot=await req('bootstrap');
  const snapshotTime=performance.now();
  const CASINO_REFILL_SECONDS=120;
  const CASINO_SPIN_CAP=50;
  function assertRestoredState(actual,message,requestedAt){
    const {nextSpinInSec,spins,...casino}=actual.casino;
    const {nextSpinInSec:originalCountdown,spins:originalSpins,...originalCasino}=snapshot.casino;
    const earliest=Math.max(0,requestedAt-snapshotTime);
    const latest=Math.max(earliest,performance.now()-snapshotTime);
    const untilRefill=CASINO_REFILL_SECONDS-originalCountdown;
    const refillBound=(elapsedMs)=>Math.max(0,Math.floor((elapsedMs/1000+untilRefill)/CASINO_REFILL_SECONDS));
    const minRefills=refillBound(Math.floor(earliest));
    const maxRefills=refillBound(Math.ceil(latest)+1000);
    const minSpins=Math.min(CASINO_SPIN_CAP,originalSpins+minRefills);
    const maxSpins=Math.min(CASINO_SPIN_CAP,originalSpins+maxRefills);
    assert.ok(spins>=minSpins&&spins<=maxSpins,`spin refills follow elapsed refill cycles (${minSpins}..${maxSpins}, got ${spins})`);
    if(maxRefills===0){
      const elapsedSeconds=Math.ceil(latest/1000);
      assert.ok(Number.isInteger(nextSpinInSec)&&nextSpinInSec<=originalCountdown&&nextSpinInSec>=Math.max(0,originalCountdown-elapsedSeconds-1),'spin countdown advances only by elapsed time');
    }else{
      assert.ok(Number.isInteger(nextSpinInSec)&&nextSpinInSec>=0&&nextSpinInSec<=CASINO_REFILL_SECONDS,'a refill cycle resets the spin countdown');
    }
    assert.deepEqual({...actual,casino},{...snapshot,casino:originalCasino},message);
  }
  assert.equal(snapshot.player.xp,280);assert.equal(snapshot.player.coins,10);assert.equal(snapshot.player.credits,0.5);
  const proof=await fetch(base+`evidence/${id}/file`,{headers:{cookie:cookies.master}});assert.ok(proof.ok);
  const originalBytes=Buffer.from(await proof.arrayBuffer());
  // SQLite's backup API includes committed WAL pages while the live server runs.
  python('import sqlite3,sys\na=sqlite3.connect(sys.argv[1]);b=sqlite3.connect(sys.argv[2]);a.backup(b);assert b.execute("PRAGMA integrity_check").fetchone()[0]=="ok";b.close();a.close()', [join(live,'quest.sqlite'),join(restored,'quest.sqlite')]);
  cpSync(join(live,'evidence'),join(restored,'evidence'),{recursive:true});
  await stop();await start(live);
  const beforeRestart=performance.now();
  assertRestoredState(await req('bootstrap'),'session and complete account state survive a real process restart',beforeRestart);
  await req('practice','player',{course_id:'HS002',index:0});
  assert.equal((await req('bootstrap')).player.xp,320,'live database changes independently after backup');
  await stop();await start(restored);
  const beforeRestore=performance.now();
  assertRestoredState(await req('bootstrap'),'restored database returns exactly to its snapshot',beforeRestore);
  const recovered=await fetch(base+`evidence/${id}/file`,{headers:{cookie:cookies.master}});assert.ok(recovered.ok);
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()),originalBytes,'restored evidence remains accessible with original bytes');
  await req('logout','player',{});
  await req('login','player',{username:'tailer',password:'recovery-test-password'});
  const beforeLogin=performance.now();
  assertRestoredState(await req('bootstrap'),'password login still works after restore',beforeLogin);
});
