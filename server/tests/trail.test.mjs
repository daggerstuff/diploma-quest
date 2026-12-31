import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT} from './testkit.mjs';

// The study trail is the Chapter Map's board: a ten-tile track per world whose position is
// derived from the activity ledger, with ticket rewards claimable on reached tiles and a world
// crest on the last tile that lands in the album.
test('the study trail: steps from study, claimable tiles, world crest and album',async t=>{
  const srv=await startServer(t,{prefix:'dq-trail-'});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];return {status:r.status,body:await r.json()};
  }
  const state=async()=>(await req('GET','state',undefined,'player')).body;
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','fund',{})).status,201);
  const playerId=(await state()).player.id;
  // Seed verified credits from other worlds so the Skill Trials (world 4) is open for this
  // trail test; earning credits through evidence is covered by the worlds test.
  const seedDb=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  seedDb.exec('PRAGMA busy_timeout=5000');
  const seededAt=new Date().toISOString();
  for(const courseId of ['ELEC','MT002','MT004','SN001','SN002','SS005','SS003','PS001','SP001']){
    const evidenceId=`trail-seed-${courseId}`;
    seedDb.prepare('INSERT INTO evidence(id,player_id,course_id,status,grade,source,state,reviewer,reviewed_at,created) VALUES(?,?,?,?,?,?,?,?,?,?)').run(evidenceId,playerId,courseId,'completed','90%','portal_screenshot','accepted','seed',seededAt,seededAt);
    seedDb.prepare('INSERT INTO official VALUES(?,?,?,?)').run(playerId,courseId,evidenceId,seededAt);
  }
  seedDb.close();

  // A fresh learner stands on tile 0 of every world; nothing is claimable yet.
  let s=await state();
  assert.equal(s.trail.length,10);
  assert.equal(s.trail.worlds.length,7);
  assert.equal(s.trail.worlds[4].position,0);
  assert.equal(s.trail.worlds[4].tiles[0].reached,true);
  assert.equal(s.trail.worlds[4].tiles[1].reached,false);
  assert.equal((await req('POST','trail/claim',{world:4,tile:1},'player')).status,409,'an unreached tile cannot be claimed');
  assert.equal((await req('POST','trail/claim',{world:4,tile:0},'player')).status,400,'tile 0 is the start, not a reward');
  assert.equal((await req('POST','trail/claim',{world:9,tile:1},'player')).status,400,'unknown worlds are refused');
  assert.equal((await req('POST','trail/claim',{world:4,tile:1},'master')).status,403,'only the player claims');

  // One module practice in HS002 (world 4, The Skill Trials) walks one tile.
  assert.equal((await req('POST','practice',{course_id:'HS002',index:0},'player')).status,201);
  s=await state();
  assert.equal(s.trail.worlds[4].steps,1);
  assert.equal(s.trail.worlds[4].position,1);
  const ticketsBefore=s.casino.spins;
  const claim=await req('POST','trail/claim',{world:4,tile:1},'player');
  assert.equal(claim.status,200,JSON.stringify(claim.body));
  assert.equal(claim.body.tickets,3,'tile 1 pays three tickets');
  assert.equal(claim.body.crest,false);
  assert.equal((await state()).casino.spins,ticketsBefore+3,'the claim adds tickets to the machine');
  assert.equal((await req('POST','trail/claim',{world:4,tile:1},'player')).status,409,'a tile is claimed once');

  // A focus session on a course walks that course's world.
  assert.equal((await req('POST','focus',{preset:'sprint',course_id:'EL001'},'player')).status,201);
  s=await state();
  assert.equal(s.trail.worlds[0].steps,1,'the English world walks one tile for a course-linked focus');
  assert.equal(s.trail.worlds[4].steps,1,'the focus did not touch the Skill Trials');

  // Walk world 4 to the crest: five more HS002 modules (6), the course-linked focus (1) and the
  // accepted course (2) make nine steps — tile 9 is the crest.
  for(let i=1;i<6;i++)assert.equal((await req('POST','practice',{course_id:'HS002',index:i},'player')).status,201);
  assert.equal((await req('POST','focus',{preset:'sprint',course_id:'HS002'},'player')).status,201);
  const png=fs.readFileSync(path.join(ROOT,'public','icon-192.png')).toString('base64');
  const upload=await req('POST','evidence',{course_id:'HS002',status:'completed',grade:'92%',source:'portal_screenshot',file:png},'player');
  assert.equal(upload.status,201);
  assert.equal((await req('POST','evidence/review',{id:upload.body.id,decision:'accept'},'master')).status,200);
  s=await state();
  assert.equal(s.trail.worlds[4].steps,9,'six practices, one focus and an accepted course (two steps)');
  assert.equal(s.trail.worlds[4].position,9,'the token reaches the crest tile');

  // A scored quiz walks one more tile, and the token stops on the crest tile instead of
  // running past the board.
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const userId=db.prepare('SELECT user_id FROM players WHERE id=?').get(playerId).user_id;
  const payload=JSON.stringify({questions:[
    {question:'Q1',options:['a','b'],correctIndex:1,explanation:'e1'},
    {question:'Q2',options:['a','b'],correctIndex:0,explanation:'e2'},
    {question:'Q3',options:['a','b'],correctIndex:1,explanation:'e3'}
  ]});
  db.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created) VALUES(?,?,?,?,?,0,?)').run('trail-quiz',userId,'HS002',5,payload,new Date().toISOString());
  db.close();
  assert.equal((await req('POST','study/quiz/score',{quiz_id:'trail-quiz',answers:[1,0,1]},'player')).status,201);
  s=await state();
  assert.equal(s.trail.worlds[4].steps,10,'the scored quiz walks a tile');
  assert.equal(s.trail.worlds[4].position,9,'the token stops on the crest tile');

  // A review battle writes a synthetic `#review:<day>:battle` module row; the trail counts study
  // actions, so that refresh row must not walk a tile.
  const dbBattle=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  dbBattle.exec('PRAGMA busy_timeout=5000');
  dbBattle.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)').run('trail-battle-row',playerId,'module','HS002::4#review:2026-12-25:battle',0,0,'2026-12-22',new Date().toISOString());
  dbBattle.close();
  s=await state();
  assert.equal(s.trail.worlds[4].steps,10,'a review-battle refresh row walks no tile');

  const crest=await req('POST','trail/claim',{world:4,tile:9},'player');
  assert.equal(crest.status,200);
  assert.equal(crest.body.crest,true,'tile 9 is the world crest');
  assert.equal(crest.body.tickets,20);
  s=await state();
  assert.equal(s.trail.worlds[4].crestClaimed,true);
  assert.equal(s.trail.crests,1);
  assert.equal(s.album.crests[4].earned,true,'the crest lands in the album');
  assert.equal(s.album.crests[0].earned,false);
  assert.equal(s.album.stampsEarned,10,'the accepted course earns its stamp alongside the seeded credits');
  assert.equal(s.album.stamps.find(x=>x.courseId==='HS002').earned,true);
  assert.equal(s.album.totalStamps,28);
});
