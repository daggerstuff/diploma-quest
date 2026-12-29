import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';

// Arcade Evolution M1 (DIP-354/355/356): the House Gift, Coin Cache and Study
// Offers. All three pay arcade coins only — tickets stay study-earned — and all
// server state lives on the casino row or the activity ledger.
test('arcade retention: visit gift, coin cache accrual and study offer claims',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-retention-',env:{DQ_CASINO_TEST:'1'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRead(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');const r=fn(d);d.close();return r}
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const nyDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const nyStamp=()=>new Date().toISOString();

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await state()).player.id;
  const userRow=dbRead(d=>d.prepare('SELECT user_id FROM players WHERE id=?').get(playerId));

  // ---- House Gift + Coin Cache (DIP-354/356) ----
  assert.equal((await req('POST','casino/visit',{},'master')).status,403,'only the player visits');
  assert.equal((await req('POST','casino/visit',{},'player-nope')).status,401,'unauthenticated visits are refused');

  const casino=async()=>(await state()).casino;
  const before=(await casino());
  assert.equal(before.gift.available,true,'the gift is waiting before the first visit');
  assert.equal(before.gift.amount,50,'the first-ever visit pays the welcome amount');
  assert.equal(before.gift.first,true);
  assert.equal(before.cache.coins,0,'no cache has accrued before the first claim anchor');
  assert.equal(before.offers.length<=2,true,'at most two study offers per day');
  assert.ok(before.offers.every(o=>o.kind&&o.label&&o.reward&&typeof o.progress==='number'&&typeof o.claimed==='boolean'),'offers carry a stable shape');

  const coinsBefore=(await state()).player.arcadeCoins;
  const first=await req('POST','casino/visit',{},'player');
  assert.equal(first.status,201);
  assert.equal(first.body.gift,50,'first visit pays the welcome gift');
  assert.equal(first.body.coins,50,'no cache has accrued yet');
  assert.equal((await state()).player.arcadeCoins,coinsBefore+50,'welcome coins land in the arcade wallet');
  assert.equal((await casino()).gift.available,false,'the gift is claimed for today');

  const second=await req('POST','casino/visit',{},'player');
  assert.equal(second.status,201);
  assert.equal(second.body.gift,0,'a same-day revisit pays no gift');
  assert.equal(second.body.cacheCoins,0,'seconds of accrual round to zero coins');

  // Backdate the cache anchor three hours: three coins should accrue at 1/hour.
  dbEdit(d=>{d.prepare("UPDATE casino SET cache_anchor=? WHERE player_id=?").run(new Date(Date.now()-3*3600e3).toISOString(),playerId)});
  const cached=(await casino());
  assert.equal(cached.cache.coins,3,'the view shows accrued-but-unclaimed cache coins');
  const third=await req('POST','casino/visit',{},'player');
  assert.equal(third.body.cacheCoins,3,'the visit settles the accrued cache');
  assert.equal((await casino()).cache.coins,0,'the cache resets after a claim');
  assert.equal((await casino()).cache.nextInMs<=3600e3,true,'the next coin is at most an hour out');

  // The cap: 48h of accrual still pays only CASINO_CACHE_CAP (12).
  dbEdit(d=>{d.prepare("UPDATE casino SET cache_anchor=? WHERE player_id=?").run(new Date(Date.now()-48*3600e3).toISOString(),playerId)});
  assert.equal((await casino()).cache.coins,12,'the unclaimed cache is capped');
  const capped=await req('POST','casino/visit',{},'player');
  assert.equal(capped.body.cacheCoins,12,'a capped cache pays the cap, not the elapsed hours');

  // Tomorrow's gift is the small daily amount, not the welcome one.
  dbEdit(d=>{d.prepare('UPDATE casino SET visit_day=? WHERE player_id=?').run('2000-01-01',playerId)});
  const tomorrow=await req('POST','casino/visit',{},'player');
  assert.equal(tomorrow.body.gift,15,'a returning visit pays the daily house gift');
  assert.equal(tomorrow.body.coins>=15,true);

  // A visit settles whole hours only and keeps the fractional remainder.
  dbEdit(d=>{d.prepare('UPDATE casino SET cache_anchor=?,cache_bank=0 WHERE player_id=?').run(new Date(Date.now()-90*60e3).toISOString(),playerId)});
  const partial=await req('POST','casino/visit',{},'player');
  assert.equal(partial.body.cacheCoins,1,'a visit settles whole accrued hours only');
  const nextIn=(await casino()).cache.nextInMs;
  assert.ok(nextIn>25*60e3&&nextIn<=35*60e3,`the fractional hour carries to the next accrual (${nextIn}ms)`);

  // ---- Study Offers (DIP-355) ----
  const offers=(await casino()).offers;
  assert.ok(offers.length>0,'the day has at least one offer');
  const offerKinds=offers.map(o=>o.kind),offerDay=offers[0].day;
  const persisted=dbRead(d=>d.prepare('SELECT offer_day,offer_picks FROM casino WHERE player_id=?').get(playerId));
  assert.equal(persisted.offer_day,offerDay,'the day’s offer picks are persisted');
  assert.deepEqual(JSON.parse(persisted.offer_picks),offerKinds,'the persisted picks match the served offers');
  for(const offer of offers){
    const claim=await req('POST','casino/offer/claim',{kind:offer.kind},'player');
    if(offer.progress===1&&!offer.claimed){
      assert.equal(claim.status,201,`a completed ${offer.kind} offer claims`);
      assert.equal(claim.body.kind,offer.kind);
      const again=await req('POST','casino/offer/claim',{kind:offer.kind},'player');
      assert.equal(again.status,409,'an offer claims once per day');
    }else{
      assert.equal(claim.status,409,`an unfinished ${offer.kind} offer refuses the claim`);
    }
  }
  assert.equal((await req('POST','casino/offer/claim',{kind:'bogus'},'player')).status,400,'unknown offer kinds are rejected');
  assert.equal((await req('POST','casino/offer/claim',{kind:'focus'},'master')).status,403,'only the player claims offers');

  // Seed progress for every offer kind, then confirm the deterministic picks let
  // exactly those claims through — progress is derived from real activity rows.
  const day=nyDay(),stamp=nyStamp(),week=(await casino()).week;
  const ins=(kind,ref,created=stamp)=>dbEdit(d=>d.prepare('INSERT OR IGNORE INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,0,0,?,?)').run(crypto.randomUUID(),playerId,kind,ref,week,created));
  ins('focus',`${day}#1:classic:test`);
  ins('daily',`daily:${day}:test-quest`);
  ins('battle',`battle:${day}:test-set`);
  ins('module',`test-course::0`);
  dbEdit(d=>d.prepare('INSERT OR IGNORE INTO review_sets(id,player_id,course_id,module_index,title,questions,created) VALUES(?,?,?,?,?,?,?)').run('test-set',playerId,'test-course',0,'Test','[]',stamp));
  dbEdit(d=>d.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created,score,scored) VALUES(?,?,?,?,?,?,?,?,?)').run('test-quiz',userRow.user_id,'test-course',0,'{}',1,stamp,10,day));

  const seeded=(await casino()).offers;
  assert.deepEqual(seeded.map(o=>o.kind),offerKinds,'the day’s offers stay stable as feasibility and progress change');
  const claimable=seeded.filter(o=>!o.claimed);
  assert.ok(claimable.length>0,'seeded progress makes at least one offer claimable');
  const spinsBefore=(await casino()).spins;
  let ticketGrants=0;
  for(const offer of claimable){
    const claim=await req('POST','casino/offer/claim',{kind:offer.kind},'player');
    assert.equal(claim.status,201,`seeded ${offer.kind} offer claims`);
    ticketGrants+=offer.reward.tickets||0;
    const view=(await casino()).offers.find(o=>o.kind===offer.kind);
    assert.equal(view.claimed,true,'the claimed offer stays listed as claimed');
  }
  assert.equal((await casino()).spins,spinsBefore+ticketGrants,'offer ticket grants land on the machine and nowhere else');

  // A pre-M1 row with round history is a returning player, never a welcome visit.
  dbEdit(d=>{d.prepare("UPDATE casino SET welcomed=0,last_round=?,week_coins=0,visit_day='2000-01-01' WHERE player_id=?").run('{"stub":true}',playerId)});
  const returning=(await casino()).gift;
  assert.equal(returning.first,false,'round history marks the player as returning');
  assert.equal(returning.amount,15,'returning players see the daily gift, not the welcome gift');
});
