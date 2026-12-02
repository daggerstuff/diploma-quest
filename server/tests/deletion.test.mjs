import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const ROOT=path.resolve(import.meta.dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function freePort(){
  return new Promise(resolve=>{
    const server=net.createServer();
    server.listen(0,'127.0.0.1',()=>{
      const port=server.address().port;
      server.close(()=>resolve(port));
    });
  });
}

async function harness(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-deletion-'));
  const port=await freePort();
  const env={...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_TEST:'0'};
  const base='http://127.0.0.1:'+port;
  const cookies={master:'',player:''};
  const child=spawn(process.execPath,['server.mjs'],{cwd:ROOT,env,stdio:'pipe'});
  t.after(()=>{child.kill();fs.rmSync(tmp,{recursive:true,force:true})});
  for(let i=0;i<100;i++){
    try{const r=await fetch(base+'/api/bootstrap');if(r.ok)break}catch{}
    await sleep(35);
  }
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{
      method,
      headers:{
        ...(payload===undefined?{}:{'Content-Type':'application/json'}),
        ...(cookies[who]?{Cookie:cookies[who]}:{})
      },
      body:payload===undefined?undefined:JSON.stringify(payload)
    });
    const set=r.headers.get('set-cookie');
    if(set)cookies[who]=set.split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{invite,name:'Tay',username:'tailer',password:'player-strong-password'},'player')).status,201);
  return {tmp,req};
}

// The ordered sequence documented in docs/PILOT_READINESS.md. Keep in sync with
// that runbook; the schema sweep below fails if a learner table is missing here.
const DELETION_SQL=`
BEGIN IMMEDIATE;
DELETE FROM birthday_wishes WHERE claim_id IN (SELECT id FROM claims WHERE player_id=:pid);
DELETE FROM birthday_gift_claims WHERE player_id=:pid;
DELETE FROM official WHERE player_id=:pid;
DELETE FROM school_snapshot_bytes WHERE player_id=:pid;
DELETE FROM school_snapshots WHERE player_id=:pid;
DELETE FROM evidence_bytes WHERE player_id=:pid;
DELETE FROM evidence_audits WHERE player_id=:pid;
DELETE FROM evidence WHERE player_id=:pid;
DELETE FROM claims WHERE player_id=:pid;
DELETE FROM milestone_claims WHERE player_id=:pid;
DELETE FROM mystery_claims WHERE player_id=:pid;
DELETE FROM course_xp WHERE player_id=:pid;
DELETE FROM activity WHERE player_id=:pid;
DELETE FROM ledger WHERE player_id=:pid;
DELETE FROM weekly_funds WHERE player_id=:pid;
DELETE FROM casino WHERE player_id=:pid;
DELETE FROM high_roller WHERE player_id=:pid;
DELETE FROM study_streaks WHERE player_id=:pid;
DELETE FROM study_notes WHERE player_id=:pid;
DELETE FROM focus_sessions WHERE player_id=:pid;
DELETE FROM study_quizzes WHERE user_id=:uid;
DELETE FROM study_questions WHERE player_id=:uid;
DELETE FROM study_checkins WHERE player_id=:uid;
DELETE FROM onboarding WHERE user_id=:uid;
DELETE FROM birthday_events WHERE user_id=:uid;
DELETE FROM notifications WHERE user_id=:uid;
DELETE FROM notification_clears WHERE user_id=:uid;
DELETE FROM notification_prefs WHERE user_id=:uid;
DELETE FROM consents WHERE player_id=:pid;
DELETE FROM ext_links WHERE player_id=:pid;
DELETE FROM ext_records WHERE player_id=:pid;
DELETE FROM coursework_drafts WHERE player_id=:pid;
DELETE FROM coursework_checkpoints WHERE player_id=:pid;
DELETE FROM sessions WHERE user_id=:uid;
DELETE FROM players WHERE id=:pid;
DELETE FROM users WHERE id=:uid;
COMMIT;`;

test('the documented deletion sequence removes every learner row',async t=>{
  const {tmp}=await harness(t);
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));
  db.exec('PRAGMA foreign_keys=ON');
  const uid=db.prepare("SELECT id FROM users WHERE username='tailer'").get().id;
  const pid=db.prepare('SELECT id FROM players WHERE user_id=?').get(uid).id;
  const now=new Date().toISOString();
  const ins=(sql,...args)=>db.prepare(sql).run(...args);

  ins('INSERT INTO sessions VALUES(?,?,?)','hash-'+uid,uid,Date.now()+604800000);
  ins('INSERT INTO school_snapshots VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','snap1',pid,'[]',now,'unverified_paste',0,'{}',null,null,null,null,null);
  ins('INSERT INTO school_snapshot_bytes VALUES(?,?,?)','snap1',pid,100);
  ins('INSERT INTO weekly_funds VALUES(?,?,?)',pid,'2026-W49',500);
  ins('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)','act1',pid,'practice','ref1',10,5,'2026-W49',now);
  ins('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)','led1',pid,'earn',5,0,'detail',now);
  ins('INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','ev1',pid,'HS001','completed','90%','portal','seed.pdf','abc123','pending',null,null,now);
  ins('INSERT INTO evidence_bytes VALUES(?,?,?)','ev1',pid,1234);
  ins('INSERT INTO official VALUES(?,?,?,?)',pid,'HS001','ev1',now);
  ins('INSERT INTO evidence_audits VALUES(?,?,?,?,?,?,?,?,?,?)','ev1',pid,90,'accept_recommended','HS001','90%',3.6,'[]','[]',now);
  ins('INSERT INTO claims VALUES(?,?,?,?,?,?,?)','claim1',pid,'reward1',10,500,0,now);
  ins('INSERT INTO milestone_claims VALUES(?,?)',pid,'m1');
  ins('INSERT INTO mystery_claims VALUES(?,?)',pid,'2026-W49');
  ins('INSERT INTO birthday_gift_claims VALUES(?,?,?)',pid,'g1','claim1');
  ins('INSERT INTO birthday_wishes VALUES(?,?)','claim1','a wish');
  ins('INSERT INTO course_xp VALUES(?,?)',pid,'HS001');
  ins('INSERT INTO onboarding VALUES(?,?)',uid,now);
  ins('INSERT INTO birthday_events VALUES(?,?,?,?)',uid,'evt1',now,null);
  ins('INSERT INTO casino VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',pid,5,now,0,3,'',0,0,'[]',0,-1,'',0,0);
  ins('INSERT INTO high_roller VALUES(?,?,?,?,?,?)',pid,0,1,20,'',now);
  ins('INSERT INTO focus_sessions VALUES(?,?,?,?,?,?)',pid,'tok','25',now,now,'');
  ins('INSERT INTO study_questions VALUES(?,?,?)',uid,'2026-12-01',1);
  ins('INSERT INTO study_checkins VALUES(?,?,?)',uid,'2026-12-01',1);
  ins('INSERT INTO study_streaks VALUES(?,?,?,?)',pid,3,5,'2026-12-01');
  ins('INSERT INTO study_quizzes VALUES(?,?,?,?,?,?,?,?,?)','quiz1',uid,'HS001',0,'{}',0,now,null,null);
  ins('INSERT INTO study_notes VALUES(?,?,?,?,?,?,?,?)','note1',pid,'HS001','Module','prompt','response','ask',now);
  // Columns are named here: the inbox gained quiet-hours columns, and a positional insert
  // turns every later schema addition into a failure in this unrelated fixture.
  ins('INSERT INTO notifications(id,user_id,kind,title,body,tone,action,created,read_at,dismissed_at) VALUES(?,?,?,?,?,?,?,?,?,?)','ntf1',uid,'info','title','body','info',null,now,null,null);
  ins('INSERT INTO notification_prefs(user_id,kind,enabled) VALUES(?,?,?)',uid,'week-funded',0);
  ins('INSERT INTO consents(player_id,category,granted,version,updated) VALUES(?,?,?,?,?)',pid,'coursework',1,1,now);
  ins('INSERT INTO notification_clears VALUES(?,?)',uid,now);
  ins('INSERT INTO ext_records VALUES(?,?,?,?,?,?,?,?,?,?,?)','xr1',pid,'usci','course','c1',null,'{}',1,'active',now,now);
  ins('INSERT INTO ext_links VALUES(?,?,?,?,?,?,?,?,?,?,?)','xl1',pid,'usci','course','c1','course','HS002','exact_code','proposed',now,null);
  ins('INSERT INTO coursework_drafts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','draft1',pid,'usci','asgn:1',null,'Title','body text','[]',1,'draft',now,now);
  ins('INSERT INTO coursework_checkpoints VALUES(?,?,?,?,?,?)',pid,'usci','lesson','les:1','pos',now);

  // sanity: every seeded table actually holds a row before the run
  for(const [table,col] of [['players','id'],['users','id'],['evidence','id'],['claims','id'],['study_notes','id'],['notifications','id'],['birthday_wishes','claim_id']]){
    assert.ok(db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c>0,`${table} seeded`);
  }

  // The sequence binds :pid/:uid; ids are server-generated hex, safe to inline.
  db.exec(DELETION_SQL.replaceAll(':pid',`'${pid}'`).replaceAll(':uid',`'${uid}'`));

  // Every table with a learner key must have been seeded above; a table that is
  // discovered but not seeded would pass the row sweep vacuously.
  const SEEDED=new Set(['users','players','sessions','school_snapshots','school_snapshot_bytes','weekly_funds','activity','ledger','evidence','evidence_bytes','official','evidence_audits','claims','milestone_claims','mystery_claims','birthday_gift_claims','birthday_wishes','course_xp','onboarding','birthday_events','casino','high_roller','focus_sessions','study_questions','study_checkins','study_streaks','study_quizzes','study_notes','notifications','notification_clears','notification_prefs','consents','ext_records','ext_links','coursework_drafts','coursework_checkpoints']);
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r=>r.name);
  const learnerKeyed=[];
  for(const table of tables){
    const cols=db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name);
    if(cols.includes('player_id')||cols.includes('user_id'))learnerKeyed.push(table);
  }
  const unseeded=learnerKeyed.filter(t=>!SEEDED.has(t));
  assert.deepEqual(unseeded,[],'learner-keyed table missing from the seed list');

  // Sweep: no table with a learner key may retain a row for this learner.
  const leftovers=[];
  for(const table of learnerKeyed){
    const cols=db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name);
    for(const col of ['player_id','user_id']){
      if(!cols.includes(col))continue;
      const n=db.prepare(`SELECT COUNT(*) c FROM ${table} WHERE ${col} IN (?,?)`).get(pid,uid).c;
      if(n>0)leftovers.push(`${table}.${col}=${n}`);
    }
  }
  assert.deepEqual(leftovers,[],'learner rows survive deletion');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM birthday_wishes').get().c,0,'wish rows survive via claims');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0,'foreign keys clean');
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  db.close();
});
