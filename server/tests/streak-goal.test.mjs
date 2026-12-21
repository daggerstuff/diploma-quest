import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
const shift=(dateStr,days)=>{const d=new Date(dateStr+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
test('streak shields freeze a missed day, repairs cost study coins, and the weekly contract pays once',async t=>{
  const srv=await startServer(t,{prefix:'dq-streak-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRows(sql){let rows=[];dbEdit(d=>{rows=d.prepare(sql).all()});return rows}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;
  await req('POST','fund',{},'master');
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const today=(await state()).today;
  const yesterday=shift(today,-1),twoAgo=shift(today,-2),threeAgo=shift(today,-3),fourAgo=shift(today,-4);
  const setStreak=(current,best,lastDate)=>dbEdit(d=>{
    d.prepare('INSERT INTO study_streaks(player_id,current,best,last_date) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET current=excluded.current,best=excluded.best,last_date=excluded.last_date').run(playerId,current,best,lastDate);
  });
  const shieldCount=()=>{let n=0;dbEdit(d=>{n=d.prepare('SELECT COUNT(*) n FROM streak_shields WHERE player_id=?').get(playerId).n});return n};

  // A 7-day milestone banks a shield; a missed day spends it instead of resetting.
  setStreak(6,6,yesterday);
  assert.equal((await req('POST','focus',{preset:'classic'},'player')).status,201);
  let s=(await state()).streak;
  assert.equal(s.current,7,'studying yesterday continues the chain to 7');
  assert.equal(s.shields,1,'the 7-day milestone banks one streak shield');

  setStreak(7,7,twoAgo);
  assert.equal((await req('POST','practice',{course_id:'HS002',index:0},'player')).status,201);
  s=(await state()).streak;
  assert.equal(s.current,8,'a shield absorbs the missed day and today still counts');
  assert.equal(s.shields,0,'the shield was consumed');

  setStreak(7,7,twoAgo);
  assert.equal((await req('POST','practice',{course_id:'HS002',index:1},'player')).status,201);
  s=(await state()).streak;
  assert.equal(s.current,1,'with no shield left the chain restarts');

  // One shield covers one missed day: a wider gap restarts and leaves the bank alone.
  dbEdit(d=>d.prepare('INSERT INTO streak_shields(id,player_id,source,created) VALUES(?,?,?,?)').run(crypto.randomUUID(),playerId,'test-seed',new Date().toISOString()));
  setStreak(7,7,threeAgo);
  assert.equal((await req('POST','practice',{course_id:'HS002',index:3},'player')).status,201);
  s=(await state()).streak;
  assert.equal(s.current,1,'two missed days need two shields');
  assert.equal(s.shields,1,'an insufficient bank is not spent');
  dbEdit(d=>d.prepare("DELETE FROM streak_shields WHERE player_id=? AND source='test-seed'").run(playerId));
  assert.equal(shieldCount(),0,'the seeded shield is cleaned up for later assertions');

  // Repair rewinds a broken chain once per seven best-streak days, for 20 study coins.
  setStreak(10,10,threeAgo);
  const coinsBefore=(await state()).player.studyCoins;
  const repair=(await req('POST','streak/repair',{},'player'));
  assert.equal(repair.status,201,'a broken streak can be repaired');
  assert.equal(repair.body.cost,20);
  assert.equal((await state()).player.studyCoins,coinsBefore-20,'repair spends study coins only');
  s=(await state()).streak;
  assert.equal(s.lastStudyDate,yesterday,'repair rewinds the break to yesterday');
  assert.equal((await req('POST','streak/repair',{},'player')).status,409,'a repaired break cannot be repaired twice');
  assert.equal((await req('POST','streak/repair',{},'master')).status,403,'only the player repairs their own streak');
  setStreak(10,10,fourAgo);
  assert.equal((await req('POST','streak/repair',{},'player')).status,409,'repairs are capped by the best streak');

  // A long enough chain earns another shield at the next 7-day mark.
  setStreak(13,13,yesterday);
  assert.equal((await req('POST','practice',{course_id:'HS002',index:2},'player')).status,201);
  s=(await state()).streak;
  assert.equal(s.current,14,'the chain continues past the repair window');
  assert.equal(s.shields,1,'the 14-day milestone banks another shield');

  // The Game Master sets the weekly contract; the player claims the bonus once.
  assert.equal((await req('POST','weekly-goal',{targetXp:10,bonusCoins:10},'player')).status,403,'players cannot set their own contract');
  assert.equal((await req('POST','weekly-goal',{targetXp:10,bonusCoins:10},'master')).status,400,'target XP has a floor');
  const goal=(await req('POST','weekly-goal',{targetXp:50,bonusCoins:10},'master')).body.weeklyGoal;
  assert.equal(goal.set,true);
  assert.equal(goal.claimed,false);
  assert.equal((await req('GET','state',undefined,'player')).body.weeklyGoal.set,true,'the contract rides bootstrap');
  const claim=(await req('POST','weekly-goal/claim',{},'player'));
  assert.equal(claim.status,201,'the contract pays once it is reached');
  assert.equal(claim.body.coins,10);
  assert.equal(dbRows("SELECT kind FROM notifications WHERE kind='weekly-goal'").length,1,'claiming the contract raises a Quest Note');
  assert.equal((await req('POST','weekly-goal/claim',{},'player')).status,409,'the bonus cannot be claimed twice');
  assert.equal((await req('POST','weekly-goal/claim',{},'master')).status,403,'only the player claims');

  // At-risk note: fires once per New York day for a 7+ day streak with no session today.
  // Earlier sections already raised and suppressed it, so reset the guard and inbox first.
  dbEdit(d=>{
    d.prepare("DELETE FROM notifications WHERE kind='streak-at-risk'").run();
    d.prepare("UPDATE study_streaks SET risk_notified='' WHERE player_id=?").run(playerId);
  });
  setStreak(8,14,yesterday);
  await req('GET','state',undefined,'player');
  await req('GET','state',undefined,'player');
  const notes=dbRows("SELECT kind,event_count FROM notifications WHERE kind='streak-at-risk'");
  assert.equal(notes.length,1,'the at-risk note is written once per day');
  assert.equal(notes[0].event_count,1,'the daily guard suppresses repeat writes');
  setStreak(3,14,today);
  await req('GET','state',undefined,'player');
  assert.equal(dbRows("SELECT kind FROM notifications WHERE kind='streak-at-risk'").length,1,'short streaks never raise the note');
});
