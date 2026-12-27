import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
test('world boss: GM-funded weekly encounter, ticket-cost strikes',async t=>{
  const srv=await startServer(t,{prefix:'dq-boss-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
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
  const state=async()=>(await req('GET','state',undefined,'player')).body;

  // Funding is Game-Master-only; the boss rides bootstrap inside the casino view.
  assert.equal((await req('POST','boss/fund',{name:'Test Behemoth'},'player')).status,403,'players cannot fund the boss');
  assert.equal((await req('GET','state',undefined,'player')).body.casino.boss,null,'no boss before funding');
  assert.equal((await req('POST','boss/strike',{},'player')).status,409,'a strike needs a funded boss');

  const fund=(await req('POST','boss/fund',{name:'Test Behemoth'},'master'));
  assert.equal(fund.status,201);
  assert.equal(fund.body.boss.name,'Test Behemoth');
  assert.equal(fund.body.boss.maxHp,30,'the boss funds with the base 30 HP pool');
  assert.equal(fund.body.boss.bounty,40,'the boss funds with the base 40 coin bounty');
  assert.equal((await state()).casino.boss.name,'Test Behemoth','the funded boss rides the casino view');

  // Every strike costs a spin and chips a little loot; HP falls server-side.
  const spinsBefore=(await state()).casino.spins;
  const first=await req('POST','boss/strike',{},'player');
  assert.equal(first.status,201);
  assert.ok(first.body.damage>=3&&first.body.damage<=5,'a strike deals 3-5 damage');
  assert.ok(first.body.hp<first.body.boss.maxHp,'the hit lands on the boss');
  assert.ok(first.body.coins>=1,'every strike chips at least one coin when the weekly room has room');
  assert.equal((await state()).casino.spins,spinsBefore-1,'a strike spends exactly one ticket');

  // Clear the remaining HP; the killing blow pays the bounty once and marks the boss slain.
  // The bounty is paid before the strike's chip, so it equals min(bounty, room) where room
  // is the weekly arcade allowance left before the killing blow — chip rolls cannot clip it.
  let slain=false,killCoins=0,killRoom=0;
  for(let i=0;i<15&&!slain;i++){
    const roomBefore=(await state()).casino.room;
    const r=await req('POST','boss/strike',{},'player');
    assert.equal(r.status,201);
    if(r.body.slain===true){slain=true;killCoins=r.body.bounty;killRoom=roomBefore;}
  }
  assert.equal(slain,true,'the boss falls within its HP pool');
  assert.equal(killCoins,Math.min(40,killRoom),'the kill pays the funded bounty');
  assert.equal((await state()).casino.boss.slain,true,'the slain state rides bootstrap');
  assert.equal((await req('POST','boss/strike',{},'player')).status,409,'a slain boss cannot be struck again');
  dbEdit(d=>assert.equal(d.prepare("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='boss'").get(playerId).n,1,'one boss-kill activity row'));

  // Re-funding resets the encounter for the same week at the base stakes.
  const refound=(await req('POST','boss/fund',{name:'Second Wind'},'master')).body.boss;
  assert.equal(refound.name,'Second Wind');
  assert.equal(refound.maxHp,30,'a re-funded boss keeps the base pool');
  assert.equal(refound.bounty,40,'a re-funded boss keeps the base bounty');
  assert.equal(refound.slain,false,'re-funding revives the weekly boss');
  assert.equal((await state()).casino.boss.hp,30);

  // A re-funded boss can be slain again in the same week: each kill writes its own
  // activity row instead of colliding on UNIQUE(player_id,kind,ref).
  dbEdit(d=>d.prepare('UPDATE casino SET spins=50 WHERE player_id=?').run(playerId));
  let secondSlain=false;
  for(let i=0;i<15&&!secondSlain;i++){
    const r=await req('POST','boss/strike',{},'player');
    assert.equal(r.status,201);
    secondSlain=r.body.slain===true;
  }
  assert.equal(secondSlain,true,'the re-funded boss falls within its HP pool');
  dbEdit(d=>assert.equal(d.prepare("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='boss'").get(playerId).n,2,'each weekly kill records its own activity row'));

  // An empty weekly vault refuses the strike: the bounty would pay nothing, so the ticket stays banked.
  assert.equal((await req('POST','boss/fund',{name:'Third Wind'},'master')).status,201);
  const liveWeek=(await state()).casino.week;
  dbEdit(d=>d.prepare('UPDATE casino SET week=?,week_coins=4000 WHERE player_id=?').run(liveWeek,playerId));
  const spinsAtEmpty=(await state()).casino.spins;
  const empty=await req('POST','boss/strike',{},'player');
  assert.equal(empty.status,409,'an empty weekly vault refuses the strike');
  assert.match(empty.body.error,/vault is empty/i);
  assert.equal((await state()).casino.spins,spinsAtEmpty,'the refused strike spends no ticket');
});
