// USCI read-only source layer (DIP-51): replaceable adapters, one normalized
// observation batch per sync, and a classification that decides whether that
// batch may be applied. Pure logic only - server.mjs owns storage, routing and
// the operator gate; usci-bridge.mjs owns record normalization and matching.
//
// Rules this file exists to enforce:
// - a source never overwrites data that is newer than itself;
// - an empty or shrunken export never retires records without an explicit
//   operator opt-in, because a truncated export is far more likely than a
//   student losing every course;
// - nothing here awards XP, coins, credits or a grade, and no capability is
//   inferred from an endpoint name.

import {MAX_OBSERVATIONS} from './usci-bridge.mjs';

export const SOURCE_SCHEMA=`
CREATE TABLE IF NOT EXISTS usci_syncs(
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  source_time TEXT,
  status TEXT NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0,
  changed INTEGER NOT NULL DEFAULT 0,
  unchanged INTEGER NOT NULL DEFAULT 0,
  retired INTEGER NOT NULL DEFAULT 0,
  reasons TEXT NOT NULL DEFAULT '[]',
  error_code TEXT,
  cursor TEXT,
  etag TEXT,
  summary TEXT NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS usci_syncs_player ON usci_syncs(player_id,source,started_at);`;

// A replaceable source. `kind` says how the batch is obtained; capabilities are
// declared, never inferred from a route name. Only a student-supplied export is
// implemented, because no school-approved API exists (DIP-48).
export const SYNC_SOURCES=Object.freeze([
  {id:'file-export',label:'Portal export file',kind:'export',capabilities:['courses','grades','progress','modules']}
]);

export const SYNC_STATUSES=Object.freeze(['ok','edited','partial','empty','stale','unauthorized','expired','rate_limited','unavailable','error']);

const MAX_COURSES=200;
const MAX_MODULES=200;
const MAX_TEXT=200;
const MAX_AGE_DAYS=3650;

const fail=message=>{throw Object.assign(new Error(message),{status:400})};
const text=(value,what)=>{
  if(typeof value!=='string'||!value.trim()||value.length>MAX_TEXT)fail(`Invalid ${what}`);
  return value.trim();
};
const optText=value=>value==null?undefined:typeof value==='string'&&value.length<=MAX_TEXT&&value.trim()?value.trim():fail('Invalid text field');
const optNumber=value=>{
  if(value==null)return undefined;
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100)fail('Invalid percentage');
  return value;
};

// A portal export document, the only shape a student can hand over today:
// { sourceTime, courses:[{ code, title?, status?, grade?, gradeScale?, percent?, modules? }] }
// It is the adapter's output contract, not a school API schema.
export function parseExportDocument(input){
  if(!input||typeof input!=='object')fail('Export document must be an object');
  const sourceTime=typeof input.sourceTime==='string'?input.sourceTime:null;
  if(!sourceTime||Number.isNaN(Date.parse(sourceTime)))fail('sourceTime must be an ISO timestamp');
  if(Date.parse(sourceTime)>Date.now()+86400000)fail('sourceTime cannot be in the future');
  if(!Array.isArray(input.courses))fail('courses must be an array');
  if(input.courses.length>MAX_COURSES)fail('Too many courses in one export');
  const seen=new Set();
  const courses=input.courses.map(raw=>{
    if(!raw||typeof raw!=='object')fail('Each course must be an object');
    const code=text(raw.code,'course code');
    if(seen.has(code))fail(`Duplicate course code: ${code}`);
    seen.add(code);
    const modules=raw.modules==null?[]:raw.modules;
    if(!Array.isArray(modules)||modules.length>MAX_MODULES)fail('Invalid modules list');
    return {
      code,
      title:optText(raw.title),
      status:optText(raw.status),
      grade:optText(raw.grade),
      gradeScale:optText(raw.gradeScale),
      percent:optNumber(raw.percent),
      modules:modules.map(module=>({code:text(module?.code,'module code'),title:optText(module?.title)}))
    };
  });
  // Each course can carry a grade, a completion and its modules, so a legal
  // course list can still exceed the bridge's per-sync record cap. Reject here
  // with a 400 that names the limit instead of failing later with a 413.
  const observations=courses.reduce((total,course)=>total+1+(course.grade!=null?1:0)+(course.percent!=null?1:0)+course.modules.length,0);
  if(observations>MAX_OBSERVATIONS)fail(`Export has ${observations} records; the limit is ${MAX_OBSERVATIONS} per sync`);
  return {sourceTime,courses};
}

// Map an export onto the bridge's record kinds. Ids are derived from the school's
// own codes so a re-export updates the same records instead of duplicating them.
export function exportObservations(doc){
  const out=[];
  for(const course of doc.courses){
    out.push({kind:'course',extId:course.code,parentExtId:null,
      payload:{code:course.code,title:course.title,status:course.status}});
    if(course.grade!=null)out.push({kind:'grade',extId:`${course.code}#grade`,parentExtId:course.code,
      payload:{value:course.grade,scale:course.gradeScale}});
    if(course.percent!=null)out.push({kind:'completion',extId:`${course.code}#completion`,parentExtId:course.code,
      payload:{percent:course.percent,status:course.status}});
    for(const module of course.modules)out.push({kind:'module',extId:`${course.code}#${module.code}`,parentExtId:course.code,
      payload:{code:module.code,title:module.title}});
  }
  return out;
}

// Decide whether a fetched batch may be applied. `result` is the adapter's
// outcome: { ok:true, sourceTime } or { ok:false, error }. `plan` is
// usci-bridge's planSync output. `previous` is the last APPLIED sync row.
export function classifySync({result,plan,previous=null,courseCounts,acceptPartial=false,acceptEmpty=false}){
  const reason=code=>({status:code,apply:false,reasons:[code]});
  if(!result||result.ok!==true){
    const code=['unauthorized','expired','rate_limited','unavailable'].includes(result?.error)?result.error:'error';
    return reason(code);
  }
  const sourceTime=result.sourceTime;
  if(!sourceTime||Number.isNaN(Date.parse(sourceTime)))return reason('error');
  if(previous?.source_time&&Date.parse(sourceTime)<=Date.parse(previous.source_time))
    return {status:'stale',apply:false,reasons:['source_time_not_newer']};
  const added=plan.added.length,changed=plan.changed.length;
  const {incoming,active,retired}=courseCounts;
  // Removal is judged in courses, never in raw records: a module disappearing is
  // an edit, while a course disappearing is a loss the operator must accept. A
  // swap (one course out, another in, same total) counts as a loss too, because
  // the source cannot say whether the old course was dropped or the export was
  // cut short. Growth never needs consent.
  if(incoming===0&&active===0){
    return acceptEmpty
      ?{status:'empty',apply:true,reasons:['no_observations','operator_accepted']}
      :{status:'empty',apply:false,reasons:['no_observations','operator_opt_in_required']};
  }
  if(retired>0&&incoming<=active){
    return acceptPartial
      ?{status:'partial',apply:true,reasons:['courses_retired','operator_accepted']}
      :{status:'partial',apply:false,reasons:['courses_retired','operator_opt_in_required']};
  }
  if(previous&&(added>0||changed>0))return {status:'edited',apply:true,reasons:['source_differs']};
  return {status:'ok',apply:true,reasons:[]};
}

export function staleDaysFromEnv(env=process.env){
  const raw=Number(env.DQ_USCI_SYNC_STALE_DAYS??7);
  if(!Number.isFinite(raw)||raw<0||raw>MAX_AGE_DAYS)return 7;
  return Math.floor(raw);
}

// Read model for the sync status: the latest attempt's status plus the age of
// the newest APPLIED official data. No applied sync means unknown and stale -
// the app must say so rather than imply a connection that does not exist.
export function syncView({latest=null,lastApplied=null},{now=new Date().toISOString(),staleDays=7}={}){
  const ref=lastApplied?.source_time??null;
  const ageDays=ref?Math.max(0,Math.floor((Date.parse(now)-Date.parse(ref))/86400000)):null;
  return {
    status:latest?.status??'unknown',
    applied:Boolean(latest?.applied),
    attemptedAt:latest?.started_at??null,
    sourceTime:latest?.source_time??null,
    lastAppliedAt:lastApplied?.started_at??null,
    lastAppliedSourceTime:ref,
    ageDays,
    stale:ageDays===null?true:ageDays>=staleDays,
    staleDays,
    reasons:latest?.reasons?JSON.parse(latest.reasons):[]
  };
}
