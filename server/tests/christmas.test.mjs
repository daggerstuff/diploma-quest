import {test} from 'node:test';
import assert from 'node:assert/strict';
import {christmasStatus,christmasCrackerReward,CHRISTMAS_CRACKER_GOAL} from '../christmas.mjs';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {startServer} from './testkit.mjs';

test('Christmas Mode window uses New York midnight and spans the season year', () => {
  for (const [instant,active,day] of [
    ['2026-11-30T04:59:59.999Z',false,null],
    ['2026-12-01T05:00:00.000Z',true,'2026-12-01'],
    ['2026-12-25T17:00:00.000Z',true,'2026-12-25'],
    ['2027-01-06T04:59:59.999Z',true,'2027-01-05'],
    ['2027-01-06T05:00:00.000Z',true,'2027-01-06'],
    ['2027-01-07T05:00:00.000Z',false,null]
  ]) {
    const status=christmasStatus({instant:new Date(instant)});
    assert.equal(status.active,active,instant);
    if(active){
      assert.equal(status.day,day,instant);
      assert.equal(status.year,2026,'January belongs to the December season year');
      assert.equal(status.season,'christmas');
      assert.equal(status.timeZone,'America/New_York');
      assert.equal(status.greeting,'Merry Christmas, Tay!');
      assert.ok(status.hints.length>=3);
      assert.equal(status.crackerGoal,CHRISTMAS_CRACKER_GOAL);
    } else {
      assert.deepEqual(status,{active:false});
    }
  }
  assert.equal(christmasStatus({instant:new Date('2026-12-01T05:00:00.000Z')}).daysLeft,37);
  assert.equal(christmasStatus({instant:new Date('2027-01-06T05:00:00.000Z')}).daysLeft,1);
});

test('the Christmas cracker reward is deterministic and Christmas Day is the big one', () => {
  const a=christmasCrackerReward('player-1',2026,'2026-12-22');
  const b=christmasCrackerReward('player-1',2026,'2026-12-22');
  assert.deepEqual(a,b);
  assert.ok(a.xp>=15&&a.coins>=0&&a.label);
  const day=christmasCrackerReward('player-1',2026,'2026-12-25');
  assert.equal(day.xp,50);
  assert.equal(day.coins,10);
  assert.equal(day.label,'A Christmas Day cracker');
});

test('Christmas Mode state, daily cracker, gear unlock and season close through the API', async t => {
  let serverErrors='';
  const srv=await startServer(t,{
    prefix:'dq-christmas-',
    args:['--import','./tests/christmas-clock.mjs'],
    env:{DQ_TEST_INSTANT:'2026-12-22T17:00:00Z',DQ_CASINO_TEST:'1',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},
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
  assert.equal((await request('christmas','guest')).status,401);
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const invitation=(await request('invite','master',{})).body.invite;
  await request('register','player',{acceptPolicy:true,username:'tailer',name:'Tailer',password:'test-password-1234',invite:invitation});
  const master=(await request('bootstrap','master')).body;
  assert.equal(master.christmas.active,true);
  assert.equal(master.christmas.cracker,null,'the Game Master gets the theme, not a player cracker');
  const countdown=(await request('countdown','guest')).body;
  assert.equal(countdown.christmas.active,true);

  const before=(await request('state','player')).body;
  assert.equal(before.christmas.active,true);
  assert.equal(before.christmas.cracker.available,true);
  assert.equal(before.christmas.cracker.claimed,false);
  assert.equal(before.christmas.cracker.opened,0);
  assert.equal(before.christmas.cracker.goal,12);
  const studyCoinsBefore=before.player.studyCoins,arcadeBefore=before.player.arcadeCoins,xpBefore=before.player.xp;

  assert.equal((await request('christmas/cracker','master',{})).status,403,'only the player opens crackers');
  const first=await request('christmas/cracker','player',{});
  assert.equal(first.status,201);
  assert.ok(first.body.reward.xp>0);
  assert.equal(first.body.christmas.cracker.claimed,true);
  assert.equal(first.body.christmas.cracker.opened,1);
  assert.equal((await request('christmas/cracker','player',{})).status,409,'one cracker per New York day');
  const after=(await request('state','player')).body;
  assert.equal(after.player.xp,xpBefore+first.body.reward.xp,'cracker XP reaches the ledger-backed total');
  assert.equal(after.player.arcadeCoins,arcadeBefore+first.body.reward.coins,'cracker arcade coins reach the arcade wallet');
  assert.equal(after.player.studyCoins,studyCoinsBefore,'the cracker never mints study coins');
  assert.equal(after.christmas.cracker.reward.xp,first.body.reward.xp);
  assert.equal(after.christmas.cracker.reward.coins,first.body.reward.coins);
  assert.equal((await request('christmas','player')).body.cracker.opened,1);

  // Seed ten earlier days so tomorrow's claim is the twelfth and unlocks the seasonal gear.
  const db=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    const insert=db.prepare('INSERT INTO christmas_crackers(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)');
    for (let i=1;i<=10;i++) {
      const day=`2026-12-${String(i).padStart(2,'0')}`;
      insert.run(after.player.id,2026,day,0,0,`${day}T17:00:00.000Z`);
    }
    db.prepare('INSERT INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)').run('test-festive',after.player.id,'title-festive','test',new Date().toISOString());
  } finally { db.close(); }
  const partial=(await request('state','player')).body;
  assert.equal(partial.christmas.cracker.bonusUnlocked,false,'one seasonal cosmetic is not the paired bonus');
  const cleanup=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try { cleanup.prepare("DELETE FROM player_gear WHERE id='test-festive'").run(); } finally { cleanup.close(); }
  await srv.restart({env:{DQ_TEST_INSTANT:'2026-12-25T17:00:00Z'}});
  const preTwelfth=(await request('state','player')).body;
  const capDb=new DatabaseSync(path.join(srv.tmp,'quest.sqlite'));
  try {
    // Spend the whole weekly arcade allowance so the twelfth cracker's coin grant is clipped.
    capDb.prepare('INSERT INTO casino(player_id,spins,synced_at,week,week_coins) VALUES(?,?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET week=excluded.week, week_coins=excluded.week_coins').run(after.player.id,5,new Date().toISOString(),preTwelfth.week,4000);
  } finally { capDb.close(); }
  const expectedTwelfth=christmasCrackerReward(after.player.id,2026,'2026-12-25');
  assert.ok(expectedTwelfth.coins>0,'the fixture uses a deterministic coin-bearing cracker');
  const twelfth=await request('christmas/cracker','player',{});
  assert.equal(twelfth.status,201);
  assert.equal(twelfth.body.reward.coins,0,'the weekly arcade allowance clips the coin grant');
  assert.equal(twelfth.body.reward.xp,expectedTwelfth.xp,'the cracker XP stays deterministic');
  assert.equal(twelfth.body.christmas.cracker.opened,12);
  assert.deepEqual(twelfth.body.milestone.unlocked,['title-festive','frame-frost']);
  const unlocked=(await request('state','player')).body;
  assert.equal(unlocked.player.xp,preTwelfth.player.xp+expectedTwelfth.xp,'exhausted arcade allowance does not mint bonus XP');
  assert.equal(unlocked.player.arcadeCoins,preTwelfth.player.arcadeCoins,'the clipped cracker coin grant leaves the wallet unchanged');
  assert.equal(unlocked.christmas.cracker.bonusUnlocked,true);
  for (const id of ['title-festive','frame-frost']) {
    assert.equal(unlocked.gear.items.find(item=>item.id===id)?.unlocked,true,`${id} is unlocked`);
  }

  // The season closes at New York midnight after January 6.
  await srv.restart({env:{DQ_TEST_INSTANT:'2027-01-07T05:00:00Z'}});
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  assert.deepEqual((await request('christmas','player')).body,{active:false});
  assert.equal((await request('bootstrap','player')).body.christmas.active,false);
  assert.equal((await request('countdown','guest')).body.christmas.active,false);
  assert.equal((await request('christmas/cracker','player',{})).status,409,'no crackers after the season');
  assert.equal((await request('state','player')).body.gear.items.find(item=>item.id==='title-festive')?.unlocked,true,'the earned gear stays unlocked after the season');
  assert.equal(serverErrors,'','the server wrote no unexpected stderr');
});
