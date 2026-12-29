import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

// The export must cover every learner-owned table that account deletion removes, so the table
// list is derived from the server's own PURGE_SQL (the same source that defines what deletion
// wipes): a new purge table fails this test until the export manifest carries it. The manifest
// keys tables by camelCase name; the tables that ride as shaped objects have fixed keys.
function purgeTables(){
  const src=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
  const start=src.indexOf('const PURGE_SQL=[');
  const end=src.indexOf('];',start);
  assert.ok(start>0&&end>start,'PURGE_SQL is defined in server.mjs');
  return [...src.slice(start,end).matchAll(/DELETE FROM (\w+)/g)].map(m=>m[1]);
}
// Sessions and two-step sign-in rows are auth material: deletion removes them, and the
// export omits them the way it omits a session token.
const CREDENTIAL_TABLES=new Set(['sessions','mfa_secrets','mfa_recovery','mfa_challenges']);
const KEY_BY_TABLE={users:'user',players:'player',consents:'consent',policy_acceptance:'policy'};
const keyOf=table=>KEY_BY_TABLE[table]||table.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());

test('the export covers every table account deletion removes, and keeps secrets out',async t=>{
  const {tmp,base,req,cookies}=await harness(t);
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const player=await waitFor(()=>db.prepare('SELECT id FROM players').get(),'the player row');
  const user=await waitFor(()=>db.prepare("SELECT * FROM users WHERE username='tailer'").get(),'the learner account');
  const pid=player.id,uid=user.id;
  const now=new Date().toISOString();
  const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
  const ins=(sql,...vals)=>db.prepare(sql).run(...vals);

  // One sentinel row in every PURGE_SQL table (parents before children), each carrying a string
  // the test can look for in the manifest.
  const evBytes=Buffer.from('%PDF-1.4 completeness fixture');
  const snapBytes=Buffer.from('%PDF-1.4 snapshot proof');
  fs.writeFileSync(path.join(tmp,'evidence','sentinel.pdf'),evBytes);
  ins('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','evidence-sentinel',pid,'HS001','completed','95%','portal','sentinel.pdf',sha('export sentinel'),'pending',null,null,now);
  ins('INSERT INTO evidence_bytes VALUES(?,?,?)','evidence-sentinel',pid,evBytes.length);
  ins('INSERT INTO evidence_audits VALUES(?,?,?,?,?,?,?,?,?,?)','evidence-sentinel',pid,90,'pass','HS001','A',4,'audit-sentinel','[]',now);
  ins('INSERT INTO official VALUES(?,?,?,?)',pid,'course-sentinel-official','evidence-sentinel',now);
  ins('INSERT INTO claims VALUES(?,?,?,?,?,?,?)','claim-sentinel',pid,'treat',10,0,0,now);
  ins('INSERT INTO birthday_wishes VALUES(?,?)','claim-sentinel','wish-sentinel');
  ins('INSERT INTO birthday_gift_claims VALUES(?,?,?)',pid,'gift-sentinel','claim-sentinel');
  fs.writeFileSync(path.join(tmp,'evidence','snapsentinel.pdf'),snapBytes);
  ins('INSERT INTO school_snapshots VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','snap-sentinel',pid,'[]',now,'unverified_paste',0,'{}',sha('snap proof'),'snapsentinel.pdf',null,null,null);
  ins('INSERT INTO school_snapshot_bytes VALUES(?,?,?)','snap-sentinel',pid,snapBytes.length);
  ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)','act-comp',pid,'practice','activity-sentinel',10,5,'2026-W49',now);
  ins('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)','led-comp',pid,'earn',7,0,'ledger-sentinel',now);
  ins('INSERT INTO weekly_funds VALUES(?,?,?)',pid,'week-sentinel',1234);
  ins('INSERT INTO course_xp VALUES(?,?)',pid,'course-sentinel-xp');
  ins('INSERT INTO milestone_claims VALUES(?,?)',pid,'milestone-sentinel');
  ins('INSERT INTO mystery_claims VALUES(?,?)',pid,'week-sentinel-mystery');
  ins('INSERT INTO casino(player_id,spins,synced_at,week,week_coins) VALUES(?,?,?,?,?)',pid,9,now,'raid-sentinel',0);
  ins('INSERT INTO high_roller VALUES(?,?,?,?,?,?)',pid,2,1,20,'round-sentinel',now);
  ins('INSERT INTO world_bosses VALUES(?,?,?,?,?,?,?,?)',pid,'boss-week-sentinel','boss-name-sentinel',30,30,40,0,now);
  ins('INSERT INTO study_streaks(player_id,current,best,last_date) VALUES(?,?,?,?)',pid,3,5,'date-sentinel');
  ins('INSERT INTO streak_shields(id,player_id,source,created) VALUES(?,?,?,?)','shield-comp',pid,'shield-sentinel',now);
  ins('INSERT INTO weekly_goals(player_id,week,target_xp,bonus_coins,claimed,created,paid_coins) VALUES(?,?,?,?,?,?,?)',pid,'goal-week-sentinel',300,15,0,now,15);
  ins('INSERT INTO review_sets(id,player_id,course_id,module_index,title,questions,source,created) VALUES(?,?,?,?,?,?,?,?)','set-comp',pid,'HS001',0,'review-set-sentinel','{"questions":[]}','gm',now);
  ins('INSERT INTO daily_battle_results(player_id,day,score,total,xp,coins,created) VALUES(?,?,?,?,?,?,?)',pid,'battle-day-sentinel',4,5,36,2,now);
  ins('INSERT INTO player_gear(id,player_id,item,source,created) VALUES(?,?,?,?,?)','gear-comp',pid,'gear-sentinel','gm',now);
  ins('INSERT INTO player_loadout(player_id,title,frame) VALUES(?,?,?)',pid,'title-sentinel','frame-sentinel');
  ins('INSERT INTO player_powers(id,player_id,kind,expires_at,note,created) VALUES(?,?,?,?,?,?)','power-comp',pid,'power-sentinel',new Date(Date.now()+86400000).toISOString(),'power-sentinel-note',now);
  ins('INSERT INTO study_notes VALUES(?,?,?,?,?,?,?,?)','note-comp',pid,'HS001','module-sentinel','p','r','ask',now);
  ins('INSERT INTO focus_sessions VALUES(?,?,?,?,?,?)',pid,sha('focus token'),'preset-sentinel',now,now,'HS001');
  ins('INSERT INTO focus_plots VALUES(?,?,?,?,?,?)','plot-sentinel',pid,'grown','preset-plot-sentinel','HS001',now);
  ins('INSERT INTO trail_claims(player_id,world,tile,claimed_at) VALUES(?,?,?,?)',pid,0,1,'trail-sentinel');
  ins('INSERT INTO study_quizzes VALUES(?,?,?,?,?,?,?,?,?)','quiz-comp',uid,'HS001',0,'quiz-sentinel',1,now,null,null);
  ins('INSERT INTO study_questions VALUES(?,?,?)',uid,'day-sentinel-questions',4);
  ins('INSERT INTO study_checkins VALUES(?,?,?)',uid,'day-sentinel-checkins',2);
  db.prepare('INSERT OR REPLACE INTO onboarding VALUES(?,?)').run(uid,'onboarded-sentinel');
  ins('INSERT INTO birthday_events VALUES(?,?,?,?)',uid,'event-sentinel',now,null);
  ins('INSERT INTO christmas_crackers(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)',pid,2026,'2026-12-22',20,2,'cracker-sentinel');
  ins('INSERT INTO newyear_promises(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)',pid,2026,'2026-12-29',20,2,'promise-sentinel');
  ins('INSERT INTO notifications(id,user_id,kind,title,body,tone,action,created) VALUES(?,?,?,?,?,?,?,?)','ntf-comp',uid,'quest_note','note title','notification-sentinel','info',null,now);
  ins('INSERT INTO notification_clears VALUES(?,?)',uid,'cleared-sentinel');
  ins('INSERT INTO notification_prefs VALUES(?,?,?)',uid,'kind-sentinel',0);
  db.prepare('INSERT OR REPLACE INTO consents(player_id,category,granted,version,updated) VALUES(?,?,?,?,?)').run(pid,'coursework',1,1,'consent-updated-sentinel');
  db.prepare('INSERT OR REPLACE INTO policy_acceptance VALUES(?,?,?)').run(pid,2,'accepted-sentinel');
  ins('INSERT INTO ext_links VALUES(?,?,?,?,?,?,?,?,?,?,?)','link-comp',pid,'usci','course','ext-link-sentinel','course','local-sentinel','code','confirmed',now,now);
  ins('INSERT INTO ext_records VALUES(?,?,?,?,?,?,?,?,?,?,?)','rec-comp',pid,'usci','course','ext-record-sentinel',null,'record-sentinel-payload',1,'active',now,now);
  ins('INSERT INTO coursework_drafts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','draft-comp',pid,'usci','assign-sentinel',null,'draft-sentinel','draft body','[]',1,'draft',now,now);
  ins('INSERT INTO coursework_checkpoints VALUES(?,?,?,?,?,?,?)',pid,'usci','module','checkpoint-sentinel',12,now,1);
  ins('INSERT INTO usci_syncs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)','sync-comp',pid,'usci',now,'time-sentinel','ok',1,1,0,0,0,'[]',null,'cursor-sentinel','etag-sentinel','{}');
  // Credential tables are the ones the export must NOT carry: seed each to prove its absence.
  const sessionHash=sha('session-token-sentinel');
  ins('INSERT INTO sessions VALUES(?,?,?)',sessionHash,uid,Date.now()+86400000);
  ins('INSERT INTO mfa_secrets VALUES(?,?,?,?,?)',uid,'MFA-SECRET-SENTINEL',now,0,now);
  ins('INSERT INTO mfa_recovery VALUES(?,?,?,?)',uid,sha('recovery-sentinel'),null,now);
  ins('INSERT INTO mfa_challenges VALUES(?,?,?,?)',sha('challenge-sentinel'),uid,Date.now()+86400000,0);
  db.close();

  const res=await fetch(base+'/api/export',{headers:{Cookie:cookies.player}});
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-type')||'',/application\/zip/);
  const zip=Buffer.from(await res.arrayBuffer());
  const manifestText=entry(zip,'export.json').toString('utf8');
  const manifest=JSON.parse(manifestText);

  const sentinel={
    users:'tailer',players:'Tay',
    birthday_wishes:'wish-sentinel',birthday_gift_claims:'gift-sentinel',official:'course-sentinel-official',
    school_snapshot_bytes:'snap-sentinel',school_snapshots:'snap-sentinel',
    evidence_bytes:'evidence-sentinel',evidence_audits:'audit-sentinel',evidence:'evidence-sentinel',
    claims:'claim-sentinel',milestone_claims:'milestone-sentinel',mystery_claims:'week-sentinel-mystery',
    course_xp:'course-sentinel-xp',activity:'activity-sentinel',ledger:'ledger-sentinel',
    weekly_funds:'week-sentinel',casino:'raid-sentinel',high_roller:'round-sentinel',world_bosses:'boss-week-sentinel',
    study_streaks:'date-sentinel',streak_shields:'shield-sentinel',weekly_goals:'goal-week-sentinel',review_sets:'review-set-sentinel',daily_battle_results:'battle-day-sentinel',player_gear:'gear-sentinel',player_loadout:'title-sentinel',player_powers:'power-sentinel',study_notes:'module-sentinel',focus_sessions:'preset-sentinel',focus_plots:'preset-plot-sentinel',trail_claims:'trail-sentinel',
    study_quizzes:'quiz-sentinel',study_questions:'day-sentinel-questions',study_checkins:'day-sentinel-checkins',
    onboarding:'onboarded-sentinel',birthday_events:'event-sentinel',christmas_crackers:'cracker-sentinel',newyear_promises:'promise-sentinel',notifications:'notification-sentinel',
    notification_clears:'cleared-sentinel',notification_prefs:'kind-sentinel',consents:'consent-updated-sentinel',
    ext_links:'local-sentinel',ext_records:'ext-record-sentinel',coursework_drafts:'draft-sentinel',
    coursework_checkpoints:'checkpoint-sentinel',usci_syncs:'cursor-sentinel'
  };
  for(const table of purgeTables()){
    if(CREDENTIAL_TABLES.has(table)){
      assert.ok(!(table in manifest),`${table} holds credentials, not learner content; the export stays credential-free`);
      continue;
    }
    if(table==='policy_acceptance'){
      assert.equal(manifest.policy.accepted,true,'policy acceptance rides the manifest');
      assert.equal(manifest.policy.version,2);
      continue;
    }
    const key=keyOf(table);
    assert.ok(sentinel[table],`the test seeds a sentinel row in ${table}`);
    assert.ok(manifest[key],`the manifest carries ${table} as ${key}`);
    assert.ok(manifestText.includes(sentinel[table]),`${table}: the seeded row rides the export (${key})`);
  }
  for(const secret of ['MFA-SECRET-SENTINEL',sha('recovery-sentinel'),sha('challenge-sentinel')]){
    assert.ok(!manifestText.includes(secret),'no MFA secret, recovery-code hash or challenge hash rides the export');
  }
  const covered=new Set([...Object.keys(sentinel),...CREDENTIAL_TABLES,'policy_acceptance']);
  assert.deepEqual([...purgeTables()].sort(),[...covered].sort(),'every purge table is either exported or a documented credential table');

  // The byte tables store only integer byte counts; the bytes themselves ride the archive as
  // zip entries, like the evidence files (school snapshot proof under the same evidence/ path).
  assert.equal(entry(zip,'evidence/evidence-sentinel.pdf').toString(),evBytes.toString(),'evidence bytes are in the archive');
  assert.equal(entry(zip,'evidence/snap-sentinel.pdf').toString(),snapBytes.toString(),'snapshot proof bytes are in the archive');
  assert.equal(manifest.evidenceBytes[0].bytes,evBytes.length);
  assert.equal(manifest.schoolSnapshotBytes[0].bytes,snapBytes.length);

  // The password hash and the session token never ride the export.
  assert.equal(manifest.user.hash,undefined,'users.hash is never exported');
  assert.ok(!manifestText.includes(user.hash),'password hash is not in the manifest');
  assert.ok(!zip.toString('latin1').includes(user.hash),'password hash is not anywhere in the zip');
  assert.ok(!zip.toString('latin1').includes(sessionHash),'the seeded session token hash is not anywhere in the zip');
});
