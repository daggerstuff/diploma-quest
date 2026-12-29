import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
test('gear unlocks by rule or GM grant, powers are timed server-side perks',async t=>{
  let stderr='';
  const srv=await startServer(t,{prefix:'dq-powers-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'},onOutput:(s,which)=>{if(which==='stderr')stderr+=s}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  function dbRowsSafe(sql,param){let rows=[];dbEdit(d=>{rows=d.prepare(sql).all(param)});return rows}
  const state=async()=>(await req('GET','state',undefined,'player')).body;

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  await req('POST','fund',{},'master');

  // A 7-day best streak is seeded directly: milestone rules must unlock gear with no grant.
  let s=await state();
  const playerId=s.player.id;
  dbEdit(d=>d.prepare('INSERT INTO study_streaks(player_id,current,best,last_date) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET best=excluded.best').run(playerId,0,7,'2000-01-01'));
  s=await state();

  // Bootstrap carries the gear catalog, an empty power list and the default loadout.
  const recruit=s.gear.items.find(g=>g.id==='title-recruit'),week=s.gear.items.find(g=>g.id==='title-week'),month=s.gear.items.find(g=>g.id==='title-month');
  assert.equal(recruit.unlocked,true,'the default title is always unlocked');
  assert.equal(week.unlocked,true,'a 7-day best streak unlocks Week Warrior by rule');
  assert.equal(month.unlocked,false,'a 30-day streak title stays locked at a 7-day best');
  assert.equal(s.gear.loadout.title,'title-recruit');
  assert.equal(s.player.title,'title-recruit','the equipped title rides the player view');
  assert.deepEqual(s.powers.active,[]);
  assert.equal(s.casino.roomCap,4000,'the weekly allowance starts at 4000');

  // Equipping is player-only; rule-unlocked gear equips without any GM grant.
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-week'},'master')).status,403,'the Game Master cannot wear the loadout');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-month'},'player')).status,409,'a locked title cannot be equipped');
  assert.equal((await req('POST','gear/equip',{kind:'frame',item:'title-week'},'player')).status,400,'kind and item must match');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-week'},'player')).status,200,'the rule-unlocked title equips with no grant');
  s=await state();
  assert.equal(s.player.title,'title-week');

  // A GM grant unlocks a locked item; the player then equips it and the topbar fields follow.
  assert.equal((await req('POST','gear/grant',{item:'title-month'},'player')).status,403,'gear grants are master-only');
  assert.equal((await req('POST','gear/grant',{item:'title-month'},'master')).status,201);
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-month'},'player')).status,200);
  s=await state();
  assert.equal(s.player.title,'title-month','the granted title is equipped');

  // Repeated grants cannot duplicate ownership rows.
  assert.equal((await req('POST','gear/grant',{item:'title-month'},'master')).status,201);
  const grantRows=dbRowsSafe('SELECT COUNT(*) c FROM player_gear WHERE item=?','title-month');
  assert.equal(grantRows[0].c,1,'a second grant is ignored by the uniqueness constraint');

  // Arcade coins buy catalog cosmetics once: a casino-kind ledger spend that never
  // touches study coins, and a priced item cannot be equipped before it is bought.
  s=await state();
  const priced=s.gear.items.find(g=>g.id==='title-highroller');
  assert.equal(priced.price,600,'priced arcade cosmetics expose their arcade-coin price');
  assert.equal(priced.unlocked,false,'a priced item starts locked');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-highroller'},'player')).status,409,'a priced item cannot be equipped before purchase');
  assert.equal((await req('POST','gear/buy',{item:'title-highroller'},'master')).status,403,'cosmetic purchases are player-only');
  assert.equal((await req('POST','gear/buy',{item:'title-week'},'player')).status,400,'rule-unlocked items are not sold for arcade coins');
  assert.equal((await req('POST','gear/buy',{item:'nope'},'player')).status,400,'unknown gear items are refused');
  assert.equal(s.player.arcadeCoins,0,'the player starts with no arcade coins');
  assert.equal((await req('POST','gear/buy',{item:'title-highroller'},'player')).status,409,'an empty arcade wallet cannot buy a cosmetic');
  const studyBefore=s.player.studyCoins;
  dbEdit(d=>d.prepare("INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,'casino',?,0,'seed arcade',?)").run(crypto.randomUUID(),playerId,1000,new Date().toISOString()));
  s=await state();
  assert.equal(s.player.arcadeCoins,1000,'the seed adds arcade coins only');
  const bought=await req('POST','gear/buy',{item:'title-highroller'},'player');
  assert.equal(bought.status,200,JSON.stringify(bought.body));
  assert.equal(bought.body.arcadeCoins,400,'the price is deducted from the arcade balance');
  s=await state();
  assert.equal(s.player.studyCoins,studyBefore,'an arcade cosmetic purchase never touches study coins');
  assert.equal(s.player.arcadeCoins,400,'the arcade wallet keeps the remainder');
  assert.equal(s.gear.items.find(g=>g.id==='title-highroller').unlocked,true,'the bought cosmetic is unlocked');
  assert.equal((await req('POST','gear/buy',{item:'title-highroller'},'player')).status,409,'a bought cosmetic cannot be bought twice');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-highroller'},'player')).status,200,'the bought cosmetic equips like any unlocked gear');
  s=await state();
  assert.equal(s.player.title,'title-highroller');
  const spendRow=dbRowsSafe("SELECT coins,detail FROM ledger WHERE player_id=? AND kind='casino' AND coins<0",playerId);
  assert.equal(spendRow.length,1,'one negative casino ledger row records the spend');
  assert.equal(spendRow[0].coins,-600,'the spend row carries the arcade price');

  // Powers are master-granted, timed, and their effects are computed server-side.
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:24},'player')).status,403,'power grants are master-only');
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:0},'master')).status,400,'duration is bounded');
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:169},'master')).status,400,'duration is capped at a week');
  assert.equal((await req('POST','powers',{kind:'bogus',hours:24},'master')).status,400,'unknown powers are refused');
  // Seed spending from earlier in the week first, then grant the surge mid-week. The
  // allowance is a per-week ceiling evaluated when a payout is made, never a balance that
  // accrues: the grant raises the ceiling for the rest of the week and back-pays nothing.
  s=await state();
  const liveWeek=s.casino.week;
  dbEdit(d=>d.prepare('INSERT INTO casino(player_id,spins,synced_at,week,week_coins) VALUES(?,?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET week=excluded.week,week_coins=excluded.week_coins').run(playerId,10,new Date().toISOString(),liveWeek,3997));
  s=await state();
  assert.equal(s.casino.roomCap,4000,'the base allowance applies before the surge is granted');
  assert.equal(s.casino.room,3,'the already-spent coins leave only the base room before the grant');
  const granted=await req('POST','powers',{kind:'spin-cap',hours:24,note:'weekend boost'},'master');
  assert.equal(granted.status,201);
  s=await state();
  assert.equal(s.powers.active.length,1);
  assert.equal(s.powers.active[0].kind,'spin-cap');
  assert.equal(s.casino.roomCap,8000,'vault surge doubles the allowance while active');
  assert.equal(s.casino.room,4003,'the mid-week grant raises the ceiling for the rest of the week (8000 - 3997), no retroactive accrual');
  const capped=await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]},'player');
  assert.equal(capped.status,201);
  assert.ok(capped.body.payout<=4003,'a payout cannot exceed the room under the active ceiling');
  assert.equal((await state()).casino.weekCoins,3997+capped.body.payout,'the week counter only accrues the real payout');
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0 WHERE player_id=?').run(playerId));
  const note=dbRowsSafe('SELECT kind,title FROM notifications WHERE kind=?','power-granted');
  assert.equal(note.length,1,'the grant produced a Quest Note');

  // The deep-focus power adds its XP bonus on the offline focus payout.
  assert.equal((await req('POST','powers',{kind:'focus-xp',hours:1},'master')).status,201);
  const focus=await req('POST','focus',{preset:'sprint'},'player');
  assert.equal(focus.status,201);
  assert.equal(focus.body.xp,30,'sprint 20 XP + 10 deep-focus bonus');

  // The quest bonus pays on the daily claim while active and returns to baseline at expiry.
  assert.equal((await req('POST','powers',{kind:'quest-xp',hours:1},'master')).status,201);
  const quest=(await state()).dailyQuest;
  if(quest.id==='sprint'){
    await req('POST','focus',{preset:'sprint'},'player');
  }else if(quest.id==='practice'){
    await req('POST','practice',{course_id:'HS002',index:0},'player');
    await req('POST','practice',{course_id:'HS002',index:1},'player');
  }else if(quest.id==='quiz'){
    dbEdit(d=>{const user=d.prepare('SELECT user_id FROM players WHERE id=?').get(playerId).user_id;d.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created,score) VALUES(?,?,?,?,?,1,?,3)').run(crypto.randomUUID(),user,'HS002',0,'{"questions":[]}',new Date().toISOString())});
  }else if(quest.id==='ask'){
    dbEdit(d=>{const user=d.prepare('SELECT user_id FROM players WHERE id=?').get(playerId).user_id;d.prepare('INSERT INTO study_questions(player_id,day,count) VALUES(?,?,1) ON CONFLICT(player_id,day) DO UPDATE SET count=count+1').run(user,quest.day)});
  }else if(quest.id==='spin'){
    await req('POST','casino/spin',{mode:'ticket'},'player');
    await req('POST','casino/spin',{mode:'ticket'},'player');
  }
  const claim=await req('POST','daily/claim',{},'player');
  assert.equal(claim.status,201,JSON.stringify(claim.body));
  assert.equal(claim.body.xp,40,'the daily claim pays 20 XP + 20 quest bonus');
  dbEdit(d=>{d.prepare("DELETE FROM activity WHERE player_id=? AND kind='daily'").run(playerId);d.prepare("UPDATE player_powers SET expires_at=? WHERE kind='quest-xp'").run(new Date(Date.now()-1000).toISOString())});
  const reclaim=await req('POST','daily/claim',{},'player');
  assert.equal(reclaim.status,201,JSON.stringify(reclaim.body));
  assert.equal(reclaim.body.xp,20,'an expired quest bonus returns the claim to its 20 XP baseline');

  // Expiry is enforced by the timestamp, not a sweeper: an elapsed power stops applying.
  // The week's cap is a high-water mark, though: a lapsed surge keeps the room it
  // already granted until Monday rollover rather than stranding spent coins.
  dbEdit(d=>d.prepare("UPDATE player_powers SET expires_at=? WHERE kind='spin-cap'").run(new Date(Date.now()-1000).toISOString()));
  s=await state();
  assert.equal(s.casino.roomCap,8000,'an expired power keeps the week\'s high-water cap');
  assert.equal(s.powers.active.filter(p=>p.kind==='spin-cap').length,0,'expired powers leave the active list');
  dbEdit(d=>d.prepare('UPDATE player_powers SET expires_at=? WHERE kind=\'spin-cap\'').run(new Date(Date.now()+60000).toISOString()));
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0 WHERE player_id=?').run(playerId));
  s=await state();
  assert.equal(s.casino.roomCap,8000,'a re-granted surge keeps the doubled ceiling');
  // A deterministic 26,000-coin line while the doubled cap is active is clipped to the
  // remaining 8,000-coin room, so a real payout lands on the weekly counter.
  const paid=await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]},'player');
  assert.equal(paid.status,201);
  assert.equal(paid.body.payout,8000,'the doubled cap clips the payout to the full room');
  dbEdit(d=>d.prepare("UPDATE player_powers SET expires_at=? WHERE kind='spin-cap'").run(new Date(Date.now()-1000).toISOString()));
  s=await state();
  assert.equal(s.casino.roomCap,8000,'expiry still keeps the high-water cap for the rest of the week');
  assert.equal(s.casino.weekCoins,8000,'coins already credited under the doubled ceiling stay on the books');
  assert.equal(s.casino.room,0,'the room clamps at zero rather than going negative');
  const overVault=await req('POST','casino/spin',{mode:'ticket',testStops:[0,0,0,0,0]},'player');
  assert.equal(overVault.status,409,'ticket spins are refused once the high-water ceiling is spent');
  dbEdit(d=>d.prepare('UPDATE casino SET week_coins=0 WHERE player_id=?').run(playerId));

  // Revoking removes an active power; revoking again is a 404.
  const focusPower=s.powers.active.find(p=>p.kind==='focus-xp');
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'player')).status,403);
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'master')).status,200);
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'master')).status,404);
  s=await state();
  assert.equal(s.powers.active.length,0);
  assert.equal(stderr.trim(),'','the server logged no errors');
});
