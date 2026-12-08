// Password rotation (DIP-171): the learner's self-service change and the operator's
// offline reset. Both must land in the API's scrypt format and revoke sessions;
// the operator path is exercised by running deployment/gcp/dq-ops.py against this
// test's temp database (DQ_DATA_DIR), so the hash exchange is proven through the
// real API rather than by string comparison.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT,waitFor} from './testkit.mjs';

const OLD_PASSWORD='old-password-0123';
const NEW_PASSWORD='new-password-0123';
const DQ_OPS=join(ROOT,'..','deployment','gcp','dq-ops.py');

// One server on a fresh temp database per test; startServer registers the
// cleanup (kill + dir removal) for us.
async function boot(t){
  const srv=await startServer(t,{prefix:'dq-password-'});
  const base=srv.base+'/api/';
  // One cookie jar per handle; a handle is a single logged-in device.
  const jar={};
  async function call(path,{method='GET',handle,payload}={}){
    const res=await fetch(base+path,{
      method,
      headers:{'content-type':'application/json',...(handle&&jar[handle]?{cookie:jar[handle]}:{})},
      body:payload===undefined?undefined:JSON.stringify(payload),
    });
    const setCookie=res.headers.get('set-cookie');
    if(setCookie&&handle)jar[handle]=setCookie.split(';')[0];
    let body=null;
    try{body=await res.json()}catch{}
    return {status:res.status,body};
  }
  return {srv,base,jar,call};
}

// setup (master) + invite + register (player) gives us the two accounts the
// password routes assume; the player is the only role that may rotate.
async function seed(a){
  const {call}=a;
  assert.equal((await call('setup',{method:'POST',handle:'master',payload:{username:'master',password:'master-password-01'}})).status,201);
  const {invite}=(await call('invite',{method:'POST',handle:'master',payload:{}})).body;
  const reg=await call('register',{method:'POST',handle:'player',payload:{acceptPolicy:true,username:'tailer',name:'Test adventurer',password:OLD_PASSWORD,invite}});
  assert.equal(reg.status,201,JSON.stringify(reg.body));
  // The route answers inside its transaction, so the committed row can land a
  // tick after the response on a slow runner; wait for it rather than racing it.
  await waitFor(()=>{const db=new DatabaseSync(join(a.srv.tmp,'quest.sqlite'),{readOnly:true});try{return db.prepare('SELECT 1 FROM users WHERE username=?').get('tailer')?true:null}finally{db.close()}},'registered user row');
}

function userHash(dataDir,username){
  const db=new DatabaseSync(join(dataDir,'quest.sqlite'),{readOnly:true});
  try{
    const row=db.prepare('SELECT hash FROM users WHERE username=?').get(username);
    if(!row)throw new Error(`no users row for ${username} in ${dataDir}`);
    return row.hash;
  }finally{db.close()}
}

test('a correct password change rehashes, revokes other sessions, and keeps the current one', async t => {
  const app=await boot(t);await seed(app);
  // A second login creates the other session that a rotation must kill.
  assert.equal((await app.call('login',{method:'POST',handle:'device2',payload:{username:'tailer',password:OLD_PASSWORD}})).status,200);
  const before=userHash(app.srv.tmp,'tailer');
  const changed=await app.call('password',{method:'POST',handle:'player',payload:{current:OLD_PASSWORD,new:NEW_PASSWORD}});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal((await app.call('password',{method:'POST',handle:'player',payload:{current:OLD_PASSWORD,new:NEW_PASSWORD}})).status,403,'the old current password no longer verifies');
  const after=await waitFor(()=>{const h=userHash(app.srv.tmp,'tailer');return h!==before?h:null},'rehashed password');
  assert.notEqual(after,before,'the stored hash was replaced');
  const [salt,digest]=String(after).split(':');
  assert.equal(salt.length,32,'the new hash keeps the 16-byte-hex salt');
  assert.equal(digest.length,128,'the new hash keeps the 64-byte-hex scrypt digest');
  assert.equal((await app.call('state',{handle:'player'})).status,200,'the rotating device stays signed in');
  assert.equal((await app.call('state',{handle:'device2'})).status,401,'the other session was revoked');
  assert.equal((await app.call('login',{method:'POST',handle:'old',payload:{username:'tailer',password:OLD_PASSWORD}})).status,401,'the old password no longer logs in');
  assert.equal((await app.call('login',{method:'POST',handle:'new',payload:{username:'tailer',password:NEW_PASSWORD}})).status,200,'the new password logs in');
});

test('a wrong current password returns 403 and changes nothing', async t => {
  const app=await boot(t);await seed(app);
  assert.equal((await app.call('login',{method:'POST',handle:'device2',payload:{username:'tailer',password:OLD_PASSWORD}})).status,200);
  const before=userHash(app.srv.tmp,'tailer');
  const denied=await app.call('password',{method:'POST',handle:'player',payload:{current:'wrong-password-012',new:NEW_PASSWORD}});
  assert.equal(denied.status,403,'the wrong current password is refused');
  assert.equal(denied.body.error,'Password does not match');
  assert.equal(userHash(app.srv.tmp,'tailer'),before,'the stored hash is untouched');
  assert.equal((await app.call('state',{handle:'player'})).status,200,'the caller keeps the session');
  assert.equal((await app.call('state',{handle:'device2'})).status,200,'the other session is untouched');
  assert.equal((await app.call('login',{method:'POST',handle:'still',payload:{username:'tailer',password:OLD_PASSWORD}})).status,200,'the old password still logs in');
});

test('a new password that fails validation is refused', async t => {
  const app=await boot(t);await seed(app);
  const before=userHash(app.srv.tmp,'tailer');
  for(const bad of ['short','','x'.repeat(11),12345]){
    const denied=await app.call('password',{method:'POST',handle:'player',payload:{current:OLD_PASSWORD,new:bad}});
    assert.equal(denied.status,400,`new password ${JSON.stringify(bad)} refused: ${JSON.stringify(denied.body)}`);
  }
  assert.equal(userHash(app.srv.tmp,'tailer'),before,'the stored hash is untouched');
  assert.equal((await app.call('login',{method:'POST',handle:'still',payload:{username:'tailer',password:OLD_PASSWORD}})).status,200,'the old password still logs in');
  // The registration rules apply: 12 characters passes, and the change succeeds.
  assert.equal((await app.call('password',{method:'POST',handle:'player',payload:{current:OLD_PASSWORD,new:'x'.repeat(12)}})).status,200);
});

test('the operator reset rehashes in the API format and revokes every session', async t => {
  const app=await boot(t);await seed(app);
  assert.equal((await app.call('login',{method:'POST',handle:'device2',payload:{username:'tailer',password:OLD_PASSWORD}})).status,200);
  const stateDir=join(app.srv.tmp,'ops-state');
  mkdirSync(stateDir,{recursive:true});
  const env={...process.env,DQ_DATA_DIR:app.srv.tmp,DQ_OPS_STATE_DIR:stateDir};
  const result=spawnSync('python3',[DQ_OPS,'password-reset','tailer',NEW_PASSWORD],{encoding:'utf8',env});
  assert.equal(result.status,0,`dq-ops.py failed: ${result.stdout}\n${result.stderr}`);
  const summary=JSON.parse(result.stdout);
  assert.equal(summary.ok,true);
  assert.equal(summary.username,'tailer');
  assert.equal(summary.role,'player');
  assert.equal(summary.sessions_revoked,2,'both sessions were revoked');
  assert.ok(!result.stdout.includes(NEW_PASSWORD),'the new password never appears in the output');
  const audit=JSON.parse(readFileSync(join(stateDir,'password_resets.json'),'utf8'));
  assert.equal(audit.length,1);
  assert.equal(audit[0].username,'tailer');
  assert.equal(audit[0].sessions_revoked,2);
  assert.match(audit[0].at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal((await app.call('state',{handle:'player'})).status,401,'the first session was revoked');
  assert.equal((await app.call('state',{handle:'device2'})).status,401,'the second session was revoked');
  assert.equal((await app.call('login',{method:'POST',handle:'old',payload:{username:'tailer',password:OLD_PASSWORD}})).status,401,'the old password no longer logs in');
  assert.equal((await app.call('login',{method:'POST',handle:'new',payload:{username:'tailer',password:NEW_PASSWORD}})).status,200,'the operator-set password logs in through the API');
  // The audit ledger is append-only across resets.
  const again=spawnSync('python3',[DQ_OPS,'password-reset','tailer',OLD_PASSWORD],{encoding:'utf8',env});
  assert.equal(again.status,0,again.stdout+again.stderr);
  assert.equal(JSON.parse(readFileSync(join(stateDir,'password_resets.json'),'utf8')).length,2,'the reset appended a second record');
  // An unknown username fails without touching anything.
  const missing=spawnSync('python3',[DQ_OPS,'password-reset','nobody',NEW_PASSWORD],{encoding:'utf8',env});
  assert.equal(missing.status,4,`unknown user must fail: ${missing.stdout}`);
  assert.equal(JSON.parse(missing.stdout).ok,false);
  assert.equal(JSON.parse(readFileSync(join(stateDir,'password_resets.json'),'utf8')).length,2,'a refused reset writes no audit record');
});
