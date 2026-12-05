import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {BRIDGE_SCHEMA,MAX_OBSERVATIONS,normalizeObservations,planSync,syncRecords} from '../usci-bridge.mjs';
import {SYNC_SOURCES,parseExportDocument,exportObservations,classifySync,staleDaysFromEnv,syncView} from '../usci-source.mjs';
import curriculum from '../curriculum.json' with {type:'json'};

const at='2026-12-01T00:00:00.000Z';
const doc=(sourceTime,courses)=>({sourceTime,courses});
const counts=(incoming,active,retired=0)=>({incoming,active,retired});

function fixtureDb(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec('CREATE TABLE players(id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO players VALUES('p1')");
  db.exec(BRIDGE_SCHEMA);
  return db;
}
function planFor(db,observations){
  const records=normalizeObservations(observations);
  return {records,plan:planSync(db.prepare('SELECT * FROM ext_records WHERE player_id=? AND source=?').all('p1','fixture'),records,{now:at})};
}
const apply=(db,observations,now=at)=>syncRecords(db,{playerId:'p1',source:'fixture',observations,curriculum,now});
const activeCourses=db=>db.prepare("SELECT COUNT(*) c FROM ext_records WHERE player_id='p1' AND source='fixture' AND kind='course' AND status='active'").get().c;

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

test('an export that exceeds the bridge record cap is refused before the bridge sees it',()=>{
  const courses=Array.from({length:60},(_,i)=>({code:`C${i}`,modules:Array.from({length:8},(_,m)=>({code:`M${m}`}))}));
  assert.throws(()=>parseExportDocument(doc(at,courses)),new RegExp(`limit is ${MAX_OBSERVATIONS}`));
  const fits=Array.from({length:50},(_,i)=>({code:`C${i}`,modules:Array.from({length:8},(_,m)=>({code:`M${m}`}))}));
  assert.equal(parseExportDocument(doc(at,fits)).courses.length,50,'under the cap still parses');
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
    const decision=classifySync({result:{ok:false,error},plan:emptyPlan,courseCounts:counts(0,0)});
    assert.deepEqual([decision.status,decision.apply],[error,false]);
  }
  assert.equal(classifySync({result:{ok:false,error:'teapot'},plan:emptyPlan,courseCounts:counts(0,0)}).status,'error');
  const stale=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[],unchanged:1,retired:[]},previous:{source_time:at},courseCounts:counts(1,1)});
  assert.deepEqual([stale.status,stale.apply,stale.reasons],['stale',false,['source_time_not_newer']]);
});

test('classifySync never retires courses from a shrunken export without opt-in',()=>{
  const emptyPlan={added:[],changed:[],unchanged:0,retired:[]};
  const empty=classifySync({result:{ok:true,sourceTime:at},plan:emptyPlan,courseCounts:counts(0,0)});
  assert.deepEqual([empty.status,empty.apply],['empty',false]);
  assert.deepEqual(empty.reasons,['no_observations','operator_opt_in_required']);
  const emptyAccepted=classifySync({result:{ok:true,sourceTime:at},plan:emptyPlan,courseCounts:counts(0,0),acceptEmpty:true});
  assert.deepEqual([emptyAccepted.status,emptyAccepted.apply],['empty',true]);

  // The net-shrunken case: one course added while two disappear is still a loss.
  const shrunken={added:[{extId:'NEW'}],changed:[],unchanged:3,retired:[{kind:'course',ext_id:'C4'},{kind:'course',ext_id:'C5'}]};
  const partial=classifySync({result:{ok:true,sourceTime:at},plan:shrunken,courseCounts:counts(4,5,2)});
  assert.deepEqual([partial.status,partial.apply],['partial',false]);
  assert.deepEqual(partial.reasons,['courses_retired','operator_opt_in_required']);
  const accepted=classifySync({result:{ok:true,sourceTime:at},plan:shrunken,courseCounts:counts(4,5,2),acceptPartial:true});
  assert.deepEqual([accepted.status,accepted.apply],['partial',true]);

  // A swap keeps the total but still retires a course, so it needs consent too.
  const swap=classifySync({result:{ok:true,sourceTime:at},plan:{added:[{extId:'NEW'}],changed:[],unchanged:4,retired:[{kind:'course',ext_id:'C4'}]},courseCounts:counts(5,5,1)});
  assert.deepEqual([swap.status,swap.apply],['partial',false]);

  // Growth is never a shrinkage, and a retired module is an edit, not a loss.
  const grew=classifySync({result:{ok:true,sourceTime:at},plan:{added:[{extId:'NEW'}],changed:[{extId:'C1'}],unchanged:2,retired:[{kind:'module',ext_id:'M1'}]},previous:{source_time:'2026-11-01T00:00:00.000Z'},courseCounts:counts(6,5,0)});
  assert.deepEqual([grew.status,grew.apply],['edited',true]);
});

test('classifySync separates a first import from later edits',()=>{
  const first=classifySync({result:{ok:true,sourceTime:at},plan:{added:[{extId:'C1'}],changed:[],unchanged:0,retired:[]},courseCounts:counts(1,0)});
  assert.deepEqual([first.status,first.apply],['ok',true]);
  const edited=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[{extId:'C1'}],unchanged:1,retired:[]},previous:{source_time:'2026-11-01T00:00:00.000Z'},courseCounts:counts(1,1)});
  assert.deepEqual([edited.status,edited.apply,edited.reasons],['edited',true,['source_differs']]);
  const unchanged=classifySync({result:{ok:true,sourceTime:at},plan:{added:[],changed:[],unchanged:3,retired:[]},previous:{source_time:'2026-11-01T00:00:00.000Z'},courseCounts:counts(1,1)});
  assert.deepEqual([unchanged.status,unchanged.apply],['ok',true]);
});

test('a real batch classified end to end applies only when allowed',()=>{
  const db=fixtureDb();
  const first=planFor(db,exportObservations(parseExportDocument(doc(at,[{code:'HS002',title:'Academic Success'},{code:'EL001-1',title:'English 9'}]))));
  assert.deepEqual([first.plan.added.length,first.plan.retired.length],[2,0]);
  assert.equal(classifySync({result:{ok:true,sourceTime:at},plan:first.plan,courseCounts:counts(2,0)}).status,'ok');
  apply(db,first.records);
  assert.equal(activeCourses(db),2);

  const later='2026-12-05T00:00:00.000Z';
  const netShrunken=planFor(db,exportObservations(parseExportDocument(doc(later,[{code:'HS002',title:'Academic Success'},{code:'NEW-1',title:'New course'}]))));
  const refused=classifySync({result:{ok:true,sourceTime:later},plan:netShrunken.plan,previous:{source_time:at},courseCounts:counts(2,2,1)});
  assert.deepEqual([refused.status,refused.apply],['partial',false],'a swap retires a course, so it needs consent');
  const shrinking=planFor(db,exportObservations(parseExportDocument(doc(later,[{code:'HS002',title:'Academic Success'}]))));
  const shrunken=classifySync({result:{ok:true,sourceTime:later},plan:shrinking.plan,previous:{source_time:at},courseCounts:counts(1,2,1)});
  assert.deepEqual([shrunken.status,shrunken.apply],['partial',false]);
  assert.equal(activeCourses(db),2,'nothing retired by a refused batch');
  assert.equal(classifySync({result:{ok:true,sourceTime:later},plan:shrinking.plan,previous:{source_time:at},courseCounts:counts(1,2,1),acceptPartial:true}).apply,true);
  db.close();
});

test('staleness helpers and the status view stay bounded',()=>{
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
