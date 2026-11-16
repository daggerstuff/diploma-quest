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
test('Ellie Slots: spins, reels, rival camps, raids and the weekly jackpot allowance',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-casino-'));const port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_CASINO_TEST:'1'},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`,cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  let started=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/bootstrap');if(r.ok){started=true;break}}catch{}await sleep(35)}assert.ok(started,'server started');
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function setCasino(playerId,{spins,minutesAgo=0,weekCoins=null,hp=3}){dbEdit(d=>{d.prepare('UPDATE casino SET spins=?, synced_at=?, week_coins=COALESCE(?, week_coins), rival_hp=? WHERE player_id=?').run(spins,new Date(Date.now()-minutesAgo*60000).toISOString(),weekCoins,hp,playerId)})}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;

  assert.equal((await req('POST','casino/spin',{},'player-nope')).status,401,'unauthenticated spins are refused');
  assert.equal((await req('POST','casino/spin',{force:'bag'},'master')).status,403,'only the player spins');
  assert.equal((await req('POST','casino/dig',{hole:0},'master')).status,403);
  assert.equal((await req('POST','casino/dig',{hole:0},'player')).status,409,'digging without a raid is a conflict');

  let casino=(await req('GET','state',undefined,'player')).body.casino;
  assert.equal(casino.spins,10,'the machine starts loaded for free play');
  assert.equal(casino.shields,0);
  assert.equal(casino.rivalIndex,0);
  assert.equal(casino.raid,null);
  assert.equal(casino.room,60,'the jackpot allowance is independent of weekly funding');
  assert.equal(casino.rivalName,'Procrastination Station');
  assert.equal(casino.rivalWorld,'Wordsmith Citadel','camps squat in curriculum worlds');

  const focusSpin=await req('POST','focus',{},'player');
  assert.equal(focusSpin.status,201);
  assert.equal(focusSpin.body.spins,10,'a finished focus session loads ten spins');
  assert.equal((await req('GET','state',undefined,'player')).body.casino.spins,20,'ten free spins plus ten from focus');
  const practiceSpin=await req('POST','practice',{course_id:'HS002',index:0},'player');
  assert.equal(practiceSpin.status,201);
  assert.equal(practiceSpin.body.spins,5,'module practice loads five spins');

  const first=await req('POST','casino/spin',{forceReels:['bag','stack','energy']},'player');
  assert.equal(first.status,201);
  assert.equal(first.body.result.coins,14,'the jackpot allowance pays without funding or study');
  assert.equal(first.body.result.spinsDelta,3);
  assert.equal(first.body.casino.spins,27,'twenty-five banked, one spent, energy adds three back');
  assert.equal(first.body.casino.room,46);
  assert.equal(first.body.result.counter,null,'counters never fire on their own in test mode');

  const mixed=await req('POST','casino/spin',{forceReels:['bag','bag','attack']},'player');
  assert.equal(mixed.status,201);
  assert.equal(mixed.body.jackpot,false);
  assert.equal(mixed.body.result.kind,'attack');
  assert.equal(mixed.body.result.attack.damage,1);
  assert.ok(mixed.body.result.coins>=10&&mixed.body.result.coins<=14,'two pouches plus a 2-6 coin steal');
  assert.equal(mixed.body.casino.rivalHp,2);
  assert.deepEqual(mixed.body.reels,['bag','bag','attack']);

  const energy=await req('POST','casino/spin',{force:'energy'},'player');
  assert.equal(energy.body.result.kind,'energy');
  assert.equal(energy.body.result.spinsDelta,9,'three energy capsules refill nine spins');
  assert.equal(energy.body.casino.spins,(await req('GET','state',undefined,'player')).body.casino.spins);

  const before=(await req('GET','state',undefined,'player')).body.player.coins;
  const raided=await req('POST','casino/spin',{forceReels:['bag','stack','stack'],forceCounter:true},'player');
  assert.equal(raided.body.result.counter.blocked,false);
  assert.ok(raided.body.result.counter.steal>=1,'a rival camp steals real coins');
  assert.equal((await req('GET','state',undefined,'player')).body.player.coins,before+24-raided.body.result.counter.steal);

  const shielded=await req('POST','casino/spin',{forceReels:['shield','shield','shield']},'player');
  assert.equal(shielded.body.result.shieldDelta,3);
  assert.equal(shielded.body.casino.shields,3);
  setCasino(playerId,{spins:5,weekCoins:0});
  const capped=await req('POST','casino/spin',{forceReels:['shield','bag','bag']},'player');
  assert.equal(capped.body.result.shieldDelta,0,'shields cap at three');
  assert.equal(capped.body.result.coins,13,'full shields pay a small consolation');

  setCasino(playerId,{spins:5,weekCoins:0});
  const jackpot=await req('POST','casino/spin',{force:'bag'},'player');
  assert.equal(jackpot.body.jackpot,true);
  assert.equal(jackpot.body.result.coins,60,'a triple pouch is the grand prize');
  assert.equal(jackpot.body.casino.room,0,'the jackpot allowance is now empty');
  assert.equal(jackpot.body.casino.weekCoins,60);

  setCasino(playerId,{spins:9,weekCoins:0,hp:3});
  let last=null;
  for(let i=0;i<3;i++){
    last=await req('POST','casino/spin',{forceReels:['attack','bag','stack']},'player');
    assert.equal(last.body.result.attack.damage,1);
    if(i<2)assert.equal(last.body.result.attack.destroyed,false);
  }
  assert.equal(last.body.result.attack.destroyed,true,'three hammers level the first camp');
  assert.equal(last.body.casino.rivalIndex,1);
  assert.equal(last.body.casino.rivalName,'Snooze Bunker');
  assert.equal(last.body.casino.rivalHp,last.body.casino.rivalMaxHp,'the next camp arrives at full strength');
  assert.equal(last.body.casino.trophies,1);

  setCasino(playerId,{spins:5,weekCoins:0});
  const raid=await req('POST','casino/spin',{forceReels:['raid','bag','stack']},'player');
  assert.equal(raid.body.result.kind,'raid');
  const holes=raid.body.casino.raid.holes;
  assert.equal(holes.length,4);
  assert.equal(holes.filter(h=>h.dug).length,0);
  assert.equal((await req('POST','casino/spin',{forceReels:['energy','bag','bag']},'player')).status,409,'spins wait until the raid is finished');
  const dig1=await req('POST','casino/dig',{hole:0},'player');
  assert.equal(dig1.status,201);
  assert.equal(dig1.body.hole,0);
  assert.equal(dig1.body.done,false);
  assert.equal(dig1.body.casino.raid.holes[0].dug,true);
  assert.equal(dig1.body.casino.raid.digs,1);
  assert.equal((await req('POST','casino/dig',{hole:0},'player')).status,409,'a spot cannot be dug twice');
  assert.equal((await req('POST','casino/dig',{hole:4},'player')).status,400);
  assert.equal((await req('POST','casino/dig',{hole:'x'},'player')).status,400);
  const dig2=await req('POST','casino/dig',{hole:1},'player');
  assert.equal(dig2.body.done,false);
  const dig3=await req('POST','casino/dig',{hole:2},'player');
  assert.equal(dig3.body.done,true,'three digs settle the raid');
  assert.equal((await req('POST','casino/dig',{hole:3},'player')).status,409,'the raid is gone after three digs');
  assert.equal(dig1.body.loot,dig1.body.raw,'the jackpot allowance covers every dig here');
  const afterRaid=await req('POST','casino/spin',{forceReels:['energy','bag','bag']},'player');
  assert.equal(afterRaid.status,201,'spins resume once the raid is settled');

  setCasino(playerId,{spins:0});
  assert.equal((await req('POST','casino/spin',{forceReels:['bag','stack','energy']},'player')).status,409,'an empty machine refuses to spin');
  setCasino(playerId,{spins:0,minutesAgo:16});
  const regen=await req('POST','casino/spin',{forceReels:['bag','stack','bag']},'player');
  assert.equal(regen.status,201);
  assert.equal(regen.body.casino.spins,7,'16 idle minutes refill eight spins, one is spent');

  const state=(await req('GET','state',undefined,'master')).body;
  assert.equal(state.casino.rivalName,'Snooze Bunker','the Game Master sees the sole player casino');
  const ledger=(await req('GET','state',undefined,'player')).body.ledger;
  assert.ok(ledger.some(e=>e.kind==='casino'&&e.coins>0),'slot winnings are auditable ledger rows');
  assert.ok(ledger.some(e=>e.kind==='casino'&&e.coins<0),'rival steals are auditable too');
});
