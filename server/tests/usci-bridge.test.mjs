import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {BRIDGE_SCHEMA,normalizeRecord,normalizeObservations,matchLocal,planSync,syncRecords,bridgeState} from '../usci-bridge.mjs';
import curriculum from '../curriculum.json' with {type:'json'};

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

function fixtureDb(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec('CREATE TABLE players(id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO players VALUES('p1')");
  db.exec(BRIDGE_SCHEMA);
  return db;
}

const course=(extId,extra={})=>({kind:'course',extId,parentExtId:null,payload:{code:'HS002',title:'Strategies for Academic Success',...extra}});
const grade=(extId,parent='c1')=>({kind:'grade',extId,parentExtId:parent,payload:{value:'A',scale:'4.0'}});

test('normalizeRecord whitelists fields and rejects malformed input',()=>{
  const clean=normalizeRecord({kind:'course',extId:' c1 ',payload:{code:'HS002',title:'X',ssn:'000-00-0000',nested:{a:1}}});
  assert.equal(clean.extId,'c1');
  assert.deepEqual(clean.payload,{code:'HS002',title:'X'});
  assert.throws(()=>normalizeRecord({kind:'transcript',extId:'x',payload:{}}),/Unknown record kind/);
  assert.throws(()=>normalizeRecord({kind:'course',extId:'',payload:{}}),/extId/);
  assert.throws(()=>normalizeRecord({kind:'course',extId:'x'.repeat(201),payload:{}}),/extId/);
  assert.throws(()=>normalizeObservations([course('a'),course('a')]),/Duplicate/);
  assert.throws(()=>normalizeObservations(Array.from({length:501},(_,i)=>course('c'+i))),/Too many/);
});

test('matchLocal maps course codes deterministically and nothing else',()=>{
  assert.deepEqual(matchLocal(course('c1'),curriculum),{localKind:'course',localId:'HS002',method:'exact_code'});
  assert.equal(matchLocal({kind:'course',extId:'x',payload:{code:'NOPE'}},curriculum),null);
  assert.equal(matchLocal({kind:'course',extId:'x',payload:{title:'English 9'}},curriculum),null,'title alone never matches');
  assert.equal(matchLocal(grade('g1'),curriculum),null,'grades have no local counterpart');
  assert.equal(matchLocal({kind:'lesson',extId:'l1',payload:{title:'Reading for meaning'}},curriculum),null,'lessons are never title-guessed');
});

test('syncRecords adds, revises, retires and stays idempotent',()=>{
  const db=fixtureDb();
  const t='2026-12-01T00:00:00.000Z';
  const first=syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1'),course('c2',{code:'EL001'}),grade('g1')],curriculum,now:t});
  assert.equal(first.added,3);
  assert.equal(first.matches.length,2,'both known course codes propose links');

  const again=syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1'),course('c2',{code:'EL001'}),grade('g1')],curriculum,now:'2026-12-02T00:00:00.000Z'});
  assert.equal(again.unchanged,3);
  assert.equal(again.added+again.changed+again.retired,0);

  const revised=syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1',{title:'Renamed'}),grade('g1')],curriculum,now:'2026-12-03T00:00:00.000Z'});
  assert.equal(revised.changed,1,'payload change bumps the record');
  assert.equal(revised.retired,1,'the missing course is retired, not deleted');
  const row=db.prepare("SELECT revision,status FROM ext_records WHERE kind='course' AND ext_id='c1'").get();
  assert.equal(row.revision,2);
  const gone=db.prepare("SELECT status FROM ext_records WHERE kind='course' AND ext_id='c2'").get();
  assert.equal(gone.status,'retired');

  // A retired record that reappears revives with history intact.
  const back=syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1'),course('c2',{code:'EL001'}),grade('g1')],curriculum,now:'2026-12-04T00:00:00.000Z'});
  assert.equal(back.changed,2,'revival and the reverted title both count as changes');
  assert.equal(db.prepare("SELECT status FROM ext_records WHERE ext_id='c2'").get().status,'active');
  db.close();
});

test('a failed batch rolls back completely',()=>{
  const db=fixtureDb();
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1')],curriculum,now:'2026-12-01T00:00:00.000Z'});
  const before=db.prepare('SELECT COUNT(*) c FROM ext_records').get().c;
  assert.throws(()=>syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c2'),{kind:'bogus',extId:'x',payload:{}}],curriculum,now:'2026-12-02T00:00:00.000Z'}));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM ext_records').get().c,before,'no partial batch persisted');
  assert.equal(db.prepare("SELECT revision FROM ext_records WHERE ext_id='c1'").get().revision,1);
  db.close();
});

test('a failure after writes begin rolls the whole batch back',()=>{
  const db=fixtureDb();
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1')],curriculum,now:'2026-12-01T00:00:00.000Z'});
  // Fail inside the transaction, after record writes but during link inserts.
  db.exec(`CREATE TRIGGER fail_links BEFORE INSERT ON ext_links BEGIN SELECT RAISE(ABORT,'injected'); END`);
  assert.throws(()=>syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c2'),course('c3')],curriculum,now:'2026-12-02T00:00:00.000Z'}));
  assert.equal(db.prepare("SELECT status FROM ext_records WHERE ext_id='c1'").get().status,'active','retirement rolled back');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM ext_records WHERE ext_id IN ('c2','c3')").get().c,0,'inserts rolled back');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM ext_links').get().c,1,'link count unchanged');
  db.close();
});

test('parent ids are trimmed and titles never substitute for course codes',()=>{
  const db=fixtureDb();
  const result=syncRecords(db,{playerId:'p1',source:'fixture',observations:[
    {kind:'course',extId:' c1 ',payload:{code:'HS002'}},
    {kind:'module',extId:'m1',parentExtId:' c1 ',payload:{title:'Motivation and goals'}},
    {kind:'course',extId:'t1',payload:{title:'HS002'}},
    {kind:'course',extId:'t2',payload:{title:'English 9'}}
  ],curriculum,now:'2026-12-01T00:00:00.000Z'});
  assert.equal(result.matches.filter(m=>m.kind==='module').length,1,'padded parent still resolves');
  assert.equal(db.prepare("SELECT parent_ext_id FROM ext_records WHERE ext_id='m1'").get().parent_ext_id,'c1');
  const titles=db.prepare("SELECT ext_id FROM ext_links WHERE ext_kind='course' AND ext_id IN ('t1','t2')").all();
  assert.equal(titles.length,0,'a title equal to a code does not match');
  db.close();
});

test('unchanged observations refresh last_seen without bumping revision',()=>{
  const db=fixtureDb();
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1')],curriculum,now:'2026-12-01T00:00:00.000Z'});
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1')],curriculum,now:'2026-12-05T00:00:00.000Z'});
  const row=db.prepare("SELECT revision,last_seen FROM ext_records WHERE ext_id='c1'").get();
  assert.equal(row.revision,1);
  assert.equal(row.last_seen,'2026-12-05T00:00:00.000Z');
  db.close();
});

test('modules match by exact name through their parent course link',()=>{
  const db=fixtureDb();
  const mod=(extId,title,parent='c1')=>({kind:'module',extId,parentExtId:parent,payload:{title}});
  const result=syncRecords(db,{playerId:'p1',source:'fixture',observations:[
    course('c1'),mod('m1','Motivation and goals'),mod('m2','Not a real module'),mod('m3','Memory and notes','c-unmapped')
  ],curriculum,now:'2026-12-01T00:00:00.000Z'});
  assert.equal(result.matches.filter(m=>m.kind==='module').length,1,'only the exact module name links');
  const link=db.prepare("SELECT local_id,match_method,status FROM ext_links WHERE ext_kind='module'").get();
  assert.equal(link.local_id,'HS002#0');
  assert.equal(link.match_method,'exact_name');
  assert.equal(link.status,'proposed');
  db.close();
});

test('provenance fields survive and links are never auto-confirmed',()=>{
  const db=fixtureDb();
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1'),{kind:'assignment',extId:'a1',parentExtId:'c1',payload:{title:'Essay',due_at:'2026-12-15',points:100,attempts:2}}],curriculum,now:'2026-12-01T00:00:00.000Z'});
  const state=bridgeState(db,{playerId:'p1',source:'fixture'});
  const link=state.links.find(l=>l.ext_id==='c1');
  assert.equal(link.status,'proposed','exact-code matches stay proposals until confirmed');
  const assignment=state.records.find(r=>r.ext_id==='a1');
  assert.deepEqual(JSON.parse(assignment.payload),{title:'Essay',due_at:'2026-12-15',points:100,attempts:2});
  assert.equal(assignment.parent_ext_id,'c1');
  assert.ok(assignment.first_seen&&assignment.last_seen);
  db.close();
});

async function harness(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dq-bridge-'));
  const port=await freePort();
  const env={...process.env,PORT:String(port),DQ_DATA_DIR:tmp,DQ_TEST:'0',DQ_USCI_BRIDGE:'0'};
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
  return {req};
}

test('stale proposed links are reconciled away when a record stops matching',()=>{
  const db=fixtureDb();
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[course('c1')],curriculum,now:'2026-12-01T00:00:00.000Z'});
  assert.equal(db.prepare("SELECT COUNT(*) c FROM ext_links WHERE status='proposed'").get().c,1);
  // The same external id now reports an unmapped code: the proposal must go.
  syncRecords(db,{playerId:'p1',source:'fixture',observations:[{kind:'course',extId:'c1',payload:{code:'RETIRED-999'}}],curriculum,now:'2026-12-02T00:00:00.000Z'});
  assert.equal(db.prepare("SELECT COUNT(*) c FROM ext_links WHERE status='proposed'").get().c,0,'stale proposal removed');
  db.close();
});

test('bridge sync is master-only and reads are player-facing',async t=>{
  const {req}=await harness(t);
  const denied=await req('POST','bridge/sync',{observations:[course('c1')]},'player');
  assert.equal(denied.status,403);
  const gated=await req('POST','bridge/sync',{source:'usci',observations:[course('c1')]},'master');
  assert.equal(gated.status,409,'usci source stays disabled until consent lands');
  const synced=await req('POST','bridge/sync',{source:'fixture',observations:[course('c1'),grade('g1','c1'),{kind:'course',extId:'c9',payload:{code:'UNMAPPED-999',title:'Unknown school course'}}]},'master');
  assert.equal(synced.status,200);
  assert.equal(synced.body.added,3);
  assert.equal(synced.body.matches.length,1,'only the known code links');
  const state=await req('GET','bridge?source=fixture',undefined,'player');
  assert.equal(state.status,200);
  assert.equal(state.body.records.length,3);
  assert.equal(state.body.links.length,1);
  assert.equal(state.body.links[0].status,'proposed');
});
