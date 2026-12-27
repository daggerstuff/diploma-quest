import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';

// A weekly contract bonus is paid from the shared 60-coin weekly study budget. When that
// budget cannot cover the whole bonus the claim pays in instalments: the remainder stays
// owed and is claimable from a later funded week instead of vanishing at rollover.
test('weekly contract pays in instalments and carries the remainder to a later week',async t=>{
  const srv=await startServer(t,{prefix:'dq-goal-partial-',env:{DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRows(sql,...args){let rows=[];dbEdit(d=>{rows=d.prepare(sql).all(...args)});return rows}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;
  await req('POST','fund',{},'master');
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const today=(await state()).today;
  const week=(await state()).week;
  const earlierWeek=new Date(week+'T12:00:00Z');earlierWeek.setUTCDate(earlierWeek.getUTCDate()-7);
  const priorWeek=earlierWeek.toISOString().slice(0,10);

  // Fill the current week's shared study-coin budget (60 coins) so only a sliver is left.
  dbEdit(d=>{
    d.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run('seed-budget',playerId,'focus','seed-budget',0,55,week,new Date().toISOString());
  });
  await req('POST','weekly-goal',{targetXp:50,bonusCoins:20},'master');
  // Reach the target with a study action; the action also spends some of the budget.
  dbEdit(d=>{
    d.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run('seed-xp',playerId,'quiz','seed-xp',60,0,week,new Date().toISOString());
  });
  const claim=(await req('POST','weekly-goal/claim',{},'player'));
  assert.equal(claim.status,201,'a short budget still pays what it can');
  assert.equal(claim.body.coins,5,'the claim pays the 5 coins the budget still covers');
  assert.equal(claim.body.remainingCoins,15,'the unpaid remainder is tracked');
  assert.equal(dbRows('SELECT paid_coins,claimed FROM weekly_goals WHERE player_id=? AND week=?',playerId,week)[0].claimed,0,'the contract stays open while a remainder is owed');
  assert.equal(dbRows("SELECT kind FROM notifications WHERE kind='weekly-goal-partial'").length,1,'the partial payout raises its own Quest Note');

  // Budget is now spent, so a second claim in the same week is refused.
  assert.equal((await req('POST','weekly-goal/claim',{},'player')).status,409,'the spent week cannot pay the remainder');

  // Next week's budget is fresh: the unpaid remainder from the earlier week is claimable.
  dbEdit(d=>{
    d.prepare('UPDATE weekly_goals SET week=? WHERE player_id=? AND week=?').run(priorWeek,playerId,week);
    d.prepare('INSERT OR REPLACE INTO weekly_funds(player_id,week,amount_cents) VALUES(?,?,2500)').run(playerId,priorWeek);
    d.prepare('UPDATE activity SET week=? WHERE player_id=? AND week=?').run(priorWeek,playerId,week);
  });
  const carried=(await state()).weeklyGoal;
  assert.equal(carried.set,false,'no goal is set for the new week');
  assert.equal(carried.carriedCoins,15,'the earlier week remainder rides the current view');
  const settle=(await req('POST','weekly-goal/claim',{},'player'));
  assert.equal(settle.status,201,'a later funded week settles the carried remainder');
  assert.equal(settle.body.coins,15,'the full remaining bonus is paid');
  assert.equal(settle.body.remainingCoins,0);
  assert.equal(settle.body.settledWeek,priorWeek,'the earlier week is the one settled');
  assert.equal(dbRows('SELECT claimed FROM weekly_goals WHERE player_id=? AND week=?',playerId,priorWeek)[0].claimed,1,'the earlier contract closes once fully paid');
});

test('editing a contract after a partial payment keeps claimed in step with paid_coins',async t=>{
  const srv=await startServer(t,{prefix:'dq-goal-edit-',env:{DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRows(sql,...args){let rows=[];dbEdit(d=>{rows=d.prepare(sql).all(...args)});return rows}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;
  await req('POST','fund',{},'master');
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  const week=(await state()).week;

  // Seed a partially paid contract: 10 of 20 coins paid, target already reached.
  dbEdit(d=>{
    d.prepare('INSERT INTO weekly_goals(player_id,week,target_xp,bonus_coins,claimed,created,paid_coins) VALUES(?,?,?,?,0,?,10)').run(playerId,week,50,20,new Date().toISOString());
    d.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run('seed-xp',playerId,'quiz','seed-xp',60,0,week,new Date().toISOString());
  });
  // Lowering the bonus to what was already paid settles the contract.
  const lowered=(await req('POST','weekly-goal',{targetXp:50,bonusCoins:10},'master')).body.weeklyGoal;
  assert.equal(lowered.paidCoins,10);
  assert.equal(lowered.remainingCoins,0);
  assert.equal(lowered.claimed,true,'a lowered bonus that the paid amount covers is claimed');
  assert.equal(dbRows('SELECT claimed FROM weekly_goals WHERE player_id=? AND week=?',playerId,week)[0].claimed,1);

  // Raising it above the paid amount reopens the remainder.
  const raised=(await req('POST','weekly-goal',{targetXp:50,bonusCoins:25},'master')).body.weeklyGoal;
  assert.equal(raised.paidCoins,10);
  assert.equal(raised.remainingCoins,15);
  assert.equal(raised.claimed,false,'a raised bonus reopens the unpaid remainder');
  assert.equal(dbRows('SELECT claimed FROM weekly_goals WHERE player_id=? AND week=?',playerId,week)[0].claimed,0);
});
