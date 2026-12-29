import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
const questions=(tag,correct=0)=>[0,1,2].map(i=>({question:`${tag} question ${i}?`,options:['a','b','c','d'],correctIndex:i===correct?correct:1,explanation:'because'}));
test('daily seeded battle: one shared set per day, server-scored once, GM board',async t=>{
  const srv=await startServer(t,{prefix:'dq-dbattle-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  const now=new Date().toISOString();
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  let invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const state=async(who='player')=>(await req('GET','state',undefined,who)).body;

  // With an empty review pool the battle reports unavailable instead of inventing questions.
  let db=(await state()).dailyBattle;
  assert.equal(db.available,false,'no review sets means no daily battle');
  assert.equal((await req('POST','daily-battle/answer',{version:'x',answers:[]},'player')).status,409);

  // Master-authored sets feed the shared pool: both players see the same five questions.
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:0,title:'Set A',questions:questions('A')},'master')).status,201);
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:1,title:'Set B',questions:questions('B',2)},'master')).status,201);
  const first=(await state('player')).dailyBattle;
  assert.equal(first.available,true);
  assert.equal(first.questions.length,5,'five questions drawn from the six-question pool');
  // The pool reads every review_sets row with no player filter, so a set the Game
  // Master authored on their own account is the same content every player battles.
  assert.ok(first.questions.some(q=>q.question.startsWith('A question')||q.question.startsWith('B question')),'master-authored sets feed the shared pool');
  assert.equal(first.questions.every(q=>q.correctIndex===undefined&&q.explanation===undefined),true,'answers never leave the server');
  assert.ok(first.version,'the battle carries a version hash');

  // The day row is frozen: authoring another set must not re-key today\'s battle.
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:2,title:'Set C',questions:questions('C')},'master')).status,201);
  const frozen=(await state('player')).dailyBattle;
  assert.deepEqual(frozen.questions.map(q=>q.question),first.questions.map(q=>q.question),'the materialized day survives pool growth');

  const coinsBefore=(await state()).player.arcadeCoins;
  const xpBefore=(await state()).player.xp;
  assert.equal((await req('POST','daily-battle/answer',{version:'stale',answers:[0,0,0,0,0]},'player')).status,409,'a mismatched version is refused');
  assert.equal((await req('POST','daily-battle/answer',{version:first.version,answers:[0,0]},'player')).status,400,'every question needs an answer');
  // correctIndex is 0 for A questions and 2 for B questions; the seeded order mixes them,
  // so score whatever the stored answers actually are by reading them back from sqlite.
  const stored=JSON.parse((()=>{const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));const r=d.prepare('SELECT questions FROM daily_battles').get();d.close();return r.questions})()).questions;
  const answers=stored.map(q=>q.correctIndex);
  const result=(await req('POST','daily-battle/answer',{version:first.version,answers},'player'));
  assert.equal(result.status,201);
  assert.equal(result.body.score,5,'all correct answers score full marks');
  assert.equal(result.body.total,5);
  assert.equal(result.body.xp,40,'20 base + 4 per correct answer, streak bonus zero on day one');
  assert.equal(result.body.coins,3,'a perfect daily battle pays the top coin tier');
  assert.equal((await state()).player.arcadeCoins,coinsBefore+3,'battle coins land in the arcade wallet');
  assert.equal((await state()).player.xp,xpBefore+40,'the reward reaches the ledger-backed XP total');
  const done=(await state('player')).dailyBattle;
  assert.equal(done.done,true,'the result rides bootstrap');
  assert.equal(done.result.score,5);
  assert.equal((await req('POST','daily-battle/answer',{version:first.version,answers},'player')).status,409,'one scored attempt per day');

  // The Game Master sees the weekly board.
  const board=(await state('master')).dailyBattleBoard;
  assert.equal(board.length,1,'one scored row on the board');
  assert.equal(board[0].player,'Tailer');
  assert.equal(board[0].score,5);
  assert.equal(board[0].xp,40,'board XP reads back from the activity ledger, not the results snapshot');

  // Scoring is not vacuous: option index 3 is never correct in this fixture, so an
  // all-3 vector must score zero. The one-attempt row and its activity ledger entry
  // are cleared first so the server accepts a second submission for this check.
  const playerId=(await state('player')).player.id;
  const scoredDay=(await state('player')).dailyBattle.day;
  dbEdit(d=>{
    d.prepare('DELETE FROM daily_battle_results WHERE player_id=? AND day=?').run(playerId,scoredDay);
    d.prepare("DELETE FROM activity WHERE player_id=? AND kind='battle' AND ref=?").run(playerId,`daily-battle:${scoredDay}`);
  });
  const wrong=(await req('POST','daily-battle/answer',{version:first.version,answers:[3,3,3,3,3]},'player'));
  assert.equal(wrong.status,201);
  assert.equal(wrong.body.score,0,'a deliberately wrong vector scores zero');
  assert.equal(wrong.body.xp,20,'no per-answer XP without correct answers');
  assert.equal(wrong.body.coins,1,'a zero score pays the lowest coin tier');
});

test('ellie events: server-owned window drives casino odds, quest bonus and cosmetic unlock',async t=>{
  const srv=await startServer(t,{prefix:'dq-events-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  const nowIso=()=>new Date().toISOString();
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  const playerId=(await req('GET','state',undefined,'player')).body.player.id;
  const userId=(await req('GET','state',undefined,'player')).body.user.id;
  await req('POST','fund',{},'master');
  const state=async()=>(await req('GET','state',undefined,'player')).body;

  assert.equal((await state()).event,null,'no event is running by default');
  assert.equal((await req('POST','events',{name:'x',starts_at:'not-a-date',ends_at:nowIso()},'player')).status,403,'players cannot open events');
  assert.equal((await req('POST','events',{name:'Bad window',starts_at:nowIso(),ends_at:new Date(Date.now()-1000).toISOString()},'master')).status,400,'end must follow start');
  assert.equal((await req('POST','events',{name:'Bad mult',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),casino_mult:6},'master')).status,400,'multiplier is bounded');
  assert.equal((await req('POST','events',{name:'Bad cosmetic',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),cosmetic:'frame-nope'},'master')).status,400,'cosmetic must be a real gear item');

  const starts=new Date(Date.now()-60000).toISOString(),ends=new Date(Date.now()+3600000).toISOString();
  const created=(await req('POST','events',{name:'Harvest Festival',starts_at:starts,ends_at:ends,casino_mult:2,quest_bonus:15,cosmetic:'frame-gilded'},'master'));
  assert.equal(created.status,201);
  assert.equal(created.body.event.name,'Harvest Festival');
  const ev=(await state()).event;
  assert.equal(ev.name,'Harvest Festival','the active event rides bootstrap for every client');
  assert.equal(ev.casinoMult,2);
  assert.equal(ev.questBonus,15);
  // Windows never overlap: a second event inside the live window is refused.
  assert.equal((await req('POST','events',{name:'Overlap',starts_at:new Date(Date.now()+60000).toISOString(),ends_at:new Date(Date.now()+7200000).toISOString()},'master')).status,409,'overlapping windows are rejected');

  // The cosmetic unlock appears in gear without any grant row.
  const gilded=(await state()).gear.items.find(g=>g.id==='frame-gilded');
  assert.equal(gilded.unlocked,true,'the event cosmetic unlocks for everyone');
  assert.equal(gilded.event,'Harvest Festival');

  // Casino payouts double during the window (the forced line pays 2x).
  dbEdit(d=>{d.prepare("INSERT INTO ledger(id,player_id,kind,coins,amount_cents,detail,created) VALUES(?,?,?,?,0,?,?)").run('event-arcade-grant',playerId,'casino',100,'test arcade grant',new Date().toISOString())});
  const before=(await state()).player.arcadeCoins;
  const spin=(await req('POST','casino/spin',{mode:'coins',betPerLine:1,lines:20,testStops:[2,2,2,2,2]},'player'));
  assert.equal(spin.status,201);
  const raw=spin.body.wins.reduce((sum,win)=>sum+win.multiplier*spin.body.totalBet,0);
  assert.ok(raw>0,'the forced stops produce wins');
  assert.equal(spin.body.payout,raw*2,'the event multiplier doubles the chip payout');
  assert.equal((await state()).player.arcadeCoins,before-20+spin.body.payout+(spin.body.jackpotPaid||0),'the bet, the doubled payout and any jackpot both move the wallet');

  // The daily quest claim pays its event bonus on top of the base 20 XP.
  const quest=(await state()).dailyQuest;
  const day=(await state()).today;
  dbEdit(d=>{
    const ins=(sql,...args)=>d.prepare(sql).run(...args);
    if(quest.id==='sprint')for(let i=0;i<quest.target;i++)ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',crypto.randomUUID(),playerId,'focus',`${day}#${i+1}:sprint`,10,0,'2026-W01',nowIso());
    else if(quest.id==='practice')for(let i=0;i<quest.target;i++)ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',crypto.randomUUID(),playerId,'module',`HS00${i+1}::0`,10,0,'2026-W01',nowIso());
    else if(quest.id==='quiz')ins('INSERT INTO study_quizzes VALUES(?,?,?,?,?,?,?,?,?)',crypto.randomUUID(),userId,'HS001',0,'{}',1,nowIso(),3,day);
    else if(quest.id==='ask')ins('INSERT INTO study_questions VALUES(?,?,?)',userId,day,quest.target);
    else if(quest.id==='raid')for(let i=0;i<quest.target;i++)ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',crypto.randomUUID(),playerId,'raid',`raid:${day}:${i}`,10,0,'2026-W01',nowIso());
    else if(quest.id==='spin')for(let i=0;i<quest.target;i++)ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',crypto.randomUUID(),playerId,'casino',`spin:2026-W01:${i+1}`,0,0,'2026-W01',nowIso());
  });
  const claim=(await req('POST','daily/claim',{},'player'));
  assert.equal(claim.status,201);
  assert.equal(claim.body.xp,20+15,'the event quest bonus stacks on the base reward');
  assert.equal((await state()).dailyQuest.eventBonus,15,'the bonus is visible before claiming');

  // A future window is scheduled, not active — but the Game Master must still see
  // it (with its id) so a mistaken schedule can be cancelled despite the overlap guard.
  const future=(await req('POST','events',{name:'Next Week',starts_at:new Date(Date.now()+86400000).toISOString(),ends_at:new Date(Date.now()+86400000+3600000).toISOString()},'master'));
  assert.equal(future.status,201);
  assert.equal(future.body.event.name,'Next Week','the create response returns the scheduled event, not just the active one');
  const masterState=async()=>(await req('GET','state',undefined,'master')).body;
  const upcoming=(await masterState()).upcomingEvents;
  assert.equal(upcoming.length,1,'the scheduled window rides master bootstrap');
  assert.equal(upcoming[0].id,future.body.event.id);
  assert.equal((await state()).upcomingEvents,null,'players never see the schedule');
  // Every scheduled window stays listed — a hidden tail could never be cancelled.
  const extra=[];
  for(let d=2;d<=6;d++){
    const r=await req('POST','events',{name:`Future ${d}`,starts_at:new Date(Date.now()+d*86400000).toISOString(),ends_at:new Date(Date.now()+d*86400000+3600000).toISOString()},'master');
    assert.equal(r.status,201);
    extra.push(r.body.event.id);
  }
  assert.equal((await masterState()).upcomingEvents.length,6,'more than five scheduled windows all remain visible to the Game Master');
  // Cancelling them frees the windows for corrected schedules.
  for(const id of [future.body.event.id,...extra])assert.equal((await req('POST','events/end',{id},'master')).status,200);
  assert.equal((await masterState()).upcomingEvents.length,0,'a cancelled schedule leaves the upcoming list');

  // Equip the event cosmetic, then end the window: the lapsed unlock must drop it
  // from the effective loadout instead of rendering locked gear forever.
  assert.equal((await req('POST','gear/equip',{kind:'frame',item:'frame-gilded'},'player')).status,200,'the event cosmetic can be equipped while the window is open');
  const evId=(await state()).event.id;
  assert.equal((await req('POST','events/end',{id:evId},'master')).status,200);
  const after=(await state());
  assert.equal(after.event,null,'the event is gone from bootstrap');
  assert.equal(after.gear.items.find(g=>g.id==='frame-gilded').unlocked,false,'the cosmetic relocks when the window closes');
  assert.equal(after.gear.loadout.frame,'frame-none','a lapsed unlock falls back to the default frame');
  assert.equal(after.dailyQuest.eventBonus,0);

  // A cancelled schedule leaves an inverted interval (future start, past end); it must
  // not block a corrected window. Seed one directly so the check is isolated from the
  // legitimately-ended Harvest Festival row, which any backdated window would overlap.
  dbEdit(d=>d.prepare("INSERT INTO game_events(id,name,starts_at,ends_at,casino_mult,quest_bonus,cosmetic,created) VALUES(?,?,?,?,?,?,?,?)")
    .run(crypto.randomUUID(),'Ghost',new Date(Date.now()+86400000).toISOString(),new Date(Date.now()+50000).toISOString(),1,0,'',nowIso()));
  const corrected=(await req('POST','events',{name:'Corrected',starts_at:new Date(Date.now()+30000).toISOString(),ends_at:new Date(Date.now()+172800000).toISOString()},'master'));
  assert.equal(corrected.status,201,'a cancelled schedule does not block a corrected window');
});
