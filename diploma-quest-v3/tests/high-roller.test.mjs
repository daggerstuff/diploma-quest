import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {evaluateLine} from '../high-roller.mjs';
import {spinRound,HR_BASE_REELS,HR_PAYLINES,HR_PAYTABLE,HR_SYMBOLS,HR_FREE_SPINS} from '../high-roller.mjs';

const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function freePort(){return new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port))})})}

test('the ported engine is deterministic, bounded and pays whole coins',()=>{
  assert.equal(HR_BASE_REELS.length,5);
  for(const reel of HR_BASE_REELS){
    assert.equal(reel.length,65);
    for(const symbol of reel)assert.ok(symbol===null||HR_SYMBOLS.includes(symbol));
  }
  assert.equal(HR_PAYLINES.length,20);
  const first=spinRound({serverSeed:'server',clientSeed:'client',nonce:7,betPerLine:1,lines:20});
  const second=spinRound({serverSeed:'server',clientSeed:'client',nonce:7,betPerLine:1,lines:20});
  assert.deepEqual(first,second);
  assert.equal(first.reels.length,5);
  assert.equal(first.reels[0].length,3);
  assert.equal(first.payout,first.wins.reduce((sum,win)=>sum+win.payout,0));
  assert.ok(Number.isInteger(first.payout)&&first.payout>=0);
  for(const win of first.wins){
    assert.ok(win.line>=0&&win.line<20);
    assert.ok(win.count>=3&&win.count<=5);
    assert.ok(win.multiplier>=1);
    assert.ok(HR_PAYTABLE[win.symbol]?.[win.count]);
  }
});

test('the engine RTP stays in the designed band over a large sample',()=>{
  let totalBet=0,totalPayout=0,freeAwards=0;
  for(let nonce=0;nonce<20000;nonce++){
    const round=spinRound({serverSeed:'rtp',clientSeed:'sample',nonce,betPerLine:1,lines:20});
    totalBet+=20;
    totalPayout+=round.payout;
    if(round.freeSpinsAwarded)freeAwards++;
  }
  const rtp=totalPayout/totalBet;
  assert.ok(rtp>0.75&&rtp<1.05,`RTP ${rtp}`);
  assert.ok(freeAwards>0,'scatters award free spins');
});

test('a free round applies the 2x multiplier and never awards more free spins',()=>{
  const paid=spinRound({serverSeed:'free',clientSeed:'client',nonce:3,betPerLine:2,lines:20});
  const free=spinRound({serverSeed:'free',clientSeed:'client',nonce:3,betPerLine:2,lines:20,free:true});
  assert.equal(free.freeSpinsAwarded,0);
  for(let index=0;index<paid.wins.length;index++){
    assert.equal(free.wins[index].multiplier,paid.wins[index].multiplier*2);
  }
  if(paid.wins.length)assert.ok(free.payout>=paid.payout);
});

test('high-roller API owns the wallet and refuses an unfunded bet',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-high-roller-')),port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env:{...process.env,PORT:String(port),DQ_DATA_DIR:tmp},stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  const base=`http://127.0.0.1:${port}`,cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const response=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=response.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];
    return {status:response.status,body:await response.json()};
  }
  let started=false;for(let attempt=0;attempt<100;attempt++){try{const response=await fetch(base+'/api/bootstrap');if(response.ok){started=true;break}}catch{}await sleep(35)}
  assert.ok(started,'server started');
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','high-roller/spin',{betPerLine:1,lines:20},'player')).status,409,'an empty arcade wallet cannot cover the bet');

  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  const player=db.prepare('SELECT id FROM players LIMIT 1').get();
  db.prepare('INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,?,?,?,?,?)').run('hr-seed',player.id,'casino',100,0,'test grant',new Date().toISOString());
  db.close();

  const spin=await req('POST','high-roller/spin',{betPerLine:1,lines:20},'player');
  assert.equal(spin.status,201);
  assert.equal(spin.body.reels.length,5);
  assert.equal(spin.body.reels[0].length,3);
  assert.ok(Number.isInteger(spin.body.payout)&&spin.body.payout>=0);
  assert.equal(spin.body.highRoller.wallet.arcadeCoins,100-20+spin.body.payout);
  assert.equal(spin.body.highRoller.lines,20);
  const balanceAfterPaid=spin.body.highRoller.wallet.arcadeCoins;

  const db2=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db2.prepare('UPDATE high_roller SET free_spins=? WHERE player_id=?').run(1,player.id);
  db2.prepare("INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)").run('test-casino-activity',player.id,'casino','test-casino',0,0,'2026-W47',new Date().toISOString());
  db2.close();
  const boot=await req('GET','bootstrap',undefined,'player');
  assert.ok(!boot.body.activities.some(row=>row.kind==='casino'),'casino rows stay out of the study feed');
  const free=await req('POST','high-roller/spin',{betPerLine:10,lines:20},'player');
  assert.equal(free.status,201,'a free spin does not need coins');
  assert.equal(free.body.freeSpins,0);
  assert.equal(free.body.highRoller.betPerLine,1,'free spins keep the wager that awarded them');
  assert.equal(free.body.totalBet,20,'the free-spin request cannot raise the wager');
  assert.equal(free.body.highRoller.wallet.arcadeCoins,balanceAfterPaid+free.body.payout,'a free spin never charges the wallet');
});

test('a wild-only run interrupted by a scatter pays as diamond',()=>{
  assert.deepEqual(evaluateLine(['wild','wild','wild','star','a']),{symbol:'diamond',count:3,multiplier:HR_PAYTABLE.diamond[3]});
  assert.equal(evaluateLine(['star','diamond','diamond','diamond','a']),null,'a leading scatter breaks the line');
});
