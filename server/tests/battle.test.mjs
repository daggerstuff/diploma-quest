import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
const questions=correct=>[0,1,2].map(i=>({question:`Question ${i}?`,options:['a','b','c','d'],correctIndex:correct,explanation:'because'}));
test('review battle: GM-authored sets, due-first picks, server-scored answers once a day',async t=>{
  const srv=await startServer(t,{prefix:'dq-battle-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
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
  await req('POST','fund',{},'master');
  const state=async()=>(await req('GET','state',undefined,'player')).body;

  // Authoring is Game-Master-only and shape-validated before it touches the table.
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:0,questions:questions(0)},'player')).status,403,'players cannot author sets');
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:0,questions:questions(0).slice(0,2)},'master')).status,400,'a set needs exactly three questions');
  assert.equal((await req('POST','review-sets',{course_id:'NOPE',index:0,questions:questions(0)},'master')).status,400,'unknown courses are refused');
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:0,title:'Set A',questions:questions(0)},'master')).status,201);
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:1,title:'Set B',questions:questions(1)},'master')).status,201);
  let sets=(await state()).reviewSets;
  assert.equal(sets.length,2,'both sets ride bootstrap');
  assert.equal(sets.every(s=>!s.due),true,'nothing is due before the first spaced review');
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:0,title:'Set A revised',questions:questions(0)},'master')).status,201);
  sets=(await state()).reviewSets;
  assert.equal(sets.length,2,'re-authoring a module replaces its set instead of duplicating');
  assert.equal(sets.find(s=>s.index===0).title,'Set A revised');

  // A module practiced eight days ago is due; the battle picks the due set first.
  const eightDaysAgo=new Date(Date.now()-8*86400000).toISOString();
  dbEdit(d=>d.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),playerId,'module','HS002::1',40,8,'2026-W01',eightDaysAgo));
  sets=(await state()).reviewSets;
  const setB=sets.find(s=>s.index===1),setA=sets.find(s=>s.index===0);
  assert.equal(setB.due,true,'the practiced module is due for review');
  assert.equal(setA.due,false);

  // No set_id: the server picks the due set itself.
  const battle=(await req('POST','battle/start',{},'player')).body;
  assert.equal(battle.setId,setB.id,'the auto-pick prefers the due module');
  assert.equal(battle.questions.length,3);
  assert.ok(battle.version,'the battle carries the question-set version');
  assert.equal(battle.questions.every(q=>q.correctIndex===undefined&&q.explanation===undefined),true,'answers never leave the server');
  assert.equal(battle.questions.every(q=>!('correctIndex' in q)),true,'no question carries a correctIndex mid-battle');
  const coinsBefore=(await state()).player.arcadeCoins;
  assert.equal((await req('POST','battle/answer',{set_id:setB.id,version:'stale',answers:[1,1,1]},'player')).status,409,'a mismatched version is refused');
  const answer=(await req('POST','battle/answer',{set_id:setB.id,version:battle.version,answers:[1,1,1]},'player'));
  assert.equal(answer.status,201);
  assert.equal(answer.body.score,3,'all correct answers score full marks');
  assert.equal(answer.body.xp,30,'15 base + 5 per correct answer, streak bonus zero on day one');
  assert.equal(answer.body.coins,3,'a perfect battle pays the top coin tier');
  assert.deepEqual(answer.body.results.map(r=>r.correctIndex),[1,1,1],'the scored battle names each correct option');
  assert.equal(answer.body.results.every(r=>r.explanation==='because'),true,'the explanation rides each result row');
  assert.equal((await state()).player.arcadeCoins,coinsBefore+3,'battle coins land in the arcade wallet');
  assert.equal((await state()).reviewSets.find(s=>s.id===setB.id).due,false,'a battled module leaves the review queue');
  assert.equal((await req('POST','battle/answer',{set_id:setB.id,version:battle.version,answers:[1,1,1]},'player')).status,409,'a set battles once per day');
  assert.equal((await req('POST','battle/start',{set_id:setB.id},'player')).status,409,'a battled set cannot restart');

  // With the due set spent, the random pick falls back to the remaining unbattled set.
  const second=(await req('POST','battle/start',{set_id:setA.id},'player')).body;
  assert.equal(second.setId,setA.id);
  const miss=(await req('POST','battle/answer',{set_id:setA.id,version:second.version,answers:[3,3,3]},'player'));
  assert.equal(miss.status,201);
  assert.equal(miss.body.score,0);
  assert.equal(miss.body.xp,15,'zero correct still pays the base XP');
  assert.equal(miss.body.coins,1,'a missed battle pays the bottom coin tier');
  assert.deepEqual(miss.body.results.map(r=>r.correctIndex),[0,0,0],'a missed battle still names the correct options');
  assert.equal((await req('POST','battle/start',{},'player')).status,409,'every set battled for today');
  assert.equal((await req('POST','battle/answer',{set_id:setA.id,version:second.version,answers:[0,0,0]},'player')).status,409);
  assert.equal((await req('POST','battle/start',{},'master')).status,403,'battles are player-only');
  assert.equal((await req('GET','review-sets',undefined,'player')).status,200,'the set list is readable');
  assert.equal((await state()).reviewSets.every(s=>s.battledToday),true,'bootstrap marks both sets done');

  // The daily cap is three battles regardless of how many sets exist.
  const today=(await state()).today;
  dbEdit(d=>{for(let i=0;i<3;i++)d.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),playerId,'battle',`battle:${today}:filler-${i}`,0,0,'2026-W01',new Date().toISOString())});
  assert.equal((await req('POST','review-sets',{course_id:'HS002',index:2,title:'Set C',questions:questions(2)},'master')).status,201);
  const capped=(await req('POST','battle/start',{set_id:(await state()).reviewSets.find(s=>s.index===2).id},'player'));
  assert.equal(capped.status,409,'the third-battle cap stops a fourth start');
  assert.match(JSON.stringify(capped.body),/battle limit/,'the cap names itself');
});
