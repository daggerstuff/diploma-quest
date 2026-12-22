import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT} from './testkit.mjs';

async function harness(t){
  const srv=await startServer(t,{prefix:'dq-evidence-flex-'});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  return {tmp,req};
}
function backdate(tmp,minutes){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');d.prepare('UPDATE focus_sessions SET started=?, ends_at=?').run(new Date(Date.now()-minutes*60000).toISOString(),new Date(Date.now()-1000).toISOString());d.close()}

test('focus plots: cancel withers, completion grows, offline focus grows nothing',async t=>{
  const {tmp,req}=await harness(t);
  const cancelled=await req('POST','focus/start',{preset:'sprint'},'player');
  assert.equal(cancelled.status,201);
  assert.equal((await req('POST','focus/cancel',{sessionId:cancelled.body.sessionId},'player')).status,200);
  let state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.focusPlots.withered,1,'a cancelled session leaves a withered plot');
  assert.equal(state.focusPlots.grown,0);
  assert.equal(state.focusPlots.plots.at(-1).kind,'withered');
  assert.equal(state.focusPlots.plots.at(-1).preset,'sprint');

  // The labelled offline path pays XP but is self-reported, so it grows no plot.
  assert.equal((await req('POST','focus',{},'player')).status,201);
  state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.focusPlots.withered,1,'self-reported focus grows no plot');

  const start=await req('POST','focus/start',{preset:'classic',course_id:'HS002'},'player');
  assert.equal(start.status,201);
  backdate(tmp,25);
  assert.equal((await req('POST','focus/complete',{sessionId:start.body.sessionId},'player')).status,201);
  state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.focusPlots.grown,1,'a server-clocked completion grows a plot');
  assert.equal(state.focusPlots.plots.at(-1).kind,'grown');
  assert.equal(state.focusPlots.plots.at(-1).courseId,'HS002','the plot remembers its course');
});

test('an abandoned session withers when a new one replaces it',async t=>{
  const {tmp,req}=await harness(t);
  const first=await req('POST','focus/start',{preset:'classic'},'player');
  assert.equal(first.status,201);
  backdate(tmp,30);
  const second=await req('POST','focus/start',{preset:'sprint'},'player');
  assert.equal(second.status,201,'an expired session frees the timer');
  backdate(tmp,15);
  assert.equal((await req('POST','focus/complete',{sessionId:second.body.sessionId},'player')).status,201);
  const state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.focusPlots.withered,1,'the abandoned block left a withered plot');
  assert.equal(state.focusPlots.grown,1);
  assert.deepEqual(state.focusPlots.plots.map(p=>p.kind),['withered','grown'],'plots stay in order');
});

test('proof portfolio traces verified XP to the stored artifact and audit',async t=>{
  const {req}=await harness(t);
  assert.equal((await req('GET','proof',undefined,'player')).status,403,'the portfolio is Game Master only');
  let proof=(await req('GET','proof',undefined,'master')).body;
  assert.deepEqual(proof.courses,[]);
  assert.equal(proof.totalXp,0);

  const png=fs.readFileSync(path.join(ROOT,'public','icon-192.png'));
  const upload=await req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:png.toString('base64')},'player');
  assert.equal(upload.status,201);
  assert.equal((await req('POST','evidence/review',{id:upload.body.id,decision:'accept'},'master')).status,200);

  proof=(await req('GET','proof',undefined,'master')).body;
  assert.equal(proof.courses.length,1);
  const course=proof.courses[0];
  assert.equal(course.courseId,'HS002');
  assert.equal(course.xp,250,'the portfolio reports the XP the course grant actually paid');
  assert.equal(course.evidenceId,upload.body.id,'the grant traces to the evidence row');
  assert.equal(course.sha256,createHash('sha256').update(png).digest('hex'),'the artifact hash matches the uploaded bytes');
  assert.equal(course.state,'accepted');
  assert.equal(course.verdict,'accept_recommended');
  assert.ok(Array.isArray(course.flags));
  assert.equal(proof.totalXp,250);

  const bootstrap=(await req('GET','state',undefined,'master')).body;
  assert.equal(bootstrap.proof.courses.length,1,'the portfolio rides bootstrap for the Game Master');
  const playerState=(await req('GET','state',undefined,'player')).body;
  assert.equal(playerState.proof,null,'players do not see the portfolio payload');
});

test('a resubmission surfaces the prior audit so the learner knows what to fix',async t=>{
  const {req}=await harness(t);
  const fakePng=Buffer.alloc(45);
  fs.readFileSync(path.join(ROOT,'public','icon-192.png')).subarray(0,8).copy(fakePng,0);
  fakePng.write('IEND',37,'latin1');
  const bad=await req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:fakePng.toString('base64')},'player');
  assert.equal(bad.status,201);
  assert.equal(bad.body.audit.verdict,'reject_recommended');
  assert.equal(bad.body.priorAudit,null,'the first upload has no prior audit');

  const jpeg=fs.readFileSync(path.join(ROOT,'..','docs','quest_to_the_cap_cover.jpg'));
  const second=await req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:jpeg.toString('base64')},'player');
  assert.equal(second.status,201);
  assert.ok(second.body.priorAudit,'the resubmission carries the earlier audit');
  assert.equal(second.body.priorAudit.verdict,'reject_recommended');
  assert.ok(second.body.priorAudit.flags.includes('image_truncated_or_invalid'));
  assert.match(second.body.priorAudit.notes,/flagged/);

  const png=fs.readFileSync(path.join(ROOT,'public','icon-192.png'));
  const third=await req('POST','evidence',{course_id:'HS002',status:'completed',grade:'90%',source:'portal_screenshot',file:png.toString('base64')},'player');
  assert.equal(third.status,201);
  assert.equal(third.body.priorAudit,null,'a clean prior audit stays quiet');
});
