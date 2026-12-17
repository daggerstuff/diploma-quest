// Two-step sign-in (DIP-175): enrollment, the login challenge, single-use recovery codes,
// replay refusal, disabling, the operator reset and what the export must not carry. The
// codes come from server/mfa.mjs, the same RFC 6238 implementation the server verifies
// with, so a broken time step or base32 alphabet fails here rather than in an app.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT,waitFor} from './testkit.mjs';
import {totp,stepFor,formatRecovery,base32Encode} from '../mfa.mjs';

const PASSWORD='mfa-password-0123';
const DQ_OPS=join(ROOT,'..','deployment','gcp','dq-ops.py');

async function boot(t){
  const srv=await startServer(t,{prefix:'dq-mfa-'});
  const base=srv.base+'/api/';
  const jar={};
  async function call(path,{method='GET',handle,payload,headers={}}={}){
    const res=await fetch(base+path,{
      method,
      headers:{'content-type':'application/json',...(handle&&jar[handle]?{cookie:jar[handle]}:{}),...headers},
      body:payload===undefined?undefined:JSON.stringify(payload),
    });
    const setCookie=res.headers.get('set-cookie');
    if(setCookie&&handle)jar[handle]=setCookie.split(';')[0];
    let body=null;
    try{body=await res.json()}catch{}
    return {status:res.status,body,headers:res.headers};
  }
  return {srv,base,jar,call};
}

async function seed(app){
  const {call}=app;
  assert.equal((await call('setup',{method:'POST',handle:'master',payload:{username:'master',password:'master-password-01'}})).status,201);
  const {invite}=(await call('invite',{method:'POST',handle:'master',payload:{}})).body;
  const reg=await call('register',{method:'POST',handle:'player',payload:{acceptPolicy:true,username:'tailer',name:'Test adventurer',password:PASSWORD,invite}});
  assert.equal(reg.status,201,JSON.stringify(reg.body));
  await waitFor(()=>{const db=new DatabaseSync(join(app.srv.tmp,'quest.sqlite'),{readOnly:true});try{return db.prepare('SELECT 1 FROM users WHERE username=?').get('tailer')?true:null}finally{db.close()}},'registered user row');
}

// Enrolls the player and returns the confirmed secret plus its recovery codes.
async function enable(app){
  const enroll=await app.call('mfa/enroll',{method:'POST',handle:'player',payload:{password:PASSWORD}});
  assert.equal(enroll.status,200,JSON.stringify(enroll.body));
  const confirm=await app.call('mfa/confirm',{method:'POST',handle:'player',payload:{code:totp(enroll.body.secret)}});
  assert.equal(confirm.status,200,JSON.stringify(confirm.body));
  return {secret:enroll.body.secret,otpauth:enroll.body.otpauth,recoveryCodes:confirm.body.recoveryCodes};
}

function rows(dataDir,sql,...params){
  const db=new DatabaseSync(join(dataDir,'quest.sqlite'),{readOnly:true});
  try{return db.prepare(sql).all(...params)}finally{db.close()}
}

test('enrolling needs the current password and confirming returns recovery codes once', async t => {
  const app=await boot(t);await seed(app);
  assert.equal((await app.call('mfa/enroll',{method:'POST',handle:'player',payload:{password:'wrong-password-01'}})).status,403,'a wrong password cannot start enrollment');
  assert.equal((await app.call('mfa/confirm',{method:'POST',handle:'player',payload:{code:'123456'}})).status,409,'confirming without an enrollment is refused');
  const {secret,otpauth,recoveryCodes}=await enable(app);
  assert.match(secret,/^[A-Z2-7]{32}$/,'the secret is 32 base32 characters');
  assert.match(otpauth,/^otpauth:\/\/totp\/Diploma%20Quest:tailer\?secret=[A-Z2-7]{32}&issuer=/,'the URI an authenticator scans');
  assert.equal(recoveryCodes.length,10,'ten recovery codes are issued');
  assert.ok(recoveryCodes.every(code=>/^[A-Z2-7]{5}-[A-Z2-7]{5}$/.test(code)),'each code is two groups of five');
  const stored=rows(app.srv.tmp,'SELECT code_hash,used FROM mfa_recovery');
  assert.equal(stored.length,10,'all ten are stored');
  assert.ok(stored.every(row=>row.used===null&&/^[0-9a-f]{64}$/.test(row.code_hash)),'stored only as unused SHA-256 hashes');
  const state=await app.call('bootstrap',{handle:'player'});
  assert.equal(state.body.user.mfa.enabled,true,'bootstrap reports the factor as on');
  assert.equal(state.body.user.mfa.recoveryRemaining,10);
  assert.equal((await app.call('mfa/enroll',{method:'POST',handle:'player',payload:{password:PASSWORD}})).status,409,'enrolling twice is refused');
});

test('a two-step login stops at a challenge and only a valid code issues the session', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  const login=await app.call('login',{method:'POST',handle:'device2',payload:{username:'tailer',password:PASSWORD}});
  assert.equal(login.status,200,JSON.stringify(login.body));
  assert.equal(login.body.mfaRequired,true,'the password alone does not sign in');
  assert.ok(login.body.challenge,'a challenge token comes back');
  assert.equal(app.jar.device2,undefined,'no session cookie was issued');
  assert.equal((await app.call('state',{handle:'device2'})).status,401,'the challenge is not a session');
  const wrong=await app.call('login/mfa',{method:'POST',handle:'device2',payload:{challenge:login.body.challenge,code:'000000'}});
  assert.equal(wrong.status,401,'a wrong code is refused');
  const good=await app.call('login/mfa',{method:'POST',handle:'device2',payload:{challenge:login.body.challenge,code:totp(secret)}});
  assert.equal(good.status,200,JSON.stringify(good.body));
  assert.equal((await app.call('state',{handle:'device2'})).status,200,'the code completes the sign-in');
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'other',payload:{challenge:login.body.challenge,code:totp(secret)}})).status,401,'a used challenge cannot sign in twice');
});

test('a code that already signed in cannot be replayed', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  const code=totp(secret);
  const first=await app.call('login',{method:'POST',handle:'d1',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d1',payload:{challenge:first.body.challenge,code}})).status,200);
  const second=await app.call('login',{method:'POST',handle:'d2',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d2',payload:{challenge:second.body.challenge,code}})).status,401,'the same code cannot sign a second device in');
  const later=totp(secret,{time:Date.now()+30000});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d3',payload:{challenge:second.body.challenge,code:later}})).status,200,'a fresh code still works');
});

test('a recovery code signs in exactly once and the remaining count drops', async t => {
  const app=await boot(t);await seed(app);
  const {secret,recoveryCodes}=await enable(app);
  const first=await app.call('login',{method:'POST',handle:'r1',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'r1',payload:{challenge:first.body.challenge,code:recoveryCodes[0]}})).status,200,'a recovery code signs in');
  assert.equal((await app.call('bootstrap',{handle:'r1'})).body.user.mfa.recoveryRemaining,9,'one code is spent');
  const second=await app.call('login',{method:'POST',handle:'r2',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'r2',payload:{challenge:second.body.challenge,code:recoveryCodes[0]}})).status,401,'a spent recovery code is refused');
  const normalized=recoveryCodes[1].replace('-','').toLowerCase();
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'r2',payload:{challenge:second.body.challenge,code:normalized}})).status,200,'a code typed without its dash still works');
  assert.ok(secret.length===32);
});

test('five wrong codes burn the challenge', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  const login=await app.call('login',{method:'POST',handle:'d1',payload:{username:'tailer',password:PASSWORD}});
  for(let attempt=1;attempt<=5;attempt++){
    assert.equal((await app.call('login/mfa',{method:'POST',handle:'d1',payload:{challenge:login.body.challenge,code:'000000'}})).status,401,`attempt ${attempt} is refused`);
  }
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d1',payload:{challenge:login.body.challenge,code:totp(secret)}})).status,401,'the challenge is dead even for the right code');
  assert.equal(rows(app.srv.tmp,'SELECT 1 FROM mfa_challenges').length,0,'the challenge row is gone');
});

test('disabling needs the password and a code, and signs out every other device', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  assert.equal((await app.call('login',{method:'POST',handle:'device2',payload:{username:'tailer',password:PASSWORD}})).status,200);
  const second=await app.call('login',{method:'POST',handle:'device3',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'device3',payload:{challenge:second.body.challenge,code:totp(secret)}})).status,200);
  assert.equal((await app.call('mfa/disable',{method:'POST',handle:'player',payload:{password:'wrong-password-01',code:totp(secret)}})).status,403,'a wrong password cannot disable');
  assert.equal((await app.call('mfa/disable',{method:'POST',handle:'player',payload:{password:PASSWORD,code:'000000'}})).status,400,'a wrong code cannot disable');
  // The step device3 just signed in with is spent, so disabling needs the next one.
  const fresh=totp(secret,{time:Date.now()+30000});
  const disabled=await app.call('mfa/disable',{method:'POST',handle:'player',payload:{password:PASSWORD,code:fresh}});
  assert.equal(disabled.status,200,JSON.stringify(disabled.body));
  assert.equal((await app.call('state',{handle:'player'})).status,200,'the device that disabled it stays signed in');
  assert.equal((await app.call('state',{handle:'device3'})).status,401,'the other device was signed out');
  assert.equal((await app.call('bootstrap',{handle:'player'})).body.user.mfa.enabled,false);
  const plain=await app.call('login',{method:'POST',handle:'fresh',payload:{username:'tailer',password:PASSWORD}});
  assert.equal(plain.body.mfaRequired,undefined,'login is single-step again');
  assert.equal((await app.call('state',{handle:'fresh'})).status,200);
});

test('the operator reset clears the factor, every session and leaves an audit record', async t => {
  const app=await boot(t);await seed(app);
  await enable(app);
  const stateDir=join(app.srv.tmp,'ops-state');
  mkdirSync(stateDir,{recursive:true});
  const env={...process.env,DQ_DATA_DIR:app.srv.tmp,DQ_OPS_STATE_DIR:stateDir};
  const result=spawnSync('python3',[DQ_OPS,'mfa-reset','tailer'],{encoding:'utf8',env});
  assert.equal(result.status,0,`dq-ops.py failed: ${result.stdout}\n${result.stderr}`);
  const summary=JSON.parse(result.stdout);
  assert.equal(summary.ok,true);
  assert.equal(summary.username,'tailer');
  assert.equal(summary.cleared.mfa_secrets,1,'the secret row was cleared');
  assert.equal(summary.sessions_revoked,1,'the signed-in device was revoked');
  const audit=JSON.parse(readFileSync(join(stateDir,'mfa_resets.json'),'utf8'));
  assert.equal(audit.length,1);
  assert.match(audit[0].at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal((await app.call('state',{handle:'player'})).status,401,'the old session is gone');
  const login=await app.call('login',{method:'POST',handle:'back',payload:{username:'tailer',password:PASSWORD}});
  assert.equal(login.body.mfaRequired,undefined,'the password signs in again');
  assert.equal((await app.call('state',{handle:'back'})).status,200);
  const missing=spawnSync('python3',[DQ_OPS,'mfa-reset','nobody'],{encoding:'utf8',env});
  assert.equal(missing.status,4,'an unknown user fails');
  assert.equal(JSON.parse(readFileSync(join(stateDir,'mfa_resets.json'),'utf8')).length,1,'a refused reset writes no audit record');
});

test('the account export never carries the secret, the code hashes or a challenge', async t => {
  const app=await boot(t);await seed(app);
  const {secret,recoveryCodes}=await enable(app);
  const login=await app.call('login',{method:'POST',handle:'d2',payload:{username:'tailer',password:PASSWORD}});
  assert.ok(login.body.challenge);
  const res=await fetch(app.base+'export',{headers:{cookie:app.jar.player}});
  assert.equal(res.status,200);
  const bytes=Buffer.from(await res.arrayBuffer());
  const text=bytes.toString('latin1');
  assert.ok(!text.includes(secret),'the TOTP secret is not in the archive');
  assert.ok(!text.includes(recoveryCodes[0].replace('-','')),'no recovery code is in the archive');
  assert.ok(!text.includes(login.body.challenge),'the live challenge is not in the archive');
});

test('deleting the account removes the second factor with it', async t => {
  const app=await boot(t);await seed(app);
  await enable(app);
  const deleted=await app.call('account',{method:'DELETE',handle:'player',payload:{confirm:'DELETE',password:PASSWORD}});
  assert.equal(deleted.status,200,JSON.stringify(deleted.body));
  assert.equal(rows(app.srv.tmp,'SELECT 1 FROM mfa_secrets').length,0,'the secret row is purged');
  assert.equal(rows(app.srv.tmp,'SELECT 1 FROM mfa_recovery').length,0,'the recovery codes are purged');
});

test('the TOTP matches the published RFC 6238 SHA-1 vectors', () => {
  // The RFC's test key is the ASCII string 12345678901234567890, and its table uses 8 digits.
  // These expected codes come from the RFC, not from this implementation.
  const key = base32Encode(Buffer.from('12345678901234567890'));
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  for (const [seconds, expected] of vectors) {
    assert.equal(totp(key, {time: seconds * 1000, digits: 8}), expected, `T=${seconds}`);
  }
});

test('a code that signed in cannot be replayed to turn the factor off', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  const code=totp(secret);
  const login=await app.call('login',{method:'POST',handle:'d1',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d1',payload:{challenge:login.body.challenge,code}})).status,200);
  const replayed=await app.call('mfa/disable',{method:'POST',handle:'d1',payload:{password:PASSWORD,code}});
  assert.equal(replayed.status,400,'a used code cannot downgrade the account');
  assert.equal((await app.call('bootstrap',{handle:'d1'})).body.user.mfa.enabled,true,'the factor is still on');
  const fresh=totp(secret,{time:Date.now()+30000});
  assert.equal((await app.call('mfa/disable',{method:'POST',handle:'d1',payload:{password:PASSWORD,code:fresh}})).status,200,'a later code turns it off');
});

test('changing the password kills a challenge issued before the change', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  const login=await app.call('login',{method:'POST',handle:'d1',payload:{username:'tailer',password:PASSWORD}});
  assert.ok(login.body.challenge);
  const changed=await app.call('password',{method:'POST',handle:'player',payload:{current:PASSWORD,new:'mfa-password-4567'}});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'d1',payload:{challenge:login.body.challenge,code:totp(secret)}})).status,401,'the old challenge is dead');
});

test('the time step is the 30-second window an authenticator uses', async t => {
  const app=await boot(t);await seed(app);
  const {secret}=await enable(app);
  assert.equal(stepFor(0),0);
  assert.equal(stepFor(29999),0);
  assert.equal(stepFor(30000),1);
  const previousStepCode=totp(secret,{time:Date.now()-30000});
  const login=await app.call('login',{method:'POST',handle:'drift',payload:{username:'tailer',password:PASSWORD}});
  assert.equal((await app.call('login/mfa',{method:'POST',handle:'drift',payload:{challenge:login.body.challenge,code:previousStepCode}})).status,200,'one step of clock drift is tolerated');
  assert.equal(formatRecovery('ABCDEFGHIJ'),'ABCDE-FGHIJ');
});
