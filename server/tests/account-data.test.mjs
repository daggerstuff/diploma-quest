import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';

// Blocker 1 in docs/PILOT_READINESS.md: a learner can take their data and close the account
// without the operator running SQL. The export is a store-only zip, so the test reads the
// manifest straight out of the archive instead of trusting a header.
async function harness(t){
  const srv=await startServer(t,{prefix:'dq-account-data-',env:{DQ_TEST:'0'}});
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
    return {status:r.status,body,headers:r.headers};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password',acceptPolicy:true},'player')).status,201);
  return {tmp,base,req,cookies};
}

// Read one stored entry out of a store-only zip: local header, then name, then data.
function entry(zip,name){
  let at=0;
  while(at+30<=zip.length&&zip.readUInt32LE(at)===0x04034b50){
    const size=zip.readUInt32LE(at+18),nameLen=zip.readUInt16LE(at+26),extraLen=zip.readUInt16LE(at+28);
    const start=at+30+nameLen+extraLen;
    const entryName=zip.subarray(at+30,at+30+nameLen).toString('utf8');
    if(entryName===name)return zip.subarray(start,start+size);
    at=start+size;
  }
  return null;
}

test('the export is a zip with the learner manifest and their evidence bytes',async t=>{
  const {tmp,base,req,cookies}=await harness(t);
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  // The registration committed through the server's own connection; on a slow runner the
  // row can still be behind, so wait for it instead of assuming.
  const player=await waitFor(()=>db.prepare('SELECT id FROM players').get(),'the player row');
  const now=new Date().toISOString();
  db.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run('led1',player.id,'earn',5,0,'detail',now);
  db.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)').run('act1',player.id,'practice','ref1',10,5,'2026-W49',now);
  db.prepare('INSERT INTO study_notes VALUES(?,?,?,?,?,?,?,?)').run('note1',player.id,'HS001','Module','prompt','response','ask',now);
  const bytes=Buffer.from('%PDF-1.4 export fixture');
  fs.writeFileSync(path.join(tmp,'evidence','exp1.pdf'),bytes);
  db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('exp1',player.id,'HS001','completed','90%','portal','exp1.pdf','abc','pending',null,null,now);
  db.prepare('INSERT INTO evidence_bytes VALUES(?,?,?)').run('exp1',player.id,bytes.length);
  db.close();

  assert.equal((await fetch(base+'/api/export')).status,401,'export needs a session');

  const res=await fetch(base+'/api/export',{headers:{Cookie:cookies.player}});
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-type')||'',/application\/zip/);
  assert.match(res.headers.get('content-disposition')||'',/attachment/);
  const zip=Buffer.from(await res.arrayBuffer());
  assert.equal(zip.readUInt32LE(0),0x04034b50,'zip local header');
  assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50,'zip end of central directory');

  const manifest=JSON.parse(entry(zip,'export.json').toString('utf8'));
  assert.equal(manifest.format,'diploma-quest-export');
  assert.equal(manifest.user.username,'tailer');
  assert.equal(manifest.ledger[0].detail,'detail');
  assert.equal(manifest.activity[0].kind,'practice');
  assert.equal(manifest.studyNotes[0].module_name,'Module');
  assert.equal(manifest.evidence[0].id,'exp1');
  assert.ok(manifest.policy.accepted);

  const file=entry(zip,'evidence/exp1.pdf');
  assert.ok(file,'evidence file is in the archive');
  assert.equal(file.toString(),'%PDF-1.4 export fixture');

  // The master has no player row, so the export is not theirs to take.
  assert.equal((await req('GET','export',undefined,'master')).status,403);
});

test('deleting the account needs the password and the typed word, then removes everything',async t=>{
  const {tmp,req}=await harness(t);
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const player=await waitFor(()=>db.prepare('SELECT id FROM players').get(),'the player row');
  const playerUser=await waitFor(()=>db.prepare("SELECT id FROM users WHERE username='tailer'").get(),'the learner account');
  const now=new Date().toISOString();
  db.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)').run('led1',player.id,'earn',5,0,'detail',now);
  fs.writeFileSync(path.join(tmp,'evidence','del1.pdf'),'bytes');
  db.prepare('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('del1',player.id,'HS001','completed','90%','portal','del1.pdf','abc','pending',null,null,now);
  db.prepare('INSERT INTO evidence_bytes VALUES(?,?,?)').run('del1',player.id,5);
  db.close();

  assert.equal((await req('DELETE','account',{confirm:'DELETE'},'player')).status,403,'password required');
  assert.equal((await req('DELETE','account',{password:'player-strong-password',confirm:'yes'},'player')).status,400,'typed word required');
  assert.equal((await req('DELETE','account',{password:'not-the-password',confirm:'DELETE'},'player')).status,403,'wrong password');

  const gone=await req('DELETE','account',{password:'player-strong-password',confirm:'DELETE'},'player');
  assert.equal(gone.status,200);
  assert.equal(gone.body.deleted,true);

  // The session is revoked, so the next authenticated call is unauthenticated. (Bootstrap is
  // the public health probe and stays 200 by design, so it cannot prove this.)
  assert.equal((await req('GET','state',undefined,'player')).status,401);

  const after=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  after.exec('PRAGMA busy_timeout=5000');
  for(const table of ['players','ledger','evidence','policy_acceptance']){
    assert.equal(after.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c,0,table+' is empty');
  }
  // The master's own account and session stay; only the learner's rows go.
  assert.equal(after.prepare('SELECT COUNT(*) c FROM users WHERE id=?').get(playerUser.id).c,0,'the learner account row');
  assert.equal(after.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id=?').get(playerUser.id).c,0,'the learner session');
  assert.ok(after.prepare("SELECT COUNT(*) c FROM users WHERE username='master'").get().c===1,'the master is untouched');
  after.close();
  assert.equal(fs.existsSync(path.join(tmp,'evidence','del1.pdf')),false,'evidence file removed');
});
