import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
import {MACHINES,DEFAULT_MACHINE_ID,machineById} from '../machines.mjs';

// Arcade Evolution M3 (DIP-360/361/362): the machine registry, the Number Forge
// world machine with trail-gated unlock, the machine picker endpoint, and the
// arcade XP ladder with once-only level milestones.
test('arcade M3: world machines, picker unlock and the arcade level',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-m3-',env:{DQ_CASINO_TEST:'1'}});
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

  // ---- Registry sanity (DIP-360): boot validation already ran at import ----
  assert.equal(DEFAULT_MACHINE_ID,'ellies-slots','the classic machine stays the default');
  assert.equal(new Set(MACHINES.map(m=>m.id)).size,MACHINES.length,'machine ids are unique');
  assert.ok(machineById('number-forge'),'the Number Forge is registered');

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await state()).player.id;

  // ---- Machine list + locked picker (DIP-360/361) ----
  let view=await casino();
  assert.equal(view.machine,'ellies-slots','the classic machine is selected by default');
  assert.equal(view.machines.length,MACHINES.length,'every registry machine is listed');
  const forge=view.machines.find(m=>m.id==='number-forge');
  assert.equal(forge.locked,true,'the Number Forge starts locked');
  assert.ok(forge.unlockHint.includes('Number Forge'),'the lock names its requirement');
  assert.equal(forge.glyphs.pi,'π','the forge carries themed glyphs for clients');
  assert.equal(view.machines.find(m=>m.id==='ellies-slots').locked,false,'the classic machine is always open');

  assert.equal((await req('POST','casino/machine',{machine:'number-forge'},'player')).status,409,'a locked machine refuses selection');
  assert.equal((await req('POST','casino/machine',{machine:'not-a-machine'},'player')).status,400,'an unknown machine is a bad request');
  const lockedSpin=await req('POST','casino/spin',{machine:'number-forge'},'player');
  assert.equal(lockedSpin.status,409,'a locked machine refuses to spin and spends nothing');
  assert.equal((await casino()).spins,10,'the refused spin spent no ticket');

  // ---- Trail unlock: one Mathematics-world study step opens the forge ----
  dbEdit(d=>d.prepare("INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)").run('m3-step',playerId,'module','MT001::0',0,0,'2026-01-01',new Date().toISOString()));
  const unlock=await req('POST','casino/machine',{machine:'number-forge'},'player');
  assert.equal(unlock.status,201,'one Number Forge trail step unlocks the machine');
  view=await casino();
  assert.equal(view.machine,'number-forge','the selection persists on the casino row');
  assert.equal(view.machines.find(m=>m.id==='number-forge').locked,false,'the forge reads unlocked after the step');

  // ---- Spinning the forge: themed reels, same engine contract ----
  const spin=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(spin.status,201);
  assert.equal(spin.body.machine,'number-forge','the receipt names the machine that spun');
  const forgeSymbols=new Set(['zero','one','two','three','four','five','six','seven','eight','nine','pi','wild','star']);
  for(const reel of spin.body.reels)for(const cell of reel)assert.ok(cell===null||forgeSymbols.has(cell),'forge reels only carry forge symbols or blanks, got '+cell);
  assert.equal((await casino()).machine,'number-forge','the selection survives the spin');
  assert.equal((await casino()).paytable.pi['5'],1000,'the forge paytable rides the view');

  // Switching back through the spin body persists too.
  const back=await req('POST','casino/spin',{mode:'ticket',machine:'ellies-slots'},'player');
  assert.equal(back.status,201);
  assert.equal(back.body.machine,'ellies-slots','spin can switch machines');
  assert.equal((await casino()).machine,'ellies-slots');

  // An untagged legacy round belongs to the classic machine and is hidden on the forge.
  dbEdit(d=>d.prepare('UPDATE casino SET last_round=? WHERE player_id=?').run(JSON.stringify({reels:[['diamond','seven','bell'],['diamond','seven','bell'],['diamond','seven','bell'],['diamond','seven','bell'],['diamond','seven','bell']],wins:[],payout:0,scatters:0,mode:'ticket',betPerLine:1,lines:20,ticketsWon:0,at:new Date().toISOString()}),playerId));
  await req('POST','casino/machine',{machine:'number-forge'},'player');
  assert.equal((await casino()).lastRound,null,'an untagged legacy round is hidden on a non-classic machine');
  await req('POST','casino/machine',{machine:'ellies-slots'},'player');
  assert.equal((await casino()).lastRound?.payout,0,'the untagged legacy round still shows on the classic machine');

  // ---- Arcade level: participation XP, once-only milestone (DIP-362) ----
  view=await casino();
  assert.equal(view.level.level,1,'a fresh account is arcade level 1');
  const xpBefore=view.level.xp;
  assert.ok(xpBefore>=4,'two spins paid participation XP');
  // Park the row one XP short of level 2, then spin across the boundary.
  dbEdit(d=>d.prepare('UPDATE casino SET xp=?,level=1 WHERE player_id=?').run(198,playerId));
  const leveling=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(leveling.status,201);
  assert.equal(leveling.body.levelUp.level,2,'crossing 200 XP levels up once');
  assert.equal(leveling.body.levelUp.gift,25,'the level-2 milestone pays the flat gift');
  assert.equal((await casino()).level.level,2);
  const gifts=dbRead(d=>d.prepare("SELECT COUNT(*) c FROM ledger WHERE player_id=? AND kind='casino' AND detail LIKE 'Arcade level%'").get(playerId)).c;
  assert.equal(gifts,1,'the milestone pays exactly once');
  const again=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(again.body.levelUp,null,'no repeat level-up without crossing a boundary');
  assert.equal(dbRead(d=>d.prepare("SELECT COUNT(*) c FROM ledger WHERE player_id=? AND kind='casino' AND detail LIKE 'Arcade level%'").get(playerId)).c,1,'still exactly one milestone row');
});
