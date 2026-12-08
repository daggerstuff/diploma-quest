import {validateSchedule} from './public/usci-schedule.js';
import {checkScheduleIntegrity,computeProgressSummary,normalizePortalSummary,gradeToGpa} from './public/usci-verify.js';
import http from 'node:http';
import {birthdayStatus} from './birthday.mjs';
import {pipeline} from 'node:stream/promises';
import {pdfVerdict} from './pdf-guard.mjs';
import {spinRound,HR_BET_OPTIONS,HR_LINES} from './high-roller.mjs';
import {publishedRelease} from './app-release.mjs';
import {publishedIosRelease,altStoreSource,publicOrigin} from './ios-release.mjs';
import {NOTIFICATION_KINDS,notificationCopy,notificationView,quietDeliverAfter} from './notifications.mjs';
import {countdownPayload} from './countdown.mjs';
import {zipStore} from './zip.mjs';
import {clamScan,scanFoundSomething} from './clamav.mjs';
import {renderCountdownWallpaper} from './countdown-art.mjs';
import {defaultDataDir} from './data-dir.mjs';
import {BRIDGE_SCHEMA,syncRecords,bridgeState,normalizeObservations,planSync} from './usci-bridge.mjs';
import {COURSEWORK_SCHEMA} from './coursework.mjs';
import {SOURCE_SCHEMA,SYNC_SOURCES,parseExportDocument,exportObservations,classifySync,syncView,staleDaysFromEnv} from './usci-source.mjs';
import {providerInfo,workspaceView} from './workspace.mjs';
import {staleCopyDays} from './reconcile.mjs';
import fs from 'node:fs';
import {inflateSync} from 'node:zlib';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const ROOT=path.dirname(fileURLToPath(import.meta.url));
const DIR=process.env.DQ_DATA_DIR||defaultDataDir(ROOT);
const PORT=Number(process.env.PORT||3000);
const HOST=process.env.HOST||'127.0.0.1';
// The official USCI portal is the only external destination the coursework workspace
// links to. A deployment may point it elsewhere, but workspace.mjs only accepts an
// HTTPS origin, so a bad value cannot turn the link into plain HTTP or a credential URL.
const USCI_PROVIDER=providerInfo(process.env.DQ_USCI_PORTAL);
// The lock-screen wallpaper is a separate deployment; its host comes from the same
// DQ_LOCK_DOMAIN the Caddyfile reads, so a renamed lock host does not strand the link.
function lockWallpaperUrl(){const host=String(process.env.DQ_LOCK_DOMAIN||'').trim().replace(/^https?:\/\//i,'').replace(/\/.*$/,'');return `https://${host||'lock.pixelthis.app'}/`}
const CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
fs.mkdirSync(DIR,{recursive:true,mode:0o700});
fs.mkdirSync(path.join(DIR,'evidence'),{recursive:true,mode:0o700});
// One id per data volume, so a response can prove which origin produced it. The deploy
// gate reads it through Cloudflare's edge: an edge that reaches a stale copy of the app
// answers with a different id, which is what stops a proxied record from passing the gate
// while users land somewhere else.
const INSTANCE_FILE=path.join(DIR,'instance');
let INSTANCE='';
try{INSTANCE=fs.readFileSync(INSTANCE_FILE,'utf8').trim()}catch{}
if(!/^[0-9a-f]{16}$/.test(INSTANCE)){
  INSTANCE=crypto.randomBytes(8).toString('hex');
  fs.writeFileSync(INSTANCE_FILE,INSTANCE+'\n',{mode:0o600});
}
const db=new DatabaseSync(path.join(DIR,'quest.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('master','player')),created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL REFERENCES users(id),name TEXT NOT NULL,avatar TEXT NOT NULL DEFAULT '🦊',legacy_deficit INTEGER);
CREATE TABLE IF NOT EXISTS school_snapshots(id TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id), courses TEXT NOT NULL, saved TEXT NOT NULL, verification_status TEXT NOT NULL DEFAULT 'unverified_paste', proof_score INTEGER NOT NULL DEFAULT 0, integrity_checks TEXT NOT NULL DEFAULT '{}', evidence_hash TEXT, evidence_ref TEXT, verified_by TEXT, verified_at TEXT, review_notes TEXT);
CREATE TABLE IF NOT EXISTS weekly_funds(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,amount_cents INTEGER NOT NULL,PRIMARY KEY(player_id,week));
CREATE TABLE IF NOT EXISTS activity(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,ref TEXT NOT NULL,xp INTEGER NOT NULL,coins INTEGER NOT NULL,week TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(player_id,kind,ref));
CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),kind TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL DEFAULT 0,detail TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,status TEXT NOT NULL,grade TEXT,source TEXT NOT NULL,filename TEXT,sha256 TEXT,state TEXT NOT NULL CHECK(state IN ('pending','accepted','rejected')),reviewer TEXT,reviewed_at TEXT,created TEXT NOT NULL);
-- Sizes live in their own table so a code-only rollback still sees the original 12-column
-- evidence table and its column-less INSERT keeps working against the upgraded database.
CREATE TABLE IF NOT EXISTS evidence_bytes(evidence_id TEXT PRIMARY KEY REFERENCES evidence(id),player_id TEXT NOT NULL REFERENCES players(id),bytes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS school_snapshot_bytes(snapshot_id TEXT PRIMARY KEY REFERENCES school_snapshots(id),player_id TEXT NOT NULL REFERENCES players(id),bytes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS official(player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,evidence_id TEXT NOT NULL REFERENCES evidence(id),reviewed_at TEXT NOT NULL,PRIMARY KEY(player_id,course_id));
CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),reward_id TEXT NOT NULL,coins INTEGER NOT NULL,amount_cents INTEGER NOT NULL,fulfilled INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS milestone_claims(player_id TEXT NOT NULL REFERENCES players(id),milestone_id TEXT NOT NULL,PRIMARY KEY(player_id,milestone_id));
CREATE TABLE IF NOT EXISTS mystery_claims(player_id TEXT NOT NULL REFERENCES players(id),week TEXT NOT NULL,PRIMARY KEY(player_id,week));
CREATE TABLE IF NOT EXISTS birthday_gift_claims(player_id TEXT NOT NULL REFERENCES players(id),gift_id TEXT NOT NULL,claim_id TEXT NOT NULL REFERENCES claims(id),PRIMARY KEY(player_id,gift_id));
CREATE TABLE IF NOT EXISTS birthday_wishes(claim_id TEXT PRIMARY KEY REFERENCES claims(id) ON DELETE CASCADE,wish TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence_audits(evidence_id TEXT PRIMARY KEY REFERENCES evidence(id) ON DELETE CASCADE,player_id TEXT NOT NULL REFERENCES players(id),confidence INTEGER NOT NULL,verdict TEXT NOT NULL,course_code TEXT,grade TEXT,gpa REAL,notes TEXT,flags TEXT,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS course_xp(player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,PRIMARY KEY(player_id,course_id));`);
db.exec(`CREATE TABLE IF NOT EXISTS onboarding(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, completed_at TEXT NOT NULL);`);
db.exec(`CREATE TABLE IF NOT EXISTS birthday_events(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
event_id TEXT NOT NULL, viewed_at TEXT NOT NULL, dismissed_at TEXT,
PRIMARY KEY(user_id,event_id));`);
db.exec(`CREATE TABLE IF NOT EXISTS casino(
player_id TEXT PRIMARY KEY REFERENCES players(id),
spins INTEGER NOT NULL DEFAULT 5,
synced_at TEXT NOT NULL,
shields INTEGER NOT NULL DEFAULT 0,
rival_index INTEGER NOT NULL DEFAULT 0,
rival_hp INTEGER NOT NULL DEFAULT 3,
week TEXT NOT NULL DEFAULT '',
week_coins INTEGER NOT NULL DEFAULT 0,
raid_loots TEXT NOT NULL DEFAULT '[]',
raid_mask INTEGER NOT NULL DEFAULT 0,
raid_trap INTEGER NOT NULL DEFAULT -1,
raid_id TEXT NOT NULL DEFAULT '',
raid_bank INTEGER NOT NULL DEFAULT 0,
cycles INTEGER NOT NULL DEFAULT 0);`);
db.exec(`CREATE TABLE IF NOT EXISTS high_roller(
player_id TEXT PRIMARY KEY REFERENCES players(id),
free_spins INTEGER NOT NULL DEFAULT 0,
bet_per_line INTEGER NOT NULL DEFAULT 1,
lines INTEGER NOT NULL DEFAULT 20,
last_round TEXT NOT NULL DEFAULT '',
updated TEXT NOT NULL);`);
db.exec(`CREATE TABLE IF NOT EXISTS focus_sessions(
player_id TEXT PRIMARY KEY REFERENCES players(id),
token_hash TEXT NOT NULL,
preset TEXT NOT NULL,
started TEXT NOT NULL,
ends_at TEXT NOT NULL,
course_id TEXT NOT NULL DEFAULT '');`);
db.exec(`CREATE TABLE IF NOT EXISTS study_questions(player_id TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,day));
CREATE TABLE IF NOT EXISTS study_checkins(player_id TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,day));
CREATE TABLE IF NOT EXISTS study_streaks(player_id TEXT PRIMARY KEY REFERENCES players(id),current INTEGER NOT NULL DEFAULT 0,best INTEGER NOT NULL DEFAULT 0,last_date TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS study_quizzes(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),course_id TEXT NOT NULL,module_index INTEGER NOT NULL,payload TEXT NOT NULL,claimed INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,score INTEGER,scored TEXT);
CREATE TABLE IF NOT EXISTS study_notes(id TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES players(id),course_id TEXT NOT NULL,module_name TEXT NOT NULL,prompt TEXT NOT NULL,response TEXT NOT NULL,mode TEXT NOT NULL,created TEXT NOT NULL);`);
// One server-owned inbox per account, shared by every client. Clearing is a per-user
// watermark instead of a per-row sweep, so "clear all" is a single write that every
// device observes on its next sync rather than a race between concurrent deletes.
db.exec(`CREATE TABLE IF NOT EXISTS notifications(
id TEXT PRIMARY KEY,
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
kind TEXT NOT NULL,
title TEXT NOT NULL,
body TEXT NOT NULL,
tone TEXT NOT NULL DEFAULT 'info',
action TEXT,
created TEXT NOT NULL,
read_at TEXT,
dismissed_at TEXT);
CREATE INDEX IF NOT EXISTS notifications_user_created ON notifications(user_id,created);
CREATE TABLE IF NOT EXISTS notification_clears(
user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
cleared_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notification_prefs(
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
kind TEXT NOT NULL,
enabled INTEGER NOT NULL DEFAULT 1,
PRIMARY KEY(user_id,kind));`);
// Consent is captured per data category, with the copy the player agreed to and the version
// of that copy. Withdrawing it never hides data the player already stored: reads and deletes
// stay available, only new writes to that category are refused.
db.exec(`CREATE TABLE IF NOT EXISTS consents(
player_id TEXT NOT NULL REFERENCES players(id),
category TEXT NOT NULL,
granted INTEGER NOT NULL DEFAULT 0,
version INTEGER NOT NULL DEFAULT 1,
updated TEXT NOT NULL,
PRIMARY KEY(player_id,category));`);
// Policy acceptance is separate from the per-category data consent above: it is the
// notice-and-terms agreement every account gives once, and withdrawing it is account
// deletion, not a toggle. The version pins which served text was read.
db.exec(`CREATE TABLE IF NOT EXISTS policy_acceptance(
player_id TEXT PRIMARY KEY REFERENCES players(id),
version INTEGER NOT NULL,
accepted TEXT NOT NULL);`);
// Quiet hours and coalescing need two more columns on the inbox; add them once to a
// database that predates them, like the other guarded columns below.
const notificationColumns=db.prepare('PRAGMA table_info(notifications)').all().map(column=>column.name);
if(!notificationColumns.includes('deliver_after'))db.exec('ALTER TABLE notifications ADD COLUMN deliver_after TEXT');
if(!notificationColumns.includes('event_count'))db.exec('ALTER TABLE notifications ADD COLUMN event_count INTEGER NOT NULL DEFAULT 1');
// Existing databases predate the mastery score; add it once, without a migration framework.
const quizColumns=db.prepare('PRAGMA table_info(study_quizzes)').all().map(column=>column.name);
if(!quizColumns.includes('score'))db.exec('ALTER TABLE study_quizzes ADD COLUMN score INTEGER');
if(!quizColumns.includes('scored'))db.exec('ALTER TABLE study_quizzes ADD COLUMN scored TEXT');
// The arcade wallet freezes a legacy redemption hole once, so later study earnings stay study coins.
const playerColumns=db.prepare('PRAGMA table_info(players)').all().map(column=>column.name);
if(!playerColumns.includes('legacy_deficit'))db.exec('ALTER TABLE players ADD COLUMN legacy_deficit INTEGER');
// Snapshot the hole now, before the server accepts requests: once post-split earnings exist the
// ledger can no longer tell them apart from the pre-split balance, and a late snapshot would
// misclassify those earnings as arcade coins.
db.exec(`UPDATE players SET legacy_deficit=COALESCE((SELECT MAX(0,-COALESCE(SUM(CASE WHEN kind IN ('earn','mystery','birthday_gift','redeem') THEN coins END),0)) FROM ledger WHERE ledger.player_id=players.id),0) WHERE legacy_deficit IS NULL`);
// The arcade long arc (trap digs, raid gambling, camp cycles) adds columns to live databases too.
const casinoColumns=db.prepare('PRAGMA table_info(casino)').all().map(column=>column.name);
for(const [name,ddl] of [['raid_trap','INTEGER NOT NULL DEFAULT -1'],['raid_id',"TEXT NOT NULL DEFAULT ''"],['raid_bank','INTEGER NOT NULL DEFAULT 0'],['cycles','INTEGER NOT NULL DEFAULT 0']])if(!casinoColumns.includes(name))db.exec(`ALTER TABLE casino ADD COLUMN ${name} ${ddl}`);
// The per-learner evidence quota needs a byte count; rows without one are sized from disk once.
for(const row of db.prepare('SELECT e.id,e.player_id,e.filename FROM evidence e LEFT JOIN evidence_bytes b ON b.evidence_id=e.id WHERE b.evidence_id IS NULL AND e.filename IS NOT NULL').all()){
  let size=null;try{size=fs.statSync(path.join(DIR,'evidence',path.basename(row.filename))).size}catch{}
  if(size!=null)db.prepare('INSERT OR IGNORE INTO evidence_bytes VALUES(?,?,?)').run(row.id,row.player_id,size);
}
const snapshotCols=db.prepare('PRAGMA table_info(school_snapshots)').all();
if(snapshotCols.length>0){
  const hasId=snapshotCols.some(c=>c.name==='id');
  const playerIdPk=snapshotCols.some(c=>c.name==='player_id'&&c.pk===1);
  if(!hasId||playerIdPk){
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE school_snapshots_v2(
        id TEXT PRIMARY KEY,
        player_id TEXT NOT NULL REFERENCES players(id),
        courses TEXT NOT NULL,
        saved TEXT NOT NULL,
        verification_status TEXT NOT NULL DEFAULT 'unverified_paste',
        proof_score INTEGER NOT NULL DEFAULT 0,
        integrity_checks TEXT NOT NULL DEFAULT '{}',
        evidence_hash TEXT,
        evidence_ref TEXT,
        verified_by TEXT,
        verified_at TEXT,
        review_notes TEXT
      );
      INSERT INTO school_snapshots_v2(id,player_id,courses,saved,verification_status,proof_score,integrity_checks)
        SELECT lower(hex(randomblob(16))),player_id,courses,saved,'unverified_paste',0,'{}' FROM school_snapshots;
      DROP TABLE school_snapshots;
      ALTER TABLE school_snapshots_v2 RENAME TO school_snapshots;
      COMMIT;
    `);
  }else{
    const existingColNames=snapshotCols.map(c=>c.name);
    for(const [name,ddl] of [
      ['verification_status',"TEXT NOT NULL DEFAULT 'unverified_paste'"],
      ['proof_score','INTEGER NOT NULL DEFAULT 0'],
      ['integrity_checks',"TEXT NOT NULL DEFAULT '{}'"],
      ['evidence_hash','TEXT'],
      ['evidence_ref','TEXT'],
      ['verified_by','TEXT'],
      ['verified_at','TEXT'],
      ['review_notes','TEXT']
    ])if(!existingColNames.includes(name))db.exec(`ALTER TABLE school_snapshots ADD COLUMN ${name} ${ddl}`);
  }
}
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_school_snapshots_evidence_hash ON school_snapshots(evidence_hash);
  CREATE INDEX IF NOT EXISTS idx_school_snapshots_player ON school_snapshots(player_id, saved DESC);
`);
db.exec(BRIDGE_SCHEMA);
db.exec(COURSEWORK_SCHEMA);
db.exec(SOURCE_SCHEMA);
// DIP-55: checkpoints carry a revision so a client can detect that another
// device moved the position first. Rows predating the column read as 1.
const checkpointCols=db.prepare('PRAGMA table_info(coursework_checkpoints)').all().map(c=>c.name);
if(!checkpointCols.includes('revision'))db.exec('ALTER TABLE coursework_checkpoints ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
for(const row of db.prepare('SELECT s.id,s.player_id,s.evidence_ref FROM school_snapshots s LEFT JOIN school_snapshot_bytes b ON b.snapshot_id=s.id WHERE b.snapshot_id IS NULL AND s.evidence_ref IS NOT NULL').all()){
  let size=null;try{size=fs.statSync(path.join(DIR,'evidence',path.basename(row.evidence_ref))).size}catch{}
  if(size!=null)db.prepare('INSERT OR IGNORE INTO school_snapshot_bytes VALUES(?,?,?)').run(row.id,row.player_id,size);
}
function birthdayFor(user) {
  if (user.role !== 'player') return {eligible:false};
  const event = birthdayStatus();
  if (!event.eligible) return event;
  const saved = one('SELECT viewed_at, dismissed_at FROM birthday_events WHERE user_id=? AND event_id=?', user.id, event.eventId);
  return {...event, viewedAt:saved?.viewed_at??null, dismissedAt:saved?.dismissed_at??null, shouldShow:!saved?.dismissed_at};
}
const curriculum=JSON.parse(fs.readFileSync(path.join(ROOT,'curriculum.json'),'utf8'));
const courseMap=new Map(curriculum.map(c=>[c.id,c]));
// Every module the curriculum ships, whether or not the learner has touched it yet: a summary
// denominator of "touched" reads as "0 modules" to a new player and understates the plan.
const CURRICULUM_MODULES=curriculum.reduce((sum,c)=>sum+(c.modules?.length||0),0);
const rewards=[{id:'treat',name:'Little Treat',coins:10},{id:'shopping',name:'Shopping Credit',coins:20},{id:'food',name:'Food or Fun',coins:40},{id:'special',name:'Something Special',coins:60},{id:'saving',name:'Big Reward',coins:200}];
const milestones=[{id:'first',name:'First course completed',courses:1,cents:750},{id:'second',name:'Second course completed',courses:2,cents:1000},{id:'third',name:'Third course completed',courses:3,cents:2000},...[6,9,12,15,18,21,24,27].map(n=>({id:'courses-'+n,name:n+' courses completed',courses:n,cents:2000})),{id:'half',name:'Halfway to diploma',credits:12,cents:3000}];
const now=()=>new Date().toISOString();
const uid=()=>crypto.randomUUID();
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const secret=()=>crypto.randomBytes(32).toString('base64url');
const passhash=p=>{const salt=crypto.randomBytes(16);return `${salt.toString('hex')}:${crypto.scryptSync(p,salt,64).toString('hex')}`};
const passcheck=(p,h)=>{const [salt,stored]=h.split(':');if(!salt||!stored||stored.length!==128)return false;return crypto.timingSafeEqual(crypto.scryptSync(p,Buffer.from(salt,'hex'),64),Buffer.from(stored,'hex'))};
const validPass=p=>typeof p==='string'&&p.length>=12&&Buffer.byteLength(p)<=256;
const validUser=u=>typeof u==='string'&&/^[a-zA-Z0-9_.-]{3,30}$/.test(u);
const localDate=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
function weekId(d=new Date()){const str=localDate(d);const v=new Date(str+'T12:00:00Z');const offset=(v.getUTCDay()+6)%7;v.setUTCDate(v.getUTCDate()-offset);return v.toISOString().slice(0,10)}
function shiftDate(dateStr,days){const d=new Date(dateStr+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
const one=(sql,...params)=>db.prepare(sql).get(...params);
const all=(sql,...params)=>db.prepare(sql).all(...params);
const run=(sql,...params)=>db.prepare(sql).run(...params);
// Expired sessions and invites are only filtered at read time otherwise; sweep them so the tables stay small.
function pruneExpired(){const nowMs=Date.now();try{run('DELETE FROM sessions WHERE expires<=?',nowMs);run('DELETE FROM invites WHERE expires<=?',nowMs)}catch(e){console.error('prune failed',e)}}
pruneExpired();
if(process.env.DQ_TEST!=='1'){const pruneTimer=setInterval(pruneExpired,60*60*1000);pruneTimer.unref()}
// Evidence rows that predate the audit table get their pre-screen once at boot; per-row
// failures are swallowed so one bad file cannot keep the server from starting.
for(const row of db.prepare('SELECT e.id,e.player_id FROM evidence e LEFT JOIN evidence_audits a ON a.evidence_id=e.id WHERE a.evidence_id IS NULL').all()){
  try{ auditEvidenceRow(row.id,row.player_id); }catch{}
}
const err=(status,message)=>Object.assign(new Error(message),{status});
// Registration rejects a second player inside tx(); master views resolve that sole player.
function getPlayer(user){if(user.role==='player')return one('SELECT * FROM players WHERE user_id=?',user.id);return one('SELECT * FROM players ORDER BY rowid LIMIT 1')}
function auth(req){const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];if(!token)return null;const s=one('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.id_hash=? AND sessions.expires>?',hash(token),Date.now());return s||null}
function setCookie(res,token,clear=false){res.setHeader('Set-Cookie',`dq_session=${token}; HttpOnly; SameSite=Strict; Path=/; ${clear?'Max-Age=0':'Max-Age=604800'}${process.env.DQ_SECURE_COOKIE==='1'?'; Secure':''}`)}
function startSession(res,user){const token=secret();run('INSERT INTO sessions VALUES(?,?,?)',hash(token),user.id,Date.now()+7*86400000);setCookie(res,token)}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});res.end(JSON.stringify(data))}
// A wallpaper is a snapshot, so this endpoint exists to be *re-fetched* on a schedule. The
// buffer is keyed by the countdown minute, which keeps a midnight automation cheap.
const countdownImages=new Map();
// The last minute before the target renders the same days/hours/minutes as the instant itself,
// so `reached` belongs to the key: without it the cached unreached card outlives the target.
export function countdownImageKey(status,width,height){
  return `${status.target}|${status.title}|${status.days}|${status.hours}|${status.minutes}|${status.reached}|${width}x${height}`;
}
function countdownImage(req,res){
  const params=new URL(req.url,'http://localhost').searchParams;
  const clamp=(raw,fallback,min,max)=>{const value=Math.round(Number(raw));return Number.isFinite(value)&&value>0?Math.min(max,Math.max(min,value)):fallback};
  const width=clamp(params.get('w'),1080,360,2160);
  const height=clamp(params.get('h'),Math.round(width*16/9),360,3840);
  const status=countdownPayload();
  const key=countdownImageKey(status,width,height);
  let png=countdownImages.get(key);
  if(!png){
    png=renderCountdownWallpaper(status,{width,height});
    countdownImages.set(key,png);
    if(countdownImages.size>8)countdownImages.delete(countdownImages.keys().next().value);
  }
  res.writeHead(200,{'Content-Type':'image/png','Content-Length':png.length,'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff','Content-Disposition':'inline; filename="diploma-quest-countdown.png"','Referrer-Policy':'no-referrer'});
  return res.end(png);
}
function body(req,limit=7000000){return new Promise((resolve,reject)=>{let size=0,parts=[];req.on('data',b=>{size+=b.length;if(size>limit){reject(err(413,'Request too large'));req.destroy()}else parts.push(b)});req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')||'{}'))}catch{reject(err(400,'Invalid JSON'))}});req.on('error',reject)})}
// Behind the Caddy container every request shares one socket address, so the
// client address comes from X-Forwarded-For - but only when DQ_TRUST_PROXY=1
// and the API is reachable only through that proxy (compose publishes it on
// loopback). Caddy discards a client-supplied header by default and sets it to
// the observed peer, so the last hop is the real client.
function clientIp(req){
  const forwarded=req.headers['x-forwarded-for'];
  if(process.env.DQ_TRUST_PROXY==='1'&&typeof forwarded==='string'){
    const hops=forwarded.split(',').map(v=>v.trim()).filter(Boolean);
    if(hops.length)return hops[hops.length-1];
  }
  return req.socket.remoteAddress||'unknown';
}
const authAttempts=new Map();
function throttleAuth(req,pathname){
  if(!['/api/setup','/api/login','/api/register'].includes(pathname))return;
  const ip=clientIp(req);const key=pathname+':'+ip;const t=Date.now();
  const entry=authAttempts.get(key)||{count:0,start:t};
  if(t-entry.start>15*60*1000){entry.count=0;entry.start=t}
  entry.count++;authAttempts.set(key,entry);
  if(entry.count>30)throw err(429,'Too many authentication attempts. Retry later');
  if(authAttempts.size>5000)for(const [k,v] of authAttempts)if(t-v.start>15*60*1000)authAttempts.delete(k);
}
const apiBuckets=new Map();
const API_RATE_PER_MIN=Number(process.env.DQ_API_RATE_PER_MIN||240);
const ANON_RATE_PER_MIN=Number(process.env.DQ_ANON_RATE_PER_MIN||60);
// Fixed-window counters per signed-in user (or per address before sign-in), so
// one client cannot drain the study budget or hammer the API. Reads and writes
// share a bucket; the auth endpoints keep their own stricter long window.
function throttleApi(req,user){
  const key=user?`user:${user.id}`:`ip:${clientIp(req)}`;
  const limit=user?API_RATE_PER_MIN:ANON_RATE_PER_MIN;
  const t=Date.now(),entry=apiBuckets.get(key);
  const bucket=entry&&t-entry.start<60000?entry:{start:t,count:0};
  bucket.count++;apiBuckets.set(key,bucket);
  if(bucket.count>limit){
    const retry=Math.max(1,Math.ceil((bucket.start+60000-t)/1000));
    throw Object.assign(err(429,'Too many requests. Retry later'),{retryAfter:retry});
  }
  if(apiBuckets.size>5000)for(const [k,v] of apiBuckets)if(t-v.start>=60000)apiBuckets.delete(k);
}
// The release metadata paths hash the whole archive to prove it still matches its manifest, which
// costs far more than a normal request and blocks the event loop while it runs. They keep a small
// budget of their own on top of the shared anonymous one: a phone reads the source once per
// refresh, so a refusal here only ever reaches a loop.
const releaseChecks=new Map();
const RELEASE_RATE_PER_MIN=Number(process.env.DQ_RELEASE_RATE_PER_MIN||12);
const RELEASE_PATHS=new Set(['/api/ios-release','/altstore.json','/ipa/diploma-quest-latest.ipa']);
function throttleRelease(req,pathname){
  if(!RELEASE_PATHS.has(pathname))return;
  const ip=clientIp(req),t=Date.now(),entry=releaseChecks.get(ip);
  const bucket=entry&&t-entry.start<60000?entry:{start:t,count:0};
  bucket.count++;releaseChecks.set(ip,bucket);
  if(bucket.count>RELEASE_RATE_PER_MIN){
    const retry=Math.max(1,Math.ceil((bucket.start+60000-t)/1000));
    throw Object.assign(err(429,'Too many release checks. Retry later'),{retryAfter:retry});
  }
  if(releaseChecks.size>5000)for(const [k,v] of releaseChecks)if(t-v.start>=60000)releaseChecks.delete(k);
}
function forbidCrossSite(req){const origin=req.headers.origin;if(origin){const host=req.headers.host;const expected=`${process.env.DQ_SECURE_COOKIE==='1'?'https':'http'}://${host}`;if(origin!==expected)throw err(403,'Invalid request origin')}else if(req.headers['sec-fetch-site']==='cross-site')throw err(403,'Cross-site request blocked')}
function ledger(pid,kind,coins,amount_cents,detail){run('INSERT INTO ledger VALUES(?,?,?,?,?,?,?)',uid(),pid,kind,coins,amount_cents,detail,now())}
const funding=(pid,week)=>!!one('SELECT 1 FROM weekly_funds WHERE player_id=? AND week=?',pid,week);
function regularEarn(pid,wanted,week){if(!funding(pid,week))return 0;const used=one("SELECT COALESCE(SUM(coins),0) as c FROM activity WHERE player_id=? AND week=? AND kind IN ('focus','module','weekly','quiz')",pid,week).c;return Math.max(0,Math.min(wanted,60-used))}
const FOCUS_PRESETS={
  sprint:{minutes:15,xp:20,coins:6,spins:6},
  classic:{minutes:25,xp:30,coins:10,spins:10},
  deep:{minutes:45,xp:55,coins:14,spins:15}
};
const FOCUS_PRESET_ALIASES={sprint:'sprint','15':'sprint',classic:'classic','25':'classic',deep:'deep','45':'deep'};
function focusPreset(body={}){
  const requested=String(body.preset??'').trim().toLowerCase()||String(body.minutes??'classic');
  const name=FOCUS_PRESET_ALIASES[requested];
  const preset=name&&FOCUS_PRESETS[name];
  if(!preset)throw err(400,'Unknown focus preset');
  return {...preset,name};
}
// Both focus paths pay through here so the daily cap, streak and funding rules cannot drift.
function payFocus(p,preset,courseId=''){
const w=weekId(),day=localDate();
const n=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",p.id,day+'#%').n;
if(n>=2)throw err(409,'Maximum two rewarded focus sessions per day');
const streak=touchStreak(p.id);
const coins=regularEarn(p.id,preset.coins+streak.bonusCoins,w);
const r=activity(p.id,'focus',`${day}#${n+1}:${preset.name}${courseId?':'+courseId:''}`,preset.xp+streak.bonusXp,coins,w);
const spins=casinoGrantSpins(p.id,preset.spins);
return {...r,spins,preset:preset.name,minutes:preset.minutes,streak:streakView(p.id)};}
function streakView(pid){
  const row=one('SELECT current,best,last_date FROM study_streaks WHERE player_id=?',pid)||{current:0,best:0,last_date:''};
  const today=localDate(),yesterday=shiftDate(today,-1);
  const studiedToday=row.last_date===today,studiedYesterday=row.last_date===yesterday;
  const current=studiedToday?Math.max(1,row.current):studiedYesterday?row.current:0;
  const best=Math.max(row.best,current);
  return {current,best,lastStudyDate:row.last_date,studiedToday,streakAtRisk:current>0&&!studiedToday};
}
function touchStreak(pid){
  const today=localDate(),yesterday=shiftDate(today,-1);
  const row=one('SELECT current,best,last_date FROM study_streaks WHERE player_id=?',pid)||{current:0,best:0,last_date:''};
  let current=row.current,best=row.best,last=row.last_date,incremented=false,bonusXp=0,bonusCoins=0;
  if(last!==today){
    incremented=true;
    if(last===yesterday){
      current+=1;
      bonusXp=Math.min(current,5)*10;
      bonusCoins=current%7===0?3:1;
    }else current=1;
    best=Math.max(best,current);
    run('INSERT INTO study_streaks(player_id,current,best,last_date) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET current=excluded.current,best=excluded.best,last_date=excluded.last_date',pid,current,best,today);
  }
  return {incremented,bonusXp,bonusCoins,current,best,lastDate:today};
}
function activity(pid,kind,ref,xp,coins,week){const id=uid();run('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)',id,pid,kind,ref,xp,coins,week,now());if(coins)ledger(pid,'earn',coins,0,kind+': '+ref);return {xp,coins}}
// ── notifications ──────────────────────────────────────────────────────────
// The server owns notification copy and lifecycle; clients only render and report
// read, dismiss and clear. Reads are always re-derived from the database, so a
// change made on one device is what every other device receives next.
const NOTIFICATION_LIMIT=40;
const NOTIFICATION_STREAMS=new Map();
// Quiet hours are a New York wall-clock window, never the device's. Minutes after local
// midnight; equal values mean the account has no quiet window. The window math lives in
// notifications.mjs with the rest of the notification policy, so it is testable alone.
const QUIET_START=Number(process.env.DQ_QUIET_START??1290);
const QUIET_END=Number(process.env.DQ_QUIET_END??420);
const COALESCE_MS=60*60*1000;
// Counters only, never payloads: a title or a body can name a course. They exist to
// answer "is the inbox used?" without turning the log into a reading list.
const noteCounters={produced:new Map(),coalesced:new Map(),read:0,cleared:0};
const bumpNote=(map,key)=>{const n=(map.get(key)||0)+1;map.set(key,n);return n};
const notificationEnabled=(userId,kind)=>one('SELECT enabled FROM notification_prefs WHERE user_id=? AND kind=?',userId,kind)?.enabled!==0;
function notificationPrefs(userId){
  const rows=all('SELECT kind,enabled FROM notification_prefs WHERE user_id=?',userId);
  const prefs={};
  for(const kind of NOTIFICATION_KINDS)prefs[kind]=rows.find(r=>r.kind===kind)?.enabled!==0;
  return prefs;
}
function notifyUser(userId,kind,vars={}){
  if(!userId)return null;
  const at=now();
  if(!notificationEnabled(userId,kind))return null;
  // A burst of the same kind is one note with a count, not a stack: the panel answers
  // "what changed on the other side", and ten rows saying the same thing is noise.
  const since=new Date(Date.parse(at)-COALESCE_MS).toISOString();
  const existing=one('SELECT * FROM notifications WHERE user_id=? AND kind=? AND dismissed_at IS NULL AND (created>=? OR deliver_after>?) ORDER BY created DESC LIMIT 1',userId,kind,since,at);
  if(existing){
    const count=(existing.event_count||1)+1;
    const copy=notificationCopy(kind,{...vars,count});
    if(!copy)return null;
    run('UPDATE notifications SET title=?,body=?,tone=?,action=?,event_count=?,read_at=NULL WHERE id=?',copy.title,copy.body,copy.tone,copy.action,count,existing.id);
    const seen=bumpNote(noteCounters.coalesced,kind);
    // Deferred like the publish: an enclosing transaction may still roll this back.
    setImmediate(()=>{
      publishNotifications(userId);
      console.log(JSON.stringify({event:'quest_note_coalesced',kind,count,events:seen}));
    });
    return existing.id;
  }
  const copy=notificationCopy(kind,vars);
  if(!copy)return null;
  const id=uid();
  const deliverAfter=quietDeliverAfter(new Date(at),QUIET_START,QUIET_END);
  run('INSERT INTO notifications(id,user_id,kind,title,body,tone,action,created,deliver_after,event_count) VALUES(?,?,?,?,?,?,?,?,?,1)',id,userId,kind,copy.title,copy.body,copy.tone,copy.action,at,deliverAfter);
  const seen=bumpNote(noteCounters.produced,kind);
  // Publishing on the next turn lets an enclosing transaction commit (or roll back)
  // first, so a stream never announces a row the transaction then discards.
  setImmediate(()=>{
    publishNotifications(userId);
    console.log(JSON.stringify({event:'quest_note_produced',kind,count:seen,held:!!deliverAfter}));
  });
  return id;
}
const playerUserId=pid=>one('SELECT user_id FROM players WHERE id=?',pid)?.user_id||null;
const masterUserId=()=>one("SELECT id FROM users WHERE role='master' ORDER BY created LIMIT 1")?.id||null;
const notifyPlayer=(pid,kind,vars={})=>notifyUser(playerUserId(pid),kind,vars);
const notifyMaster=(kind,vars={})=>notifyUser(masterUserId(),kind,vars);
const clearedAtFor=userId=>one('SELECT cleared_at FROM notification_clears WHERE user_id=?',userId)?.cleared_at||'';
// A note held behind quiet hours is invisible to every reader until its hour comes, so
// the night's notes arrive together on the first morning sync instead of waking a phone.
function visibleNotifications(userId,limit=NOTIFICATION_LIMIT){
  return all('SELECT * FROM notifications WHERE user_id=? AND dismissed_at IS NULL AND created>=? AND (deliver_after IS NULL OR deliver_after<=?) ORDER BY created DESC LIMIT ?',userId,clearedAtFor(userId),now(),limit);
}
const unreadNotifications=userId=>one('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL AND dismissed_at IS NULL AND created>=? AND (deliver_after IS NULL OR deliver_after<=?)',userId,clearedAtFor(userId),now()).n;
function notificationsPayload(user,limit=NOTIFICATION_LIMIT){
  return {items:visibleNotifications(user.id,limit).map(notificationView),unread:unreadNotifications(user.id),clearedAt:clearedAtFor(user.id),prefs:notificationPrefs(user.id),serverTime:now()};
}
const notificationsSummary=user=>({items:visibleNotifications(user.id,12).map(notificationView),unread:unreadNotifications(user.id),clearedAt:clearedAtFor(user.id),prefs:notificationPrefs(user.id)});
function notificationIds(input){
  const raw=Array.isArray(input?.ids)?input.ids:[input?.id];
  return raw.filter(id=>typeof id==='string'&&id.length<=64).slice(0,50);
}
function markNotificationsRead(userId,ids){
  const at=now();
  let affected=0;
  if(!ids.length)affected=run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND dismissed_at IS NULL',at,userId).changes;
  else for(const id of ids)affected+=run('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?',at,id,userId).changes;
  if(affected)noteCounters.read+=affected;
  setImmediate(()=>{
    publishNotifications(userId);
    if(affected)console.log(JSON.stringify({event:'quest_notes_read',affected,total:noteCounters.read}));
  });
  return notificationsPayload({id:userId});
}
function dismissNotifications(userId,ids){
  const at=now();
  for(const id of ids)run('UPDATE notifications SET dismissed_at=COALESCE(dismissed_at,?) WHERE id=? AND user_id=?',at,id,userId);
  publishNotifications(userId);
  return notificationsPayload({id:userId});
}
function clearNotifications(userId){
  const at=now();
  run('INSERT INTO notification_clears(user_id,cleared_at) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET cleared_at=excluded.cleared_at',userId,at);
  const affected=run('UPDATE notifications SET dismissed_at=COALESCE(dismissed_at,?) WHERE user_id=?',at,userId).changes;
  noteCounters.cleared+=affected;
  setImmediate(()=>{
    publishNotifications(userId);
    console.log(JSON.stringify({event:'quest_notes_cleared',affected,total:noteCounters.cleared}));
  });
  return notificationsPayload({id:userId});
}
// The web and PWA panels subscribe here so a write on any device reaches every open
// tab without polling. Native clients use the same payload from bootstrap and the
// plain endpoint; the contract is identical, only the transport differs.
// A subscriber that stops reading makes res.write() buffer instead of throwing, so
// whole inbox snapshots would pile up in memory. One frame goes out only while the
// socket keeps draining; past the cap the stream is closed and the panel reconnects
// with a fresh snapshot.
const STREAM_BUFFER_LIMIT=262144;
const sessionHashOf=req=>{const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];return token?hash(token):''};
const sessionLive=idHash=>!!idHash&&!!one('SELECT 1 FROM sessions WHERE id_hash=? AND expires>?',idHash,Date.now());
function streamSend(entry,frame){
  if(entry.dead)return false;
  if(entry.res.writableLength>STREAM_BUFFER_LIMIT){entry.close();return false}
  try{entry.res.write(frame);return true}catch{entry.close();return false}
}
function publishNotifications(userId){
  const streams=NOTIFICATION_STREAMS.get(userId);
  if(!streams?.size)return;
  const frame=`event: notifications\ndata: ${JSON.stringify(notificationsPayload({id:userId}))}\n\n`;
  for(const entry of [...streams]){
    // Admission is not delivery: a session revoked after this stream opened stops
    // receiving here, while the account's other live sessions stay connected.
    if(!sessionLive(entry.sessionHash)){entry.close();continue}
    streamSend(entry,frame);
  }
}
function revokeNotificationStreams(idHash){
  if(!idHash)return;
  for(const streams of NOTIFICATION_STREAMS.values())
    for(const entry of [...streams])if(entry.sessionHash===idHash)entry.close();
}
function openNotificationStream(req,res,user){
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff'});
  res.write(`retry: 5000\nevent: notifications\ndata: ${JSON.stringify(notificationsPayload(user))}\n\n`);
  const streams=NOTIFICATION_STREAMS.get(user.id)||new Set();
  const entry={res,sessionHash:sessionHashOf(req),dead:false,heartbeat:null,close:null};
  entry.close=()=>{if(entry.dead)return;entry.dead=true;clearInterval(entry.heartbeat);streams.delete(entry);if(!streams.size)NOTIFICATION_STREAMS.delete(user.id);try{res.end()}catch{}};
  streams.add(entry);NOTIFICATION_STREAMS.set(user.id,streams);
  entry.heartbeat=setInterval(()=>streamSend(entry,': keep-alive\n\n'),25000);
  req.on('close',entry.close);res.on('close',entry.close);res.on('error',entry.close);
}
const XP_PER_LEVEL=300;
const RANKS=[{level:1,title:'Apprentice Scholar'},{level:3,title:'Trailblazer'},{level:6,title:'Lorekeeper'},{level:10,title:'Scholar Knight'},{level:15,title:'Diploma Grandmaster'}];
function rankForLevel(level){let title=RANKS[0].title;for(const rank of RANKS)if(level>=rank.level)title=rank.title;return title}
function nextRankFor(level){return RANKS.find(rank=>rank.level>level)||null}
// A study day is any rewarded study action, not just a focus session. Module rows carry no
// date in their ref, so their local day comes from created.
function studyDays(pid,week){const rows=all("SELECT kind,ref,created FROM activity WHERE player_id=? AND week=? AND kind IN ('focus','module','quiz')",pid,week);const days=new Set();for(const row of rows){if(row.kind==='focus')days.add(row.ref.split('#')[0]);else if(row.kind==='quiz'){const day=row.ref.split(':')[1];if(day)days.add(day)}else days.add(localDate(new Date(row.created)))}return days}
// Module mastery is derived, never stored twice: the first practice row, any review row and a
// scored quiz are the only facts. A review unlocks seven days after the last practice and pays
// less than the first pass.
const REVIEW_AFTER_DAYS=7,REVIEW_DAILY_CAP=3;
function daysBetween(fromDay,toDay){return Math.round((new Date(toDay+'T12:00:00Z')-new Date(fromDay+'T12:00:00Z'))/86400000)}
function moduleStates(pid){
const rows=all("SELECT ref,created FROM activity WHERE player_id=? AND kind='module' ORDER BY created ASC",pid);
const map=new Map();
for(const row of rows){const key=row.ref.split('#')[0];const entry=map.get(key)||{reviews:0,lastPracticed:''};if(row.ref.includes('#review:'))entry.reviews+=1;if(!entry.lastPracticed||row.created>entry.lastPracticed)entry.lastPracticed=row.created;map.set(key,entry)}
const player=one('SELECT user_id FROM players WHERE id=?',pid);
const quizzes=player?all('SELECT course_id,module_index,score FROM study_quizzes WHERE user_id=? AND claimed=1',player.user_id):[];
const mastered=new Set(quizzes.filter(q=>q.score!=null&&q.score>=3).map(q=>`${q.course_id}::${q.module_index}`));
const states={};
for(const [key,entry] of map){const state=mastered.has(key)?'mastered':entry.reviews>0?'reviewed':'practiced';states[key]={state,lastPracticed:entry.lastPracticed,daysSince:daysBetween(localDate(new Date(entry.lastPracticed)),localDate())}}
for(const key of mastered)if(!states[key])states[key]={state:'mastered',lastPracticed:'',daysSince:null};
return states}
function reviewQueue(pid,states=moduleStates(pid)){
const queue=[];
for(const [key,state] of Object.entries(states)){if(state.state==='mastered'||state.daysSince==null||state.daysSince<REVIEW_AFTER_DAYS)continue;const [courseId,indexText]=key.split('::'),course=courseMap.get(courseId),module=course?.modules[Number(indexText)];if(!module)continue;queue.push({course_id:courseId,index:Number(indexText),name:module.name,course_name:course.name,learn:module.learn,mastery:module.mastery,last_practiced:state.lastPracticed,days_since:state.daysSince})}
return queue.sort((a,b)=>b.days_since-a.days_since)}
// `total` is the size of the whole companion curriculum - the denominator - while the
// three buckets count only the modules this player has actually touched, so `total` is
// intentionally not their sum: a learner who has touched one module is still working
// toward every module in the companion curriculum.
function moduleSummary(states){const counts={practiced:0,reviewed:0,mastered:0};for(const state of Object.values(states))counts[state.state]=(counts[state.state]||0)+1;return {...counts,total:CURRICULUM_MODULES}}
// The ledger carries one kind per row, so the funded study wallet and the arcade play wallet are
// two sums over the same table. `coins` stays the display total for older clients.
// A legacy redemption could leave the study wallet negative; the migration above froze that hole
// so later earnings stay study coins. Players registered after the split simply have no hole.
function legacyDeficit(pid){return one('SELECT legacy_deficit FROM players WHERE id=?',pid)?.legacy_deficit??0}
function account(pid){const xp=one('SELECT COALESCE(SUM(xp),0) x FROM activity WHERE player_id=?',pid).x;
const studyEarned=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind IN ('earn','mystery','birthday_gift')",pid).coins;
const redeemed=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind='redeem'",pid).coins;
let studyCoins=studyEarned+redeemed;
let arcadeCoins=one("SELECT COALESCE(SUM(coins),0) coins FROM ledger WHERE player_id=? AND kind='casino'",pid).coins;
const deficit=legacyDeficit(pid);if(deficit>0){studyCoins=Math.max(0,studyCoins+deficit);arcadeCoins-=deficit}
const balance=studyCoins+arcadeCoins;const funded=one('SELECT COALESCE(SUM(amount_cents),0) cents FROM weekly_funds WHERE player_id=?',pid).cents;const bonusIssued=one("SELECT COALESCE(SUM(amount_cents),0) cents FROM ledger WHERE player_id=? AND kind='mystery'",pid).cents;
const milestoneSpent=one("SELECT COALESCE(SUM(amount_cents),0) cents FROM ledger WHERE player_id=? AND kind='milestone'",pid).cents;
const accepted=all('SELECT course_id FROM official WHERE player_id=?',pid).map(r=>r.course_id);const credits=accepted.reduce((s,id)=>s+(courseMap.get(id)?.credits||0),0);
const level=Math.floor(xp/XP_PER_LEVEL)+1,xpIntoLevel=xp%XP_PER_LEVEL,rank=rankForLevel(level),next=nextRankFor(level);
return {xp,coins:balance,studyCoins,arcadeCoins,level,xpIntoLevel,xpForNext:XP_PER_LEVEL,rank,nextRank:next?.title??null,nextRankLevel:next?.level??null,fundedCents:funded,regularFunded:funding(pid,weekId()),milestoneReserveCents:Math.round(funded*.3)-milestoneSpent,mysteryReserveCents:Math.round(funded*.1)-bonusIssued,verified:accepted,credits};}
// One daily objective, chosen deterministically from the player id and the America/New_York day
// so every client and every reload agree. Progress reads existing rows; the claim is one
// activity row whose UNIQUE(player_id,kind,ref) is the idempotency guard.
const DAILY_QUESTS=[
{id:'sprint',label:'Finish a 15-minute sprint',target:1},
{id:'practice',label:'Practice two modules',target:2},
{id:'quiz',label:'Score 3/3 on any quiz',target:1},
{id:'ask',label:'Ask Ellie one question',target:1},
{id:'raid',label:'Clear one arcade raid',target:1}];
const DAILY_XP=20;
// The player id picks a starting point; the day rotates it, so consecutive local days never repeat
// and every reload of the same day agrees.
function dailyQuestFor(pid,day=localDate()){const seed=crypto.createHash('sha256').update(pid).digest().readUInt32BE(0);const offset=Math.floor(new Date(day+'T12:00:00Z').getTime()/86400000);return DAILY_QUESTS[(seed+offset)%DAILY_QUESTS.length]}
function dailyQuestProgress(pid,day,id){
if(id==='sprint')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='focus' AND ref LIKE ?",pid,`${day}#%:sprint%`).n;
if(id==='practice')return all("SELECT created FROM activity WHERE player_id=? AND kind='module'",pid).filter(row=>localDate(new Date(row.created))===day).length;
if(id==='quiz'){const user=one('SELECT user_id FROM players WHERE id=?',pid);if(!user)return 0;return all('SELECT created,scored,score FROM study_quizzes WHERE user_id=? AND claimed=1',user.user_id).filter(row=>row.score===3&&(row.scored??localDate(new Date(row.created)))===day).length}
if(id==='ask'){const user=one('SELECT user_id FROM players WHERE id=?',pid);return user?(one('SELECT count FROM study_questions WHERE player_id=? AND day=?',user.user_id,day)?.count||0):0}
if(id==='raid')return one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='raid' AND ref LIKE ?",pid,`raid:${day}:%`).n;
return 0}
function dailyQuestView(pid,day=localDate()){const quest=dailyQuestFor(pid,day);const claimed=!!one("SELECT 1 FROM activity WHERE player_id=? AND kind='daily' AND ref=?",pid,`daily:${day}:${quest.id}`);const progress=Math.min(quest.target,dailyQuestProgress(pid,day,quest.id));return {id:quest.id,label:quest.label,progress,target:quest.target,claimed,day}}
// Ellie's Slots: server-owned Coin Master-style machine. Reels, spins and rival camps are
// decided here; clients only render. The machine refills itself and pays from its own
// weekly jackpot allowance — separate from the funded study allowance — so it is always
// playable and never touches the study economy.
const CASINO_TEST=process.env.DQ_CASINO_TEST==='1';
const CASINO_INTERVAL_MS=2*60000,CASINO_CAP=50,CASINO_START=10,CASINO_SHIELD_MAX=3,CASINO_WEEKLY_BONUS=60;
const CASINO_CAP_BONUS_MAX=10,CASINO_TRAP_COST=3,CASINO_BUY_SPINS_COST=20,CASINO_BUY_SHIELD_COST=30,CASINO_BUY_SPINS=5;
const CASINO_SYMBOLS=['bag','stack','attack','raid','shield','energy'],CASINO_WEIGHTS=[32,14,17,16,10,11];
const CASINO_RIVALS=[{name:'Procrastination Station',world:'Wordsmith Citadel',hp:3,vault:6,bonus:25},{name:'Snooze Bunker',world:'Number Forge',hp:4,vault:8,bonus:30},{name:'Deadline Dungeon',world:'Discovery Wilds',hp:5,vault:10,bonus:40},{name:'Cram Café Cartel',world:'History Archives',hp:6,vault:12,bonus:50},{name:'All-Nighter Fortress',world:'Skill Trials',hp:7,vault:14,bonus:65},{name:'Midterm Mansion',world:'Horizon Isles',hp:8,vault:16,bonus:80},{name:'Final Exam Fortress',world:'Wildcard Realm',hp:10,vault:20,bonus:100},{name:'Diploma Dragon Den',world:'the whole map',hp:12,vault:24,bonus:125}];
function casinoRival(index){const tier=Math.floor(index/CASINO_RIVALS.length),r=CASINO_RIVALS[index%CASINO_RIVALS.length];return {index,tier,name:r.name,world:r.world,hp:r.hp+tier*2,vault:r.vault+tier*2,bonus:r.bonus+tier*25}}
function casinoRow(pid){return one('SELECT * FROM casino WHERE player_id=?',pid)}
function casinoSpinCap(row){return CASINO_CAP+Math.min(CASINO_CAP_BONUS_MAX,row?.cycles??0)}
function casinoEffectiveSpins(row){if(!row)return {spins:CASINO_START,nextIn:0,cap:CASINO_CAP};const cap=casinoSpinCap(row),elapsed=Math.max(0,Date.now()-Date.parse(row.synced_at));let spins=row.spins,nextIn=0;if(spins>=cap)nextIn=0;else{const gained=Math.floor(elapsed/CASINO_INTERVAL_MS);spins=Math.min(cap,spins+gained);nextIn=spins>=cap?0:Math.ceil((CASINO_INTERVAL_MS-elapsed%CASINO_INTERVAL_MS)/1000)}return {spins,nextIn,cap}}
// Keep one scouted tile stable across digs, refreshes and app restarts.
function raidScout(id,trap){const safe=[0,1,2,3].filter(i=>i!==trap);return safe[crypto.createHash('sha256').update(id).digest().readUInt32BE(0)%safe.length]}
function casinoView(pid){const row=casinoRow(pid),w=weekId(),rival=casinoRival(row?.rival_index??0);
const {spins:effective,nextIn,cap}=casinoEffectiveSpins(row);
const digs=row?(row.raid_mask.toString(2).match(/1/g)||[]).length:0;
const raid=row&&row.raid_loots!=='[]'?{scoutedHole:raidScout(row.raid_id,row.raid_trap),holes:JSON.parse(row.raid_loots).map((loot,i)=>({dug:!!(row.raid_mask>>i&1),loot:(row.raid_mask>>i&1)?loot:null})),digs,bank:row.raid_bank??0,gambleAvailable:digs>=3}:null;
const weekCoins=row&&row.week===w?row.week_coins:0;
const cycles=row?.cycles??0,cleared=rival.index;
const perTier=CASINO_RIVALS.map((_,tier)=>({tier:tier+1,cleared:Math.max(0,Math.min(CASINO_RIVALS.length,cleared-tier*CASINO_RIVALS.length)),total:CASINO_RIVALS.length}));
const wallet=account(pid);
return {spins:effective,spinsCap:cap,nextSpinInSec:nextIn,shields:row?.shields??0,rivalIndex:rival.index,rivalName:rival.name,rivalWorld:rival.world,rivalTier:rival.tier,rivalVault:rival.vault,rivalBonus:rival.bonus,rivalHp:row?row.rival_hp:rival.hp,rivalMaxHp:rival.hp,trophies:rival.index,week:w,weekCoins,room:Math.max(0,CASINO_WEEKLY_BONUS-weekCoins),roomCap:CASINO_WEEKLY_BONUS,raid,collection:{cycles,cleared,perTier},wallet:{studyCoins:wallet.studyCoins,arcadeCoins:wallet.arcadeCoins,coins:wallet.coins}}}
function casinoPick(){let n=crypto.randomInt(100);for(let i=0;i<CASINO_SYMBOLS.length;i++){if(n<CASINO_WEIGHTS[i])return CASINO_SYMBOLS[i];n-=CASINO_WEIGHTS[i]}return CASINO_SYMBOLS[0]}
// The force hooks are honored only when DQ_CASINO_TEST=1 so integration tests can reach
// attack, raid, counter and jackpot branches without waiting on probability.
function casinoReels(test){if(typeof test==='string'&&CASINO_SYMBOLS.includes(test))return[test,test,test];if(Array.isArray(test)&&test.length===3&&test.every(s=>CASINO_SYMBOLS.includes(s)))return test.slice();return [casinoPick(),casinoPick(),casinoPick()]}
function casinoSpin(p,b){
return tx(()=>{
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',p.id,CASINO_START,now());row=casinoRow(p.id)}
if(row.raid_loots!=='[]')throw err(409,(row.raid_mask.toString(2).match(/1/g)||[]).length>=3?'Settle the raid first — bank the loot or risk it':'Finish your raid first — pick the remaining dig spots');
const cap=casinoSpinCap(row);
let spins=row.spins,synced=Date.parse(row.synced_at);
if(spins>=cap)synced=Date.now();
else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}
if(spins<1)throw err(409,'No spins left — the machine refills one spin every 2 minutes');
spins-=1;
const w=weekId(),rival=casinoRival(row.rival_index);
let weekCoins=row.week===w?row.week_coins:0,room=Math.max(0,CASINO_WEEKLY_BONUS-weekCoins);
const reels=casinoReels(CASINO_TEST?(Array.isArray(b.forceReels)&&b.forceReels.length===3?b.forceReels:b.force):null);
const jackpot=reels[0]===reels[1]&&reels[1]===reels[2];
const counts={};for(const s of reels)counts[s]=(counts[s]||0)+1;
const grant=wanted=>{const g=Math.min(Math.max(0,wanted),room);room-=g;weekCoins+=g;return g};
let shields=row.shields,rivalIndex=row.rival_index,rivalHp=row.rival_hp,coins=0,spinsDelta=0,shieldDelta=0,raidLoots=null,attackInfo=null,bonusTotal=0,raidTrap=-1,raidId='',cycles=row.cycles??0;
if(counts.bag)coins+=grant(jackpot?60:4*counts.bag);
if(counts.stack)coins+=grant(jackpot?90:10*counts.stack);
if(counts.shield){const before=shields;shields=Math.min(CASINO_SHIELD_MAX,shields+counts.shield);shieldDelta=shields-before;if(shieldDelta===0)coins+=grant(5)}
if(counts.energy)spinsDelta+=3*counts.energy;
if(counts.attack){const damage=jackpot?2:1;rivalHp-=damage;const steal=grant((crypto.randomInt(2,7)+rival.tier*2)*(jackpot?2:1));coins+=steal;let destroyed=false;if(rivalHp<=0){destroyed=true;rivalIndex+=1;rivalHp=casinoRival(rivalIndex).hp;bonusTotal=grant(rival.bonus);ledger(p.id,'casino',bonusTotal,0,'Ellie Slots: leveled '+rival.name+' — campus bonus +'+bonusTotal+' coins');if(rivalIndex%CASINO_RIVALS.length===0)cycles+=1}attackInfo={damage,steal,destroyed,cycleReward:destroyed&&rivalIndex%CASINO_RIVALS.length===0?'+1 spin cap':null}}
if(counts.raid){const forced=CASINO_TEST&&Array.isArray(b.forceLoot)&&b.forceLoot.length===4&&b.forceLoot.every(n=>Number.isInteger(n)&&n>=0&&n<=99)?b.forceLoot:null;const loots=[0,0,0,0],spots=[0,1,2,3];for(let i=3;i>0;i--){const j=crypto.randomInt(i+1);[spots[i],spots[j]]=[spots[j],spots[i]]}const paid=spots.slice(0,3);if(forced)for(let i=0;i<4;i++)loots[i]=forced[i];else for(const idx of paid)loots[idx]=(crypto.randomInt(2,7)+rival.tier*2)*(jackpot?2:1);raidLoots=loots;raidId=uid();raidTrap=CASINO_TEST&&Number.isInteger(b.forceTrap)&&b.forceTrap>=-1&&b.forceTrap<4?b.forceTrap:paid[crypto.randomInt(paid.length)]}
spins+=spinsDelta;
const kind=raidLoots?'raid':attackInfo?'attack':counts.energy?'energy':shieldDelta>0?'shield':'coins';
let label=jackpot?'MEGA JACKPOT! ':'';
if(kind==='raid')label+='Raid time — Ellie scouted spot '+(raidScout(raidId,raidTrap)+1)+'. Safe from traps.';
else if(kind==='attack')label+=attackInfo.destroyed?'You leveled '+rival.name+'!':'Hammer time — '+rival.name+' takes a hit';
else if(kind==='energy')label+='Energy boost — extra spins';
else if(kind==='shield')label+='Ellie grabbed a shield for you';
else label+=coins?'Coins for the wallet!':'Weekly arcade allowance filled';
if(kind!=='raid')label+=' · '+(attackInfo?.destroyed?'Next: '+casinoRival(rivalIndex).name:rival.name+' · '+rivalHp+' HP left');
const earned=coins;
coins+=bonusTotal;
if(earned>0)ledger(p.id,'casino',earned,0,'Ellie Slots: '+label.replace('MEGA JACKPOT! ','')+' +'+earned+' coins');
let counter=null;
const counterRoll=CASINO_TEST?b.forceCounter===true:crypto.randomInt(100)<12;
if(counterRoll){if(shields>0){shields-=1;counter={blocked:true,steal:0,label:'A rival camp tried to raid you — Ellie\'s shield soaked it up!'}}else{// A rival can only take play money: the arcade wallet, capped by this week's arcade winnings.
const wallet=account(p.id);const stealable=Math.min(wallet.arcadeCoins,Math.max(0,weekCoins));if(stealable>0){const steal=Math.min(stealable,crypto.randomInt(1,rival.vault+1));ledger(p.id,'casino',-steal,0,'Ellie Slots: a rival snuck in and took '+steal+' arcade coins');counter={blocked:false,steal,label:'A rival snuck in and grabbed '+steal+' arcade coins!'}}else counter={blocked:false,steal:0,label:'A rival tried to raid you — but your arcade wallet was empty!'}}}
run('UPDATE casino SET spins=?,synced_at=?,shields=?,rival_index=?,rival_hp=?,week=?,week_coins=?,raid_loots=?,raid_mask=?,raid_trap=?,raid_id=?,raid_bank=0,cycles=? WHERE player_id=?',spins,new Date(synced).toISOString(),shields,rivalIndex,rivalHp,w,weekCoins,raidLoots?JSON.stringify(raidLoots):'[]',0,raidLoots?raidTrap:-1,raidLoots?raidId:'',cycles,p.id);
return {reels,jackpot,result:{kind,label,coins,spinsDelta,shieldDelta,attack:attackInfo,counter},casino:casinoView(p.id)}})}
function casinoDig(p,b){
return tx(()=>{
const row=casinoRow(p.id);
if(!row||row.raid_loots==='[]')throw err(409,'No raid in progress — spin a raid first');
const hole=b.hole;
if(!Number.isInteger(hole)||hole<0||hole>3)throw err(400,'Pick one of the four dig spots');
if(row.raid_mask>>hole&1)throw err(409,'Already dug that spot');
const digs=(row.raid_mask.toString(2).match(/1/g)||[]).length;
if(digs>=3)throw err(409,'Settle the raid first — bank the loot or risk it');
const loots=JSON.parse(row.raid_loots),w=weekId(),rival=casinoRival(row.rival_index);
let weekCoins=row.week===w?row.week_coins:0,spins=row.spins,synced=Date.parse(row.synced_at);
// The trap is server-chosen and hidden until the dig. It costs 3 arcade coins, or one spin when
// the play wallet is empty, and ends the raid with the remaining holes untouched.
if(row.raid_trap===hole){
const wallet=account(p.id);let paid='coins',cost=CASINO_TRAP_COST;
if(wallet.arcadeCoins>=CASINO_TRAP_COST){ledger(p.id,'casino',-CASINO_TRAP_COST,0,'Ellie Slots: a trap sprung at '+rival.name+' — '+CASINO_TRAP_COST+' arcade coins lost')}
else{const cap=casinoSpinCap(row);if(spins>=cap)synced=Date.now();else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}if(spins<1){paid='none';cost=0}else{spins-=1;paid='spin';cost=1}}
run('UPDATE casino SET spins=?,synced_at=?,raid_loots=?,raid_mask=?,raid_trap=-1,raid_id=\'\',raid_bank=0 WHERE player_id=?',spins,new Date(synced).toISOString(),'[]',0,p.id);
return {hole,trap:true,loot:0,raw:0,cost,paid,done:true,casino:casinoView(p.id)}}
const room=Math.max(0,CASINO_WEEKLY_BONUS-weekCoins),raw=loots[hole],loot=Math.min(raw,room),mask=row.raid_mask|1<<hole,dug=digs+1,done=dug>=3;
if(done){
// The final dig holds its loot until the player banks or risks it; a new week starts the
// allowance clean so settlement never reads last week's winnings as this week's spending.
run('UPDATE casino SET week=?,week_coins=?,raid_mask=?,raid_bank=? WHERE player_id=?',w,row.week===w?row.week_coins:0,mask,loot,p.id);
return {hole,trap:false,loot,raw,done:true,bank:loot,gambleAvailable:true,casino:casinoView(p.id)}}
if(loot>0){weekCoins+=loot;ledger(p.id,'casino',loot,0,'Ellie Slots: dug up '+loot+' coins at '+rival.name)}
run('UPDATE casino SET week=?,week_coins=?,raid_mask=? WHERE player_id=?',w,weekCoins,mask,p.id);
return {hole,trap:false,loot,raw,done:false,casino:casinoView(p.id)}})}
// Double-or-nothing on the final dig: the server decides, and settling clears the raid so a replay
// can never pay twice.
function casinoGamble(p,b){
return tx(()=>{
const row=casinoRow(p.id);
if(!row||row.raid_loots==='[]')throw err(409,'No raid to settle');
const raidId=row.raid_id||'pre-split';
const digs=(row.raid_mask.toString(2).match(/1/g)||[]).length;
if(digs<3)throw err(409,'Finish the three digs first');
const risk=b.risk===true,w=weekId(),room0=Math.max(0,CASINO_WEEKLY_BONUS-(row.week===w?row.week_coins:0)),bank=row.raid_bank??0;let weekCoins=row.week===w?row.week_coins:0,room=room0;
let won=null,payout=Math.min(bank,room);
if(risk){won=CASINO_TEST&&typeof b.forceRiskWin==='boolean'?b.forceRiskWin:crypto.randomInt(2)===0;payout=won?Math.min(bank*2,room):0}
if(payout>0){weekCoins+=payout;ledger(p.id,'casino',payout,0,'Ellie Slots: '+(risk?(won?'double-or-nothing win':'double-or-nothing loss'):'banked raid loot')+' +'+payout+' coins')}
run('UPDATE casino SET week=?,week_coins=?,raid_loots=?,raid_mask=?,raid_trap=-1,raid_id=\'\',raid_bank=0 WHERE player_id=?',w,weekCoins,'[]',0,p.id);
activity(p.id,'raid',`raid:${localDate()}:${raidId}`,0,0,weekId());
return {risk,won,bank,payout,casino:casinoView(p.id)}})}
// The split wallet needs sinks: arcade coins buy spins and shields, never study coins.
function casinoBuy(p,b){
return tx(()=>{
const item=String(b.item||''),price=item==='spins'?CASINO_BUY_SPINS_COST:item==='shield'?CASINO_BUY_SHIELD_COST:null;
if(price===null)throw err(400,'Buy spins or a shield');
let row=casinoRow(p.id);
if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',p.id,CASINO_START,now());row=casinoRow(p.id)}
if(account(p.id).arcadeCoins<price)throw err(409,'Not enough arcade coins — win some at the machine first');
if(item==='shield'&&row.shields>=CASINO_SHIELD_MAX)throw err(409,'Your shields are full');
const cap=casinoSpinCap(row);
let spins=row.spins,synced=Date.parse(row.synced_at);
if(spins>=cap)synced=Date.now();else{const gained=Math.floor(Math.max(0,Date.now()-synced)/CASINO_INTERVAL_MS);if(gained>0){spins=Math.min(cap,spins+gained);synced+=gained*CASINO_INTERVAL_MS}}
if(item==='spins'&&spins+CASINO_BUY_SPINS>cap)throw err(409,'Your spin meter needs '+CASINO_BUY_SPINS+' free slots — wait for it to drain before buying spins');
if(item==='spins')spins=Math.min(cap,spins+CASINO_BUY_SPINS);
ledger(p.id,'casino',-price,0,item==='spins'?'Ellie Slots: bought '+CASINO_BUY_SPINS+' spins':'Ellie Slots: bought a shield');
run('UPDATE casino SET spins=?,synced_at=?,shields=? WHERE player_id=?',spins,new Date(synced).toISOString(),item==='shield'?row.shields+1:row.shields,p.id);
return {item,cost:price,spins:item==='spins'?CASINO_BUY_SPINS:0,shields:item==='shield'?1:0,casino:casinoView(p.id)}})}
// Study loads the machine: focus, practice, the weekly vault and accepted courses grant bonus spins.
function highRollerRow(pid){return one('SELECT * FROM high_roller WHERE player_id=?',pid)}
function highRollerView(pid){
  const row=highRollerRow(pid);
  let last=null;try{last=row?.last_round?JSON.parse(row.last_round):null}catch{}
  return {freeSpins:row?.free_spins??0,betPerLine:row?.bet_per_line??1,lines:row?.lines??HR_LINES,betOptions:HR_BET_OPTIONS,maxLines:HR_LINES,lastRound:last,wallet:account(pid)};
}
function highRollerSpin(p,b){
  return tx(()=>{
    let row=highRollerRow(p.id);
    if(!row){run('INSERT INTO high_roller(player_id,updated) VALUES(?,?)',p.id,now());row=highRollerRow(p.id)}
    const free=row.free_spins>0;
    // A free spin pays at the wager that awarded it; the client cannot raise the wager
    // while the spins are free. Paid spins keep the requested, validated wager.
    const betPerLine=free?Number(row.bet_per_line??1):Number(b.betPerLine??row.bet_per_line??1);
    const lines=free?Number(row.lines??HR_LINES):Number(b.lines??row.lines??HR_LINES);
    if(!HR_BET_OPTIONS.includes(betPerLine))throw err(400,'Bet per line must be 1, 2, 5 or 10');
    if(!Number.isInteger(lines)||lines<1||lines>HR_LINES)throw err(400,'Choose between 1 and 20 paylines');
    const totalBet=betPerLine*lines;
    if(!free&&account(p.id).arcadeCoins<totalBet)throw err(409,'Not enough arcade coins for that bet');
    if(!free)ledger(p.id,'casino',-totalBet,0,`High Roller: ${lines} line${lines===1?'':'s'} at ${betPerLine} — bet`);
    const serverSeed=crypto.randomBytes(16).toString('hex');
    const serverSeedHash=crypto.createHash('sha256').update(serverSeed).digest('hex');
    const clientSeed=typeof b.clientSeed==='string'&&/^[0-9a-f]{8,64}$/i.test(b.clientSeed)?b.clientSeed:crypto.randomBytes(8).toString('hex');
    const nonce=crypto.randomInt(1,1e9);
    const round=spinRound({serverSeed,clientSeed,nonce,betPerLine,lines,free});
    if(round.payout>0){
      ledger(p.id,'casino',round.payout,0,`High Roller: ${round.wins.length} winning line${round.wins.length===1?'':'s'}`);
      activity(p.id,'casino',`high-roller:${serverSeedHash}`,0,0,weekId());
    }
    const freeSpins=free?Math.max(0,row.free_spins-1):round.freeSpinsAwarded;
    const last={reels:round.reels,wins:round.wins,payout:round.payout,scatters:round.scatters,free,freeSpinsAwarded:round.freeSpinsAwarded,serverSeedHash,nonce,at:now()};
    run('UPDATE high_roller SET free_spins=?,bet_per_line=?,lines=?,last_round=?,updated=? WHERE player_id=?',freeSpins,betPerLine,lines,JSON.stringify(last),now(),p.id);
    return {...round,freeSpins,totalBet,highRoller:highRollerView(p.id)};
  });
}
function casinoGrantSpins(pid,n){
let row=casinoRow(pid);if(!row){run('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?)',pid,CASINO_START,now());row=casinoRow(pid)}
// Settle elapsed refill time first: the passive cap must not swallow a study award.
const {spins,cap}=casinoEffectiveSpins(row),before=Date.parse(row.synced_at);
const synced=spins+n>=cap?Date.now():before+(spins-row.spins)*CASINO_INTERVAL_MS;
run('UPDATE casino SET spins=?,synced_at=? WHERE player_id=?',spins+n,new Date(synced).toISOString(),pid);return n}
function formatSnapshot(row) {
  if(!row)return null;
  const courses=JSON.parse(row.courses);
  let checks={};
  try{checks=typeof row.integrity_checks==='string'?JSON.parse(row.integrity_checks):(row.integrity_checks||{})}catch{}
  const summary=computeProgressSummary(courses);
  return {
    id:row.id,
    courses,
    saved:row.saved,
    verification_status:row.verification_status||'unverified_paste',
    proof_score:row.proof_score??0,
    integrity_checks:checks,
    evidence_hash:row.evidence_hash??null,
    evidence_ref:row.evidence_ref??null,
    verified_by:row.verified_by??null,
    verified_at:row.verified_at??null,
    review_notes:row.review_notes??null,
    summary,
  };
}
function schoolSnapshot(playerId) {
  const row = one('SELECT * FROM school_snapshots WHERE player_id=? ORDER BY saved DESC, id DESC LIMIT 1', playerId);
  return formatSnapshot(row);
}
function verifiedSchoolSnapshot(playerId) {
  const row = one("SELECT * FROM school_snapshots WHERE player_id=? AND verification_status='verified' ORDER BY saved DESC, id DESC LIMIT 1", playerId);
  return formatSnapshot(row);
}
// ── consent (DIP-57) ──────────────────────────────────────────────────────
// The consent text is server-owned, like notification copy, so the words a player agreed to
// are the same on every client and can be re-shown with the version they accepted. This sits
// at module scope because bootstrap renders it and the drafts route enforces it.
const CONSENT_VERSION=1;
const CONSENT_CATEGORIES=Object.freeze([
  ['course_progress','Course progress','Read your course progress from USCI so this app can show where you are.',false],
  ['grades','Grades','Read your grades so the record here matches the school record.',false],
  ['schedule','Schedule','Read your course schedule so the app can show what is due next.',false],
  ['coursework','Coursework drafts','Store the drafts you write here on this server, so they follow you between devices.',true],
  ['evidence','Evidence files','Store the PDF or screenshot you upload until the Game Master reviews it.',false]
]);
const CONSENT_BY_KEY=new Set(CONSENT_CATEGORIES.map(([key])=>key));
const POLICY_VERSION=1;
function policyState(playerId){
  const row=one('SELECT version,accepted FROM policy_acceptance WHERE player_id=?',playerId);
  return {version:POLICY_VERSION,acceptedVersion:row?.version??null,accepted:row?.version===POLICY_VERSION,acceptedAt:row?.accepted||null,privacyPath:'/privacy',termsPath:'/terms'};
}
function recordPolicy(playerId){
  run('INSERT INTO policy_acceptance(player_id,version,accepted) VALUES(?,?,?) ON CONFLICT(player_id) DO UPDATE SET version=excluded.version,accepted=excluded.accepted',playerId,POLICY_VERSION,now());
}
// The documented order in docs/PILOT_READINESS.md, kept in step with tests/deletion.test.mjs:
// children before parents so every foreign key is satisfied, then the account row last.
// [statement, which id it binds]. The study tables key some columns on the account id, which
// is why the pair is explicit rather than derived from the column name.
const PURGE_SQL=[
  ['DELETE FROM birthday_wishes WHERE claim_id IN (SELECT id FROM claims WHERE player_id=?)','pid'],
  ['DELETE FROM birthday_gift_claims WHERE player_id=?','pid'],['DELETE FROM official WHERE player_id=?','pid'],
  ['DELETE FROM school_snapshot_bytes WHERE player_id=?','pid'],['DELETE FROM school_snapshots WHERE player_id=?','pid'],
  ['DELETE FROM evidence_bytes WHERE player_id=?','pid'],['DELETE FROM evidence_audits WHERE player_id=?','pid'],
  ['DELETE FROM evidence WHERE player_id=?','pid'],['DELETE FROM claims WHERE player_id=?','pid'],
  ['DELETE FROM milestone_claims WHERE player_id=?','pid'],['DELETE FROM mystery_claims WHERE player_id=?','pid'],
  ['DELETE FROM course_xp WHERE player_id=?','pid'],['DELETE FROM activity WHERE player_id=?','pid'],
  ['DELETE FROM ledger WHERE player_id=?','pid'],['DELETE FROM weekly_funds WHERE player_id=?','pid'],
  ['DELETE FROM casino WHERE player_id=?','pid'],['DELETE FROM high_roller WHERE player_id=?','pid'],
  ['DELETE FROM study_streaks WHERE player_id=?','pid'],['DELETE FROM study_notes WHERE player_id=?','pid'],
  ['DELETE FROM focus_sessions WHERE player_id=?','pid'],
  ['DELETE FROM study_quizzes WHERE user_id=?','uid'],['DELETE FROM study_questions WHERE player_id=?','uid'],
  ['DELETE FROM study_checkins WHERE player_id=?','uid'],['DELETE FROM onboarding WHERE user_id=?','uid'],
  ['DELETE FROM birthday_events WHERE user_id=?','uid'],['DELETE FROM notifications WHERE user_id=?','uid'],
  ['DELETE FROM notification_clears WHERE user_id=?','uid'],['DELETE FROM notification_prefs WHERE user_id=?','uid'],
  ['DELETE FROM consents WHERE player_id=?','pid'],['DELETE FROM policy_acceptance WHERE player_id=?','pid'],
  ['DELETE FROM ext_links WHERE player_id=?','pid'],['DELETE FROM ext_records WHERE player_id=?','pid'],
  ['DELETE FROM coursework_drafts WHERE player_id=?','pid'],['DELETE FROM coursework_checkpoints WHERE player_id=?','pid'],
  ['DELETE FROM usci_syncs WHERE player_id=?','pid'],['DELETE FROM sessions WHERE user_id=?','uid'],
  ['DELETE FROM players WHERE id=?','pid'],['DELETE FROM users WHERE id=?','uid'],
];
function purgeLearner(uid,pid){
  tx(()=>{for(const [sql,which] of PURGE_SQL)run(sql,which==='uid'?uid:pid)});
}
// The self-service export covers exactly the learner-owned tables PURGE_SQL deletes, so it is
// derived from that same list: a table added to the deletion path lands in the export by the
// same change instead of being silently dropped. Each entry reuses the purge statement's WHERE
// clause (the study_questions/study_checkins columns are named player_id but hold the user id,
// which is why the ? binds the same id the purge binds). `sessions` is the one deliberate
// exclusion: a session is an auth token, not learner content, and the export must not hand the
// reader a working credential. `users` and `players` ride as the manifest's user/player
// objects (the user object never carries the password hash).
const EXPORT_SQL=PURGE_SQL
  .map(([sql,which])=>{const m=/^DELETE FROM (\w+) WHERE (.+)$/.exec(sql);return m?{table:m[1],sql:`SELECT * FROM ${m[1]} WHERE ${m[2]}`,which}:null})
  .filter(e=>e&&e.table!=='sessions'&&e.table!=='users'&&e.table!=='players');
// The four tables the manifest has always carried in created order; the rest are unsorted,
// matching the purge's own ordering-agnostic view of them.
const EXPORT_SORTED=new Set(['activity','ledger','claims','evidence']);
const exportKey=table=>table.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());
function consentRows(playerId){
  const rows=all('SELECT category,granted,version,updated FROM consents WHERE player_id=?',playerId);
  return CONSENT_CATEGORIES.map(([key,label,detail,enforced])=>({key,label,detail,enforced,granted:rows.find(r=>r.category===key)?.granted===1,updated:rows.find(r=>r.category===key)?.updated||null}));
}
const consentGranted=(playerId,key)=>one('SELECT granted FROM consents WHERE player_id=? AND category=?',playerId,key)?.granted===1;
function summarize(user){
  // Consent rides bootstrap so a client can render the gate without a second round trip.
  const player=user.role==='player'?getPlayer(user):null;
  return {...summarizeBase(user),week:weekId(),today:localDate(),consent:player?consentRows(player.id):[],policy:player?policyState(player.id):null};
}
// Product version of the shipped web client; bump together with the Android versionName/versionCode.
const WEB_VERSION_NAME='0.3.10',WEB_VERSION_CODE=13;
// The APK manifest is optional metadata on its own bind mount: a missing, malformed or
// unreadable release.json must never take bootstrap (the container health probe) down.
const APK_DIR=process.env.DQ_APK_DIR||path.join(ROOT,'public','apk');
// The unsigned IPA is published into its own bind mount for the same reason as the APK: the
// image is read-only, so a sideload build lands in a directory the deploy owns.
const IPA_DIR=process.env.DQ_IPA_DIR||path.join(ROOT,'public','ipa');
function readPublishedRelease(){try{return publishedRelease(APK_DIR)}catch{return {available:false,readError:true}}}
function summarizeBase(user){const p=getPlayer(user);if(!p)return {user:{id:user.id,role:user.role,username:user.username},birthday:birthdayFor(user),onboardingComplete:!!one('SELECT 1 FROM onboarding WHERE user_id=?',user.id),player:null,curriculum,rewards,milestones,modules:{},moduleSummary:{practiced:0,reviewed:0,mastered:0,total:CURRICULUM_MODULES},reviewQueue:[],studyNotes:[],dailyQuest:null,usci:USCI_PROVIDER,notifications:notificationsSummary(user)};const a=account(p.id),modules=moduleStates(p.id);const claimed=schoolSnapshot(p.id),verified=verifiedSchoolSnapshot(p.id);return {user:{id:user.id,role:user.role,username:user.username},birthday:birthdayFor(user),onboardingComplete:!!one('SELECT 1 FROM onboarding WHERE user_id=?',user.id),player:{id:p.id,name:p.name,avatar:p.avatar,...a},schoolSnapshot:claimed,verifiedSnapshot:verified,verifiedSchoolSnapshot:verified,claimedProgress:claimed?.summary||null,verifiedProgress:verified?.summary||null,streak:streakView(p.id),curriculum,rewards,milestones,activities:all("SELECT kind,ref,xp,coins,week,created FROM activity WHERE player_id=? AND kind!='casino' ORDER BY created DESC LIMIT 300",p.id),evidence:all(`SELECT e.id,e.course_id,e.status,e.grade,e.source,e.filename,e.state,e.reviewer,e.reviewed_at,e.created,a.confidence,a.verdict,a.course_code AS audit_course_code,a.grade AS audit_grade,a.gpa AS audit_gpa,a.notes AS audit_notes,a.flags AS audit_flags FROM evidence e LEFT JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.player_id=? ORDER BY e.created DESC LIMIT 100`,p.id).map(r=>({...r,audit_flags:r.audit_flags?(()=>{try{return JSON.parse(r.audit_flags)}catch{return []}})():[]})),claims:all('SELECT claims.*,birthday_wishes.wish AS birthday_wish FROM claims LEFT JOIN birthday_wishes ON birthday_wishes.claim_id=claims.id WHERE claims.player_id=? ORDER BY claims.created DESC LIMIT 100',p.id),funds:all('SELECT week,amount_cents FROM weekly_funds WHERE player_id=? ORDER BY week DESC LIMIT 52',p.id),ledger:all('SELECT kind,coins,amount_cents,detail,created FROM ledger WHERE player_id=? ORDER BY created DESC LIMIT 100',p.id),casino:casinoView(p.id),highRoller:highRollerView(p.id),dailyQuest:dailyQuestView(p.id),modules,moduleSummary:moduleSummary(modules),reviewQueue:reviewQueue(p.id,modules).slice(0,20),studyNotes:all('SELECT id,course_id,module_name,prompt,response,mode,created FROM study_notes WHERE player_id=? ORDER BY created DESC LIMIT 50',p.id),usci:USCI_PROVIDER,notifications:notificationsSummary(user)} }
const STUDY_KEY=process.env.STUDY_API_KEY||process.env.CLOUDFLARE_AI_API_KEY||process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY||'';
const STUDY_URL=process.env.STUDY_API_URL||'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const STUDY_MODEL=process.env.STUDY_MODEL||'gemini-2.5-flash';
const STUDY_CAP=Number(process.env.STUDY_DAILY_CAP||20);
const STUDY_SYSTEM='You are Ellie, the pixel-elephant study guide in Diploma Quest, helping a high-school student work through their U.S. Career Institute coursework. Answer in at most 180 words: plain language, one concrete example, and end with one small next step they can take today. Never invent school policy, grades or credit decisions, and never claim that practice in this app counts as official credit - real credit requires a Game Master reviewing their actual school evidence. Do not ask for or repeat personal information.';
// Ambient check-ins and player questions draw on the same provider budget but keep separate
// ledgers: a greeting must not consume the question allowance, and the "Ask Ellie one
// question" daily quest must only advance for a question the player actually asked.
const ELLIE_BUCKETS={question:'study_questions',checkin:'study_checkins'};
function ellieUsage(u,day){
  return {
    questions:one('SELECT count FROM study_questions WHERE player_id=? AND day=?',u.id,day)?.count||0,
    checkins:one('SELECT count FROM study_checkins WHERE player_id=? AND day=?',u.id,day)?.count||0
  };
}
// Every funded answer - the hosted provider or a local Goose agent - is charged through this
// one function, so the two dispatch paths cannot drift or bill the same turn twice. The row
// is charged on the day the answer completes, so a reply that crosses midnight credits the
// fresh day's ledger - and the daily "Ask Ellie one question" quest that reads it - instead
// of stranding progress on a day whose claim window has already closed. The allowance is
// read back from that same completion-day ledger, so the client sees the questions left on
// the day the charge was written to, never the admission day's stale count. Admission
// itself stays capped on the day the request was admitted (checked before any dispatch by
// ellieComplete and the companion route); only the charge and the allowance it reports
// follow the answer.
function ellieCharge(u,bucket,day){
  const table=ELLIE_BUCKETS[bucket]||ELLIE_BUCKETS.question;
  run(`INSERT INTO ${table}(player_id,day,count) VALUES(?,?,1) ON CONFLICT(player_id,day) DO UPDATE SET count=count+1`,u.id,day);
  const usage=ellieUsage(u,day);
  return {usage,remaining:Math.max(0,STUDY_CAP-usage.questions-usage.checkins)};
}// One Ellie turn runs at a time per account. A turn is reserved before any dispatch so two
// requests that both pass admission cannot both spend the last slot of the day; the
// reservation is released when the answer is charged or the dispatch fails.
const ellieInFlight=new Set();
async function withEllieTurn(u,fn){
  if(ellieInFlight.has(u.id))throw err(429,'Ellie is still answering your last message.');
  ellieInFlight.add(u.id);
  try{return await fn()}finally{ellieInFlight.delete(u.id)}
}
async function ellieComplete(u,messages,bucket='question',timeoutMs=25000,admissionDay=localDate()){
  if(!STUDY_KEY)throw err(503,'Ellie needs a study key on the server');
  // Admission - whether this request may start at all - is capped on the day it was
  // admitted; the charge below, and the allowance it reports, follow the day the answer
  // completes on.
  const day=admissionDay;
  const usage=ellieUsage(u,day);
  const used=usage.questions+usage.checkins;
  if(used>=STUDY_CAP)throw err(429,'Ellie has answered a lot today. Ask again tomorrow.');
  // The caller's remaining budget, never longer than the provider's own ceiling.
  const timeout=Math.min(25000,Math.max(2000,Number(timeoutMs)||25000));
  const reply=await fetch(STUDY_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+STUDY_KEY},body:JSON.stringify({model:STUDY_MODEL,messages,max_tokens:900,temperature:0.5}),signal:AbortSignal.timeout(timeout)});
  if(!reply.ok)throw err(502,'Ellie could not answer right now');
  const data=await reply.json();
  const answer=String(data.choices?.[0]?.message?.content||'').trim();
  if(!answer)throw err(502,'Ellie could not answer right now');
  // The row records the day the answer completes, not the day it was admitted, so a
  // midnight-crossing reply credits the fresh day's ledger and its daily quest - and the
  // reported allowance is read back from that same fresh day's ledger.
  const charge=ellieCharge(u,bucket,localDate());
  return {answer,remaining:charge.remaining,usage:{...charge.usage,cap:STUDY_CAP}};
}
function studyContext(b){return [b.course&&`Course: ${String(b.course).slice(0,80)}`,b.module&&`Module: ${String(b.module).slice(0,120)}`,b.learn&&`Lesson focus: ${String(b.learn).slice(0,400)}`,b.mastery&&`Mastery goal: ${String(b.mastery).slice(0,200)}`].filter(Boolean).join('\n')}
function studyLesson(b){const course=courseMap.get(String(b.course_id||''));if(!course||!Number.isInteger(b.index)||b.index<0||b.index>=course.modules.length)throw err(400,'Invalid module');return {course,module:course.modules[b.index]}}
function moduleContext(course,module){return `Course: ${course.id} — ${course.name}\nModule: ${module.name}\nFocus area: ${module.learn}\nMastery goal: ${module.mastery}`}
async function askEllie(u,res,b){
  const question=String(b.question||'').trim().slice(0,600);
  if(!question)throw err(400,'Ask Ellie a question first');
  const context=studyContext(b);
  const prompt=(context?context+'\n\n':'')+'Student question: '+question;
  return json(res,200,await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:prompt}])))
}
async function explainEllie(u,res,b){requirePlayer(u);const {course,module}=studyLesson(b);const result=await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:moduleContext(course,module)+'\n\nWalk me through this module clearly: 1) Core concept breakdown, 2) One concrete worked example, 3) A two-minute check I can use to prove mastery.'}]));return json(res,200,{...result,course_id:course.id,index:b.index,module:module.name})}
function parseQuiz(text){const start=text.indexOf('{'),end=text.lastIndexOf('}');if(start<0||end<=start)throw err(502,'Ellie returned an unreadable quiz');let data;try{data=JSON.parse(text.slice(start,end+1))}catch{throw err(502,'Ellie returned an unreadable quiz')}const arr=Array.isArray(data.questions)?data.questions:[];if(!arr.length||arr.length>5)throw err(502,'Ellie returned an unreadable quiz');return arr.map(q=>{const options=Array.isArray(q.options)?q.options.map(o=>String(o||'').trim()).filter(Boolean):[];const correctIndex=Number(q.correctIndex);if(!String(q.question||'').trim()||options.length<2||options.length>6||!Number.isInteger(correctIndex)||correctIndex<0||correctIndex>=options.length)throw err(502,'Ellie returned an unreadable quiz');return {question:String(q.question).trim().slice(0,300),options:options.map(o=>o.slice(0,160)),correctIndex,explanation:String(q.explanation||'').trim().slice(0,400)}})}
async function quizEllie(u,res,b){requirePlayer(u);const {course,module}=studyLesson(b);const prompt=moduleContext(course,module)+'\n\nCreate exactly 3 multiple-choice mastery-check questions for this module. Return ONLY JSON shaped {"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}. Use four options per question, correctIndex from 0 to 3, and keep every option plausible.';const result=await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:prompt}]));const questions=parseQuiz(result.answer);const id=uid(),payload=JSON.stringify({questions});run('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created) VALUES(?,?,?,?,?,0,?)',id,u.id,course.id,b.index,payload,now());return json(res,201,{quiz_id:id,total:questions.length,questions:questions.map(q=>({question:q.question,options:q.options})),remaining:result.remaining})}
function quizScore(u,res,b){const p=requirePlayer(u);return tx(()=>{const q=one('SELECT * FROM study_quizzes WHERE id=? AND user_id=? AND claimed=0',String(b.quiz_id||''),u.id);if(!q)throw err(404,'Quiz not found or already scored');const questions=JSON.parse(q.payload).questions||[];const answers=Array.isArray(b.answers)?b.answers:[];if(answers.length!==questions.length)throw err(400,'Answer every question');const results=questions.map((question,i)=>{const chosen=Number(answers[i]);return {correct:Number.isInteger(chosen)&&chosen===question.correctIndex,explanation:question.explanation||''}});const score=results.filter(r=>r.correct).length,total=questions.length;const baseXp=score===total||(total>1&&score>=total-1)?25:15;const coinWanted=score===total&&total>0?2:1;const day=localDate(),ref=`quiz:${day}:${q.course_id}::${q.module_index}:${q.id}`;if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='quiz' AND ref LIKE ?",p.id,`quiz:${day}:${q.course_id}::${q.module_index}:%`))throw err(409,'Module quiz already scored today');const streak=touchStreak(p.id);const xp=baseXp+streak.bonusXp;const coins=regularEarn(p.id,coinWanted+streak.bonusCoins,weekId());const r=activity(p.id,'quiz',ref,xp,coins,weekId());run('UPDATE study_quizzes SET claimed=1, score=?, scored=? WHERE id=?',score,day,q.id);return json(res,201,{...r,score,total,results,quiz_id:q.id,mastered:score>=3,streak:streakView(p.id)})})}
async function chatEllie(u,res,b){const question=String(b.question||'').trim().slice(0,600);if(!question)throw err(400,'Ask Ellie a question first');const context=studyContext(b);const history=Array.isArray(b.history)?b.history.slice(-8).map(h=>({role:h?.role==='assistant'?'assistant':'user',content:String(h?.content||'').slice(0,1200)})).filter(h=>h.content):[];return json(res,200,await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM+(context?'\n\n'+context:'')},...history,{role:'user',content:question}])))}
function noteInput(b){const mode=['explain','quiz','chat'].includes(b.mode)?b.mode:'chat';const courseId=String(b.course_id||'GENERAL').trim().slice(0,24)||'GENERAL';const moduleName=String(b.module_name||'Study note').trim().slice(0,120)||'Study note';const prompt=String(b.prompt||'').trim().slice(0,600);const response=String(b.response||'').trim().slice(0,12000);if(!prompt||!response)throw err(400,'Note needs a prompt and response');return {mode,courseId,moduleName,prompt,response}}
function saveNote(u,res,b){const p=requirePlayer(u),n=noteInput(b);run('INSERT INTO study_notes VALUES(?,?,?,?,?,?,?,?)',uid(),p.id,n.courseId,n.moduleName,n.prompt,n.response,n.mode,now());run('DELETE FROM study_notes WHERE player_id=? AND id NOT IN (SELECT id FROM study_notes WHERE player_id=? ORDER BY created DESC LIMIT 100)',p.id,p.id);return json(res,201,{ok:true})}
function deleteNote(u,res,b){const p=requirePlayer(u);run('DELETE FROM study_notes WHERE id=? AND player_id=?',String(b.id||''),p.id);return json(res,200,{ok:true})}
function nextStudyTarget(pid,states=moduleStates(pid)){
  const reviews=reviewQueue(pid,states);
  if(reviews.length>0){
    return {type:'review',course_id:reviews[0].course_id,index:reviews[0].index,name:reviews[0].name,course_name:reviews[0].course_name,reason:`Due for spaced-repetition review (${reviews[0].days_since}d ago)`};
  }
  for(const c of curriculum){
    if(!c.modules?.length)continue;
    for(let i=0;i<c.modules.length;i++){
      const key=`${c.id}::${i}`;
      if(!states[key]){
        return {type:'next_module',course_id:c.id,index:i,name:c.modules[i].name,course_name:c.name,reason:'Next companion module in curriculum'};
      }
    }
  }
  return null;
}
function companionStudentContext(u){
  const p=getPlayer(u);
  if(!p)return 'Role: Game Master';
  if(u.role==='master'){
    const pendingEvidence=one("SELECT COUNT(*) n FROM evidence WHERE state='pending'")?.n||0;
    const pendingEvidenceRows=all(`
      SELECT e.id, e.course_id, e.grade, e.status, a.confidence, a.verdict, a.notes
      FROM evidence e
      LEFT JOIN evidence_audits a ON a.evidence_id=e.id
      WHERE e.state='pending'
      ORDER BY e.created ASC LIMIT 5
    `);
    const pendingClaims=one("SELECT COUNT(*) n FROM claims WHERE fulfilled=0")?.n||0;
    const latestFund=one("SELECT week, amount_cents FROM weekly_funds ORDER BY week DESC LIMIT 1");
    const a=account(p.id);
    // A grade is learner free text, so only a recognized numeric percentage reaches the
    // briefing; anything else is reported as unrecognized and never quoted into the prompt.
    const auditLines=pendingEvidenceRows.map(r=>{
      const grade=briefGrade(r.grade);
      return r.verdict
        ? `  - ${r.course_id} (${r.status}, Grade: ${grade}): ${r.confidence}% confidence, ${r.verdict}. ${r.notes}`
        : `  - ${r.course_id} (${r.status}, Grade: ${grade}): Audit pending`;
    });
    return [
      `User Role: Game Master (Academic Evaluator & Vault Manager)`,
      `Student Supervised: ${p.name||'Tay'} (Level ${a.level||1}, ${a.credits||0}/24 verified credits)`,
      `Pending Evidence Submissions: ${pendingEvidence} waiting for review`,
      auditLines.length ? `Pre-Screened Evidence Audits:\n${auditLines.join('\n')}` : null,
      `Pending Reward Claims: ${pendingClaims} waiting for fulfillment`,
      latestFund?`Latest Vault Funding: Week ${latestFund.week} ($${(latestFund.amount_cents/100).toFixed(2)})`:null
    ].filter(Boolean).join('\n');
  }
  const a=account(p.id);
  const streak=streakView(p.id);
  const dq=dailyQuestView(p.id);
  const mStates=moduleStates(p.id);
  const mSum=moduleSummary(mStates);
  // A learner who has touched one module is still on a curriculum of every module, so the
  // denominator comes from the curriculum itself rather than from the touched subset.
  const curriculumModules=CURRICULUM_MODULES;
  const target=nextStudyTarget(p.id,mStates);
  const verifiedList=(a.verified||[]).slice(0,10).join(', ');
  const today=localDate();
  const focusToday=all("SELECT created FROM activity WHERE player_id=? AND kind='focus'",p.id).filter(r=>localDate(new Date(r.created))===today).length;
  return [
    `Learner: ${p.name||'Tay'}`,
    `Level: ${a.level||1} (${a.xp||0} XP)`,
    `Credits: ${a.credits||0}/24 (${(a.verified||[]).length} courses verified${verifiedList?': '+verifiedList:''})`,
    streak?`Study Streak: ${streak.current} day${streak.current===1?'':'s'}${streak.studiedToday?' (Studied today!)':(streak.streakAtRisk?' (Streak at risk!)':'')}`:null,
    focusToday?`Focus Sessions Today: ${focusToday}`:null,
    `Curriculum: ${mSum.mastered} mastered, ${mSum.reviewed} reviewed, ${mSum.practiced} practiced of ${curriculumModules} companion modules`,
    target?`Next Study Target: ${target.course_id} ${target.course_name} — Module ${target.index+1}: "${target.name}" (${target.reason})`:null,
    dq?`Today's Quest: "${dq.label}" (${dq.progress}/${dq.target}${dq.claimed?' - Completed!':''})`:null,
    a.studyCoins?`Vault Coins: ${a.studyCoins} study coins`:null
  ].filter(Boolean).join('\n');
}
function generateQuickPrompts(u,target,streak,dq){
  if(u.role==='master'){
    return [
      'Audit pending evidence',
      'Check Tay’s study pace',
      'Review vault funding balance',
      'Milestone eligibility check'
    ];
  }
  const prompts=[];
  if(streak?.streakAtRisk)prompts.push('Protect my study streak!');
  if(target)prompts.push(`Walk me through ${target.name}`);
  if(dq&&!dq.claimed)prompts.push('Tips for today’s quest');
  prompts.push('Give me a 5-minute study boost');
  prompts.push('What should I focus on next?');
  return prompts.slice(0,4);
}
function generateRecommendedAction(target,u){
  if(u?.role==='master'){
    const pending=one(`
      SELECT e.id, e.course_id, a.verdict, a.confidence
      FROM evidence e
      LEFT JOIN evidence_audits a ON a.evidence_id=e.id
      WHERE e.state='pending'
      LIMIT 1
    `);
    if(pending){
      const confText=pending.confidence!=null?` (${pending.confidence}% match)`:'';
      return {type:'evidence_review',id:pending.id,course_id:pending.course_id,title:`Review ${pending.course_id} Evidence${confText}`,action_label:'Review Evidence',verdict:pending.verdict||'manual_review_required'};
    }
    return {type:'funding',title:'Weekly Vault Funding',action_label:'Manage Funds'};
  }
  if(target){
    return {type:'module',course_id:target.course_id,index:target.index,title:target.name,course_name:target.course_name,action_label:target.type==='review'?'Review Lesson':'Start Module'};
  }
  return {type:'focus',preset:'classic',title:'Focus 25m',action_label:'Start Timer'};
}
const COMPANION_SYSTEM='You are Ellie, the pixel-elephant mascot and encouraging study companion in Diploma Quest. You guide Tay on her journey to earn her high school diploma. Speak in a warm, encouraging, retro RPG companion voice (2-4 sentences, max 100 words). Incorporate her actual quest progress, streak, or current level naturally. Never invent school grades or official credit decisions (official credit requires Game Master review of school evidence). Never ask for or repeat personal secrets.';
function determineEllieMood(text){
  const lower=String(text||'').toLowerCase();
  if(/congrat|level|yay|celebrat|star|hooray|awesome|master|unlocked|amazing|woo/.test(lower))return 'celebrate';
  if(/think|ponder|analyz|focus|quiz|question|consider|lesson|concept/.test(lower))return 'thinking';
  if(/step|guide|path|map|next|curriculum|module|course|world/.test(lower))return 'guide';
  if(/keep going|you can|proud|strong|brave|push|streak|momentum/.test(lower))return 'encourage';
  return 'welcome';
}
async function companionEllie(u,res,b={},req=null){
  const message=String(b.message||b.question||'').trim().slice(0,600);
  const context=companionStudentContext(u);
  const p=getPlayer(u);
  const mStates=p?moduleStates(p.id):{};
  const target=p?nextStudyTarget(p.id,mStates):null;
  const streak=p?streakView(p.id):null;
  const dq=p?dailyQuestView(p.id):null;
  const quickPrompts=generateQuickPrompts(u,target,streak,dq);
  const recommendedAction=generateRecommendedAction(target,u);
  const history=Array.isArray(b.history)?b.history.slice(-8).map(h=>({role:h?.role==='assistant'?'assistant':'user',content:String(h?.content||'').slice(0,1200)})).filter(h=>h.content):[];
  const isDebrief = b.action === 'debrief' || b.mode === 'debrief';
  let streamed=false;
  let gooseAnswered=false;
  let userPrompt = message;
  const today = localDate();
  const latestRow = p ? one("SELECT ref, xp, coins, created FROM activity WHERE player_id=? AND kind='focus' ORDER BY created DESC LIMIT 1", p.id) : null;
  const latestFocus = latestRow && localDate(new Date(latestRow.created)) === today ? latestRow : null;
  if(!userPrompt){
    if(isDebrief){
      userPrompt = latestFocus
        ? `Celebrate Tay's finished focus session (${latestFocus.ref}). Acknowledge her hard work and suggest taking a brief stretch before her next adventure!`
        : 'Tay has not logged a focus session today yet - invite her to start one instead of celebrating a session that did not happen.';
    } else {
      userPrompt = u.role === 'master'
        ? 'Brief the Game Master on Tay’s current quest momentum and highlight any pending review items.'
        : 'Give Tay a warm, encouraging check-in greeting based on her current quest stats and suggest one small, positive action for today.';
    }
  }
  const wantsSse = req && (req.headers.accept?.includes('text/event-stream') || new URL(req.url, 'http://localhost').searchParams.get('stream') === '1');
  const sseFail = (e) => {
    // A client that painted the chunks above must discard them before showing the error:
    // they are not the answer this turn is going to produce.
    res.write(`data: ${JSON.stringify({ error: e.message, ...(streamed ? { reset: true } : {}) })}\n\n`);
    res.end();
  };
  if(wantsSse){
    res.writeHead(200,{
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Content-Type-Options': 'nosniff'
    });
  }
  // One deadline covers the whole turn: the app gives up at 30 s, so the local agent and the
  // hosted provider share what is left instead of each spending a full timeout.
  const budgetMs=Math.min(25000,Math.max(5000,Number(process.env.COMPANION_BUDGET_MS)||22000));
  const deadline=Date.now()+budgetMs;
  const budgetLeft=()=>Math.max(0,deadline-Date.now()-500);
  // A check-in is a greeting the app asks for on its own; only a player-typed message
  // counts as a question for the daily quest and the question ledger.
  const bucket=message?'question':'checkin';
  // Admission is capped on the day the request arrives; the charge itself - and the
  // allowance it reports - lands on the completion day, so a midnight-crossing answer
  // credits the fresh day's ledger instead of reporting the admission day's stale count.
  const day=localDate();
  let usage=ellieUsage(u,day);
  let remaining=Math.max(0,STUDY_CAP-usage.questions-usage.checkins);
  let answer='';
  if(remaining===0){
    // The allowance is spent, so nothing is dispatched. A typed question is told so; the
    // greeting the app asks for on its own still falls through to the local greeting.
    if(message){
      const e=err(429,'Ellie has answered a lot today. Ask again tomorrow.');
      if(wantsSse){sseFail(e);return}
      throw e;
    }
  }else if(ellieInFlight.has(u.id)){
    // Another turn is already running for this account, so admitting this one would let the
    // two of them spend the same remaining allowance. A typed question is told to wait; the
    // greeting the app asks for on its own still falls through to the local greeting.
    if(message){
      const e=err(429,'Ellie is still answering your last message.');
      if(wantsSse){sseFail(e);return}
      throw e;
    }
  }else{
    // The reservation is what makes the cap atomic: it is taken before any dispatch, so
    // the local agent and the hosted provider below share one slot for one turn, and a
    // failed dispatch releases the slot for the next request.
    ellieInFlight.add(u.id);
    try{
      if(process.env.USE_GOOSE_ACP==='1'){
        try{
          const {GooseAcpClient}=await import('./companion-acp.mjs');
          const acp=new GooseAcpClient({timeoutMs:Math.max(1000,Math.min(15000,budgetLeft()))});
          const acpRes=await acp.prompt({
            prompt:userPrompt,
            systemPrompt:COMPANION_SYSTEM,
            context,
            history,
            onChunk: wantsSse ? (chunk) => { streamed=true; res.write(`data: ${JSON.stringify({ chunk })}\n\n`); } : null
          });
          if(acpRes?.answer){
            answer=acpRes.answer;
            gooseAnswered=true;
            // A local agent still spends the day's allowance; the ledger is shared, and it is
            // charged once here so the provider fallback below cannot bill the same turn again.
            const charge=ellieCharge(u,bucket,localDate());
            usage=charge.usage;
            remaining=charge.remaining;
          }
        }catch(e){
          console.warn('Goose ACP dispatch fallback:',e.message);
        }
      }
      if(!answer&&remaining>0&&STUDY_KEY&&budgetLeft()>2000){
        const messages=[
          {role:'system',content:COMPANION_SYSTEM+'\n\n[Student Quest Status]\n'+context},
          ...history,
          {role:'user',content:userPrompt}
        ];
        try{
          const resData=await ellieComplete(u,messages,bucket,budgetLeft(),day);
          answer=resData.answer;
          remaining=resData.remaining;
          usage=resData.usage;
        }catch(e){
          if(e.status===429){
            remaining=0;
            if(message){
              if(wantsSse){sseFail(e);return}
              throw e;
            }
          }
        }
      }
    }finally{
      ellieInFlight.delete(u.id);
    }
  }
  if(!answer){
    if(u.role==='master'){
      const pendingAudited=one("SELECT COUNT(*) n FROM evidence e JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.state='pending'")?.n||0;
      const pendingRows=all("SELECT e.course_id, a.confidence, a.verdict FROM evidence e JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.state='pending' LIMIT 3");
      const auditBrief=pendingAudited
        ? ` ${pendingAudited} pending submission${pendingAudited===1?'':'s'} pre-screened (${pendingRows.map(r=>`${r.course_id}: ${r.confidence+'% '+r.verdict.replaceAll('_',' ')}`).join(', ')}${pendingAudited>pendingRows.length?', …':''}).`
        : '';
      answer=`Hi Game Master! Ellie is here to assist with student progress audits and evidence review.${auditBrief}`;
    }else{
      const streakText=(streak&&streak.current>0)?` You have a ${streak.current}-day streak going!`:'';
      const targetText=isDebrief?(latestFocus?' Wonderful focus session, Tay! Keep that momentum going!':' Shall we start a focus session together?'):target?` How about we practice ${target.name} next?`:' Ready to tackle our next companion module together?';
      answer=`Hi ${p?.name||'Tay'}! Ellie is by your side.${streakText}${targetText}`;
    }
  }
  const mood=isDebrief?(latestFocus?'celebrate':'guide'):determineEllieMood(answer);
  const payload={answer,reset:streamed&&!gooseAnswered,mood,student_context:context,quick_prompts:quickPrompts,recommended_action:recommendedAction,remaining,usage:{...usage,cap:STUDY_CAP}};
  if(wantsSse){
    res.write(`data: ${JSON.stringify({ done: true, ...payload })}\n\n`);
    return res.end();
  }
  return json(res,200,payload);
}
function requireUser(req,user){const u=user||auth(req);if(!u)throw err(401,'Sign in required');return u}
function requireMaster(u){if(u.role!=='master')throw err(403,'Game Master access required')}
function requirePlayer(u){const p=getPlayer(u);if(!p)throw err(409,'No player account yet');return p}
function parseCSV(data){if(typeof data!=='string'||data.length>120000)throw err(400,'CSV must be under 120KB');const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<data.length;i++){const c=data[i];if(c==='"'){if(quoted&&data[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&data[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}else cell+=c;if(cell.length>25000)throw err(400,'CSV field too long')}if(quoted)throw err(400,'Unterminated CSV quote');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);if(rows.length>300)throw err(400,'Too many CSV rows');const headers=rows.shift()?.map(v=>v.trim().toLowerCase().replace(/^\ufeff/,''))||[];const ix=headers.indexOf('course_code'),is=headers.indexOf('status'),ig=headers.indexOf('grade');if(ix<0||is<0)throw err(400,'CSV needs course_code,status columns');const seen=new Set(),matched=[],unknown=[];for(const row of rows){const code=(row[ix]||'').trim().toUpperCase(),course=curriculum.find(c=>c.code.toUpperCase()===code||c.id.toUpperCase()===code);if(!course){unknown.push(code);continue}if(seen.has(course.id))continue;seen.add(course.id);matched.push({course_id:course.id,status:(row[is]||'').trim().slice(0,60),grade:(row[ig]||'').trim().slice(0,60)})}return {matched,unknown}}
function checkEvidence(input){const course=courseMap.get(input.course_id);if(!course)throw err(400,'Unknown course');if(!['completed','in_progress'].includes(input.status))throw err(400,'Invalid status');const grade=typeof input.grade==='string'?input.grade.slice(0,60):'';const source=['portal_export','portal_screenshot','manual'].includes(input.source)?input.source:'manual';return {course,grade,source}}
const EVIDENCE_QUOTA_BYTES=(()=>{const n=Number(process.env.DQ_EVIDENCE_QUOTA_BYTES);return Number.isInteger(n)&&n>0?n:100*1024*1024})();
const evidenceSize=n=>n>=1048576?(n/1048576).toFixed(0)+' MB':Math.ceil(n/1024)+' KB';
function totalEvidenceBytes(pid){
  const eb=one('SELECT COALESCE(SUM(bytes),0) b FROM evidence_bytes WHERE player_id=?',pid).b;
  const sb=one('SELECT COALESCE(SUM(bytes),0) b FROM school_snapshot_bytes WHERE player_id=?',pid).b;
  return eb+sb;
}
// A grade is learner free text. Only a plain numeric percentage is recognized, and that is
// the only form ever quoted back into a prompt or converted to a GPA.
function evidenceGradeNumber(value){
  const match=String(value??'').trim().match(/^(\d{1,3}(?:\.\d+)?)\s*%?$/);
  if(!match)return null;
  const num=parseFloat(match[1]);
  return num<=100?num:null;
}
function briefGrade(value){
  const text=String(value??'').trim();
  if(!text)return 'none';
  const num=evidenceGradeNumber(text);
  return num===null?'unrecognized':`${num}%`;
}
// A signature and a closing marker prove nothing about the pixels: a zero-filled buffer can
// carry both. Walk the chunk list instead, requiring IHDR first, image data, then IEND. The
// signature stays function-local because the boot backfill audits rows before the helpers
// below are initialized.
function pngStructureOk(bytes){
  if(bytes.length<8||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return false;
  let offset=8,header=false,imageData=false,palette=false;
  let width=0,height=0,depth=0,color=0,interlace=0;
  const parts=[];
  while(offset+12<=bytes.length){
    const length=bytes.readUInt32BE(offset);
    const type=bytes.subarray(offset+4,offset+8).toString('latin1');
    const dataStart=offset+8,next=dataStart+length+4;
    if(next>bytes.length)return false;
    if(!header){
      if(type!=='IHDR'||length!==13)return false;
      width=bytes.readUInt32BE(dataStart);height=bytes.readUInt32BE(dataStart+4);
      depth=bytes[dataStart+8];color=bytes[dataStart+9];
      const compression=bytes[dataStart+10],filter=bytes[dataStart+11];
      interlace=bytes[dataStart+12];
      if(width===0||height===0)return false;
      if(![1,2,4,8,16].includes(depth)||![0,2,3,4,6].includes(color))return false;
      if(compression!==0||filter!==0||interlace>1)return false;
      header=true;
    }else if(type==='PLTE'){
      palette=true;
    }else if(type==='IDAT'){
      imageData=true;
      parts.push(bytes.subarray(dataStart,dataStart+length));
      if(parts.length>4096)return false;
    }else if(type==='IEND'){
      if(length!==0||!imageData||(color===3&&!palette))return false;
      return pngDecodes(width,height,depth,color,interlace,parts);
    }
    offset=next;
  }
  return false;
}
function pngRawSize(width,height,depth,color,interlace){
  const bits={0:1,2:3,3:1,4:2,6:4}[color]*depth;
  if(!interlace)return height*(Math.ceil(width*bits/8)+1);
  const passes=[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
  let total=0;
  for(const [x0,y0,dx,dy] of passes){
    if(width<=x0||height<=y0)continue;
    const passWidth=Math.ceil((width-x0)/dx),passHeight=Math.ceil((height-y0)/dy);
    total+=passHeight*(Math.ceil(passWidth*bits/8)+1);
  }
  return total;
}
// Chunk layout alone cannot tell a readable screenshot from one whose image data is
// corrupt, so inflate the image data and require exactly the scanline size the header
// promises, Adam7 passes included. A bitmap larger than the decode budget is inflated only
// up to the bound; that outcome is reported as unverified rather than as a corrupt file.
function pngDecodes(width,height,depth,color,interlace,parts){
  const limit=32*1024*1024;
  const expected=pngRawSize(width,height,depth,color,interlace);
  if(expected<=0)return false;
  const oversized=expected>limit;
  try{
    const raw=inflateSync(Buffer.concat(parts),{maxOutputLength:oversized?limit:expected});
    return raw.length===expected;
  }catch(error){
    return oversized&&error?.code==='ERR_BUFFER_TOO_LARGE'?'oversized':false;
  }
}
// A Motion Photo is a complete JPEG followed by video data, so its end-of-image marker
// terminates the primary stream, not the file. Walk the marker segments rather than looking
// for FFD9 in the last two bytes, which rejects a truncated still and misses nothing else.
function jpegStructureOk(bytes){
  if(bytes.length<4||bytes[0]!==0xff||bytes[1]!==0xd8)return false;
  let offset=2,frame=false,scan=false;
  while(offset+1<bytes.length){
    if(bytes[offset]!==0xff)return false;
    while(offset+1<bytes.length&&bytes[offset+1]===0xff)offset++;
    if(offset+1>=bytes.length)return false;
    const marker=bytes[offset+1];
    offset+=2;
    if(marker===0xd9)return frame&&scan;
    if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
    if(marker===0x00||marker===0xd8)return false;
    if(offset+2>bytes.length)return false;
    const length=bytes.readUInt16BE(offset);
    if(length<2||offset+length>bytes.length)return false;
    if(marker>=0xc0&&marker<=0xcf&&marker!==0xc4&&marker!==0xc8&&marker!==0xcc)frame=true;
    offset+=length;
    if(marker!==0xda)continue;
    scan=true;
    // Entropy-coded data runs to the next marker; FF00 is byte stuffing and FFD0-FFD7 restarts.
    while(offset+1<bytes.length){
      if(bytes[offset]!==0xff){offset++;continue}
      const next=bytes[offset+1];
      if(next===0x00||(next>=0xd0&&next<=0xd7)){offset+=2;continue}
      if(next===0xff){offset++;continue}
      break;
    }
  }
  return false;
}
function evidenceFileFlag(bytes,filename){
  if(filename.endsWith('.pdf'))return pdfVerdict(bytes).ok?'pdf_structure_valid':'pdf_integrity_failed';
  const image=filename.endsWith('.png')?pngStructureOk(bytes):jpegStructureOk(bytes);
  if(image===true)return 'image_structure_valid';
  return image==='oversized'?'image_decode_unverified':'image_truncated_or_invalid';
}
function auditEvidenceRow(evidenceId,playerId,shared=null){
  const e=one('SELECT * FROM evidence WHERE id=? AND player_id=?',evidenceId,playerId);
  if(!e)return null;
  const flags=[];
  let confidence=100;
  let verdict='manual_review_required';
  let gpa=null;
  const course=courseMap.get(e.course_id);
  const courseCode=course?course.code:e.course_id;

  if(!course){
    flags.push('unknown_course');
    confidence-=40;
  }else if(e.course_id==='ELEC'||e.course_id.startsWith('FTXXX-')){
    flags.push('generic_elective');
    confidence-=25;
  }else{
    flags.push('curriculum_course_matched');
  }

  const alreadyOfficial=one('SELECT 1 FROM official WHERE player_id=? AND course_id=?',playerId,e.course_id);
  if(alreadyOfficial){
    flags.push('already_official_credit');
    confidence-=20;
  }

  let bytes=null;
  if(e.filename&&e.sha256){
    const filePath=path.join(DIR,'evidence',path.basename(e.filename));
    try{
      bytes=fs.readFileSync(filePath);
      const intact=hash(bytes)===e.sha256;
      if(!intact){
        flags.push('hash_mismatch');
        confidence-=50;
      }
      // The cached verdict describes the uploaded bytes; a copy whose own file is missing
      // or changed is judged on what is on disk now, not on the fresh upload.
      const reusable=intact&&shared&&shared.sha256===e.sha256;
      const fileFlag=reusable?shared.fileFlag:evidenceFileFlag(bytes,e.filename);
      flags.push(fileFlag);
      if(fileFlag==='pdf_integrity_failed'){
        confidence-=60;
      }else if(fileFlag==='image_truncated_or_invalid'){
        confidence-=50;
      }else if(fileFlag==='image_decode_unverified'){
        confidence-=10;
      }
    }catch(err){
      flags.push('file_missing_on_disk');
      confidence-=50;
    }

    const dupe=one('SELECT id, course_id, state FROM evidence WHERE sha256=? AND id!=? LIMIT 1',e.sha256,e.id);
    if(dupe){
      flags.push('duplicate_evidence_hash');
      confidence-=40;
    }
  }else{
    if(e.status==='completed'){
      flags.push('completed_missing_file');
      confidence-=40;
    }else{
      flags.push('metadata_only');
      confidence-=15;
    }
  }

  // Grades are free text, so only a plain numeric percentage counts. "45/50", letter
  // grades and blanks are flagged for the reviewer instead of being coerced into a GPA.
  const gradeText=String(e.grade??'').trim();
  const gradeNum=gradeText?evidenceGradeNumber(gradeText):null;
  if(gradeText&&gradeNum===null){
    flags.push('unrecognized_grade');
    confidence-=20;
  }else if(gradeNum!==null){
    gpa=gradeToGpa(gradeNum);
    if(gradeNum<60){
      flags.push('failing_grade');
      confidence-=50;
    }else{
      flags.push('passing_grade');
    }
  }else if(e.status==='completed'&&e.filename){
    flags.push('grade_missing');
    confidence-=15;
  }

  confidence=Math.max(0,Math.min(100,confidence));
  const criticalReject=flags.some(f=>['pdf_integrity_failed','hash_mismatch','file_missing_on_disk','failing_grade','unknown_course','image_truncated_or_invalid'].includes(f));
  const reviewRequired=flags.some(f=>['duplicate_evidence_hash','generic_elective','already_official_credit','completed_missing_file','metadata_only','unrecognized_grade','grade_missing','image_decode_unverified'].includes(f));

  if(criticalReject){
    verdict='reject_recommended';
  }else if(!reviewRequired&&flags.includes('passing_grade')&&confidence>=85&&e.status==='completed'&&e.filename){
    verdict='accept_recommended';
  }else{
    verdict='manual_review_required';
  }

  let notes='';
  if(verdict==='accept_recommended'){
    notes=`Verified ${course?.name||e.course_id} (${courseCode}). Valid original evidence attached with passing grade${gpa!==null?` (GPA: ${gpa.toFixed(1)})`:''}. No anomalies detected. Accept is recommended.`;
  }else if(verdict==='reject_recommended'){
    const reason=flags.find(f=>['pdf_integrity_failed','hash_mismatch','file_missing_on_disk','failing_grade','unknown_course','image_truncated_or_invalid'].includes(f))||'critical issues';
    notes=`Pre-screening flagged: ${reason.replaceAll('_',' ')}. Rejection is recommended.`;
  }else{
    const reasons=flags.filter(f=>['duplicate_evidence_hash','generic_elective','already_official_credit','completed_missing_file','metadata_only','unrecognized_grade','grade_missing','image_decode_unverified'].includes(f));
    notes=`Manual review required: ${reasons.map(r=>r.replaceAll('_',' ')).join(', ')||'inconclusive metadata'}.`;
  }

  const flagsJson=JSON.stringify(flags);
  const created=now();

  run(`INSERT INTO evidence_audits(evidence_id, player_id, confidence, verdict, course_code, grade, gpa, notes, flags, created)
       VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(evidence_id) DO UPDATE SET
         confidence=excluded.confidence,
         verdict=excluded.verdict,
         course_code=excluded.course_code,
         grade=excluded.grade,
         gpa=excluded.gpa,
         notes=excluded.notes,
         flags=excluded.flags,
         created=excluded.created`,
       e.id,playerId,confidence,verdict,courseCode,e.grade||null,gpa,notes,flagsJson,created);

  return {
    evidence_id:e.id,
    confidence,
    verdict,
    course_code:courseCode,
    grade:e.grade,
    gpa,
    notes,
    flags
  };
}
// Scanning is configured by DQ_CLAMD_HOST (compose sets it to the sidecar). A flagged file is
// refused before anything is written, and a scanner that cannot answer refuses the upload too:
// the notice tells the learner uploads are scanned, so failing open would make that a lie.
const CLAMD_HOST=process.env.DQ_CLAMD_HOST||'';
async function scanUpload(file){
  if(!CLAMD_HOST||typeof file!=='string'||!file)return;
  const bytes=Buffer.from(file,'base64');
  if(!bytes.length)return;
  let reply;
  try{
    reply=await clamScan(bytes);
  }catch(cause){
    console.error('evidence_scan_unavailable',cause?.message||cause);
    throw err(503,'Evidence scanning is unavailable right now; try again in a moment');
  }
  if(scanFoundSomething(reply)){
    console.error('evidence_scan_refused',reply.slice(0,120));
    throw err(422,'The antivirus scan flagged this file');
  }
}
function saveEvidence(pid,input){const {course,grade,source}=checkEvidence(input);let filename=null,sha=null,bytes=null,ext=null,pdfFlag=null;
if(input.file){if(typeof input.file!=='string'||input.file.length>7000000)throw err(413,'Evidence too large');bytes=Buffer.from(input.file,'base64');if(bytes.length>5*1024*1024||bytes.length<8)throw err(400,'Evidence must be 8 bytes to 5MB');const pdf=bytes.subarray(0,5).toString()==='%PDF-',png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;if(!pdf&&!png&&!jpg)throw err(400,'Only PDF, PNG, or JPEG evidence accepted');if(pdf){const verdict=pdfVerdict(bytes);pdfFlag=verdict.ok?'pdf_structure_valid':'pdf_integrity_failed';if(!verdict.ok){console.log(JSON.stringify({event:'evidence_pdf_rejected',reason:verdict.reason,detail:verdict.detail,bytes:bytes.length}));if(verdict.reason==='damaged')throw err(400,'PDF is damaged');if(verdict.reason==='too-complex')throw err(400,'PDF is too complex to verify');throw err(400,'PDF contains active content; export it without JavaScript, launch actions, embedded files or additional actions')}}const used=totalEvidenceBytes(pid);if(used+bytes.length>EVIDENCE_QUOTA_BYTES)throw err(409,`Evidence storage is full (${evidenceSize(used)} of ${evidenceSize(EVIDENCE_QUOTA_BYTES)} used)`);ext=pdf?'.pdf':png?'.png':'.jpg';sha=hash(bytes);filename=uid()+ext}
const id=uid(),target=bytes?path.join(DIR,'evidence',filename):null;
if(target)fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
try{
  // One transaction: a failed size row must not leave a committed record with no attachment.
  // Callers must not already be inside tx(). Explicit columns keep this insert working against a
  // table an older release still owns.
  tx(()=>{
    run('INSERT INTO evidence(id,player_id,course_id,status,grade,source,filename,sha256,state,reviewer,reviewed_at,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,pid,course.id,input.status,grade,source,filename,sha,'pending',null,null,now());
    if(bytes)run('INSERT INTO evidence_bytes VALUES(?,?,?)',id,pid,bytes.length);
  });
}catch(e){if(target)try{fs.unlinkSync(target)}catch{};throw e}
let audit=null;
try{
  // The bytes and their structure check are identical for every copy of this hash, so parse
  // once per upload instead of once per stored row.
  const shared=bytes?{sha256:sha,bytes,fileFlag:pdfFlag||evidenceFileFlag(bytes,filename)}:null;
  audit=auditEvidenceRow(id,pid,shared);
  // A re-upload makes every earlier row with the same bytes a duplicate; refresh their
  // audits too so the queue does not keep advertising a stale clean verdict.
  if(sha)for(const row of all('SELECT id,player_id FROM evidence WHERE sha256=? AND id!=?',sha,id)){
    try{auditEvidenceRow(row.id,row.player_id,shared)}catch{}
  }
}catch(err){
  console.log(JSON.stringify({event:'evidence_audit_failed',id,error:err.message}));
}
return {id,course:course.name,state:'pending',attached:!!bytes,audit}}
function verifyEvidence(e){if(!e?.filename||!e.sha256)throw err(409,'Evidence file missing');let bytes;try{bytes=fs.readFileSync(path.join(DIR,'evidence',path.basename(e.filename)))}catch{throw err(409,'Evidence file missing')}if(hash(bytes)!==e.sha256)throw err(409,'Evidence file failed integrity check');return bytes}
function route(req,res){return (async()=>{const url=new URL(req.url,'http://localhost');const pathname=url.pathname;
// Every response names the origin that produced it; see INSTANCE above and the deploy gate.
res.setHeader('X-DQ-Instance',INSTANCE);
// The release metadata routes live on both sides of the /api split, so their budget is
// applied here, before either branch, rather than in two places.
if(req.method==='GET')throttleRelease(req,pathname);
if(req.method==='GET'&&pathname==='/api/bootstrap')return json(res,200,{release:{web:{versionName:WEB_VERSION_NAME,versionCode:WEB_VERSION_CODE},published:readPublishedRelease()},initialized:!!one('SELECT 1 FROM users LIMIT 1'),authenticated:!!auth(req),lockWallpaper:lockWallpaperUrl(),...(auth(req)?summarize(auth(req)):{})});
if(pathname.startsWith('/api/')){
const current=auth(req);
if(req.method!=='GET'){forbidCrossSite(req);throttleAuth(req,pathname);}
throttleApi(req,current);
if(req.method==='GET'&&pathname==='/api/app-release'){const release=readPublishedRelease();if(release.readError)throw err(503,'Release metadata unreadable');return json(res,200,release)}
if(req.method==='GET'&&pathname==='/api/ios-release')return json(res,200,publishedIosRelease(IPA_DIR));
// Public on purpose: the lock surface has no account, and the countdown carries no player data.
if(req.method==='GET'&&pathname==='/api/countdown')return json(res,200,countdownPayload());
if(req.method==='GET'&&pathname==='/api/countdown.png')return countdownImage(req,res);
if(req.method==='POST'&&pathname==='/api/setup'){if(one('SELECT 1 FROM users LIMIT 1'))throw err(409,'Already initialized');const b=await body(req);if(!validUser(b.username)||!validPass(b.password))throw err(400,'Username 3–30 characters, password at least 12 characters');const id=uid();return tx(()=>{if(one('SELECT 1 FROM users LIMIT 1'))throw err(409,'Already initialized');run('INSERT INTO users VALUES(?,?,?,?,?)',id,b.username,passhash(b.password),'master',now());startSession(res,{id});json(res,201,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/login'){const b=await body(req);const u=one('SELECT * FROM users WHERE username=?',String(b.username||''));if(!u||typeof b.password!=='string'||!passcheck(b.password,u.hash))throw err(401,'Invalid login');startSession(res,u);return json(res,200,{ok:true})}
if(req.method==='POST'&&pathname==='/api/logout'){const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];if(token){const idHash=hash(token);run('DELETE FROM sessions WHERE id_hash=?',idHash);revokeNotificationStreams(idHash)}setCookie(res,'',true);return json(res,200,{ok:true})}
if(req.method==='POST'&&pathname==='/api/register'){const b=await body(req);if(!validUser(b.username)||!validPass(b.password)||typeof b.invite!=='string')throw err(400,'Invalid registration');if(b.acceptPolicy!==true)throw err(400,'Accept the privacy notice and terms to register');return tx(()=>{const invite=one('SELECT * FROM invites WHERE hash=? AND used=0 AND expires>?',hash(b.invite),Date.now());if(!invite)throw err(403,'Invitation expired or invalid');if(one('SELECT 1 FROM players LIMIT 1'))throw err(409,'This release supports one player account');const id=uid(),playerId=uid();run('INSERT INTO users VALUES(?,?,?,?,?)',id,b.username,passhash(b.password),'player',now());run('INSERT INTO players(id,user_id,name,avatar) VALUES(?,?,?,?)',playerId,id,String(b.name||'Player One').slice(0,30),'🦊');run('UPDATE invites SET used=1 WHERE hash=?',invite.hash);recordPolicy(playerId);startSession(res,{id});json(res,201,{ok:true})})}
const u=requireUser(req,current);if(req.method==='GET'&&pathname==='/api/state')return json(res,200,summarize(u));
// Password rotation (DIP-171): a learner whose password is compromised can change it without
// the Game Master. The new hash is written only after the current password verifies, and
// every session row for the user is deleted except the caller's, so a stale device holding the
// old password (or an old session) signs out while the rotating device stays signed in.
if(req.method==='POST'&&pathname==='/api/password'){if(u.role!=='player')throw err(403,'Player only');const b=await body(req,2048);if(typeof b.current!=='string'||!passcheck(b.current,u.hash))throw err(403,'Password does not match');if(!validPass(b.new))throw err(400,'New password must be at least 12 characters');const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];const keep=token?hash(token):null;tx(()=>{run('UPDATE users SET hash=? WHERE id=?',passhash(b.new),u.id);if(keep)run('DELETE FROM sessions WHERE user_id=? AND id_hash<>?',u.id,keep);else run('DELETE FROM sessions WHERE user_id=?',u.id)});return json(res,200,{ok:true})}
// The inbox is one contract for every client: read it, mark it read, dismiss one, or
// clear everything. Clear is a watermark, so it also hides anything a slower device
// has not synced yet and cannot resurrect an older entry.
if(req.method==='GET'&&pathname==='/api/notifications')return json(res,200,notificationsPayload(u));
if(req.method==='GET'&&pathname==='/api/notifications/stream')return openNotificationStream(req,res,u);
if(req.method==='POST'&&pathname==='/api/notifications/read')return json(res,200,markNotificationsRead(u.id,notificationIds(await body(req,4096))));
if(req.method==='POST'&&pathname==='/api/notifications/dismiss'){const ids=notificationIds(await body(req,4096));if(!ids.length)throw err(400,'Notification id required');return json(res,200,dismissNotifications(u.id,ids))}
if(req.method==='POST'&&pathname==='/api/notifications/clear')return json(res,200,clearNotifications(u.id));
if(req.method==='POST'&&pathname==='/api/notifications/prefs'){
  const b=await body(req,2048),kind=String(b.kind||'');
  if(!NOTIFICATION_KINDS.includes(kind))throw err(400,'Unknown notification kind');
  run('INSERT INTO notification_prefs(user_id,kind,enabled) VALUES(?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET enabled=excluded.enabled',u.id,kind,b.enabled===false?0:1);
  return json(res,200,notificationsPayload(u));
}
if(req.method==='POST'&&pathname==='/api/birthday/present'){
if(u.role!=='player')throw err(403,'Player only');
if(!birthdayFor(u).hints?.length||!one('SELECT 1 FROM onboarding WHERE user_id=?',u.id))throw err(409,'This present is not available yet');
const p=requirePlayer(u),giftId='birthday-wish-2026';
return tx(()=>{
let gift=one('SELECT claims.* FROM birthday_gift_claims JOIN claims ON claims.id=birthday_gift_claims.claim_id WHERE birthday_gift_claims.player_id=? AND gift_id=?',p.id,giftId);
if(!gift){const id=uid();run('INSERT INTO claims VALUES(?,?,?,?,?,?,?)',id,p.id,giftId,0,0,0,now());run('INSERT INTO birthday_gift_claims VALUES(?,?,?)',p.id,giftId,id);ledger(p.id,'birthday_gift',0,0,'Birthday wish voucher');gift=one('SELECT * FROM claims WHERE id=?',id);notifyMaster('birthday-claimed',{playerName:p.name});}
return json(res,200,{gift,title:'Birthday wish voucher',description:'The wish is entirely your choice, Tay. Choose anything you wish for, and your Game Master will help bring it to life. No coins to spend.'});
});
}
if(req.method==='POST'&&pathname==='/api/birthday/wish'){
if(u.role!=='player')throw err(403,'Only you can choose your birthday wish');
const p=requirePlayer(u),b=await body(req);
if(typeof b.wish!=='string'||!b.wish.trim()||b.wish.trim().length>500)throw err(400,'Write your birthday wish in 1–500 characters');
return tx(()=>{
const gift=one("SELECT claims.id,claims.fulfilled FROM claims JOIN birthday_gift_claims ON birthday_gift_claims.claim_id=claims.id WHERE claims.player_id=? AND gift_id='birthday-wish-2026'",p.id);
if(!gift)throw err(409,'Find and claim your birthday present first');
if(gift.fulfilled)throw err(409,'This birthday wish has already been fulfilled');
run('INSERT INTO birthday_wishes(claim_id,wish) VALUES(?,?) ON CONFLICT(claim_id) DO UPDATE SET wish=excluded.wish',gift.id,b.wish.trim());notifyMaster('birthday-wish',{playerName:p.name});
return json(res,200,{ok:true});
});
}
if(req.method==='GET'&&pathname==='/api/birthday')return json(res,200,birthdayFor(u));
if(req.method==='GET'&&pathname==='/api/admin/birthday-preview'){
requireMaster(u);
return json(res,200,{...birthdayStatus({instant:new Date('2026-11-16T17:00:00Z')}),preview:true});
}
if(req.method==='POST'&&['/api/birthday/viewed','/api/birthday/dismiss'].includes(pathname)){
if(u.role!=='player')throw err(403,'Player only');
const b=await body(req,2048),event=birthdayFor(u);
if(!event.eligible||b?.eventId!==event.eventId)throw err(409,'Event is unavailable');
const timestamp=now();
run('INSERT INTO birthday_events(user_id,event_id,viewed_at) VALUES(?,?,?) ON CONFLICT(user_id,event_id) DO NOTHING',u.id,event.eventId,timestamp);
if(pathname.endsWith('/dismiss'))run('UPDATE birthday_events SET dismissed_at=COALESCE(dismissed_at,?) WHERE user_id=? AND event_id=?',timestamp,u.id,event.eventId);
return json(res,200,birthdayFor(u));
}
if(req.method==='GET'&&pathname==='/api/admin/status'){
requireMaster(u);
const player=one("SELECT players.name AS name, users.username AS username, users.created AS registered_at, users.id AS user_id FROM players JOIN users ON users.id=players.user_id LIMIT 1");
const counts=player?one("SELECT (SELECT COUNT(*) FROM activity WHERE player_id=players.id) AS activity_count, (SELECT COUNT(*) FROM evidence WHERE player_id=players.id) AS evidence_count FROM players WHERE user_id=?",player.user_id):null;
return json(res,200,{ok:true,initialized:true,playerRegistered:!!player,player:player?{name:player.name,username:player.username,registeredAt:player.registered_at,onboardingComplete:!!one('SELECT 1 FROM onboarding WHERE user_id=?',player.user_id),activityCount:counts.activity_count,evidenceCount:counts.evidence_count}:null});
}
if(req.method==='GET'&&pathname==='/api/admin/users'){
requireMaster(u);
const users=all('SELECT users.username AS username, users.role AS role, users.created AS registeredAt, players.name AS playerName, players.avatar AS avatar FROM users LEFT JOIN players ON players.user_id=users.id ORDER BY users.created ASC');
const active=one('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires>?',Date.now()).n;
return json(res,200,{ok:true,users:users.map(x=>({username:x.username,role:x.role,registeredAt:x.registeredAt,...(x.role==='player'?{playerName:x.playerName,avatar:x.avatar}:{})})),activeSessions:active,count:users.length});
}
if(req.method==='POST'&&pathname==='/api/onboarding/complete'){
if(u.role!=='player')throw err(403,'Player only');
run('INSERT INTO onboarding(user_id,completed_at) VALUES(?,?) ON CONFLICT(user_id) DO NOTHING',u.id,now());
return json(res,200,{ok:true,onboardingComplete:true});
}
if(req.method==='POST'&&pathname==='/api/invite'){requireMaster(u);const token=secret();run('INSERT INTO invites VALUES(?,?,0)',hash(token),Date.now()+3*86400000);return json(res,201,{invite:token,expiresHours:72})}
if(req.method==='POST'&&pathname==='/api/fund'){requireMaster(u);const p=requirePlayer(u),w=weekId();return tx(()=>{if(funding(p.id,w))throw err(409,'Week already funded');run('INSERT INTO weekly_funds VALUES(?,?,2500)',p.id,w);ledger(p.id,'fund',0,2500,'Weekly $25 budget: $15 regular, $7.50 milestones, $2.50 mystery');notifyPlayer(p.id,'week-funded',{cents:2500});json(res,201,{ok:true,week:w})})}
if(req.method==='POST'&&pathname==='/api/profile'){const b=await body(req),p=requirePlayer(u);if(typeof b.name!=='string'||!b.name.trim()||b.name.length>30)throw err(400,'Invalid nickname');if(!['🦊','🐉','🐈','🦄','🦉','🐼','🐺','🦋','🐘'].includes(b.avatar))throw err(400,'Invalid avatar');run('UPDATE players SET name=?,avatar=? WHERE id=?',b.name.trim(),b.avatar,p.id);return json(res,200,{ok:true})}
if(req.method==='POST'&&pathname==='/api/focus'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),preset=focusPreset(b);let courseId='';if(b.course_id!==undefined&&b.course_id!==null&&b.course_id!==''){const course=courseMap.get(String(b.course_id));if(!course)throw err(400,'Unknown course');courseId=course.id}return tx(()=>{json(res,201,{...payFocus(p,preset,courseId),offline:true})})}
// The timed path: the server owns the clock, so a single tap cannot earn a 45-minute reward.
if(req.method==='POST'&&pathname==='/api/focus/start'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),preset=focusPreset(b);let courseId='';if(b.course_id!==undefined&&b.course_id!==null&&b.course_id!==''){const course=courseMap.get(String(b.course_id));if(!course)throw err(400,'Unknown course');courseId=course.id}return tx(()=>{const existing=one('SELECT * FROM focus_sessions WHERE player_id=?',p.id);if(existing&&Date.parse(existing.ends_at)>Date.now())throw err(409,'A focus session is already running');if(existing)run('DELETE FROM focus_sessions WHERE player_id=?',p.id);const token=secret(),started=new Date(),ends=new Date(started.getTime()+preset.minutes*60000);run('INSERT INTO focus_sessions VALUES(?,?,?,?,?,?)',p.id,hash(token),preset.name,started.toISOString(),ends.toISOString(),courseId);json(res,201,{sessionId:token,preset:preset.name,minutes:preset.minutes,startedAt:started.toISOString(),endsAt:ends.toISOString()})})}
if(req.method==='POST'&&pathname==='/api/focus/complete'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),token=typeof b.sessionId==='string'?b.sessionId:'';return tx(()=>{const session=token?one('SELECT * FROM focus_sessions WHERE player_id=? AND token_hash=?',p.id,hash(token)):null;if(!session)throw err(409,'That focus session is not active — start a new one');const preset=focusPreset({preset:session.preset});const elapsed=Date.now()-Date.parse(session.started);if(elapsed<preset.minutes*60000-30000)throw err(409,'That session is not finished yet');run('DELETE FROM focus_sessions WHERE player_id=?',p.id);json(res,201,{...payFocus(p,preset,session.course_id||''),offline:false,elapsedSec:Math.floor(elapsed/1000)})})}
if(req.method==='POST'&&pathname==='/api/focus/cancel'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),token=typeof b.sessionId==='string'?b.sessionId:'';return tx(()=>{const session=token?one('SELECT * FROM focus_sessions WHERE player_id=? AND token_hash=?',p.id,hash(token)):null;if(!session)throw err(409,'That focus session is not active — start a new one');run('DELETE FROM focus_sessions WHERE player_id=?',p.id);json(res,200,{cancelled:true})})}
if(req.method==='POST'&&pathname==='/api/daily/claim'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),day=localDate(),quest=dailyQuestView(p.id,day);return tx(()=>{if(quest.claimed)throw err(409,'Today\'s quest is already claimed');if(quest.progress<quest.target)throw err(409,'Today\'s quest is not finished yet');activity(p.id,'daily',`daily:${day}:${quest.id}`,DAILY_XP,0,weekId());json(res,201,{ok:true,xp:DAILY_XP,coins:0,dailyQuest:dailyQuestView(p.id,day)})})}
if(req.method==='POST'&&pathname==='/api/practice'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req),course=courseMap.get(b.course_id);if(!course||!Number.isInteger(b.index)||b.index<0||b.index>=course.modules.length)throw err(400,'Invalid module');const w=weekId(),key=`${course.id}::${b.index}`,today=localDate();return tx(()=>{
const prior=one("SELECT ref,created FROM activity WHERE player_id=? AND kind='module' AND (ref=? OR ref LIKE ?) ORDER BY created DESC LIMIT 1",p.id,key,`${key}#review:%`);
if(prior){
const days=daysBetween(localDate(new Date(prior.created)),today);
if(days<REVIEW_AFTER_DAYS)throw err(409,`Review unlocks ${REVIEW_AFTER_DAYS} days after practice (last was ${days} day${days===1?'':'s'} ago)`);
const reviews=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='module' AND ref LIKE ?",p.id,`%#review:${today}:%`).n;
if(reviews>=REVIEW_DAILY_CAP)throw err(409,'Maximum three module reviews per day');
const streak=touchStreak(p.id);const coins=regularEarn(p.id,3+streak.bonusCoins,w);const r=activity(p.id,'module',`${key}#review:${today}:${reviews+1}`,15+streak.bonusXp,coins,w);const spins=casinoGrantSpins(p.id,2);return json(res,201,{...r,spins,streak:streakView(p.id),review:true,days_since:days});
}
const streak=touchStreak(p.id);const coins=regularEarn(p.id,8+streak.bonusCoins,w);const r=activity(p.id,'module',key,40+streak.bonusXp,coins,w);const spins=casinoGrantSpins(p.id,5);return json(res,201,{...r,spins,streak:streakView(p.id),review:false});
})}
if(req.method==='POST'&&pathname==='/api/weekly'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),w=weekId();return tx(()=>{if(!funding(p.id,w))throw err(409,'This week is not funded yet - the Game Master must fund it before the vault opens');const days=studyDays(p.id,w);if(days.size<4)throw err(409,'Four different study days required');if(one('SELECT 1 FROM mystery_claims WHERE player_id=? AND week=?',p.id,w))throw err(409,'Mystery already claimed');const reserve=account(p.id).mysteryReserveCents;if(reserve<250)throw err(409,'Mystery reserve insufficient');run('INSERT INTO mystery_claims VALUES(?,?)',p.id,w);const streak=touchStreak(p.id);const coins=regularEarn(p.id,4+streak.bonusCoins,w);const surprise=[{label:'10 bonus coins',bonusCoins:10,cents:250,extraXP:0},{label:'5 coins + 75 bonus XP',bonusCoins:5,cents:125,extraXP:75},{label:'100 bonus XP',bonusCoins:0,cents:0,extraXP:100}][crypto.randomInt(3)];activity(p.id,'weekly',w,75+surprise.extraXP+streak.bonusXp,coins,w);ledger(p.id,'mystery',surprise.bonusCoins,surprise.cents,'Mystery Vault: '+surprise.label);const spins=casinoGrantSpins(p.id,10);json(res,201,{coins:coins+surprise.bonusCoins,xp:75+surprise.extraXP+streak.bonusXp,spins,prize:surprise.label,streak:streakView(p.id)})})}
if(req.method==='POST'&&pathname==='/api/casino/spin'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoSpin(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/dig'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoDig(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/gamble'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoGamble(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/buy'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoBuy(p,b))}
if(req.method==='POST'&&pathname==='/api/high-roller/spin'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,highRollerSpin(p,b))}
if(req.method==='POST'&&pathname==='/api/redeem'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req),r=rewards.find(r=>r.id===b.id);if(!r)throw err(400,'Unknown reward');return tx(()=>{if(account(p.id).studyCoins<r.coins)throw err(409,'Insufficient study coins — arcade coins are play money');run('INSERT INTO claims VALUES(?,?,?,?,?,?,?)',uid(),p.id,r.id,r.coins,r.coins*25,0,now());ledger(p.id,'redeem',-r.coins,0,r.name);notifyMaster('reward-redeemed',{name:r.name,coins:r.coins,playerName:p.name});json(res,201,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/import/schedule'){
  if(u.role!=='player')throw err(403,'Sign in as the player to save a schedule.');
  const p=requirePlayer(u), input=await body(req,8000000);
  let courses;
  try { courses=validateSchedule(input.courses) } catch { throw err(400,'Invalid school schedule.') }
  let evidence_hash=null, bytes=null, ext=null;
  if(input.file){
    if(typeof input.file!=='string'||input.file.length>7000000)throw err(413,'Evidence too large');
    bytes=Buffer.from(input.file,'base64');
    if(bytes.length>5*1024*1024||bytes.length<8)throw err(400,'Evidence must be 8 bytes to 5MB');
    const pdf=bytes.subarray(0,5).toString()==='%PDF-',
          png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),
          jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    if(!pdf&&!png&&!jpg)throw err(400,'Only PDF, PNG, or JPEG evidence accepted');
    if(pdf){
      const verdict=pdfVerdict(bytes);
      if(!verdict.ok){
        if(verdict.reason==='damaged')throw err(400,'PDF is damaged');
        if(verdict.reason==='too-complex')throw err(400,'PDF is too complex to verify');
        throw err(400,'PDF contains active content; export it without JavaScript, launch actions, embedded files or additional actions');
      }
    }
    ext=pdf?'.pdf':png?'.png':'.jpg';
    evidence_hash=hash(bytes);
  }
  const prevRow=one('SELECT * FROM school_snapshots WHERE player_id=? ORDER BY saved DESC, id DESC LIMIT 1',p.id);
  const prevCourses=prevRow?JSON.parse(prevRow.courses):null;
  const priorSnapshots=all('SELECT id, courses, evidence_hash, saved FROM school_snapshots WHERE player_id=?',p.id);
  const check=checkScheduleIntegrity({
    currentCourses:courses,
    previousCourses:prevCourses,
    summary:input.summary||courses.summary||null,
    evidenceHash:evidence_hash,
    priorSnapshots
  });
  const prevChecks=prevRow?JSON.parse(prevRow.integrity_checks||'{}'):null;
  const prevSummary=prevChecks?.portal_summary||null;
  const currentSummary=normalizePortalSummary(input.summary||courses.summary||null);
  const summaryMatches=JSON.stringify(prevSummary)===JSON.stringify(currentSummary);
  if(prevRow&&prevRow.courses===JSON.stringify(courses)&&(prevRow.evidence_hash||null)===(evidence_hash||null)&&summaryMatches){
    if(bytes&&prevRow.evidence_ref){
      const existingFile=path.join(DIR,'evidence',path.basename(prevRow.evidence_ref));
      let needsRepair=false;
      try{
        if(!fs.existsSync(existingFile)||hash(fs.readFileSync(existingFile))!==evidence_hash) needsRepair=true;
      }catch{ needsRepair=true; }
      if(needsRepair) fs.writeFileSync(existingFile,bytes,{flag:'w',mode:0o600});
    }
    return json(res,200,{count:courses.length,id:prevRow.id,verification_status:prevRow.verification_status,proof_score:prevRow.proof_score,integrity_checks:prevChecks||{},idempotent:true});
  }
  if(bytes){
    const used=totalEvidenceBytes(p.id);
    if(used+bytes.length>EVIDENCE_QUOTA_BYTES)throw err(409,`Evidence storage is full (${evidenceSize(used)} of ${evidenceSize(EVIDENCE_QUOTA_BYTES)} used)`);
  }
  const snapshotId=uid();
  const savedTime=now();
  const evidence_ref=bytes?uid()+ext:null;
  const target=bytes?path.join(DIR,'evidence',evidence_ref):null;
  if(target)fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
  try{
    tx(()=>{
      run(`INSERT INTO school_snapshots(
        id, player_id, courses, saved, verification_status, proof_score,
        integrity_checks, evidence_hash, evidence_ref, verified_by, verified_at, review_notes
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        snapshotId,p.id,JSON.stringify(courses),savedTime,
        check.verification_status,check.proof_score,
        JSON.stringify(check.integrity_checks),
        evidence_hash,evidence_ref,
        null,null,null
      );
      if(bytes)run('INSERT INTO school_snapshot_bytes VALUES(?,?,?)',snapshotId,p.id,bytes.length);
    });
  }catch(e){
    if(target)try{fs.unlinkSync(target)}catch{}
    throw e;
  }
  return json(res,200,{count:courses.length,id:snapshotId,verification_status:check.verification_status,proof_score:check.proof_score,integrity_checks:check.integrity_checks,summary:check.summary});
}
if(req.method==='POST'&&pathname==='/api/import/schedule/preview'){
  if(u.role!=='player')throw err(403,'Sign in as the player to preview a schedule.');
  const p=requirePlayer(u), input=await body(req,8000000);
  let courses;
  try { courses=validateSchedule(input.courses) } catch { throw err(400,'Invalid school schedule.') }
  let evidence_hash=null;
  if(input.file){
    if(typeof input.file!=='string'||input.file.length>7000000)throw err(413,'Evidence too large');
    const bytes=Buffer.from(input.file,'base64');
    if(bytes.length>5*1024*1024||bytes.length<8)throw err(400,'Evidence must be 8 bytes to 5MB');
    const pdf=bytes.subarray(0,5).toString()==='%PDF-',png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    if(!pdf&&!png&&!jpg)throw err(400,'Only PDF, PNG, or JPEG evidence accepted');
    if(pdf){
      const verdict=pdfVerdict(bytes);
      if(!verdict.ok){
        if(verdict.reason==='damaged')throw err(400,'PDF is damaged');
        if(verdict.reason==='too-complex')throw err(400,'PDF is too complex to verify');
        throw err(400,'PDF contains active content; export it without JavaScript, launch actions, embedded files or additional actions');
      }
    }
    evidence_hash=hash(bytes);
    const prevRow=one('SELECT * FROM school_snapshots WHERE player_id=? ORDER BY saved DESC, id DESC LIMIT 1',p.id);
    const prevChecks=prevRow?JSON.parse(prevRow.integrity_checks||'{}'):null;
    const prevSummary=prevChecks?.portal_summary||null;
    const currentSummary=normalizePortalSummary(input.summary||courses.summary||null);
    const summaryMatches=JSON.stringify(prevSummary)===JSON.stringify(currentSummary);
    const isIdempotent=prevRow&&prevRow.courses===JSON.stringify(courses)&&(prevRow.evidence_hash||null)===(evidence_hash||null)&&summaryMatches;
    if(!isIdempotent){
      const used=totalEvidenceBytes(p.id);
      if(used+bytes.length>EVIDENCE_QUOTA_BYTES)throw err(409,`Evidence storage is full (${evidenceSize(used)} of ${evidenceSize(EVIDENCE_QUOTA_BYTES)} used)`);
    }
  }
  const prevRow=one('SELECT * FROM school_snapshots WHERE player_id=? ORDER BY saved DESC, id DESC LIMIT 1',p.id);
  const prevCourses=prevRow?JSON.parse(prevRow.courses):null;
  const priorSnapshots=all('SELECT id, courses, evidence_hash, saved FROM school_snapshots WHERE player_id=?',p.id);
  const check=checkScheduleIntegrity({
    currentCourses:courses,
    previousCourses:prevCourses,
    summary:input.summary||courses.summary||null,
    evidenceHash:evidence_hash,
    priorSnapshots
  });
  return json(res,200,{count:courses.length,verification_status:check.verification_status,proof_score:check.proof_score,integrity_checks:check.integrity_checks,summary:check.summary,evidence_hash});
}
if(req.method==='POST'&&pathname==='/api/import/schedule/review'){
  requireMaster(u);
  const b=await body(req);
  const snapshotId=b.id||b.snapshot_id;
  if(!snapshotId)throw err(400,'Snapshot id required');
  const snap=one('SELECT * FROM school_snapshots WHERE id=?',snapshotId);
  if(!snap)throw err(404,'Snapshot not found');
  const decision=b.decision==='verify'||b.decision==='verified'?'verified':'flagged';
  if(decision==='verified'&&snap.evidence_ref){
    const file=path.join(DIR,'evidence',path.basename(snap.evidence_ref));
    if(!fs.existsSync(file))throw err(409,'Stored evidence missing');
    const bytes=fs.readFileSync(file);
    if(snap.evidence_hash&&hash(bytes)!==snap.evidence_hash)throw err(409,'Stored evidence failed verification');
    if(snap.evidence_ref.endsWith('.pdf')){
      const verdict=pdfVerdict(bytes);
      if(!verdict.ok)throw err(409,'Stored evidence failed verification');
    }
  }
  const notes=typeof b.review_notes==='string'?b.review_notes.slice(0,1000):null;
  const newScore=decision==='verified'?Math.max(snap.proof_score,85):Math.min(snap.proof_score,25);
  return tx(()=>{
    if(!one('SELECT 1 FROM school_snapshots WHERE id=?',snap.id))throw err(404,'Snapshot not found');
    run('UPDATE school_snapshots SET verification_status=?, proof_score=?, verified_by=?, verified_at=?, review_notes=? WHERE id=?',
      decision,newScore,u.username,now(),notes,snap.id);
    let courseCount=0;try{courseCount=(JSON.parse(snap.courses)||[]).length}catch{}
    notifyPlayer(snap.player_id,decision==='verified'?'schedule-verified':'schedule-flagged',{count:courseCount});
    return json(res,200,{ok:true,id:snap.id,verification_status:decision,proof_score:newScore});
  });
}
if(req.method==='GET'&&pathname==='/api/import/schedule'){
  const p=requirePlayer(u);
  const claimed=schoolSnapshot(p.id);
  const verified=verifiedSchoolSnapshot(p.id);
  const rows=all('SELECT * FROM school_snapshots WHERE player_id=? ORDER BY saved DESC LIMIT 20',p.id);
  return json(res,200,{claimed,verified,history:rows.map(formatSnapshot)});
}
// USCI bridge (DIP-50): normalized external academic records with provenance.
// Sync is master-only operator intake until a provider grant exists; per-category
// learner consent (docs/STUDENT_RECORDS.md) is a precondition for any real USCI
// connection and lands with DIP-49. Reads are player-facing so unmapped/changed
// items are visible without implying any school authority.
if(req.method==='POST'&&pathname==='/api/bridge/sync'){
  requireMaster(u);
  const p=requirePlayer(u),b=await body(req,4*1024*1024);
  const source=typeof b.source==='string'?b.source:'usci';
  // Real USCI intake stays disabled until per-category learner consent exists
  // (docs/STUDENT_RECORDS.md, DIP-49). Fixtures and manual records are fine.
  if(source==='usci'&&process.env.DQ_USCI_BRIDGE!=='1')throw err(409,'USCI sync is disabled until learner consent lands (DIP-49)');
  // DIP-51: a fetch that never produced a batch (401, expired token, rate limit)
  // is still an attempt worth recording - a scheduler must not swallow it, and
  // the workspace must show it instead of leaving the last good copy looking current.
  if(b.document===undefined&&b.error!==undefined){
    const code=['unauthorized','expired','rate_limited','unavailable'].includes(b.error)?b.error:'error';
    const decision=classifySync({result:{ok:false,error:code},plan:{added:[],changed:[],unchanged:0,retired:[]}});
    run('INSERT INTO usci_syncs(id,player_id,source,started_at,source_time,status,applied,added,changed,unchanged,retired,reasons,error_code,cursor,etag,summary) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      uid(),p.id,source,now(),null,decision.status,0,0,0,0,0,JSON.stringify(decision.reasons),code,null,null,'{}');
    return json(res,200,{ok:false,status:decision.status,applied:false,
      counts:{added:0,changed:0,unchanged:0,retired:0},reasons:decision.reasons,summary:{added:[],changed:[],retired:[]}});
  }
  // DIP-51: a portal export is a source batch, not a raw observation list. It is
  // classified before anything is applied, and the attempt is recorded either
  // way so a refused sync is visible instead of silent.
  if(b.document!==undefined){
    const doc=parseExportDocument(b.document);
    const records=normalizeObservations(exportObservations(doc));
    const stamp=now();
    const previous=one('SELECT * FROM usci_syncs WHERE player_id=? AND source=? AND applied=1 ORDER BY started_at DESC,rowid DESC LIMIT 1',p.id,source);
    const plan=planSync(all('SELECT * FROM ext_records WHERE player_id=? AND source=?',p.id,source),records,{now:stamp});
    // Shrinkage is judged in courses: a batch that adds one course while dropping
    // two is still a net loss, and only the operator may accept it.
    const activeCourses=one("SELECT COUNT(*) c FROM ext_records WHERE player_id=? AND source=? AND kind='course' AND status='active'",p.id,source).c;
    const retiredCourses=plan.retired.filter(row=>row.kind==='course').length;
    const decision=classifySync({result:{ok:true,sourceTime:doc.sourceTime},plan,previous,
      courseCounts:{incoming:doc.courses.length,active:activeCourses,retired:retiredCourses},
      acceptPartial:b.acceptPartial===true,acceptEmpty:b.acceptEmpty===true});
    const counts=decision.apply
      ?syncRecords(db,{playerId:p.id,source,observations:records,curriculum,now:stamp})
      :{added:plan.added.length,changed:plan.changed.length,unchanged:plan.unchanged,retired:plan.retired.length,matches:[]};
    const summary=JSON.stringify({added:plan.added.map(r=>r.extId),changed:plan.changed.map(r=>r.extId),retired:plan.retired.map(r=>r.ext_id)});
    run('INSERT INTO usci_syncs(id,player_id,source,started_at,source_time,status,applied,added,changed,unchanged,retired,reasons,error_code,cursor,etag,summary) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      uid(),p.id,source,stamp,doc.sourceTime,decision.status,decision.apply?1:0,counts.added,counts.changed,counts.unchanged,counts.retired,
      JSON.stringify(decision.reasons),null,
      typeof b.cursor==='string'?b.cursor.slice(0,200):null,typeof b.etag==='string'?b.etag.slice(0,200):null,summary);
    return json(res,200,{ok:decision.apply,status:decision.status,applied:decision.apply,
      counts:{added:counts.added,changed:counts.changed,unchanged:counts.unchanged,retired:counts.retired},
      reasons:decision.reasons,summary:JSON.parse(summary),matches:counts.matches});
  }
  const result=syncRecords(db,{playerId:p.id,source,observations:b.observations,curriculum,now:now()});
  return json(res,200,{ok:true,...result});
}
if(req.method==='GET'&&pathname==='/api/bridge/sync'){
  const p=requirePlayer(u);
  const source=new URL(req.url,'http://localhost').searchParams.get('source')||'usci';
  const latest=one('SELECT * FROM usci_syncs WHERE player_id=? AND source=? ORDER BY started_at DESC,rowid DESC LIMIT 1',p.id,source);
  const lastApplied=one('SELECT * FROM usci_syncs WHERE player_id=? AND source=? AND applied=1 ORDER BY started_at DESC,rowid DESC LIMIT 1',p.id,source);
  return json(res,200,{source,sources:SYNC_SOURCES,...syncView({latest,lastApplied},{now:now(),staleDays:staleDaysFromEnv()})});
}
if(req.method==='GET'&&pathname==='/api/bridge'){
  const p=requirePlayer(u);
  const source=new URL(req.url,'http://localhost').searchParams.get('source')||'usci';
  return json(res,200,bridgeState(db,{playerId:p.id,source}));
}
// Coursework drafts and checkpoints (DIP-53): server-side work-in-progress that
// survives app close, network loss and a second device. Drafts are local only —
// nothing here submits, grades or implies USCI state. Writes are revision-checked
// so a stale device gets a 409 with the current revision instead of silently
// overwriting newer work; identical resaves are idempotent no-ops.
const draftSummary=d=>({id:d.id,source:d.source,assignment_ref:d.assignment_ref,assignment_version:d.assignment_version,title:d.title,revision:d.revision,updated:d.updated,excerpt:String(d.body||'').slice(0,140)});
const draftAttachments=v=>{
  if(v===undefined)return '[]';
  if(!Array.isArray(v)||v.length>10)throw err(400,'Invalid attachments');
  for(const a of v){
    if(!a||typeof a!=='object'||typeof a.name!=='string'||a.name.length>200)throw err(400,'Invalid attachment');
    if(a.sha256!=null&&(typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256)))throw err(400,'Invalid attachment hash');
  }
  return JSON.stringify(v.map(a=>({name:a.name,...(a.sha256?{sha256:a.sha256}:{}),...(typeof a.bytes==='number'?{bytes:a.bytes}:{})})));
};
const DRAFT_MAX=200;
const DRAFT_BODY_BUDGET=5*1024*1024;
const CHECKPOINT_MAX=500;
if(req.method==='GET'&&pathname==='/api/consent'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  return json(res,200,{version:CONSENT_VERSION,categories:consentRows(p.id)});
}
if(req.method==='POST'&&pathname==='/api/consent'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u),b=await body(req,2048),key=String(b.category||'');
  if(!CONSENT_BY_KEY.has(key))throw err(400,'Unknown consent category');
  run('INSERT INTO consents(player_id,category,granted,version,updated) VALUES(?,?,?,?,?) ON CONFLICT(player_id,category) DO UPDATE SET granted=excluded.granted,version=excluded.version,updated=excluded.updated',p.id,key,b.granted===false?0:1,CONSENT_VERSION,now());
  return json(res,200,{version:CONSENT_VERSION,categories:consentRows(p.id)});
}
// The notice itself is the public /privacy and /terms pages; these routes only say which
// version is current and whether this account accepted it, so a client never invents copy.
if(req.method==='GET'&&pathname==='/api/policy'){if(u.role!=='player')throw err(403,'Player only');return json(res,200,policyState(requirePlayer(u).id))}
if(req.method==='POST'&&pathname==='/api/policy/accept'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);recordPolicy(p.id);return json(res,200,policyState(p.id))}
// Self-service export: one zip with a JSON manifest and the evidence files themselves, so a
// learner can leave with everything without asking the operator. Own data only. The manifest's
// table sections come from EXPORT_SQL - every table account deletion removes, bound the way the
// purge binds it (study_questions/study_checkins are the user id despite the column name).
if(req.method==='GET'&&pathname==='/api/export'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  const evidenceRows=all('SELECT * FROM evidence WHERE player_id=? ORDER BY created',p.id);
  const document={
    format:'diploma-quest-export',version:1,exportedAt:now(),
    user:{username:u.username,role:u.role,created:u.created},
    player:{name:p.name,avatar:p.avatar},
    account:account(p.id),policy:policyState(p.id),consent:consentRows(p.id)
  };
  for(const {table,sql,which} of EXPORT_SQL){
    const rows=all(EXPORT_SORTED.has(table)?sql+' ORDER BY created':sql,which==='uid'?u.id:p.id);
    document[exportKey(table)]=table==='evidence'
      ?rows.map(({filename,sha256,...rest})=>({...rest,filename:filename?path.basename(filename):null,sha256}))
      :rows;
  }
  const entries=[{name:'export.json',data:Buffer.from(JSON.stringify(document,null,1))}];
  for(const row of evidenceRows){
    if(!row.filename)continue;
    try{
      const bytes=fs.readFileSync(path.join(DIR,'evidence',path.basename(row.filename)));
      entries.push({name:'evidence/'+row.id+path.extname(row.filename),data:bytes});
    }catch{}
  }
  // The byte tables (evidence_bytes, school_snapshot_bytes) store integer byte counts for the
  // storage quota, not the bytes themselves: the manifest carries those rows, and the bytes
  // ride the archive as zip entries the way the evidence files already do. Evidence bytes are
  // evidence/<id><ext> above; a school snapshot's proof file (school_snapshots.evidence_ref)
  // joins the same evidence/ namespace as evidence/<snapshot_id><ext>, so the data leaves with
  // the learner rather than only its byte count.
  for(const row of all('SELECT id,evidence_ref FROM school_snapshots WHERE player_id=? AND evidence_ref IS NOT NULL',p.id)){
    try{
      const bytes=fs.readFileSync(path.join(DIR,'evidence',path.basename(row.evidence_ref)));
      entries.push({name:'evidence/'+row.id+path.extname(row.evidence_ref),data:bytes});
    }catch{}
  }
  const zip=zipStore(entries);
  res.writeHead(200,{'Content-Type':'application/zip','Content-Length':zip.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Content-Disposition':'attachment; filename="diploma-quest-export.zip"'});
  return res.end(zip);
}
// Self-service deletion. The password re-entry and the typed word are the confirmation:
// there is no undo, and the backup purge is the operator step documented in the runbook.
if(req.method==='DELETE'&&pathname==='/api/account'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u),b=await body(req,2048);
  if(b.confirm!=='DELETE')throw err(400,'Type DELETE to confirm');
  if(typeof b.password!=='string'||!passcheck(b.password,u.hash))throw err(403,'Password does not match');
  const files=all('SELECT filename FROM evidence WHERE player_id=? AND filename IS NOT NULL',p.id);
  purgeLearner(u.id,p.id);
  for(const row of files)try{fs.unlinkSync(path.join(DIR,'evidence',path.basename(row.filename)))}catch{}
  revokeNotificationStreams(hash(/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1]||''));
  setCookie(res,'',true);
  return json(res,200,{ok:true,deleted:true});
}
if(req.method==='GET'&&pathname==='/api/drafts'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  const drafts=all("SELECT * FROM coursework_drafts WHERE player_id=? AND status='draft' ORDER BY updated DESC LIMIT 200",p.id).map(draftSummary);
  const checkpoints=all('SELECT source,scope,ref,position,updated FROM coursework_checkpoints WHERE player_id=? ORDER BY updated DESC LIMIT 200',p.id);
  return json(res,200,{drafts,checkpoints});
}
const draftItem=/^\/api\/drafts\/([\w-]+)$/.exec(pathname);
if(req.method==='GET'&&draftItem){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  const d=one("SELECT * FROM coursework_drafts WHERE id=? AND player_id=? AND status='draft'",draftItem[1],p.id);
  if(!d)throw err(404,'Draft not found');
  return json(res,200,{...draftSummary(d),body:d.body,attachments:JSON.parse(d.attachments)});
}
if(req.method==='POST'&&pathname==='/api/drafts'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u),b=await body(req,1024*1024);
  // Storing coursework text is the one category that is live today, so it is the one the
  // consent gate actually covers. Reads and discards stay open so withdrawing consent never
  // traps a player's own words on the server.
  if(!consentGranted(p.id,'coursework'))throw err(403,'Grant coursework consent in Profile & Settings before saving a draft');
  const source=typeof b.source==='string'&&/^[a-z0-9_-]{1,40}$/.test(b.source)?b.source:'usci';
  if(typeof b.assignment_ref!=='string'||!b.assignment_ref.trim()||b.assignment_ref.length>200)throw err(400,'assignment_ref required');
  if(typeof b.body!=='string'||b.body.length>200000)throw err(400,'Draft body too large');
  const title=typeof b.title==='string'?b.title.slice(0,200):'';
  const attachments=draftAttachments(b.attachments);
  // An omitted assignment_version keeps the stored one; explicit null clears it.
  const version=b.assignment_version===undefined?undefined:b.assignment_version==null?null:String(b.assignment_version).slice(0,200);
  const result=tx(()=>{
    const existing=one('SELECT * FROM coursework_drafts WHERE player_id=? AND source=? AND assignment_ref=?',p.id,source,b.assignment_ref.trim());
    // Budgets are measured in UTF-8 bytes and checked on every write that can
    // grow stored content: insert, update, and tombstone resurrection.
    const draftBytes=Buffer.byteLength(b.body,'utf8');
    const withinBodyBudget=prevActiveId=>{
      const total=one("SELECT COALESCE(SUM(LENGTH(CAST(body AS BLOB))),0) b FROM coursework_drafts WHERE player_id=? AND status='draft'",p.id).b;
      const prev=prevActiveId?one('SELECT LENGTH(CAST(body AS BLOB)) b FROM coursework_drafts WHERE id=?',prevActiveId).b||0:0;
      return total-prev+draftBytes<=DRAFT_BODY_BUDGET;
    };
    // A save that carries draft identity or a revision is an update, not a
    // create: if the draft was discarded or never existed, recreating it would
    // reset the revision and let a stale device overwrite newer work.
    if(!existing&&(b.revision!=null||b.draft_id!=null))return {status:409,payload:{error:'Draft was discarded or does not exist',revision:null}};
    const effectiveVersion=version===undefined?(existing?.assignment_version??null):version;
    if(existing&&existing.status==='discarded'){
      // A fresh create (no revision/id) resurrects the tombstone: content is
      // replaced but the revision lineage continues, so stale saves still fail.
      if(b.revision!=null||b.draft_id!=null)return {status:409,payload:{error:'Draft was discarded',revision:null}};
      const active=one("SELECT COUNT(*) c FROM coursework_drafts WHERE player_id=? AND status='draft'",p.id).c;
      if(active>=DRAFT_MAX||!withinBodyBudget(null))return {status:409,payload:{error:'Draft storage limit reached'}};
      run("UPDATE coursework_drafts SET status='draft',title=?,body=?,attachments=?,assignment_version=?,revision=revision+1,updated=? WHERE id=?",title,b.body,attachments,effectiveVersion,now(),existing.id);
      return {status:200,payload:{ok:true,draft:draftSummary(one('SELECT * FROM coursework_drafts WHERE id=?',existing.id))}};
    }
    if(existing){
      if(b.draft_id!=null&&b.draft_id!==existing.id)return {status:409,payload:{error:'Draft changed on another device',revision:existing.revision,draft:draftSummary(existing)}};
      const unchanged=existing.title===title&&existing.body===b.body&&existing.attachments===attachments&&existing.assignment_version===effectiveVersion;
      if(unchanged)return {status:200,payload:{ok:true,draft:draftSummary(existing),unchanged:true}};
      if(b.revision!==existing.revision)return {status:409,payload:{error:'Draft changed on another device',revision:existing.revision,draft:draftSummary(existing)}};
      if(!withinBodyBudget(existing.id))return {status:409,payload:{error:'Draft storage limit reached'}};
      run("UPDATE coursework_drafts SET title=?,body=?,attachments=?,assignment_version=?,revision=revision+1,updated=? WHERE id=?",title,b.body,attachments,effectiveVersion,now(),existing.id);
      const updated=one('SELECT * FROM coursework_drafts WHERE id=?',existing.id);
      return {status:200,payload:{ok:true,draft:draftSummary(updated)}};
    }
    const count=one("SELECT COUNT(*) c FROM coursework_drafts WHERE player_id=? AND status='draft'",p.id).c;
    if(count>=DRAFT_MAX||!withinBodyBudget(null))return {status:409,payload:{error:'Draft storage limit reached'}};
    const id=uid();
    run("INSERT INTO coursework_drafts(id,player_id,source,assignment_ref,assignment_version,title,body,attachments,revision,status,created,updated) VALUES(?,?,?,?,?,?,?,?,1,'draft',?,?)",id,p.id,source,b.assignment_ref.trim(),effectiveVersion,title,b.body,attachments,now(),now());
    return {status:201,payload:{ok:true,draft:draftSummary(one('SELECT * FROM coursework_drafts WHERE id=?',id))}};
  });
  return json(res,result.status,result.payload);
}
if(req.method==='DELETE'&&draftItem){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  // Discard is destructive, so it carries the same revision precondition as a
  // save: a delayed DELETE cannot wipe a newer revision it never saw.
  const rev=url.searchParams.get('revision');
  if(rev==null)throw err(400,'revision required');
  const d=one("SELECT * FROM coursework_drafts WHERE id=? AND player_id=? AND status='draft'",draftItem[1],p.id);
  if(!d)throw err(404,'Draft not found');
  if(Number(rev)!==d.revision)throw err(409,'Draft changed on another device');
  // Explicit discard purges the content but keeps a tombstone: the row leaves
  // every read path and the draft-count budget, the revision lineage survives
  // recreation, and account deletion removes it with the rest of the learner data.
  run("UPDATE coursework_drafts SET status='discarded',title='',body='',attachments='[]',updated=? WHERE id=? AND player_id=?",now(),d.id,p.id);
  return json(res,200,{ok:true});
}
if(req.method==='GET'&&/^\/api\/drafts\/[\w-]+\/export$/.test(pathname)){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  const id=/^\/api\/drafts\/([\w-]+)\/export$/.exec(pathname)[1];
  const d=one("SELECT * FROM coursework_drafts WHERE id=? AND player_id=? AND status='draft'",id,p.id);
  if(!d)throw err(404,'Draft not found');
  return json(res,200,{format:'diploma-quest-draft/v1',exported_at:now(),assignment_ref:d.assignment_ref,assignment_version:d.assignment_version,title:d.title,body:d.body,attachments:JSON.parse(d.attachments),notice:'Local draft export. Not submitted to USCI; grades and submissions remain USCI-authoritative.'});
}
if(req.method==='PUT'&&pathname==='/api/checkpoints'){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u),b=await body(req,64*1024);
  const source=typeof b.source==='string'&&/^[a-z0-9_-]{1,40}$/.test(b.source)?b.source:'usci';
  if(typeof b.scope!=='string'||!['course','lesson','module'].includes(b.scope))throw err(400,'Invalid checkpoint scope');
  if(typeof b.ref!=='string'||!b.ref.trim()||b.ref.length>200)throw err(400,'Checkpoint ref required');
  if(typeof b.position!=='string'||b.position.length>2000)throw err(400,'Checkpoint position too large');
  const existing=one('SELECT * FROM coursework_checkpoints WHERE player_id=? AND source=? AND scope=? AND ref=?',p.id,source,b.scope,b.ref.trim());
  if(!existing){
    const count=one('SELECT COUNT(*) c FROM coursework_checkpoints WHERE player_id=?',p.id).c;
    if(count>=CHECKPOINT_MAX)throw err(409,'Checkpoint limit reached');
  }
  // Optimistic concurrency (DIP-55): a client that has seen a checkpoint can
  // pass its revision; a stale one gets 409 with the current row instead of
  // silently overwriting a newer position. Omitting it keeps the legacy
  // last-write-wins save, so older clients keep working.
  if(existing&&b.base_revision!=null&&Number(b.base_revision)!==existing.revision){
    return json(res,409,{error:'Checkpoint changed on another device',revision:existing.revision,position:existing.position,updated:existing.updated});
  }
  if(existing&&existing.position===b.position){
    // Resaving the position already on file is an idempotent no-op: no
    // revision bump, no timestamp churn, so repeated requests cannot race.
    return json(res,200,{ok:true,unchanged:true,revision:existing.revision,updated:existing.updated});
  }
  run('INSERT INTO coursework_checkpoints(player_id,source,scope,ref,position,updated,revision) VALUES(?,?,?,?,?,?,1) ON CONFLICT(player_id,source,scope,ref) DO UPDATE SET position=excluded.position,updated=excluded.updated,revision=coursework_checkpoints.revision+1',p.id,source,b.scope,b.ref.trim(),b.position,now());
  const saved=one('SELECT revision,updated FROM coursework_checkpoints WHERE player_id=? AND source=? AND scope=? AND ref=?',p.id,source,b.scope,b.ref.trim());
  return json(res,200,{ok:true,revision:saved.revision,updated:saved.updated});
}
// USCI coursework workspace (DIP-52) and the no-connection handoff (DIP-56).
// This joins what the player already owns - the local curriculum, the manually
// copied school schedule, lesson checkpoints and drafts - and never claims a
// live USCI read. A single course can be requested for the lesson view.
if(req.method==='GET'&&(pathname==='/api/workspace'||pathname.startsWith('/api/workspace/'))){
  if(u.role!=='player')throw err(403,'Player only');
  const p=requirePlayer(u);
  let raw='';
  try{raw=pathname==='/api/workspace'?'':decodeURIComponent(pathname.slice('/api/workspace/'.length))}catch{throw err(400,'Invalid course')}
  if(raw&&!/^[A-Za-z0-9_-]{1,40}$/.test(raw))throw err(400,'Invalid course');
  const courseId=raw||null;
  if(courseId&&!curriculum.some(c=>c.id===courseId))throw err(404,'Course not found');
  const claimed=schoolSnapshot(p.id),verified=verifiedSchoolSnapshot(p.id);
  // DIP-55: reconciliation needs the snapshot history, not just the latest -
  // a course can be missing from the newest copy because it was dropped, not
  // because it was never copied. History rows carry only server-stamped fields.
  const history=all('SELECT id,saved,verification_status,verified_at,courses FROM school_snapshots WHERE player_id=? ORDER BY saved DESC, id DESC LIMIT 12',p.id)
    .map(r=>({id:r.id,saved:r.saved,verification_status:r.verification_status,verified_at:r.verified_at,courses:JSON.parse(r.courses)}));
  const checkpoints=all('SELECT scope,ref,position,updated,revision FROM coursework_checkpoints WHERE player_id=?',p.id);
  const drafts=all("SELECT id,assignment_ref,revision,updated FROM coursework_drafts WHERE player_id=? AND status='draft'",p.id);
  // DIP-51: the read-only source layer's status rides the workspace so the
  // player can tell a fresh approved sync from a manual copy, and a stale or
  // refused one never looks current.
  const latestSync=one('SELECT * FROM usci_syncs WHERE player_id=? ORDER BY started_at DESC,rowid DESC LIMIT 1',p.id);
  const lastAppliedSync=one('SELECT * FROM usci_syncs WHERE player_id=? AND applied=1 ORDER BY started_at DESC,rowid DESC LIMIT 1',p.id);
  return json(res,200,{provider:USCI_PROVIDER,checkedAt:now(),
    sync:syncView({latest:latestSync,lastApplied:lastAppliedSync},{now:now(),staleDays:staleDaysFromEnv()}),
    ...workspaceView({curriculum,claimed,verified,practice:moduleStates(p.id),checkpoints,drafts,courseId,history,now:Date.now(),staleDays:staleCopyDays(process.env)})});
}
if(req.method==='POST'&&pathname==='/api/import/preview'){const b=await body(req,160000);return json(res,200,parseCSV(b.csv))}
if(req.method==='POST'&&pathname==='/api/import/stage'){const p=requirePlayer(u),b=await body(req,160000),parsed=parseCSV(b.csv),records=[];const seen=new Set(all("SELECT course_id||'|'||status||'|'||COALESCE(grade,'') AS k FROM evidence WHERE player_id=? AND source='portal_export' AND state='pending'",p.id).map(r=>r.k));let duplicates=0;for(const r of parsed.matched){const status=r.status.toLowerCase().replaceAll(' ','_');if(!['completed','in_progress'].includes(status))continue;const key=r.course_id+'|'+status+'|'+r.grade;if(seen.has(key)){duplicates++;continue}seen.add(key);records.push(saveEvidence(p.id,{course_id:r.course_id,status,grade:r.grade,source:'portal_export'}))}return json(res,201,{records,duplicates,unknown:parsed.unknown,note:'Metadata-only CSV. Completed rows require separate original evidence attachment before manual acceptance.'})}
if(req.method==='POST'&&pathname==='/api/evidence'){const p=requirePlayer(u),b=await body(req);await scanUpload(b.file);return json(res,201,saveEvidence(p.id,b))}
const evidenceFile=/^\/api\/evidence\/([\w-]+)\/file$/.exec(pathname);
if(req.method==='GET'&&evidenceFile){requireMaster(u);const e=one('SELECT * FROM evidence WHERE id=?',evidenceFile[1]);if(!e?.filename)throw err(404,'No attached file');const filename=path.basename(e.filename);const mime=filename.endsWith('.pdf')?'application/pdf':filename.endsWith('.png')?'image/png':'image/jpeg';const bytes=verifyEvidence(e);if(filename.endsWith('.pdf')){const verdict=pdfVerdict(bytes);if(!verdict.ok){console.log(JSON.stringify({event:'evidence_pdf_rejected',reason:verdict.reason,detail:verdict.detail,bytes:bytes.length}));throw err(409,'Stored evidence failed verification')}}res.writeHead(200,{'Content-Type':mime,'Content-Disposition':'attachment; filename="evidence'+path.extname(filename)+'"','X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; sandbox"});return res.end(bytes)}
const scheduleFile=/^\/api\/import\/schedule\/([\w-]+)\/file$/.exec(pathname);
if(req.method==='GET'&&scheduleFile){
  requireMaster(u);
  const snap=one('SELECT * FROM school_snapshots WHERE id=?',scheduleFile[1]);
  if(!snap||!snap.evidence_ref)throw err(404,'No attached file');
  const filename=path.basename(snap.evidence_ref);
  const file=path.join(DIR,'evidence',filename);
  if(!fs.existsSync(file))throw err(404,'Stored file missing');
  const bytes=fs.readFileSync(file);
  const actualHash=hash(bytes);
  if(snap.evidence_hash&&actualHash!==snap.evidence_hash)throw err(409,'Stored evidence failed verification');
  const mime=filename.endsWith('.pdf')?'application/pdf':filename.endsWith('.png')?'image/png':'image/jpeg';
  if(filename.endsWith('.pdf')){
    const verdict=pdfVerdict(bytes);
    if(!verdict.ok)throw err(409,'Stored evidence failed verification');
  }
  res.writeHead(200,{
    'Content-Type':mime,
    'Content-Disposition':'inline; filename="schedule-proof'+path.extname(filename)+'"',
    'X-Content-Type-Options':'nosniff',
    'Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; sandbox"
  });
  return res.end(bytes);
}
if(req.method==='POST'&&pathname==='/api/evidence/audit'){
  requireMaster(u);
  const b=await body(req),p=requirePlayer(u);
  if(!b.id)throw err(400,'Evidence id required');
  const audit=auditEvidenceRow(b.id,p.id);
  if(!audit)throw err(404,'Evidence not found');
  return json(res,200,{ok:true,audit});
}
if(req.method==='POST'&&pathname==='/api/evidence/audit-all'){
  requireMaster(u);
  const p=requirePlayer(u);
  const pending=all("SELECT id FROM evidence WHERE player_id=? AND state='pending'",p.id);
  const audits=pending.map(row=>auditEvidenceRow(row.id,p.id)).filter(Boolean);
  return json(res,200,{ok:true,count:audits.length,audits});
}
if(req.method==='POST'&&pathname==='/api/evidence/review'){requireMaster(u);const b=await body(req),p=requirePlayer(u);return tx(()=>{const e=one('SELECT * FROM evidence WHERE id=? AND player_id=?',b.id,p.id);if(!e||e.state!=='pending')throw err(409,'Evidence not pending');if(!['accept','reject'].includes(b.decision))throw err(400,'Invalid decision');if(b.decision==='accept'&&(!e.filename||e.status!=='completed'))throw err(409,'Completion requires original attached evidence and completed status');if(b.decision==='accept'&&(e.course_id==='ELEC'||e.course_id.startsWith('FTXXX-')))throw err(409,'Generic elective allocations must be mapped to actual selected courses before awarding credit');if(b.decision==='accept'){const bytes=verifyEvidence(e);if(e.filename.endsWith('.pdf')){const verdict=pdfVerdict(bytes);if(!verdict.ok){console.log(JSON.stringify({event:'evidence_pdf_rejected',reason:verdict.reason,detail:verdict.detail,bytes:bytes.length}));throw err(409,'Stored evidence failed verification')}}}run('UPDATE evidence SET state=?,reviewer=?,reviewed_at=? WHERE id=?',b.decision==='accept'?'accepted':'rejected',u.username,now(),e.id);let xp=0;if(b.decision==='accept'){
run('INSERT INTO official VALUES(?,?,?,?) ON CONFLICT(player_id,course_id) DO UPDATE SET evidence_id=excluded.evidence_id,reviewed_at=excluded.reviewed_at',p.id,e.course_id,e.id,now());const prior=one('SELECT 1 FROM course_xp WHERE player_id=? AND course_id=?',p.id,e.course_id);if(!prior){run('INSERT INTO course_xp VALUES(?,?)',p.id,e.course_id);activity(p.id,'course',e.course_id,250,0,weekId());xp=250}
// Awarding credit changes what the pre-screen should say about every other pending row
// for this course, so refresh them while still inside the transaction.
for(const row of all("SELECT id,player_id FROM evidence WHERE course_id=? AND state='pending'",e.course_id))try{auditEvidenceRow(row.id,row.player_id)}catch{}}
let spins=0;if(b.decision==='accept')spins=casinoGrantSpins(p.id,15);if(b.decision==='accept')notifyPlayer(p.id,'evidence-accepted',{course:courseMap.get(e.course_id)?.name||e.course_id,xp});else notifyPlayer(p.id,'evidence-rejected',{course:courseMap.get(e.course_id)?.name||e.course_id});return json(res,200,{ok:true,xp,spins,method:'manual review; not independently USCI authenticated'})})}
if(req.method==='POST'&&pathname==='/api/milestone'){requireMaster(u);const p=requirePlayer(u),b=await body(req),m=milestones.find(m=>m.id===b.id);if(!m)throw err(400,'Unknown milestone');return tx(()=>{const a=account(p.id);if(m.courses&&a.verified.length<m.courses||m.credits&&a.credits<m.credits)throw err(409,'Milestone not eligible');if(a.milestoneReserveCents<m.cents)throw err(409,'Milestone pool not yet funded');if(one('SELECT 1 FROM milestone_claims WHERE player_id=? AND milestone_id=?',p.id,m.id))throw err(409,'Milestone already claimed');run('INSERT INTO milestone_claims VALUES(?,?)',p.id,m.id);run('INSERT INTO claims VALUES(?,?,?,?,?,?,?)',uid(),p.id,'milestone:'+m.id,0,m.cents,0,now());ledger(p.id,'milestone',0,m.cents,m.name);notifyPlayer(p.id,'milestone-reached',{name:m.name,cents:m.cents});json(res,201,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/fulfill'){requireMaster(u);const p=requirePlayer(u),b=await body(req);return tx(()=>{if(one("SELECT 1 FROM claims WHERE id=? AND player_id=? AND reward_id='birthday-wish-2026' AND NOT EXISTS(SELECT 1 FROM birthday_wishes WHERE claim_id=claims.id)",b.id,p.id))throw err(409,'Tay needs to choose her birthday wish before it can be fulfilled');const r=run('UPDATE claims SET fulfilled=1 WHERE id=? AND player_id=? AND fulfilled=0',b.id,p.id);if(!r.changes)throw err(404,'Pending claim not found');const claim=one('SELECT reward_id FROM claims WHERE id=? AND player_id=?',b.id,p.id);notifyPlayer(p.id,'reward-fulfilled',{name:rewards.find(x=>x.id===claim?.reward_id)?.name||'Your reward'});return json(res,200,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/study/ask')return askEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/explain')return explainEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/quiz')return quizEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/quiz/score')return quizScore(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/chat')return chatEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/notes')return saveNote(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/notes/delete')return deleteNote(u,res,await body(req));
if((req.method==='POST'||req.method==='GET')&&pathname==='/api/companion')return companionEllie(u,res,req.method==='POST'?await body(req):{},req);
throw err(404,'Endpoint not found')}
if(req.method==='GET'&&pathname==='/'){const wantsWeb=new URL(req.url,'http://x').searchParams.has('web')||(req.headers.cookie||'').includes('dq_web=1');if(wantsWeb){res.setHeader('Set-Cookie','dq_web=1; Path=/; Max-Age=31536000; SameSite=Lax');const file=path.join(ROOT,'public','index.html');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});return fs.createReadStream(file).pipe(res)}const file=path.join(ROOT,'public','landing.html');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});return fs.createReadStream(file).pipe(res)}
if(req.method==='GET'&&/^\/manifest\.(?:webmanifest|json)$/.test(pathname)){const file=path.join(ROOT,'public',pathname.slice(1));if(!fs.existsSync(file)||!fs.statSync(file).isFile())throw err(404,'Not found');res.writeHead(200,{'Content-Type':'application/manifest+json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"});return fs.createReadStream(file).pipe(res)}
if(req.method==='GET'&&(pathname==='/privacy'||pathname==='/terms')){const file=path.join(ROOT,'public',pathname.slice(1)+'.html');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});return fs.createReadStream(file).pipe(res)}
if(req.method==='GET'&&pathname==='/ios'){const file=path.join(ROOT,'public','ios.html');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});return fs.createReadStream(file).pipe(res)}
// SideStore, AltStore and TrollStore fetch this source over the public internet, so it stays
// anonymous and reflects whatever build is currently published (or an empty source list).
if(req.method==='GET'&&pathname==='/altstore.json'){
  const origin=publicOrigin(req);
  const source=altStoreSource({origin,release:publishedIosRelease(IPA_DIR)});
  const payload=source||{name:'Diploma Quest',subtitle:'No iOS test build is published yet.',apps:[]};
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"});
  return res.end(JSON.stringify(payload));
}
if(req.method==='GET'&&pathname==='/ipa/diploma-quest-latest.ipa'){
  const release=publishedIosRelease(IPA_DIR);
  if(!release.available)throw err(404,'No iOS build is published yet');
  res.writeHead(302,{'Location':release.downloadPath,'Cache-Control':'no-store'});
  return res.end();
}
// Only a name this server itself generates is served, and only from the publish directory.
if(req.method==='GET'&&pathname.startsWith('/ipa/')){
  if(!/^\/ipa\/diploma-quest-\d{1,3}\.\d{1,3}\.\d{1,3}-[0-9a-f]{12}\.ipa$/.test(pathname))throw err(404,'Not found');
  const file=path.join(IPA_DIR,path.basename(pathname));
  if(path.dirname(file)!==IPA_DIR||!fs.existsSync(file)||!fs.statSync(file).isFile())throw err(404,'Not found');
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':fs.statSync(file).size,'Content-Disposition':`attachment; filename="${path.basename(file)}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"});
  return pipeline(fs.createReadStream(file),res).catch(()=>res.destroy());
}
// The lock surface is a live PWA served from this origin so the countdown and the wallpaper
// PNG share one target date. /lock (no slash) redirects, otherwise the manifest scope breaks.
if(req.method==='GET'&&pathname==='/lock'){
  res.writeHead(308,{'Location':'/lock/','Cache-Control':'no-store'});
  return res.end();
}
if(req.method==='GET'&&pathname==='/lock/'){
  const file=path.join(ROOT,'public','lock','index.html');
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});
  return fs.createReadStream(file).pipe(res);
}
if(req.method==='GET'&&pathname==='/lock/sw.js'){
  const file=path.join(ROOT,'public','lock','sw.js');
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','Service-Worker-Allowed':'/lock/','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});
  return fs.createReadStream(file).pipe(res);
}
if(req.method==='GET'&&/^\/lock\/[\w.-]+\.(?:js|css|png|webmanifest)$/.test(pathname)){
  const file=path.join(ROOT,'public',pathname.slice(1));
  if(!fs.existsSync(file)||!fs.statSync(file).isFile())throw err(404,'Not found');
  const mime=pathname.endsWith('.png')?'image/png':pathname.endsWith('.css')?'text/css; charset=utf-8':pathname.endsWith('.webmanifest')?'application/manifest+json; charset=utf-8':'text/javascript; charset=utf-8';
  res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});
  return fs.createReadStream(file).pipe(res);
}
if(req.method==='GET'&&(pathname==='/app.js'||pathname==='/usci-schedule.js'||pathname==='/usci-verify.js'||pathname==='/landing.js'||pathname==='/intro.js'||pathname==='/icons.js'||pathname==='/birthday.js'||pathname==='/notifications.js'||pathname==='/sw.js'||pathname==='/style.css'||pathname==='/favicon.png'||pathname==='/apple-touch-icon.png'||pathname==='/icon-192.png'||pathname==='/icon-512.png'||pathname.startsWith('/fonts/')||pathname.startsWith('/apk/')||pathname.startsWith('/art/'))){const safe=pathname.slice(1);if(safe.startsWith('fonts/')&&!/^fonts\/[\w.-]+\.woff2$/.test(safe)||safe.startsWith('apk/')&&!/^apk\/[\w.-]+\.apk$/.test(safe)||safe.startsWith('art/')&&!/^art\/[a-z0-9-]+\.(?:svg|webp)$/.test(safe)){res.writeHead(404,{'Content-Type':'text/plain'});return res.end('not found')}const file=path.join(safe.startsWith('apk/')?APK_DIR:path.join(ROOT,'public'),safe.startsWith('apk/')?safe.slice(4):safe);if(!fs.existsSync(file)||!fs.statSync(file).isFile())throw err(404,'Not found');const mime=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.svg')?'image/svg+xml; charset=utf-8':file.endsWith('.webp')?'image/webp':file.endsWith('.png')?'image/png':file.endsWith('.woff2')?'font/woff2':file.endsWith('.apk')?'application/vnd.android.package-archive':(file.endsWith('.json')||file.endsWith('.webmanifest'))?'application/manifest+json; charset=utf-8':'text/css; charset=utf-8';res.writeHead(200,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP});return fs.createReadStream(file).pipe(res)}
throw err(404,'Not found')})().catch(e=>{const status=e.status||(e.code==='ERR_SQLITE_ERROR'&&[2067,1555].includes(e.errcode)?409:500);if(status>=500)console.error(e);if(!res.headersSent){if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));json(res,status,{error:status>=500?'Internal server error':e.message})}})}
if(process.env.DQ_TEST!=='1')http.createServer(route).listen(PORT,HOST,()=>console.log(`Diploma Quest v3 http://${HOST}:${PORT}`));
export {route,db,parseCSV,weekId,account,regularEarn,dailyQuestFor,dailyQuestProgress,ROOT};

