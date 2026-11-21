import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function freePort(){return new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port))})})}
test('focus sessions: server clock, early completion, replay, double start, offline path',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-focus-'));const port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`,cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  let started=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/bootstrap');if(r.ok){started=true;break}}catch{}await sleep(35)}assert.ok(started,'server started');
  function backdate(minutes){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');d.prepare('UPDATE focus_sessions SET started=?, ends_at=?').run(new Date(Date.now()-minutes*60000).toISOString(),new Date(Date.now()-1000).toISOString());d.close()}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','fund',{},'master')).status,201);
  assert.equal((await req('POST','focus/start',{},'master')).status,403,'only the player starts a session');
  assert.equal((await req('POST','focus/complete',{},'master')).status,403);
  assert.equal((await req('POST','focus/start',{preset:'marathon'},'player')).status,400,'unknown presets are refused');

  // The labelled offline path stays available and pays through the same rules.
  const offline=await req('POST','focus',{},'player');
  assert.equal(offline.status,201);
  assert.equal(offline.body.offline,true);
  assert.equal(offline.body.coins,10);

  const start=await req('POST','focus/start',{preset:'classic'},'player');
  assert.equal(start.status,201);
  assert.equal(start.body.preset,'classic');
  assert.equal(start.body.minutes,25);
  assert.equal(new Date(start.body.endsAt)-new Date(start.body.startedAt),25*60000,'the server sets the end time');
  assert.equal((await req('POST','focus/start',{preset:'sprint'},'player')).status,409,'a second start while one is active is refused');
  assert.equal((await req('POST','focus/cancel',{},'player')).status,409,'cancelling needs the session token');
  assert.equal((await req('POST','focus/cancel',{sessionId:start.body.sessionId},'player')).status,200,'the player can cancel a running session');
  assert.equal((await req('POST','focus/cancel',{sessionId:start.body.sessionId},'player')).status,409,'a cancelled session cannot be cancelled twice');
  const restarted=await req('POST','focus/start',{preset:'classic'},'player');
  assert.equal(restarted.status,201,'a cancelled session frees the timer immediately');
  start.body.sessionId=restarted.body.sessionId;
  assert.equal((await req('POST','focus/complete',{sessionId:'not-a-session'},'player')).status,409);
  assert.equal((await req('POST','focus/complete',{sessionId:start.body.sessionId},'player')).status,409,'completing early pays nothing');
  assert.equal((await req('GET','state',undefined,'player')).body.activities.filter(a=>a.kind==='focus').length,1,'the early tap wrote no activity row');

  backdate(25);
  const complete=await req('POST','focus/complete',{sessionId:start.body.sessionId},'player');
  assert.equal(complete.status,201);
  assert.equal(complete.body.offline,false);
  assert.equal(complete.body.xp,30);
  assert.equal(complete.body.coins,10);
  assert.equal(complete.body.preset,'classic','the timed receipt names the preset');
  assert.equal(complete.body.elapsedSec>=25*60,true);
  const focusRefs=(await req('GET','state',undefined,'player')).body.activities.filter(a=>a.kind==='focus').map(a=>a.ref);
  assert.ok(focusRefs.every(ref=>!ref.endsWith(':undefined')),'timed focus refs name the preset');
  assert.ok(focusRefs.some(ref=>ref.endsWith(':classic')));
  assert.equal((await req('POST','focus/complete',{sessionId:start.body.sessionId},'player')).status,409,'a consumed session cannot be replayed');

  // The offline session plus the timed one fill the daily cap; both paths share it.
  const third=await req('POST','focus/start',{preset:'sprint'},'player');
  assert.equal(third.status,201);
  backdate(15);
  assert.equal((await req('POST','focus/complete',{sessionId:third.body.sessionId},'player')).status,409,'the timed path shares the daily cap');
  assert.equal((await req('POST','focus',{},'player')).status,409,'the offline path shares the daily cap');
  assert.equal((await req('GET','state',undefined,'player')).body.activities.filter(a=>a.kind==='focus').length,2);
});
