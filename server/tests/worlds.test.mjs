import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startServer,ROOT} from './testkit.mjs';

test('sealed worlds refuse study actions until verified credits open them',async t=>{
  const srv=await startServer(t,{prefix:'dq-worlds-'});
  const {base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);

  // A fresh learner has no verified credits: sealed-world study routes refuse before any
  // model call or ledger write.
  for(const [route,payload] of [
    ['practice',{course_id:'HS002',index:0}],
    ['focus',{preset:'sprint',course_id:'HS002'}],
    ['focus/start',{preset:'sprint',course_id:'HS002'}],
    ['study/quiz',{course_id:'HS002',index:0}],
    ['study/explain',{course_id:'HS002',index:0}],
  ]){
    const r=await req('POST',route,payload,'player');
    assert.equal(r.status,403,`${route} refuses a sealed world`);
    assert.match(r.body.error,/The Skill Trials is sealed until 12 verified credits/);
  }

  // Worlds 0 and 6 stay open.
  assert.equal((await req('POST','practice',{course_id:'EL001',index:0},'player')).status,201);
  assert.equal((await req('POST','focus',{preset:'sprint',course_id:'EL001'},'player')).status,201);
  assert.equal((await req('POST','focus',{preset:'sprint',course_id:'ELEC'},'player')).status,201,'world 6 stays open');

  // Earning three verified credits from world-1 courses opens the Number Forge; the next
  // world (gate 6) remains sealed.
  const png=fs.readFileSync(path.join(ROOT,'public','icon-192.png')).toString('base64');
  for(const course_id of ['MT001','MT002','MT003','MT004']){
    const upload=await req('POST','evidence',{course_id,status:'completed',grade:'90%',source:'portal_screenshot',file:png},'player');
    assert.equal(upload.status,201,`upload ${course_id}`);
    assert.equal((await req('POST','evidence/review',{id:upload.body.id,decision:'accept'},'master')).status,200,`accept ${course_id}`);
  }
  const credits=(await req('GET','state',undefined,'player')).body.player.credits;
  assert.equal(credits,3,'four world-1 courses total three verified credits');
  assert.equal((await req('POST','practice',{course_id:'MT001',index:0},'player')).status,201,'world 1 opens at 3 credits');
  const stillSealed=await req('POST','practice',{course_id:'SN001',index:0},'player');
  assert.equal(stillSealed.status,403,'world 2 waits for 6 credits');
  assert.match(stillSealed.body.error,/The Discovery Wilds is sealed until 6 verified credits/);
});
