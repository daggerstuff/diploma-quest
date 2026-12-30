import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';

// The unified Ellie Slots machine: one 5x3/20-line engine, two funding modes.
// Ticket mode spends study-earned tickets and pays from the weekly allowance; coin mode
// stakes arcade coins and pays the full paytable. Outcomes are server-authoritative.
test('Ellie Slots: tickets, coin bets, the weekly allowance and the edge cases',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-',env:{DQ_CASINO_TEST:'1'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function grantArcade(coins){dbEdit(d=>{d.prepare("INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,?,?,0,?,?)").run(crypto.randomUUID(),playerId,'casino',coins,'test arcade grant',new Date().toISOString())})}
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const wallet=async()=>(await state()).player;

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await state()).player.id;

  assert.equal((await req('POST','casino/spin',{},'player-nope')).status,401,'unauthenticated spins are refused');
  assert.equal((await req('POST','casino/spin',{},'master')).status,403,'only the player spins');
  assert.equal((await req('POST','casino/buy',{item:'spins'},'master')).status,403,'only the player buys tickets');

  const fresh=(await state()).casino;
  assert.equal(fresh.spins,10,'the machine starts loaded for free play');
  assert.equal(fresh.room,4000,'the weekly allowance starts full');
  assert.equal(fresh.roomCap,4000);
  assert.equal(fresh.weekCoins,0);
  assert.equal(fresh.maxLines,20);
  assert.deepEqual(fresh.betOptions,[1,2,5,10]);
  assert.equal(fresh.boss,null,'no boss before the Game Master funds one');

  // A ticket spin consumes a ticket and pays from the weekly allowance.
  const win=await req('POST','casino/spin',{mode:'ticket',testStops:[2,2,2,2,2]},'player');
  assert.equal(win.status,201);
  assert.equal(win.body.mode,'ticket');
  assert.equal(win.body.payout,400,'the forced five-sevens pays its full paytable inside the allowance');
  assert.equal(win.body.tickets,9,'a ticket is consumed');
  assert.equal((await state()).casino.weekCoins,400,'the win draws from the allowance');
  assert.equal((await state()).casino.room,3600);

  // A nearly empty allowance caps a big win to what is left.
  const liveWeek=(await state()).casino.week;
  dbEdit(d=>{d.prepare('UPDATE casino SET week_coins=3997 WHERE player_id=?').run(playerId)});
  const capped=await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]},'player');
  assert.equal(capped.status,201);
  assert.ok(capped.body.payout<=3,'a nearly empty allowance pays at most what is left');
  assert.equal((await state()).casino.week,liveWeek,'the same week is still the live week');
  assert.equal((await state()).casino.room,0,'the allowance is now spent');
  const emptyVault=await req('POST','casino/spin',{mode:'ticket',testStops:[2,2,2,2,2]},'player');
  assert.equal(emptyVault.status,409,'an empty weekly vault refuses ticket spins so no ticket is spent for nothing');
  assert.match(emptyVault.body.error,/vault is empty/i);

  // Coin mode: the stake is charged and the payout ignores the allowance.
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0 WHERE player_id=?').run(playerId));
  grantArcade(100);
  const walletBeforeCoin=(await wallet()).arcadeCoins;
  const coinSpin=await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:20,testStops:[2,2,2,2,2]},'player');
  assert.equal(coinSpin.status,201);
  assert.equal(coinSpin.body.totalBet,20);
  assert.equal((await wallet()).arcadeCoins,walletBeforeCoin-20+coinSpin.body.payout+coinSpin.body.jackpotPaid,'coin spins pay the stake plus winnings and any jackpot');
  assert.equal((await state()).casino.weekCoins,0,'coin wins never touch the allowance');

  // Validation.
  assert.equal((await req('POST','casino/spin',{mode:'coins',betPerLine:3,lines:20},'player')).status,400,'bet sizes come from the fixed set');
  assert.equal((await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:0},'player')).status,400);
  assert.equal((await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:21},'player')).status,400);
  dbEdit(d=>d.prepare("DELETE FROM ledger WHERE player_id=? AND kind='casino'").run(playerId));
  assert.equal((await req('POST','casino/spin',{mode:'coins',betPerLine:10,lines:20},'player')).status,409,'an empty arcade wallet cannot cover a 200-coin bet');

  // Tickets are the only ticket path: no tickets, no spin.
  dbEdit(d=>d.prepare('UPDATE casino SET spins=0 WHERE player_id=?').run(playerId));
  assert.equal((await req('POST','casino/spin',{mode:'ticket'},'player')).status,409);

  // A scatter seeds ten more tickets.
  dbEdit(d=>d.prepare('UPDATE casino SET spins=1 WHERE player_id=?').run(playerId));
  const scatter=await req('POST','casino/spin',{mode:'ticket',forceScatters:true},'player');
  assert.equal(scatter.status,201);
  assert.equal(scatter.body.ticketsWon,10,'three scatters award ten tickets');
  assert.equal((await state()).casino.spins,10,'the scatter refunds the spent ticket and adds ten');

  // Tickets are buyable with arcade coins; arcade coins remain the only spendable currency.
  dbEdit(d=>d.prepare('UPDATE casino SET spins=0 WHERE player_id=?').run(playerId));
  grantArcade(100);
  const walletBefore=(await state()).player;
  const buy=await req('POST','casino/buy',{item:'spins'},'player');
  assert.equal(buy.status,201);
  assert.equal(buy.body.cost,100,'five tickets cost 100 arcade coins — 20 per ticket, about what a ticket spin pays');
  assert.equal(buy.body.spins,5);
  assert.equal((await state()).casino.spins,5,'five purchased tickets land on the meter');
  const walletAfter=(await state()).player;
  assert.equal(walletAfter.arcadeCoins,walletBefore.arcadeCoins-100,'the purchase spends arcade coins');
  assert.equal(walletAfter.studyCoins,walletBefore.studyCoins,'study coins are untouched by an arcade purchase');
  assert.equal((await req('POST','casino/buy',{item:'shield'},'player')).status,400,'shields are gone');
  assert.equal((await req('POST','casino/buy',{item:'teleport'},'player')).status,400);
  dbEdit(d=>d.prepare("DELETE FROM ledger WHERE player_id=? AND kind='casino'").run(playerId));
  assert.equal((await req('POST','casino/buy',{item:'spins'},'player')).status,409,'an empty arcade wallet cannot buy tickets');

  // The weekly allowance resets on the New York week boundary.
  dbEdit(d=>d.prepare("UPDATE casino SET week=?,week_coins=4000 WHERE player_id=?").run('2026-11-10',playerId));
  const rolled=await req('POST','casino/spin',{mode:'ticket',testStops:[2,2,2,2,2]},'player');
  assert.equal(rolled.status,201);
  const afterRoll=(await state()).casino;
  assert.equal(afterRoll.week,liveWeek,'the machine reports the live week again');
  assert.equal(afterRoll.weekCoins,rolled.body.payout,'the fresh week starts from zero, not from the stale 4000');

  // Spins land in the activity table for the daily quest, and coins land in the ledger.
  const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  const spinRows=d.prepare("SELECT COUNT(*) c FROM activity WHERE player_id=? AND kind='casino'").get(playerId).c;
  const ledgerRows=d.prepare("SELECT COUNT(*) c FROM ledger WHERE player_id=? AND kind='casino'").get(playerId).c;
  d.close();
  assert.ok(spinRows>=1,'spins are logged for the daily quest');
  assert.ok(ledgerRows>=1,'casino movements land in the ledger');
});

test('Ellie Slots: DQ_CASINO_TEST_STOPS forces the UI journey reels without a body override',async t=>{
  const srv=await startServer(t,{prefix:'dq-casino-env-stops-',env:{DQ_CASINO_TEST:'1',DQ_CASINO_TEST_STOPS:'2,2,2,2,2;9,6,13,8,23'}});
  const {base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const first=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(first.status,201);
  assert.equal(first.body.payout,400,'the first env-forced stop set pays the five-sevens line');
  const second=await req('POST','casino/spin',{mode:'ticket'},'player');
  assert.equal(second.status,201);
  assert.equal(second.body.payout,200,'the second env-forced stop set pays the two four-jack lines');
  assert.ok(second.body.wins.some(w=>w.count===4),'the second forced spin opens the T2 celebration');
});
