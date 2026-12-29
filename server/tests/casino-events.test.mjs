import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';

const CASINO_JACKPOT_CAP=10000;

// Arcade Evolution M5 (DIP-367): event templates on game_events — Vault Rush
// (weekly allowance multiplier), Jackpot Week (pool floor), Machine Spotlight
// (featured machine XP bonus) and Coin Cache Surge (trickle multiplier). Every
// effect is validated at authoring time, applies inside tx on the real payout
// paths, and stops exactly at ends_at.
test('arcade events: template validation, effects, stacking and expiry',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-events-',env:{DQ_CASINO_TEST:'1'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRead(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');const r=fn(d);d.close();return r}
  // Windows may not overlap even after events/end: a started event's row keeps
  // ends_at=now, so the next window must begin at or after that instant.
  const inWindow=()=>({starts_at:new Date().toISOString(),ends_at:new Date(Date.now()+3600000).toISOString()});
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const casino=async()=>(await state()).casino;

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await state()).player.id;
  await req('POST','fund',{},'master');

  const baseCap=(await casino()).roomCap;
  assert.ok(baseCap>0,'the weekly vault starts funded');

  // ---- Validation: every template parameter is bounded server-side ----
  const bad=[
    ['vault_mult',4],['vault_mult',0],['jackpot_floor',CASINO_JACKPOT_CAP+1],['jackpot_floor',-1],
    ['spotlight_machine','not-a-machine'],['spotlight_xp',101],['cache_mult',5],['cache_mult',0],
  ];
  for(const [key,value] of bad){
    const r=await req('POST','events',{name:'Bad '+key,...inWindow(),[key]:value},'master');
    assert.equal(r.status,400,`${key}=${value} is refused`);
  }
  assert.equal((await req('POST','events',{name:'XP without machine',...inWindow(),spotlight_xp:25},'master')).status,400,'spotlight XP requires a machine');
  assert.equal((await req('POST','events',{name:'Too long',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+15*86400000).toISOString()},'master')).status,400,'windows cap at 14 days');
  assert.equal((await state()).event,null,'no event survived the refused writes');

  // ---- Vault Rush: the weekly allowance multiplies, stacking with the surge power ----
  const rush=(await req('POST','events',{name:'Vault Rush',...inWindow(),vault_mult:2},'master'));
  assert.equal(rush.status,201);
  assert.equal(rush.body.event.vaultMult,2,'the view carries the template field');
  assert.equal((await casino()).roomCap,baseCap*2,'Vault Rush doubles the weekly vault');
  // casino_mult and vault_mult share the ticket-payout path and stack explicitly.
  await req('POST','events/end',{id:rush.body.event.id},'master');
  const stacked=(await req('POST','events',{name:'Rush + chips',...inWindow(),vault_mult:2,casino_mult:2},'master'));
  assert.equal(stacked.status,201);
  assert.equal((await casino()).roomCap,baseCap*2,'the vault boost survives alongside casino_mult');
  const chipSpin=await req('POST','casino/spin',{mode:'ticket',betPerLine:1,lines:20,testStops:[2,2,2,2,2]},'player');
  assert.equal(chipSpin.status,201);
  const raw=chipSpin.body.wins.reduce((sum,win)=>sum+win.payout,0);
  assert.equal(chipSpin.body.payout,raw*2,'casino_mult still doubles the chip payout during Vault Rush');
  await req('POST','events/end',{id:stacked.body.event.id},'master');
  assert.equal((await casino()).roomCap,baseCap,'ending the event restores the base vault');

  // ---- Jackpot Week: the floor lifts the meter and the payout, never the stored pool ----
  const floor=5000;
  const jp=(await req('POST','events',{name:'Jackpot Week',...inWindow(),jackpot_floor:floor},'master'));
  assert.equal(jp.status,201);
  assert.equal((await casino()).jackpot.pool,floor,'the meter shows the event floor');
  const hit=await req('POST','casino/spin',{mode:'ticket',betPerLine:1,lines:20,testStops:[0,0,0,0,0]},'player');
  assert.equal(hit.status,201);
  assert.equal(hit.body.jackpotPaid,floor,'a 5-kind pays the event floor');
  const storedPool=dbRead(d=>d.prepare('SELECT jackpot FROM casino WHERE player_id=?').get(playerId).jackpot);
  assert.equal(storedPool,50,'the hit resets the stored pool to the seed even under the floor');
  await req('POST','events/end',{id:jp.body.event.id},'master');
  assert.equal((await casino()).jackpot.pool,50,'the floor is gone with the window');

  // The forced wins above drained the weekly vault; refill it so ticket spins run.
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0 WHERE player_id=?').run(playerId));
  // ---- Machine Spotlight: featured machine earns bonus XP, others do not ----
  const spot=(await req('POST','events',{name:'Number Forge Spotlight',...inWindow(),spotlight_machine:'number-forge',spotlight_xp:30},'master'));
  assert.equal(spot.status,201);
  let view=await casino();
  assert.equal(view.machines.find(m=>m.id==='number-forge').featured,true,'the picker marks the featured machine');
  assert.equal(view.machines.find(m=>m.id==='ellies-slots').featured,false);
  assert.equal(view.event.spotlightMachine,'number-forge','casinoView carries the active event for the arcade banner');
  // One Mathematics-world trail step unlocks the forge.
  dbEdit(d=>d.prepare("INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)").run('ev-step',playerId,'module','MT001::0',0,0,'2026-01-01',new Date().toISOString()));
  const xpBefore=(await casino()).level.xp;
  const forgeSpin=await req('POST','casino/spin',{mode:'ticket',machine:'number-forge'},'player');
  assert.equal(forgeSpin.status,201);
  assert.equal((await casino()).level.xp-xpBefore,32,'the featured machine pays spin XP + spotlight bonus');
  const xpMid=(await casino()).level.xp;
  await req('POST','casino/spin',{mode:'ticket',machine:'ellies-slots'},'player');
  assert.equal((await casino()).level.xp-xpMid,2,'the unfeatured machine pays plain spin XP');
  await req('POST','events/end',{id:spot.body.event.id},'master');

  // ---- Coin Cache Surge: each hourly tick pays the multiplied rate ----
  const surge=(await req('POST','events',{name:'Cache Surge',...inWindow(),cache_mult:4},'master'));
  assert.equal(surge.status,201);
  view=await casino();
  assert.equal(view.cache.rate,4,'the cache view reports the surged rate');
  // Two whole hours banked before the visit: 2 ticks × 4 coins.
  dbEdit(d=>d.prepare('UPDATE casino SET cache_anchor=? WHERE player_id=?').run(new Date(Date.now()-2*3600e3).toISOString(),playerId));
  assert.equal((await casino()).cache.coins,8,'two elapsed hours pay 8 surged coins');
  const visit=await req('POST','casino/visit',{},'player');
  assert.equal(visit.status,201);
  assert.equal(visit.body.cacheCoins,8,'the visit settles the surged accrual');
  await req('POST','events/end',{id:surge.body.event.id},'master');
  assert.equal((await casino()).cache.rate,1,'the base rate returns with the window');

  // ---- Expiry is exact: a lapsed window applies nothing ----
  dbEdit(d=>d.prepare('UPDATE game_events SET starts_at=?,ends_at=? WHERE name=?').run(new Date(Date.now()-7200000).toISOString(),new Date(Date.now()-3600000).toISOString(),'Cache Surge'));
  assert.equal((await state()).event,null,'a ended event leaves the banner');
  assert.equal((await casino()).roomCap,baseCap,'and its effects');
});
