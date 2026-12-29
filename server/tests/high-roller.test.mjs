import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';
import {evaluateLine} from '../high-roller.mjs';
import {spinRound,HR_BASE_REELS,HR_PAYLINES,HR_PAYTABLE,HR_SYMBOLS} from '../high-roller.mjs';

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
  let totalBet=0,totalPayout=0,scatters=0;
  for(let nonce=0;nonce<20000;nonce++){
    const round=spinRound({serverSeed:'rtp',clientSeed:'sample',nonce,betPerLine:1,lines:20});
    totalBet+=20;
    totalPayout+=round.payout;
    scatters+=round.scatters;
  }
  const rtp=totalPayout/totalBet;
  assert.ok(rtp>0.75&&rtp<1.05,`RTP ${rtp}`);
  assert.ok(scatters>0,'scatters occur over a long sample');
});

test('the machine API owns the wallet and the ticket path',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-api-'});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const response=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=response.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];
    return {status:response.status,body:await response.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:20},'player')).status,409,'an empty arcade wallet cannot cover the bet');

  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  const player=await waitFor(()=>db.prepare('SELECT id FROM players LIMIT 1').get(),'player row');
  db.prepare('INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,?,?,?,?,?)').run('seed-1',player.id,'casino',100,0,'test grant',new Date().toISOString());
  db.close();

  const spin=await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:20},'player');
  assert.equal(spin.status,201);
  assert.equal(spin.body.reels.length,5);
  assert.equal(spin.body.reels[0].length,3);
  assert.ok(Number.isInteger(spin.body.payout)&&spin.body.payout>=0);
  assert.equal(spin.body.casino.wallet.arcadeCoins,100-20+spin.body.payout+spin.body.jackpotPaid);
  assert.equal(spin.body.lines,20);

  const db2=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db2.prepare("INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)").run('test-casino-activity',player.id,'casino','test-casino',0,0,'2026-W47',new Date().toISOString());
  db2.close();
  const boot=await req('GET','bootstrap',undefined,'player');
  assert.ok(!boot.body.activities.some(row=>row.kind==='casino'),'casino rows stay out of the study feed');

  const ticket=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(ticket.status,201,'a ticket spin needs no coins');
  assert.equal(ticket.body.mode,'ticket');
  assert.equal(ticket.body.casino.wallet.arcadeCoins,100-20+spin.body.payout+spin.body.jackpotPaid+ticket.body.payout+ticket.body.jackpotPaid,'a ticket never charges the wallet');
});

test('a wild-only run interrupted by a scatter pays as diamond',()=>{
  assert.deepEqual(evaluateLine(['wild','wild','wild','star','a']),{symbol:'diamond',count:3,multiplier:HR_PAYTABLE.diamond[3]});
  assert.equal(evaluateLine(['star','diamond','diamond','diamond','a']),null,'a leading scatter breaks the line');
});
