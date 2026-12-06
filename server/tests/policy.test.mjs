import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';

// Blocker 2 in docs/PILOT_READINESS.md: an outside learner has to be shown the notice and
// agree to it before an account exists. The record names the version of the served text.
async function harness(t){
  const srv=await startServer(t,{prefix:'dq-policy-',env:{DQ_TEST:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{
      method,
      headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},
      body:payload===undefined?undefined:JSON.stringify(payload)
    });
    const set=r.headers.get('set-cookie');
    if(set)cookies[who]=set.split(';')[0];
    const text=await r.text();
    let body=text;
    try{body=JSON.parse(text)}catch{}
    return {status:r.status,body,type:r.headers.get('content-type')||''};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  return {tmp,base,req,invite};
}

test('registration is refused until the notice and terms are accepted',async t=>{
  const {req,invite}=await harness(t);

  const refused=await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password'},'player');
  assert.equal(refused.status,400);
  assert.match(refused.body.error,/privacy notice and terms/);

  const accepted=await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password',acceptPolicy:true},'player');
  assert.equal(accepted.status,201);

  const state=await req('GET','policy',undefined,'player');
  assert.equal(state.status,200);
  assert.equal(state.body.version,1);
  assert.equal(state.body.accepted,true);
  assert.equal(state.body.acceptedVersion,1);
  assert.equal(state.body.privacyPath,'/privacy');
  assert.equal(state.body.termsPath,'/terms');
  assert.ok(state.body.acceptedAt);
});

test('an existing account is asked again and can accept from the policy route',async t=>{
  const {tmp,req,invite}=await harness(t);
  assert.equal((await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password',acceptPolicy:true},'player')).status,201);

  // Stand in for a revision: the row the account accepted is gone, so the notice is unaccepted.
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  db.exec('DELETE FROM policy_acceptance');
  db.close();
  const before=await req('GET','policy',undefined,'player');
  assert.equal(before.body.accepted,false);
  assert.equal(before.body.acceptedVersion,null);

  const after=await req('POST','policy/accept',{},'player');
  assert.equal(after.status,200);
  assert.equal(after.body.accepted,true);
  assert.equal(after.body.version,1);
});

test('the notice and terms are public pages with the acceptance wording',async t=>{
  const {base}=await harness(t);

  for(const [route,needle] of [['privacy','Privacy notice'],['terms','Terms of use']]){
    // Served outside /api on purpose: a learner has to be able to read it before signing up.
    const page=await fetch(base+'/'+route);
    const body=await page.text();
    assert.equal(page.status,200,route);
    assert.match(page.headers.get('content-type')||'',/text\/html/);
    assert.match(body,new RegExp(needle,'i'));
    assert.match(body,/version 1/i);
  }
  const privacy=await (await fetch(base+'/privacy')).text();
  assert.match(privacy,/not affiliated/i);
  assert.match(privacy,/chad@pixelated\.love/);
  assert.match(privacy,/href="\/terms"/);
});

test('bootstrap carries the policy block for every client',async t=>{
  const {req,invite}=await harness(t);
  assert.equal((await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password',acceptPolicy:true},'player')).status,201);

  const boot=await req('GET','bootstrap',undefined,'player');
  assert.equal(boot.body.policy.version,1);
  assert.equal(boot.body.policy.accepted,true);
});
