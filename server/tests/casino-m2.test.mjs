import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';

// Arcade Evolution M2 (DIP-357/358/359): the Vault Jackpot rollover pool, the
// pick-1-of-3 bonus chest on 4+-of-a-kind, and the Scholar's review question.
// Forced reels: [0,0,0,5,18] is a 4-kind board (chest, no jackpot);
// [0,0,0,0,0] is a 5-kind board (jackpot + chest).
test('arcade M2: jackpot rollover, bonus chest picks and the Scholar\'s question',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-m2-',env:{DQ_CASINO_TEST:'1'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRead(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');const r=fn(d);d.close();return r}
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const casino=async()=>(await state()).casino;
  const FOUR=[0,0,0,5,18],FIVE=[0,0,0,0,0];

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await state()).player.id;

  // ---- Jackpot meter + GM seed (DIP-357) ----
  assert.equal((await casino()).jackpot.pool,50,'the pot starts at the seed floor');
  assert.equal((await req('POST','casino/jackpot/seed',{coins:500},'player')).status,403,'only the master seeds the pot');
  // The master resolves to the sole player, so the seed lands on the player's pool.
  const seed=await req('POST','casino/jackpot/seed',{coins:500},'master');
  assert.equal(seed.status,201);
  assert.equal(seed.body.pool>=550,true,'the seed adds to the floor');
  dbEdit(d=>d.prepare('UPDATE casino SET jackpot=777 WHERE player_id=?').run(playerId));
  assert.equal((await casino()).jackpot.pool,777,'the meter shows the seeded pool');

  // ---- Jackpot hit: any 5-of-a-kind pays the pool and resets to seed ----
  const weekCoinsBefore=(await casino()).weekCoins;
  const hit=await req('POST','casino/spin',{mode:'ticket',testStops:FIVE},'player');
  assert.equal(hit.status,201);
  assert.equal(hit.body.jackpotPaid,777,'a 5-kind pays the whole pool');
  assert.equal((await casino()).jackpot.pool,50,'the pot resets to the seed floor');
  assert.equal((await casino()).weekCoins-weekCoinsBefore,hit.body.payout,'the jackpot never touches the weekly vault');
  assert.ok(dbRead(d=>d.prepare("SELECT COUNT(*) c FROM ledger WHERE player_id=? AND kind='casino' AND detail LIKE 'Vault Jackpot%'").get(playerId)).c>=1,'the jackpot lands in the arcade ledger');

  // ---- Week rollover: half the unspent allowance joins the pool (DIP-357) ----
  dbEdit(d=>d.prepare("UPDATE casino SET week='2020-01-01',week_coins=1000,jackpot=0 WHERE player_id=?").run(playerId));
  await req('POST','casino/visit',{},'player');
  // unspent = 4000-1000 = 3000 -> +1500 on top of the seed floor
  assert.equal((await casino()).jackpot.pool,1550,'half of the unspent allowance rolls into the pot');
  // The cap holds: a huge unspent allowance cannot overflow the pool.
  dbEdit(d=>d.prepare("UPDATE casino SET week='2020-01-01',week_coins=0,jackpot=9999 WHERE player_id=?").run(playerId));
  await req('POST','casino/visit',{},'player');
  assert.equal((await casino()).jackpot.pool,10000,'the pot caps at CASINO_JACKPOT_CAP');
  // A carried/legacy row with no week marker starts the current week without minting rollover.
  dbEdit(d=>d.prepare("UPDATE casino SET week='',week_coins=0,jackpot=0,week_cap=0 WHERE player_id=?").run(playerId));
  await req('POST','casino/visit',{},'player');
  assert.equal((await casino()).jackpot.pool,50,'an empty week marker does not mint a historical rollover');
  // Vault surge updates the persisted weekly cap; the ended week's cap drives rollover.
  const power=await req('POST','powers',{kind:'spin-cap',hours:24},'master');
  assert.equal(power.status,201);
  assert.equal(await waitFor(()=>{const cap=dbRead(d=>d.prepare('SELECT week_cap FROM casino WHERE player_id=?').get(playerId)).week_cap;return cap===8000?cap:0},'week_cap 8000 after spin-cap grant'),8000,'granting spin-cap updates the persisted weekly cap');
  await req('POST','powers/revoke',{id:power.body.power.id},'master');
  // High-water semantics: a lapsed surge cannot shrink the week's cap below what
  // was already granted — the stored cap holds until Monday rollover.
  assert.equal(dbRead(d=>d.prepare('SELECT week_cap FROM casino WHERE player_id=?').get(playerId)).week_cap,8000,'revoking spin-cap keeps the week\'s high-water cap');
  dbEdit(d=>d.prepare("UPDATE casino SET week='2020-01-01',week_coins=0,week_cap=8000,jackpot=0 WHERE player_id=?").run(playerId));
  await req('POST','casino/visit',{},'player');
  assert.equal((await casino()).jackpot.pool,4050,'rollover uses the ended week cap (50 seed + 50% of 8000)');

  // ---- Bonus chest trigger + pick (DIP-358) ----
  // The jackpot board's capped payout drained the vault; refill the room.
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0,bonus=? WHERE player_id=?').run('',playerId));
  const chest=await req('POST','casino/spin',{mode:'ticket',testStops:FOUR},'player');
  assert.equal(chest.status,201);
  assert.equal(chest.body.bonus.pending,true,'a 4-kind opens the chest');
  const pending=(await casino()).bonus;
  assert.equal(pending.pending,true,'the view shows a chest waiting');
  assert.equal(pending.options,3,'the chest always offers three prizes');
  assert.equal(pending.prize,undefined,'hidden prizes never leak before the pick');

  // A second qualifying spin while the chest waits does not overwrite it.
  const again=await req('POST','casino/spin',{mode:'ticket',testStops:FOUR},'player');
  assert.equal(again.status,201);
  assert.equal((await casino()).bonus.pending,true,'one chest waits at a time');

  assert.equal((await req('POST','casino/bonus/pick',{choice:9},'player')).status,400,'only the three chests are pickable');
  const pick=await req('POST','casino/bonus/pick',{choice:0},'player');
  assert.equal(pick.status,201);
  assert.ok(pick.body.prize&&pick.body.prize.kind,'the pick reveals the server-decided prize');
  const afterPick=(await casino()).bonus;
  assert.equal(afterPick.picked,true,'the picked chest stays resolved in the view');
  assert.equal((await req('POST','casino/bonus/pick',{choice:1},'player')).status,409,'a chest picks once');

  // A fresh chest with a respin prize compes the next spin — even with zero tickets.
  dbEdit(d=>d.prepare('UPDATE casino SET spins=0,week_coins=0,free_respins=0,bonus=? WHERE player_id=?').run(JSON.stringify({at:new Date().toISOString(),options:[{kind:'respins',count:1},{kind:'coins',coins:40},{kind:'tickets',spins:5}],picked:-1,prize:null,scholar:null}),playerId));
  const respinPick=await req('POST','casino/bonus/pick',{choice:0},'player');
  assert.equal(respinPick.status,201);
  assert.equal((await casino()).freeRespins,1,'the respin credit lands on the row');
  const comped=await req('POST','casino/spin',{mode:'ticket',testStops:[1,1,1,1,1]},'player');
  assert.equal(comped.status,201,'a comped spin needs no ticket');
  assert.equal((await casino()).freeRespins,0,'the comped spin spends the credit');
  assert.equal((await casino()).spins,0,'a comped ticket spin consumes no ticket');

  // ---- Scholar's Bonus (DIP-359) ----
  const questions={questions:[{question:'What is 2+2?',options:['3','4','5'],correctIndex:1,explanation:'Four.'}]};
  dbEdit(d=>d.prepare('INSERT INTO review_sets(id,player_id,course_id,module_index,title,questions,created) VALUES(?,?,?,?,?,?,?)').run('scholar-set',playerId,'test-course',0,'Test set',JSON.stringify(questions),new Date().toISOString()));
  dbEdit(d=>d.prepare('UPDATE casino SET bonus=? WHERE player_id=?').run(JSON.stringify({at:new Date().toISOString(),options:[{kind:'scholar',coins:60},{kind:'coins',coins:40},{kind:'tickets',spins:5}],picked:-1,prize:null,scholar:null}),playerId));
  const scholarPick=await req('POST','casino/bonus/pick',{choice:0},'player');
  assert.equal(scholarPick.status,201);
  assert.equal(scholarPick.body.scholar.question,'What is 2+2?','the pick hands over the review question');
  assert.equal((await casino()).bonus.scholar.question,'What is 2+2?','the pending question survives a reload');

  const wrong=await req('POST','casino/bonus/answer',{choice:0},'player');
  assert.equal(wrong.status,201);
  assert.equal(wrong.body.correct,false);
  assert.equal(wrong.body.paid,60,'a wrong answer still pays the base prize');
  assert.equal((await req('POST','casino/bonus/answer',{choice:1},'player')).status,409,'the question answers once');

  // A second scholar chest through the real pick path pays double when correct.
  dbEdit(d=>d.prepare('UPDATE casino SET bonus=? WHERE player_id=?').run(JSON.stringify({at:new Date().toISOString(),options:[{kind:'scholar',coins:60},{kind:'coins',coins:40},{kind:'tickets',spins:5}],picked:-1,prize:null,scholar:null}),playerId));
  const pick2=await req('POST','casino/bonus/pick',{choice:0},'player');
  assert.equal(pick2.status,201);
  const right=await req('POST','casino/bonus/answer',{choice:1},'player');
  assert.equal(right.status,201);
  assert.equal(right.body.correct,true);
  assert.equal(right.body.paid,120,'a correct Scholar\'s answer doubles the base prize');
  const settled=JSON.parse(dbRead(d=>d.prepare('SELECT bonus FROM casino WHERE player_id=?').get(playerId)).bonus);
  assert.equal(settled.scholar.answered,true,'the answered state persists on the row');
  assert.equal(settled.scholar.correct,true);
  assert.equal((await req('POST','casino/bonus/answer',{choice:1},'player')).status,409,'a scholar question answers once');

  // A pending unanswered Scholar question counts as a pending chest: a 4-kind spin must not replace it.
  const scholarState=(version)=>({at:new Date().toISOString(),options:[{kind:'scholar',coins:60},{kind:'coins',coins:40},{kind:'tickets',spins:5}],picked:0,prize:{kind:'scholar',coins:60},scholar:{setId:'scholar-set',qIndex:0,version,question:'What is 2+2?',options:['3','4','5'],module:'m',course:'c',answered:false,correct:false}});
  dbEdit(d=>d.prepare('UPDATE casino SET spins=10,week_coins=0,bonus=? WHERE player_id=?').run(JSON.stringify(scholarState('pending')),playerId));
  const pendingSpin=await req('POST','casino/spin',{mode:'ticket',testStops:FOUR},'player');
  assert.equal(pendingSpin.status,201);
  assert.equal((await casino()).bonus.scholar.question,'What is 2+2?','a pending Scholar question survives a 4-kind spin');

  // A changed review set voids and settles the question so it leaves the screen.
  dbEdit(d=>d.prepare('UPDATE casino SET spins=10,week_coins=0,bonus=? WHERE player_id=?').run(JSON.stringify(scholarState('stale-version')),playerId));
  const voided=await req('POST','casino/bonus/answer',{choice:1},'player');
  assert.equal(voided.status,201,'a stale question settles instead of erroring');
  assert.equal(voided.body.voided,true);
  assert.equal(voided.body.paid,0,'a voided question pays nothing');
  assert.equal((await casino()).bonus.scholar,undefined,'the voided question is dismissed from the view');

  // Spending the shared daily review budget after selection settles for the base prize.
  const version=crypto.createHash('sha256').update(JSON.stringify(questions)).digest('hex').slice(0,16);
  dbEdit(d=>d.prepare('UPDATE casino SET spins=10,week_coins=0,bonus=? WHERE player_id=?').run(JSON.stringify(scholarState(version)),playerId));
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const week=(await casino()).week;
  dbEdit(d=>d.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)').run(crypto.randomUUID(),playerId,'battle',`battle:${day}:cap-test`,week,new Date().toISOString()));
  const capped=await req('POST','casino/bonus/answer',{choice:1},'player');
  assert.equal(capped.status,201,'a capped answer settles instead of erroring');
  assert.equal(capped.body.capped,true);
  assert.equal(capped.body.paid,60,'the capped question pays its base prize only');
  assert.equal((await casino()).bonus.scholar,undefined,'the capped question is dismissed from the view');

  // ---- Regression: a Scholar's review marker must not walk the world trail ----
  // `#review:<day>:scholar` rows are synthetic; trailSteps must skip them exactly
  // like `:battle` rows, or casino answers mint free trail steps and machine
  // unlocks. HS002 lives in world 4 (The Skill Trials).
  dbEdit(d=>d.prepare("DELETE FROM activity WHERE player_id=? AND (kind='scholar' OR kind='battle')").run(playerId));
  const hsQuestions={questions:[{question:'Trail check?',options:['yes','no'],correctIndex:0,explanation:''}]};
  dbEdit(d=>d.prepare('INSERT INTO review_sets(id,player_id,course_id,module_index,title,questions,created) VALUES(?,?,?,?,?,?,?)').run('scholar-hs002',playerId,'HS002',0,'HS set',JSON.stringify(hsQuestions),new Date().toISOString()));
  const practiceWeek=(await casino()).week;
  dbEdit(d=>d.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),playerId,'module','HS002::0',40,0,practiceWeek,new Date().toISOString()));
  const hsVersion=crypto.createHash('sha256').update(JSON.stringify(hsQuestions)).digest('hex').slice(0,16);
  const hsState={at:new Date().toISOString(),options:[{kind:'scholar',coins:60},{kind:'coins',coins:40},{kind:'tickets',spins:5}],picked:0,prize:{kind:'scholar',coins:60},scholar:{setId:'scholar-hs002',qIndex:0,version:hsVersion,question:'Trail check?',options:['yes','no'],module:'m',course:'c',answered:false,correct:false}};
  dbEdit(d=>d.prepare('UPDATE casino SET spins=10,week_coins=0,bonus=? WHERE player_id=?').run(JSON.stringify(hsState),playerId));
  const trailBefore=(await state()).trail.worlds[4].steps;
  assert.equal(trailBefore,1,'the practice row alone walks one trail step');
  const hsAnswer=await req('POST','casino/bonus/answer',{choice:0},'player');
  assert.equal(hsAnswer.status,201);
  assert.equal(hsAnswer.body.correct,true);
  assert.ok(dbRead(d=>d.prepare("SELECT 1 FROM activity WHERE player_id=? AND kind='module' AND ref LIKE 'HS002::0#review:%:scholar'").get(playerId)),'the scholar review marker was written');
  assert.equal((await state()).trail.worlds[4].steps,trailBefore,'a Scholar\'s answer adds no trail step');
});
