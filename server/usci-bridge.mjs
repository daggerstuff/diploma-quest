// USCI curriculum bridge (DIP-50): normalized, source-attributed academic
// records and deterministic mapping onto the local curriculum. Pure logic plus
// a small sync routine; server.mjs owns routing and transactions at the edge.
//
// Rules from docs/STUDENT_RECORDS.md apply: records are provenance-stamped,
// local matching never manufactures grades/XP, and every table is learner-keyed
// so the deletion runbook and tests/deletion.test.mjs must cover it.

export const BRIDGE_SCHEMA=`
CREATE TABLE IF NOT EXISTS ext_records(
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  parent_ext_id TEXT,
  payload TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  UNIQUE(player_id,source,kind,ext_id));
CREATE TABLE IF NOT EXISTS ext_links(
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  source TEXT NOT NULL,
  ext_kind TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  local_kind TEXT NOT NULL,
  local_id TEXT NOT NULL,
  match_method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','confirmed','rejected')),
  created TEXT NOT NULL,
  confirmed_at TEXT,
  UNIQUE(player_id,source,ext_kind,ext_id,local_kind,local_id));`;

export const RECORD_KINDS=['enrollment','course','module','lesson','assignment','grade','completion','checkpoint','link'];

// Whitelisted payload fields per kind: anything else the provider sends is
// dropped here so minimization happens at the boundary, not by convention.
const FIELD_WHITELIST={
  enrollment:['label','status'],
  course:['code','title','term','status'],
  module:['code','title'],
  lesson:['code','title','url'],
  assignment:['code','title','due_at','points','attempts','status'],
  grade:['value','scale','assessed_at','source_ref'],
  completion:['percent','status'],
  checkpoint:['position','lesson_ref'],
  link:['url','label']
};

const MAX_EXT_ID=200;
const MAX_FIELD=500;
export const MAX_OBSERVATIONS=500;

// Returns a normalized record or throws Error with .status for HTTP mapping.
export function normalizeRecord(raw){
  const fail=message=>{throw Object.assign(new Error(message),{status:400})};
  if(!raw||typeof raw!=='object')fail('Record must be an object');
  const {kind,extId,parentExtId,payload}=raw;
  if(!RECORD_KINDS.includes(kind))fail(`Unknown record kind: ${kind}`);
  if(typeof extId!=='string'||!extId.trim()||extId.length>MAX_EXT_ID)fail('extId must be a non-empty string');
  if(parentExtId!=null&&(typeof parentExtId!=='string'||parentExtId.trim().length>MAX_EXT_ID))fail('Invalid parentExtId');
  const clean={};
  const source=payload&&typeof payload==='object'?payload:{};
  for(const field of FIELD_WHITELIST[kind]){
    const value=source[field];
    if(value==null)continue;
    if(typeof value==='number'){if(!Number.isFinite(value))fail(`Invalid ${field}`);clean[field]=value;continue}
    if(typeof value!=='string'||value.length>MAX_FIELD)fail(`Invalid ${field}`);
    clean[field]=value;
  }
  return {kind,extId:extId.trim(),parentExtId:parentExtId==null?null:parentExtId.trim(),payload:clean};
}

export function normalizeObservations(list){
  if(!Array.isArray(list))throw Object.assign(new Error('observations must be an array'),{status:400});
  if(list.length>MAX_OBSERVATIONS)throw Object.assign(new Error('Too many observations in one sync'),{status:413});
  const seen=new Set();
  return list.map(raw=>{
    const record=normalizeRecord(raw);
    const key=`${record.kind}${record.extId}`;
    if(seen.has(key))throw Object.assign(new Error(`Duplicate observation: ${record.kind}/${record.extId}`),{status:400});
    seen.add(key);
    return record;
  });
}

const normText=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

// Deterministic match onto server/curriculum.json. A course matches on its
// exact code (or id); a module matches by normalized name inside the course
// its parent link resolves to. Everything else stays external-only: lessons,
// assignments, grades and checkpoints have no local counterpart and are never
// title-guessed into one. Matches are proposals only — confirmation is manual.
export function matchLocal(record,curriculum,courseLocalId){
  if(record.kind==='course'){
    // Only the explicit code field matches; a title that happens to equal a
    // course code is not an exact-code match.
    const code=normText(record.payload.code);
    if(!code)return null;
    const entry=curriculum.find(c=>normText(c.code)===code||normText(c.id)===code);
    return entry?{localKind:'course',localId:entry.id,method:'exact_code'}:null;
  }
  if(record.kind==='module'&&courseLocalId){
    const entry=curriculum.find(c=>c.id===courseLocalId);
    const title=normText(record.payload.title||record.payload.code);
    if(!entry||!title)return null;
    const index=(entry.modules||[]).findIndex(m=>normText(m.name)===title);
    return index>=0?{localKind:'module',localId:`${entry.id}#${index}`,method:'exact_name'}:null;
  }
  return null;
}

// Diff a stored snapshot against a fresh observation batch. `rows` are the
// current ext_records for (player,source); returns the plan applySync executes.
export function planSync(rows,observations,{now}){
  const byKey=new Map(rows.map(r=>[`${r.kind}${r.ext_id}`,r]));
  const incoming=new Set(observations.map(r=>`${r.kind}${r.extId}`));
  const plan={added:[],changed:[],unchanged:0,retired:[],payloads:new Map()};
  for(const record of observations){
    const key=`${record.kind}${record.extId}`;
    const existing=byKey.get(key);
    const payload=JSON.stringify(record.payload);
    plan.payloads.set(key,{record,payload,existing});
    if(!existing){plan.added.push(record);continue}
    if(existing.status==='retired'||existing.payload!==payload||existing.parent_ext_id!==(record.parentExtId??null)){
      plan.changed.push(record);
    }else plan.unchanged++;
  }
  for(const row of rows){
    if(row.status==='active'&&!incoming.has(`${row.kind}${row.ext_id}`))plan.retired.push(row);
  }
  return plan;
}

const uid=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36);

// Apply one observation batch atomically. `db` is a node:sqlite DatabaseSync.
// Returns the plan plus match results; throws (rolling back) on any error, so
// a partial sync can never persist.
export function syncRecords(db,{playerId,source,observations,curriculum,now}){
  if(!['usci','manual','fixture'].includes(source))throw Object.assign(new Error('Unknown source'),{status:400});
  const records=normalizeObservations(observations);
  const stamp=now||new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try{
    const rows=db.prepare('SELECT * FROM ext_records WHERE player_id=? AND source=?').all(playerId,source);
    const plan=planSync(rows,records,{now:stamp});
    const upsert=db.prepare(`INSERT INTO ext_records(id,player_id,source,kind,ext_id,parent_ext_id,payload,revision,status,first_seen,last_seen)
      VALUES(?,?,?,?,?,?,?,1,'active',?,?)
      ON CONFLICT(player_id,source,kind,ext_id) DO UPDATE SET
        parent_ext_id=excluded.parent_ext_id,payload=excluded.payload,
        revision=ext_records.revision+1,status='active',last_seen=excluded.last_seen`);
    const seenAt=db.prepare('UPDATE ext_records SET last_seen=? WHERE player_id=? AND source=? AND kind=? AND ext_id=?');
    for(const record of records){
      const key=`${record.kind}${record.extId}`;
      const {payload,existing}=plan.payloads.get(key);
      if(existing&&existing.status==='active'&&existing.payload===payload&&existing.parent_ext_id===(record.parentExtId??null)){
        seenAt.run(stamp,playerId,source,record.kind,record.extId);
        continue;
      }
      upsert.run(uid(),playerId,source,record.kind,record.extId,record.parentExtId,payload,stamp,stamp);
    }
    const retire=db.prepare(`UPDATE ext_records SET status='retired',last_seen=? WHERE player_id=? AND source=? AND kind=? AND ext_id=?`);
    for(const row of plan.retired)retire.run(stamp,playerId,source,row.kind,row.ext_id);
    // Deterministic matching: propose links for course records first, then
    // resolve module parents through those links (including ones proposed in
    // this same batch). Manual confirmations are never overwritten by a re-sync.
    const link=db.prepare(`INSERT OR IGNORE INTO ext_links(id,player_id,source,ext_kind,ext_id,local_kind,local_id,match_method,status,created)
      VALUES(?,?,?,?,?,?,?,?,'proposed',?)`);
    const matches=[];
    // Reconcile proposals each sync: a record that stopped matching (or was
    // retired) must not leave a stale proposal behind. Confirmed links are
    // manual decisions and are never touched here.
    db.prepare(`DELETE FROM ext_links WHERE player_id=? AND source=? AND status='proposed' AND ext_kind IN ('course','module')`).run(playerId,source);
    const courseLocal=new Map();
    for(const row of db.prepare(`SELECT ext_id,local_id FROM ext_links WHERE player_id=? AND source=? AND ext_kind='course' AND status IN ('proposed','confirmed')`).all(playerId,source))
      courseLocal.set(row.ext_id,row.local_id);
    for(const record of records){
      if(record.kind!=='course')continue;
      const match=matchLocal(record,curriculum);
      if(!match)continue;
      link.run(uid(),playerId,source,record.kind,record.extId,match.localKind,match.localId,match.method,stamp);
      courseLocal.set(record.extId,match.localId);
      matches.push({kind:record.kind,extId:record.extId,...match});
    }
    for(const record of records){
      if(record.kind!=='module'||!record.parentExtId)continue;
      const match=matchLocal(record,curriculum,courseLocal.get(record.parentExtId));
      if(!match)continue;
      link.run(uid(),playerId,source,record.kind,record.extId,match.localKind,match.localId,match.method,stamp);
      matches.push({kind:record.kind,extId:record.extId,...match});
    }
    db.exec('COMMIT');
    return {added:plan.added.length,changed:plan.changed.length,unchanged:plan.unchanged,retired:plan.retired.length,matches};
  }catch(e){
    db.exec('ROLLBACK');
    throw e;
  }
}

// Read model for the bridge state: active records grouped by kind, confirmed
// and proposed links, and the unmapped list. Never exposes payload fields that
// were not whitelisted (they were dropped at normalize time).
export function bridgeState(db,{playerId,source='usci'}){
  const records=db.prepare(`SELECT kind,ext_id,parent_ext_id,payload,revision,status,first_seen,last_seen FROM ext_records
    WHERE player_id=? AND source=? ORDER BY kind,ext_id`).all(playerId,source);
  const links=db.prepare(`SELECT ext_kind,ext_id,local_kind,local_id,match_method,status,created,confirmed_at FROM ext_links
    WHERE player_id=? AND source=? ORDER BY ext_kind,ext_id`).all(playerId,source);
  return {records,links};
}
