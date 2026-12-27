import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
const nyDay=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
test('the daily quest rotates, tracks real activity, and pays 20 XP once',async t=>{
  const unit=fs.mkdtempSync(path.join(os.tmpdir(),'dq-daily-unit-'));
  process.env.DQ_TEST='1';process.env.DQ_DATA_DIR=unit;
  const {dailyQuestFor,dailyQuestProgress,db}=await import('../server.mjs');
  t.after(()=>fs.rmSync(unit,{recursive:true,force:true}));
  const pool=['sprint','practice','quiz','ask','raid'];
  assert.equal(dailyQuestFor('player-a','2026-11-19').id,dailyQuestFor('player-a','2026-11-19').id,'the same day agrees with itself');
  assert.ok(pool.includes(dailyQuestFor('player-a','2026-11-19').id));
  const days=['2026-11-17','2026-11-18','2026-11-19','2026-11-20','2026-11-21'];
  const ids=days.map(day=>dailyQuestFor('player-a',day).id);
  for(let i=1;i<ids.length;i++)assert.notEqual(ids[i],ids[i-1],'the quest changes at each local day boundary');
  const otherPlayers=new Set(Array.from({length:20},(_,i)=>dailyQuestFor('player-'+i,'2026-11-19').id));
  assert.ok(otherPlayers.size>1,'different players draw different quests');

  // "Practice two modules" counts first passes only: a spaced review row (and the refresh row a
  // review battle writes) carries the #review: marker and must not complete it.
  const now=new Date(),nowIso=now.toISOString(),unitDay=nyDay(now);
  db.prepare('INSERT INTO users(id,username,hash,role,created) VALUES(?,?,?,?,?)').run('unit-user','unit-user','x','player',nowIso);
  db.prepare('INSERT INTO players(id,user_id,name,avatar) VALUES(?,?,?,?)').run('unit-player','unit-user','Unit','🦊');
  const addModule=(ref)=>db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),'unit-player','module',ref,15,0,'2026-01-01',nowIso);
  addModule('HS002::0#review:2026-01-01:1');
  addModule('HS002::1#review:2026-01-01:battle');
  assert.equal(dailyQuestProgress('unit-player',unitDay,'practice'),0,'review rows never count as new practice');
  addModule('HS002::0');
  addModule('HS002::1');
  assert.equal(dailyQuestProgress('unit-player',unitDay,'practice'),2,'two first passes complete the quest');

  const srv=await startServer(t,{prefix:'dq-daily-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;
  assert.equal((await req('POST','daily/claim',{},'master')).status,403,'only the player claims');

  const first=(await req('GET','state',undefined,'player')).body;
  const quest=first.dailyQuest;
  assert.equal(quest.day,nyDay(),'the quest follows the New York day, not the host clock');
  assert.equal(quest.claimed,false);
  assert.equal(quest.progress,0);
  assert.ok(quest.target>=1&&quest.target<=2);
  const again=(await req('GET','state',undefined,'player')).body.dailyQuest;
  assert.deepEqual(again,quest,'reloads agree on the same quest all day');
  assert.equal((await req('POST','daily/claim',{},'player')).status,409,'an unfinished quest cannot be claimed');

  const today=quest.day;
  if(quest.id==='sprint'){
    assert.equal((await req('POST','focus',{preset:'sprint'},'player')).status,201);
  }else if(quest.id==='practice'){
    assert.equal((await req('POST','practice',{course_id:'HS002',index:0},'player')).status,201);
    assert.equal((await req('POST','practice',{course_id:'HS002',index:1},'player')).status,201);
  }else if(quest.id==='quiz'){
    dbEdit(d=>{const user=d.prepare('SELECT user_id FROM players WHERE id=?').get(playerId).user_id;d.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created,score) VALUES(?,?,?,?,?,1,?,3)').run(crypto.randomUUID(),user,'HS002',0,'{"questions":[]}',new Date().toISOString())});
  }else if(quest.id==='ask'){
    dbEdit(d=>{const user=d.prepare('SELECT user_id FROM players WHERE id=?').get(playerId).user_id;d.prepare('INSERT INTO study_questions(player_id,day,count) VALUES(?,?,1) ON CONFLICT(player_id,day) DO UPDATE SET count=count+1').run(user,today)});
  }else if(quest.id==='spin'){
    assert.equal((await req('POST','casino/spin',{mode:'ticket'},'player')).status,201);
    assert.equal((await req('POST','casino/spin',{mode:'ticket'},'player')).status,201);
  }
  const progressed=(await req('GET','state',undefined,'player')).body.dailyQuest;
  assert.equal(progressed.progress,progressed.target,'real activity moves the quest to its target');
  assert.equal(progressed.claimed,false);

  const before=(await req('GET','state',undefined,'player')).body.player;
  const claim=await req('POST','daily/claim',{},'player');
  assert.equal(claim.status,201);
  assert.equal(claim.body.xp,20);
  assert.equal(claim.body.coins,0,'the daily quest never mints coins');
  assert.equal(claim.body.dailyQuest.claimed,true);
  const after=(await req('GET','state',undefined,'player')).body.player;
  assert.equal(after.xp,before.xp+20);
  assert.equal(after.coins,before.coins,'the claim touches no wallet');
  assert.equal((await req('POST','daily/claim',{},'player')).status,409,'the claim is idempotent');

  // The daily row is neither a focus session nor a funded-coin earn.
  assert.equal((await req('POST','fund',{},'master')).status,201);
  const remaining=quest.id==='sprint'?1:2;
  for(let i=0;i<remaining;i++){
    const focus=await req('POST','focus',{},'player');
    assert.equal(focus.status,201,'the daily row does not consume the two-session cap');
    assert.equal(focus.body.coins,10,'the daily row does not consume the weekly coin cap');
  }
  const activityRows=(await req('GET','state',undefined,'player')).body.activities.filter(a=>a.kind==='daily');
  assert.equal(activityRows.length,1,'one daily row per day');
  assert.equal(activityRows[0].coins,0);
  assert.equal(activityRows[0].xp,20);
});
