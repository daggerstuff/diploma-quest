import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newYearStatus,newYearPromise,NEW_YEAR_PROMISE_GOAL,NEW_YEAR_PROMPTS} from '../newyear.mjs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {startServer} from './testkit.mjs';

test('New Year Mode window uses New York midnight and spans the season year', () => {
  for (const [instant,active,day,phase] of [
    ['2026-12-26T04:59:59.999Z',false,null,null],
    ['2026-12-26T05:00:00.000Z',true,'2026-12-26','eve'],
    ['2026-12-31T17:00:00.000Z',true,'2026-12-31','eve'],
    ['2027-01-01T04:59:59.999Z',true,'2026-12-31','eve'],
    ['2027-01-01T05:00:00.000Z',true,'2027-01-01','celebration'],
    ['2027-01-08T04:59:59.999Z',true,'2027-01-07','celebration'],
    ['2027-01-08T05:00:00.000Z',false,null,null]
  ]) {
    const status=newYearStatus({instant:new Date(instant)});
    assert.equal(status.active,active,instant);
    if(active){
      assert.equal(status.day,day,instant);
      assert.equal(status.year,2026,'January belongs to the December season year');
      assert.equal(status.season,'newyear');
      assert.equal(status.timeZone,'America/New_York');
      assert.equal(status.phase,phase,instant);
      assert.equal(status.target,'2027-01-01T00:00:00-05:00');
      assert.equal(status.targetAt,'2027-01-01T05:00:00.000Z');
      assert.equal(status.greeting,phase==='eve'?"New Year's Eve, Tay!":'Happy New Year, Tay!');
      assert.ok(status.hints.length>=3);
      assert.equal(status.promiseGoal,NEW_YEAR_PROMISE_GOAL);
    } else {
      assert.deepEqual(status,{active:false});
    }
  }
  assert.equal(newYearStatus({instant:new Date('2026-12-26T05:00:00.000Z')}).daysLeft,13);
  assert.equal(newYearStatus({instant:new Date('2027-01-08T04:59:59.999Z')}).daysLeft,1);
});

test('the New Year promise is deterministic and New Year\'s Day is the big one', () => {
  const a=newYearPromise('player-1',2026,'2026-12-29');
  const b=newYearPromise('player-1',2026,'2026-12-29');
  assert.deepEqual(a,b);
  assert.ok(a.xp>=15&&a.coins>=0&&a.label);
  assert.ok(NEW_YEAR_PROMPTS.includes(a.prompt),'the prompt comes from the self-improvement list');
  const day=newYearPromise('player-1',2026,'2027-01-01');
  assert.equal(day.xp,50);
  assert.equal(day.coins,10);
  assert.equal(day.label,"A New Year's Day promise");
});

test('New Year Mode state, daily promise, gear unlock and season close through the API', async t => {
  let serverErrors='';
  const srv=await startServer(t,{
    prefix:'dq-newyear-',
    args:['--import','./tests/newyear-clock.mjs'],
    env:{DQ_TEST_INSTANT:'2026-12-29T17:00:00Z',DQ_CASINO_TEST:'1',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},
    onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}
  });
  const cookies={};
  async function request(reqPath,who='player',payload){
    const r=await fetch(srv.base+'/api/'+reqPath,{method:payload===undefined?'GET':'POST',
      headers:{...(cookies[who]?{cookie:cookies[who]}:{}),'content-type':'application/json'},
      body:payload===undefined?undefined:JSON.stringify(payload)});
    if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await request('newyear','guest')).status,401);
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const invitation=(await request('invite','master',{})).body.invite;
  await request('register','player',{acceptPolicy:true,username:'tailer',name:'Tailer',password:'test-password-1234',invite:invitation});
  const master=(await request('bootstrap','master')).body;
  assert.equal(master.newyear.active,true);
  assert.equal(master.newyear.promise,null,'the Game Master gets the theme, not a player promise');
  const gmNewYear=await request('newyear','master');
  assert.equal(gmNewYear.status,200);
  assert.equal(gmNewYear.body.active,true);
  assert.equal(gmNewYear.body.promise,null,'the Game Master reads the season without a promise');
  const countdown=(await request('countdown','guest')).body;
  assert.equal(countdown.newyear.active,true);

  const before=(await request('state','player')).body;
  assert.equal(before.newyear.active,true);
  assert.equal(before.newyear.phase,'eve');
  assert.equal(before.newyear.promise.available,true);
  assert.equal(before.newyear.promise.claimed,false);
  assert.equal(before.newyear.promise.opened,0);
  assert.equal(before.newyear.promise.goal,12);
  assert.ok(NEW_YEAR_PROMPTS.includes(before.newyear.promise.prompt));
  const studyCoinsBefore=before.player.studyCoins,arcadeBefore=before.player.arcadeCoins,xpBefore=before.player.xp;

  assert.equal((await request('newyear/promise','master',{})).status,403,'only the player makes promises');
  const first=await request('newyear/promise','player',{});
  assert.equal(first.status,201);
  assert.ok(first.body.reward.xp>0);
  assert.ok(NEW_YEAR_PROMPTS.includes(first.body.prompt));
  assert.equal(first.body.newyear.promise.claimed,true);
  assert.equal(first.body.newyear.promise.opened,1);
  assert.equal((await request('newyear/promise','player',{})).status,409,'one promise per New York day');
  const after=(await request('state','player')).body;
  assert.equal(after.player.xp,xpBefore+first.body.reward.xp,'promise XP reaches the ledger-backed total');
  assert.equal(after.player.arcadeCoins,arcadeBefore+first.body.reward.coins,'promise arcade coins reach the arcade wallet');
  assert.equal(after.player.studyCoins,studyCoinsBefore,'the promise never mints study coins');
  assert.equal(after.newyear.promise.reward.xp,first.body.reward.xp);
  assert.equal(after.newyear.promise.reward.coins,first.body.reward.coins);
  assert.equal((await request('newyear','player')).body.promise.opened,1);
  assert.equal((await request('christmas','player')).status,404,'the retired Christmas route is gone');

  // Seed the five earlier days of the season (Dec 29 is already open) so the player is on
  // the sixth promise, then January 1 is the seventh.
  const db=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    const insert=db.prepare('INSERT INTO newyear_promises(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)');
    for (const day of ['2026-12-26','2026-12-27','2026-12-28','2026-12-30','2026-12-31']) {
      insert.run(after.player.id,2026,day,0,0,`${day}T17:00:00.000Z`);
    }
    db.prepare('INSERT INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)').run('test-resolve',after.player.id,'title-resolve','test',new Date().toISOString());
  } finally { db.close(); }
  const partial=(await request('state','player')).body;
  assert.equal(partial.newyear.promise.opened,6,'the player is six promises into the season');
  assert.equal(partial.newyear.promise.bonusUnlocked,false,'one seasonal cosmetic is not the paired bonus');
  const cleanup=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try { cleanup.prepare("DELETE FROM player_gear WHERE id='test-resolve'").run(); } finally { cleanup.close(); }
  await srv.restart({env:{DQ_TEST_INSTANT:'2027-01-01T17:00:00Z'}});
  const newYearsDay=(await request('state','player')).body;
  assert.equal(newYearsDay.newyear.phase,'celebration');
  assert.equal(newYearsDay.newyear.day,'2027-01-01');
  const capDb=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    // Spend the whole weekly arcade allowance so New Year's Day's coin grant is clipped.
    capDb.prepare('INSERT INTO casino(player_id,spins,synced_at,week,week_coins) VALUES(?,?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET week=excluded.week, week_coins=excluded.week_coins').run(after.player.id,5,new Date().toISOString(),newYearsDay.week,4000);
  } finally { capDb.close(); }
  const expectedGift=newYearPromise(after.player.id,2026,'2027-01-01');
  assert.equal(expectedGift.xp,50,'the fixture uses the fixed New Year\'s Day gift');
  assert.ok(expectedGift.coins>0,'the fixture uses the fixed New Year\'s Day gift');
  const gift=await request('newyear/promise','player',{});
  assert.equal(gift.status,201);
  assert.equal(gift.body.reward.coins,0,'the weekly arcade allowance clips the coin grant');
  assert.equal(gift.body.reward.xp,expectedGift.xp,'the New Year\'s Day gift XP stays deterministic');
  assert.equal(gift.body.newyear.promise.opened,7);
  assert.equal(gift.body.milestone,null,'the seventh promise does not unlock the gear');
  const afterGift=(await request('state','player')).body;
  assert.equal(afterGift.player.xp,newYearsDay.player.xp+expectedGift.xp,'exhausted arcade allowance does not mint bonus XP');
  assert.equal(afterGift.player.arcadeCoins,newYearsDay.player.arcadeCoins,'the clipped promise coin grant leaves the wallet unchanged');
  assert.equal(afterGift.player.studyCoins,newYearsDay.player.studyCoins,'the promise never mints study coins');

  // Seed January 2-5 so the twelfth promise lands on January 6, the first day the 12-promise
  // goal can be reached inside the 13-day season.
  const lateDb=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    const insert=lateDb.prepare('INSERT INTO newyear_promises(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)');
    for (const day of ['2027-01-02','2027-01-03','2027-01-04','2027-01-05']) {
      insert.run(after.player.id,2026,day,0,0,`${day}T17:00:00.000Z`);
    }
  } finally { lateDb.close(); }
  await srv.restart({env:{DQ_TEST_INSTANT:'2027-01-06T17:00:00Z'}});
  // Eight New York days after the first claim the seven-day session has expired; sign in again.
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  const preTwelfth=(await request('state','player')).body;
  assert.equal(preTwelfth.newyear.day,'2027-01-06');
  assert.equal(preTwelfth.newyear.promise.opened,11);
  const expectedTwelfth=newYearPromise(after.player.id,2026,'2027-01-06');
  const twelfth=await request('newyear/promise','player',{});
  assert.equal(twelfth.status,201);
  assert.equal(twelfth.body.reward.xp,expectedTwelfth.xp,'the promise XP stays deterministic');
  assert.equal(twelfth.body.reward.coins,expectedTwelfth.coins,'the new week restores the arcade allowance');
  assert.equal(twelfth.body.newyear.promise.opened,12);
  assert.deepEqual(twelfth.body.milestone.unlocked,['title-resolve','frame-fireworks']);
  const unlocked=(await request('state','player')).body;
  assert.equal(unlocked.player.xp,preTwelfth.player.xp+expectedTwelfth.xp);
  assert.equal(unlocked.player.arcadeCoins,preTwelfth.player.arcadeCoins+expectedTwelfth.coins);
  assert.equal(unlocked.newyear.promise.bonusUnlocked,true);
  for (const id of ['title-resolve','frame-fireworks']) {
    assert.equal(unlocked.gear.items.find(item=>item.id===id)?.unlocked,true,`${id} is unlocked`);
  }

  // The season closes at New York midnight after January 7.
  await srv.restart({env:{DQ_TEST_INSTANT:'2027-01-08T05:00:00Z'}});
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  assert.deepEqual((await request('newyear','player')).body,{active:false});
  assert.equal((await request('bootstrap','player')).body.newyear.active,false);
  assert.equal((await request('countdown','guest')).body.newyear.active,false);
  assert.equal((await request('newyear/promise','player',{})).status,409,'no promises after the season');
  assert.equal((await request('state','player')).body.gear.items.find(item=>item.id==='title-resolve')?.unlocked,true,'the earned gear stays unlocked after the season');
  assert.equal(serverErrors,'','the server wrote no unexpected stderr');
});

test('gear earned in the retired Christmas Mode maps onto the New Year pair', async t => {
  let serverErrors='';
  const srv=await startServer(t,{
    prefix:'dq-newyear-gear-',
    args:['--import','./tests/newyear-clock.mjs'],
    env:{DQ_TEST_INSTANT:'2026-12-29T17:00:00Z',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},
    onOutput:(s,which)=>{if(which==='stderr')serverErrors+=s}
  });
  const cookies={};
  async function request(reqPath,who='player',payload){
    const r=await fetch(srv.base+'/api/'+reqPath,{method:payload===undefined?'GET':'POST',
      headers:{...(cookies[who]?{cookie:cookies[who]}:{}),'content-type':'application/json'},
      body:payload===undefined?undefined:JSON.stringify(payload)});
    if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const invitation=(await request('invite','master',{})).body.invite;
  await request('register','player',{acceptPolicy:true,username:'tailer',name:'Tailer',password:'test-password-1234',invite:invitation});
  const player=(await request('state','player')).body.player;
  const seed=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    const gear=seed.prepare('INSERT INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)');
    gear.run('legacy-title',player.id,'title-festive','christmas',new Date().toISOString());
    gear.run('legacy-frame',player.id,'frame-frost','christmas',new Date().toISOString());
    seed.prepare('INSERT INTO player_loadout(player_id,title,frame) VALUES(?,?,?)').run(player.id,'title-festive','frame-frost');
    seed.prepare('INSERT INTO christmas_crackers(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)').run(player.id,2026,'2026-12-20',20,2,new Date().toISOString());
  } finally { seed.close(); }
  await srv.restart({env:{DQ_TEST_INSTANT:'2026-12-29T17:00:00Z'}});
  const after=(await request('state','player')).body;
  assert.equal(after.gear.loadout.title,'title-resolve','the equipped Christmas title carries over');
  assert.equal(after.gear.loadout.frame,'frame-fireworks','the equipped Christmas frame carries over');
  for (const id of ['title-resolve','frame-fireworks']) assert.equal(after.gear.items.find(item=>item.id===id)?.unlocked,true,`${id} stays unlocked`);
  const check=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    const items=check.prepare('SELECT item FROM player_gear WHERE player_id=? ORDER BY item').all(player.id).map(r=>r.item);
    assert.deepEqual(items,['frame-fireworks','title-resolve'],'the legacy ids are gone from the grant ledger');
    const loadout=check.prepare('SELECT title,frame FROM player_loadout WHERE player_id=?').get(player.id);
    assert.deepEqual({title:loadout.title,frame:loadout.frame},{title:'title-resolve',frame:'frame-fireworks'});
    assert.equal(check.prepare('SELECT COUNT(*) c FROM christmas_crackers WHERE player_id=?').get(player.id).c,1,'legacy christmas_crackers rows survive the upgrade');
  } finally { check.close(); }
  assert.equal(serverErrors,'','the server wrote no unexpected stderr');
});
