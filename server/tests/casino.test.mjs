import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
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
  function grantArcade(playerId,coins){dbEdit(d=>d.prepare('INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,?,?,0,?,?)').run(crypto.randomUUID(),playerId,'casino',coins,'test arcade grant',new Date().toISOString()))}
  const wallet=async()=>(await req('GET','state',undefined,'player')).body.player;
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
  assert.equal(casino.spinsCap,50);
  assert.equal(casino.collection.cycles,0);
  assert.equal(casino.collection.perTier.length,8,'each rival camp is a tier badge');

  const focusSpin=await req('POST','focus',{},'player');
  assert.equal(focusSpin.status,201);
  assert.equal(focusSpin.body.spins,10,'a finished focus session loads ten spins');
  assert.equal((await req('GET','state',undefined,'player')).body.casino.spins,20,'ten free spins plus ten from focus');
  setCasino(playerId,{spins:0,minutesAgo:120});
  const practiceSpin=await req('POST','practice',{course_id:'HS002',index:0},'player');
  assert.equal(practiceSpin.status,201);
  assert.equal(practiceSpin.body.spins,5,'module practice loads five spins');
  assert.equal((await req('GET','state',undefined,'player')).body.casino.spins,55,'practice adds five on top of fifty already refilled');

  const first=await req('POST','casino/spin',{forceReels:['bag','stack','energy']},'player');
  assert.equal(first.status,201);
  assert.equal(first.body.jackpot,false);
  assert.equal(first.body.result.kind,'energy');
  assert.equal(first.body.result.coins,14,'a pouch and a coin stack');
  assert.equal(first.body.result.spinsDelta,3);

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
  assert.ok(raided.body.result.counter.steal>=1,'a rival camp steals arcade coins');
  assert.equal((await req('GET','state',undefined,'player')).body.player.coins,before+24-raided.body.result.counter.steal);
  assert.ok((await req('GET','state',undefined,'player')).body.ledger.some(e=>e.kind==='casino'&&e.coins<0),'rival steals are auditable too');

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
    const before=(await wallet()).arcadeCoins;
    last=await req('POST','casino/spin',{forceReels:['attack','bag','stack']},'player');
    assert.equal((await wallet()).arcadeCoins-before,last.body.result.coins);
    assert.equal(last.body.result.attack.damage,1);
    if(i<2)assert.equal(last.body.result.attack.destroyed,false);
  }
  assert.equal(last.body.result.attack.destroyed,true,'three hammers level the first camp');
  assert.equal(last.body.casino.rivalIndex,1);
  assert.equal(last.body.casino.rivalName,'Snooze Bunker');
  assert.equal(last.body.casino.rivalHp,last.body.casino.rivalMaxHp,'the next camp arrives at full strength');
  assert.equal(last.body.casino.trophies,1);

  setCasino(playerId,{spins:5,weekCoins:0});
  const raid=await req('POST','casino/spin',{forceReels:['raid','bag','stack'],forceTrap:-1},'player');
  assert.equal(raid.body.result.kind,'raid');
  const holes=raid.body.casino.raid.holes;
  assert.equal(holes.length,4);
  assert.equal(holes.filter(h=>h.dug).length,0);
  assert.equal(raid.body.casino.raid.trap,undefined,'the trap is never exposed before the dig');
  assert.equal((await req('POST','casino/spin',{forceReels:['energy','bag','bag']},'player')).status,409,'spins wait until the raid is finished');
  const dig1=await req('POST','casino/dig',{hole:0},'player');
  assert.equal(dig1.status,201);
  assert.equal(dig1.body.trap,false);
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
  assert.equal(dig3.body.done,true,'three digs finish the raid');
  assert.equal(dig3.body.gambleAvailable,true);
  assert.equal(dig3.body.casino.raid.gambleAvailable,true);
  assert.equal(dig3.body.casino.raid.bank,dig3.body.bank,'the final dig waits in the bank');
  assert.equal((await req('POST','casino/dig',{hole:3},'player')).status,409,'remaining holes are locked once three are dug');
  assert.equal((await req('POST','casino/spin',{forceReels:['energy','bag','bag']},'player')).status,409,'spins wait for the raid to settle');
  const banked=await req('POST','casino/gamble',{risk:false},'player');
  assert.equal(banked.status,201);
  assert.equal(banked.body.payout,dig3.body.bank,'banking pays the held loot');
  assert.equal(banked.body.casino.raid,null);
  assert.equal((await req('POST','casino/gamble',{risk:false},'player')).status,409,'a settled raid cannot pay twice');
  assert.equal(dig1.body.loot,dig1.body.raw,'the jackpot allowance covers every dig here');
  const afterRaid=await req('POST','casino/spin',{forceReels:['energy','bag','bag']},'player');
  assert.equal(afterRaid.status,201,'spins resume once the raid is settled');

  // A final dig that crosses a week boundary starts the new week's allowance at zero.
  setCasino(playerId,{spins:5,weekCoins:0});
  // Forced loot keeps the third hole worth 4; the shuffle leaves one hole empty otherwise.
  await req('POST','casino/spin',{forceReels:['raid','bag','stack'],forceTrap:-1,forceLoot:[2,3,4,0]},'player');
  await req('POST','casino/dig',{hole:0},'player');
  await req('POST','casino/dig',{hole:1},'player');
  // 59 leaves a one-coin room under the stale allowance, so the 4-coin loot would be clipped.
  dbEdit(d=>d.prepare('UPDATE casino SET week=?, week_coins=? WHERE player_id=?').run('2026-11-10',59,playerId));
  const rolloverDig=await req('POST','casino/dig',{hole:2},'player');
  assert.equal(rolloverDig.body.casino.weekCoins,0,"the new week starts with no spending");
  assert.equal(rolloverDig.body.bank,4,'the forced loot is larger than the stale allowance room');
  const rolloverBank=await req('POST','casino/gamble',{risk:false},'player');
  assert.equal(rolloverBank.body.payout,rolloverDig.body.bank,"last week's winnings do not shrink the banked loot");
  assert.equal(rolloverBank.body.casino.wallet.arcadeCoins,(await wallet()).arcadeCoins,'the receipt carries the wallet for a failed-refresh fallback');

  // DIP-37: one trap per raid, hidden until the dig, paid from the arcade wallet.
  setCasino(playerId,{spins:5,weekCoins:0});
  dbEdit(d=>d.prepare('UPDATE casino SET shields=0 WHERE player_id=?').run(playerId));
  grantArcade(playerId,20);
  await req('POST','casino/spin',{forceReels:['raid','shield','shield'],forceTrap:0},'player');
  const scout=(await req('GET','state',undefined,'player')).body.casino.raid.scoutedHole;
  assert.ok([1,2,3].includes(scout),'the scout never points to the forced trap at zero');
  assert.equal((await req('GET','state',undefined,'player')).body.casino.raid.scoutedHole,scout,'reopening the board does not reveal a different safe spot');
  const arcadeBeforeTrap=(await wallet()).arcadeCoins;
  const trapDig=await req('POST','casino/dig',{hole:0},'player');
  assert.equal(trapDig.status,201);
  assert.equal(trapDig.body.trap,true);
  assert.equal(trapDig.body.paid,'coins');
  assert.equal(trapDig.body.cost,3);
  assert.equal(trapDig.body.done,true);
  assert.equal(trapDig.body.casino.raid,null,'a trap ends the raid');
  assert.equal((await wallet()).arcadeCoins,arcadeBeforeTrap-3,'the trap costs three arcade coins once');
  assert.equal((await req('POST','casino/dig',{hole:1},'player')).status,409,'the remaining holes cannot be dug');

  // With no arcade coins the trap takes a spin instead.
  dbEdit(d=>{d.prepare("DELETE FROM ledger WHERE player_id=? AND kind='casino'").run(playerId);d.prepare('UPDATE casino SET spins=5, shields=0, synced_at=? WHERE player_id=?').run(new Date().toISOString(),playerId)});
  await req('POST','casino/spin',{forceReels:['raid','shield','shield'],forceTrap:0},'player');
  const spinTrap=await req('POST','casino/dig',{hole:0},'player');
  assert.equal(spinTrap.body.paid,'spin');
  assert.equal(spinTrap.body.cost,1);
  assert.equal(spinTrap.body.casino.spins,3,'the raid spin and the trap spin are gone, with no refill yet');

  // The last spin can open a raid. A trap must still settle with an empty wallet.
  setCasino(playerId,{spins:1,weekCoins:0});
  dbEdit(d=>d.prepare('UPDATE casino SET shields=0 WHERE player_id=?').run(playerId));
  await req('POST','casino/spin',{forceReels:['raid','shield','shield'],forceTrap:0},'player');
  const emptyTrap=await req('POST','casino/dig',{hole:0},'player');
  assert.equal(emptyTrap.status,201);
  assert.equal(emptyTrap.body.cost,0);
  assert.equal(emptyTrap.body.paid,'none');
  assert.equal(emptyTrap.body.casino.spins,0);
  assert.equal(emptyTrap.body.casino.raid,null);

  // Double-or-nothing resolves on the server and pays once.
  setCasino(playerId,{spins:5,weekCoins:0});
  await req('POST','casino/spin',{forceReels:['raid','shield','shield'],forceTrap:-1},'player');
  await req('POST','casino/dig',{hole:0},'player');
  await req('POST','casino/dig',{hole:1},'player');
  const finalDig=await req('POST','casino/dig',{hole:2},'player');
  assert.equal(finalDig.body.gambleAvailable,true);
  const risked=await req('POST','casino/gamble',{risk:true,forceRiskWin:true},'player');
  assert.equal(risked.status,201);
  assert.equal(risked.body.won,true);
  assert.equal(risked.body.payout,finalDig.body.bank*2,'a won risk doubles the held loot');
  assert.equal((await req('POST','casino/gamble',{risk:true},'player')).status,409,'the same raid cannot be risked twice');

  // A full camp cycle raises the permanent spin cap by one.
  dbEdit(d=>d.prepare('UPDATE casino SET rival_index=7, rival_hp=1, week_coins=0, spins=5, cycles=0 WHERE player_id=?').run(playerId));
  const cycle=await req('POST','casino/spin',{forceReels:['attack','bag','stack']},'player');
  assert.equal(cycle.body.result.attack.destroyed,true);
  assert.equal(cycle.body.casino.collection.cycles,1);
  assert.equal(cycle.body.casino.collection.perTier[0].cleared,8);
  assert.equal(cycle.body.casino.spinsCap,51,'one full cycle raises the cap to 51');

  // DIP-30: the arcade wallet is separate from redeemable study coins.
  let balances=await wallet();
  assert.ok(balances.arcadeCoins>0,'slot winnings land in the arcade wallet');
  assert.equal(balances.studyCoins,0,'an unfunded week has no study coins');
  assert.equal(balances.coins,balances.studyCoins+balances.arcadeCoins,'the display total is both wallets');
  assert.equal((await req('POST','redeem',{id:'treat'},'player')).status,409,'arcade coins cannot buy real rewards');

  assert.equal((await req('POST','fund',{},'master')).status,201);
  const offline=await req('POST','focus',{},'player');
  assert.equal(offline.status,201);
  assert.equal(offline.body.offline,true,'the untimed path is labelled');
  balances=await wallet();
  assert.ok(balances.studyCoins>=10,'a funded focus session pays study coins');
  assert.equal((await req('POST','redeem',{id:'treat'},'player')).status,201,'study coins still redeem normally');

  // A counter-raid with no arcade winnings leaves study coins untouched.
  const studyBefore=(await wallet()).studyCoins;
  setCasino(playerId,{spins:5,weekCoins:0});
  dbEdit(d=>d.prepare('UPDATE casino SET shields=0 WHERE player_id=?').run(playerId));
  const emptyCounter=await req('POST','casino/spin',{force:'energy',forceCounter:true},'player');
  assert.equal(emptyCounter.body.result.counter.blocked,false);
  assert.equal(emptyCounter.body.result.counter.steal,0,'there were no arcade winnings to take');
  assert.equal((await wallet()).studyCoins,studyBefore,'the rival never touches study coins');

  // Arcade sinks: spins for 20 arcade coins, shields for 30.
  setCasino(playerId,{spins:5,weekCoins:0});
  grantArcade(playerId,55);
  const beforeBuy=await wallet();
  const buySpins=await req('POST','casino/buy',{item:'spins'},'player');
  assert.equal(buySpins.status,201);
  assert.equal(buySpins.body.cost,20);
  assert.equal(buySpins.body.casino.spins,10,'five purchased spins land on the meter');
  assert.equal((await wallet()).arcadeCoins,beforeBuy.arcadeCoins-20);
  assert.equal((await req('POST','casino/buy',{item:'shield'},'player')).status,201);
  assert.equal((await wallet()).arcadeCoins,beforeBuy.arcadeCoins-50);
  assert.equal((await req('POST','casino/buy',{item:'teleport'},'player')).status,400);
  // A bundle that cannot fit the meter is refused instead of silently clipped.
  setCasino(playerId,{spins:49,weekCoins:0});
  grantArcade(playerId,20);
  const nearlyFull=await wallet();
  assert.equal((await req('POST','casino/buy',{item:'spins'},'player')).status,409,'a nearly full meter refuses a five-spin bundle');
  assert.equal((await wallet()).arcadeCoins,nearlyFull.arcadeCoins,'a refused bundle charges nothing');
  dbEdit(d=>d.prepare("DELETE FROM ledger WHERE player_id=? AND kind='casino'").run(playerId));
  assert.equal((await req('POST','casino/buy',{item:'spins'},'player')).status,409,'an empty arcade wallet cannot buy spins');

  setCasino(playerId,{spins:0});
  assert.equal((await req('POST','casino/spin',{forceReels:['bag','stack','energy']},'player')).status,409,'an empty machine refuses to spin');
  setCasino(playerId,{spins:0,minutesAgo:16});
  const regen=await req('POST','casino/spin',{forceReels:['bag','stack','bag']},'player');
  assert.equal(regen.status,201);
  assert.equal(regen.body.casino.spins,7,'16 idle minutes refill eight spins, one is spent');

  const state=(await req('GET','state',undefined,'master')).body;
  const playerCasino=(await req('GET','state',undefined,'player')).body.casino;
  assert.deepEqual(state.casino,playerCasino,'the Game Master sees the sole player casino');
  const ledger=(await req('GET','state',undefined,'player')).body.ledger;
  assert.ok(ledger.some(e=>e.kind==='casino'&&e.coins>0),'slot winnings are auditable ledger rows');
});
