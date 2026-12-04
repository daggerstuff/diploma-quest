import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {BRIDGE_SCHEMA,normalizeObservations,planSync,syncRecords} from '../usci-bridge.mjs';
import {SYNC_SOURCES,parseExportDocument,exportObservations,classifySync,retryDelayMs,staleDaysFromEnv,syncView} from '../usci-source.mjs';
import curriculum from '../curriculum.json' with {type:'json'};

const at='2026-12-01T00:00:00.000Z';
const doc=(sourceTime,courses)=>({sourceTime,courses});

function fixtureDb(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec('CREATE TABLE players(id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO players VALUES('p1')");
  db.exec(BRIDGE_SCHEMA);
  return db;
}
// Build the plan the route would build, without applying it.
function planFor(db,observations){
  const records=normalizeObservations(observations);
  return {records,plan:planSync(db.prepare('SELECT * FROM ext_records WHERE player_id=? AND source=?').all('p1','fixture'),records,{now:at})};
}
const apply=(db,observations,now=at)=>syncRecords(db,{playerId:'p1',source:'fixture',observations,curriculum,now});

test('parseExportDocument accepts a portal export and bounds it',()=>{
  const parsed=parseExportDocument(doc(at,[{code:'EL001-1',title:'English 9',status:'active',grade:'A',gradeScale:'letter',percent:40,modules:[{code:'M1',title:'Reading'}]}]));
  assert.equal(parsed.courses.length,1);
  assert.equal(parsed.courses[0].code,'EL001-1');
  assert.equal(parsed.courses[0].percent,40);
  assert.throws(()=>parseExportDocument(null),/must be an object/);
  assert.throws(()=>parseExportDocument({courses:[]}),/sourceTime/);
  assert.throws(()=>parseExportDocument({sourceTime:'not-a-date',courses:[]}),/sourceTime/);
  assert.throws(()=>parseExportDocument({sourceTime:'2999-01-01T00:00:00Z',courses:[]}),/future/);
  assert.throws(()=>parseExportDocument({sourceTime:at,courses:'x'}),/array/);
  assert.throws(()=>parseExportDocument(doc(at,[{code:'A'},{code:'A'}])),/Duplicate/);
  assert.throws(()=>parseExportDocument(doc(at,[{code:'A',percent:150}])),/percentage/);
  assert.throws(()=>parseExportDocument(doc(at,Array.from({length:201},(_,i)=>({code:`C${i}`})))),/Too many/);
});

test('exportObservations maps codes to stable record ids the bridge accepts',()=>{
  const parsed=parseExportDocument(doc(at,[{code:'EL001-1',title:'English 9',status:'active',grade:'A',percent:40,modules:[{code:'M1',title:'Reading'}]}]));
  const observations=exportObservations(parsed);
  assert.deepEqual(observations.map(o=>`${o.kind}:${o.extId}`),[
    'course:EL001-1','grade:EL001-1#grade','completion:EL001-1#completion','module:EL001-1#M1'
  ]);
  assert.equal(observations[3].parentExtId,'EL001-1');
  const normalized=normalizeObservations(observations);
  assert.deepEqual(normalized[1].payload,{value:'A'},'whitelist drops fields the bridge does not use');
  assert.deepEqual(normalized[2].payload,{percent:40,status:'active'});
});

test('classifySync refuses unauthorized, expired, rate-limited and older sources',()=>{
  const emptyPlan={added:[],changed:[],unchanged:0,retired:[]};
  for(const error of ['unauthorized','expired','rate_limited','unavailable']){
    const decision=classifySync({result:{ok:false,error},plan:emptyPlan});
    assert.deepEqual([decision.status,decision.apply],[error,false]);
  }
  assert.equal(classifySync({result:{ok:false,error:'teapot'},plan:emptyPlan}).status,'error');
  const stale=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[],unchanged:1,retired:[]},previous:{source_time:at}});
  assert.deepEqual([stale.status,stale.apply,stale.reasons],['stale',false,['source_time_not_newer']]);
});

test('classifySync never retires records from an empty or shrunken export without opt-in',()=>{
  const emptyPlan={added:[],changed:[],unchanged:0,retired:[]};
  const empty=classifySync({result:{ok:true,sourceTime:at},plan:emptyPlan});
  assert.deepEqual([empty.status,empty.apply],['empty',false]);
  assert.deepEqual(empty.reasons,['no_observations','operator_opt_in_required']);
  const emptyAccepted=classifySync({result:{ok:true,sourceTime:at},plan:emptyPlan,acceptEmpty:true});
  assert.deepEqual([emptyAccepted.status,emptyAccepted.apply],['empty',true]);

  const shrank={added:[],changed:[],unchanged:2,retired:[{ext_id:'C1'}],retiredCount:1};
  const partial=classifySync({result:{ok:true,sourceTime:at},plan:{...shrank,retired:[{ext_id:'C1'}]}});
  assert.deepEqual([partial.status,partial.apply],['partial',false]);
  const partialAccepted=classifySync({result:{ok:true,sourceTime:at},plan:{...shrank,retired:[{ext_id:'C1'}]},acceptPartial:true});
  assert.deepEqual([partialAccepted.status,partialAccepted.apply],['partial',true]);
});

test('classifySync separates a first import from later edits',()=>{
  const first=classifySync({result:{ok:true,sourceTime:at},plan:{added:[{extId:'C1'}],changed:[],unchanged:0,retired:[]}});
  assert.deepEqual([first.status,first.apply],['ok',true]);
  const edited=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[{extId:'C1'}],unchanged:1,retired:[]},previous:{source_time:'2026-11-01T00:00:00.000Z'}});
  assert.deepEqual([edited.status,edited.apply,edited.reasons],['edited',true,['source_differs']]);
  const unchanged=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[],unchanged:3,retired:[]},previous:{source_time:'2026-11-01T00:00:00.000Z'}});
  assert.deepEqual([unchanged.status,unchanged.apply],['ok',true]);
});

test('a real batch classified end to end applies only when allowed',()=>{
  const db=fixtureDb();
  const first=planFor(db,exportObservations(parseExportDocument(doc(at,[{code:'HS002',title:'Academic Success'}]))));
  assert.deepEqual([first.plan.added.length,first.plan.retired.length],[1,0]);
  assert.equal(classifySync({result:{ok:true,sourceTime:at},plan:first.plan}).status,'ok');
  apply(db,first.records);
  // Same source time again is stale, so nothing is applied twice.
  assert.equal(classifySync({result:{ok:true,sourceTime:at},plan:planFor(db,first.records).plan,previous:{source_time:at}}).status,'stale');
  // Dropping the course is a shrunken export: refused until the operator opts in.
  const later='2026-12-05T00:00:00.000Z';
  const shrunken=planFor(db,[]);
  assert.deepEqual([shrunken.plan.retired.length], [1]);
  const refused=classifySync({result:{ok:true,sourceTime:later},plan:shrunken.plan,previous:{source_time:at}});
  assert.deepEqual([refused.status,refused.apply],['partial',false]);
  assert.equal(db.prepare("SELECT status FROM ext_records WHERE ext_id='HS002'").get().status,'active','nothing retired by a refused batch');
  const accepted=classifySync({result:{ok:true,sourceTime:later},plan:shrunken.plan,previous:{source_time:at},acceptPartial:true});
  assert.equal(accepted.apply,true);
  db.close();
});

test('backoff and staleness helpers stay bounded',()=>{
  assert.equal(retryDelayMs(0),1000);
  assert.equal(retryDelayMs(1),2000);
  assert.equal(retryDelayMs(3),8000);
  assert.equal(retryDelayMs(50),60000);
  assert.equal(retryDelayMs(-2),1000);
  assert.equal(staleDaysFromEnv({}),7);
  assert.equal(staleDaysFromEnv({DQ_USCI_SYNC_STALE_DAYS:'3'}),3);
  assert.equal(staleDaysFromEnv({DQ_USCI_SYNC_STALE_DAYS:'0'}),0);
  assert.equal(staleDaysFromEnv({DQ_USCI_SYNC_STALE_DAYS:'nope'}),7);
  assert.equal(staleDaysFromEnv({DQ_USCI_SYNC_STALE_DAYS:'-1'}),7);
});

test('syncView reports unknown, fresh and stale without inventing a connection',()=>{
  const unknown=syncView({latest:null,lastApplied:null},{now:at,staleDays:7});
  assert.deepEqual([unknown.status,unknown.stale,unknown.ageDays],['unknown',true,null]);
  const fresh=syncView({latest:{status:'ok',applied:1,started_at:at,source_time:at,reasons:'[]'},lastApplied:{started_at:at,source_time:at}},{now:'2026-12-02T00:00:00.000Z',staleDays:7});
  assert.deepEqual([fresh.status,fresh.stale,fresh.ageDays],['ok',false,1]);
  const old=syncView({latest:{status:'ok',applied:1,started_at:at,source_time:at,reasons:'[]'},lastApplied:{started_at:at,source_time:at}},{now:'2026-12-20T00:00:00.000Z',staleDays:7});
  assert.deepEqual([old.stale,old.ageDays],[true,19]);
  const failed=syncView({latest:{status:'unauthorized',applied:0,started_at:at,source_time:null,reasons:'["unauthorized"]'},lastApplied:{started_at:at,source_time:at}},{now:'2026-12-02T00:00:00.000Z',staleDays:7});
  assert.deepEqual([failed.status,failed.applied,failed.stale,failed.reasons],['unauthorized',false,false,['unauthorized']]);
});

test('the declared source list names no undocumented endpoint',()=>{
  assert.deepEqual(SYNC_SOURCES.map(s=>s.id),['file-export']);
  for(const source of SYNC_SOURCES){
    assert.equal(source.kind,'export');
    assert.ok(!/https?:\/\//.test(JSON.stringify(source)),'a source declares no URL');
  }
});
