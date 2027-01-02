import {parseSchedule,validateSchedule} from './public/usci-schedule.js';
import {checkScheduleIntegrity,computeProgressSummary,normalizePortalSummary} from './public/usci-verify.js';
import http from 'node:http';
import {birthdayStatus} from './birthday.mjs';
import {newYearStatus,newYearPromise,NEW_YEAR_PROMISE_GOAL} from './newyear.mjs';
import {pipeline} from 'node:stream/promises';
import {pdfVerdict} from './pdf-guard.mjs';
import {publishedRelease} from './app-release.mjs';
import {publishedIosRelease,altStoreSource,publicOrigin} from './ios-release.mjs';
import {NOTIFICATION_KINDS,CHEER_LINES} from './notifications.mjs';
import {countdownPayload} from './countdown.mjs';
import {zipStore} from './zip.mjs';
import {renderCountdownWallpaper} from './countdown-art.mjs';
import {defaultDataDir} from './data-dir.mjs';
import {CORE_SCHEMA} from './schema.mjs';
import {newSecret as newMfaSecret,verifyTotp,otpauthUri,newRecoveryCodes,formatRecovery,normalizeRecovery,hashRecovery,TOTP_STEP_SECONDS,RECOVERY_CODE_COUNT} from './mfa.mjs';
import {createObservability} from './observability.mjs';
import {createEconomy} from './economy.mjs';
import {createNotificationService} from './notifications-service.mjs';
import {createEvidence} from './evidence.mjs';
import {createStudy} from './study.mjs';
import {worldSealedFor,worldSealMessage} from './worlds.mjs';
import {serveFile} from './http-static.mjs';
import {BRIDGE_SCHEMA,syncRecords,bridgeState,normalizeObservations,planSync} from './usci-bridge.mjs';
import {COURSEWORK_SCHEMA} from './coursework.mjs';
import {SOURCE_SCHEMA,SYNC_SOURCES,parseExportDocument,exportObservations,classifySync,syncView,staleDaysFromEnv} from './usci-source.mjs';
import {providerInfo,workspaceView} from './workspace.mjs';
import {staleCopyDays} from './reconcile.mjs';
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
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
// The ledger schema is idempotent; the guarded column migrations follow below.
db.exec(CORE_SCHEMA);
// Quiet hours and coalescing need two more columns on the inbox; add them once to a
// database that predates them, like the other guarded columns below.
const notificationColumns=db.prepare('PRAGMA table_info(notifications)').all().map(column=>column.name);
if(!notificationColumns.includes('deliver_after'))db.exec('ALTER TABLE notifications ADD COLUMN deliver_after TEXT');
if(!notificationColumns.includes('event_count'))db.exec('ALTER TABLE notifications ADD COLUMN event_count INTEGER NOT NULL DEFAULT 1');
// A coalesced note about distinct subjects (accepted courses) counts subjects, not events.
if(!notificationColumns.includes('event_keys'))db.exec('ALTER TABLE notifications ADD COLUMN event_keys TEXT');
// Existing databases predate the mastery score; add it once, without a migration framework.
const quizColumns=db.prepare('PRAGMA table_info(study_quizzes)').all().map(column=>column.name);
if(!quizColumns.includes('score'))db.exec('ALTER TABLE study_quizzes ADD COLUMN score INTEGER');
if(!quizColumns.includes('scored'))db.exec('ALTER TABLE study_quizzes ADD COLUMN scored TEXT');
// The arcade wallet freezes a legacy redemption hole once, so later study earnings stay study coins.
const playerColumns=db.prepare('PRAGMA table_info(players)').all().map(column=>column.name);
if(!playerColumns.includes('legacy_deficit'))db.exec('ALTER TABLE players ADD COLUMN legacy_deficit INTEGER');
const streakColumns=db.prepare('PRAGMA table_info(study_streaks)').all().map(column=>column.name);
if(!streakColumns.includes('risk_notified'))db.exec("ALTER TABLE study_streaks ADD COLUMN risk_notified TEXT NOT NULL DEFAULT ''");
// A contract bonus already paid in instalments keeps the remainder claimable; rows that
// predate the column were either paid in full or forfeited, so seed paid_coins from claimed.
// The column and its seed ride one transaction: autocommitted separately, a crash between
// them would leave claimed rows with paid_coins=0 and an unpaid-looking contract.
const weeklyGoalColumns=db.prepare('PRAGMA table_info(weekly_goals)').all().map(column=>column.name);
if(!weeklyGoalColumns.includes('paid_coins')){
  db.exec('BEGIN IMMEDIATE');
  try{
    db.exec('ALTER TABLE weekly_goals ADD COLUMN paid_coins INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE weekly_goals SET paid_coins=bonus_coins WHERE claimed=1');
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
}
// Snapshot the hole now, before the server accepts requests: once post-split earnings exist the
// ledger can no longer tell them apart from the pre-split balance, and a late snapshot would
// misclassify those earnings as arcade coins.
db.exec(`UPDATE players SET legacy_deficit=COALESCE((SELECT MAX(0,-COALESCE(SUM(CASE WHEN kind IN ('earn','mystery','birthday_gift','redeem') THEN coins END),0)) FROM ledger WHERE ledger.player_id=players.id),0) WHERE legacy_deficit IS NULL`);
// The arcade long arc (trap digs, raid gambling, camp cycles) adds columns to live databases too.
const casinoColumns=db.prepare('PRAGMA table_info(casino)').all().map(column=>column.name);
const hadWelcomed=casinoColumns.includes('welcomed');
for(const [name,ddl] of [['raid_trap','INTEGER NOT NULL DEFAULT -1'],['raid_id',"TEXT NOT NULL DEFAULT ''"],['raid_bank','INTEGER NOT NULL DEFAULT 0'],['cycles','INTEGER NOT NULL DEFAULT 0'],['last_round',"TEXT NOT NULL DEFAULT ''"],['visit_day',"TEXT NOT NULL DEFAULT ''"],['welcomed','INTEGER NOT NULL DEFAULT 0'],['cache_anchor',"TEXT NOT NULL DEFAULT ''"],['cache_bank','INTEGER NOT NULL DEFAULT 0'],['offer_day',"TEXT NOT NULL DEFAULT ''"],['offer_picks',"TEXT NOT NULL DEFAULT ''"],['jackpot','INTEGER NOT NULL DEFAULT 0'],['bonus',"TEXT NOT NULL DEFAULT ''"],['free_respins','INTEGER NOT NULL DEFAULT 0'],['machine',"TEXT NOT NULL DEFAULT 'ellies-slots'"],['xp','INTEGER NOT NULL DEFAULT 0'],['level','INTEGER NOT NULL DEFAULT 1'],['week_cap','INTEGER NOT NULL DEFAULT 0']])if(!casinoColumns.includes(name))db.exec(`ALTER TABLE casino ADD COLUMN ${name} ${ddl}`);
// Rows created before the M1 welcome gift belong to returning players when they already
// carry round history; only a genuinely fresh row pays the welcome amount.
if(!hadWelcomed)db.exec("UPDATE casino SET welcomed=1 WHERE last_round<>'' OR week_coins>0");
// Arcade Evolution M5 event templates: live databases gain the effect columns the
// CREATE TABLE statement already carries for fresh installs.
const eventColumns=db.prepare('PRAGMA table_info(game_events)').all().map(column=>column.name);
for(const [name,ddl] of [['vault_mult','INTEGER NOT NULL DEFAULT 1'],['jackpot_floor','INTEGER NOT NULL DEFAULT 0'],['spotlight_machine',"TEXT NOT NULL DEFAULT ''"],['spotlight_xp','INTEGER NOT NULL DEFAULT 0'],['cache_mult','INTEGER NOT NULL DEFAULT 1']])if(!eventColumns.includes(name))db.exec(`ALTER TABLE game_events ADD COLUMN ${name} ${ddl}`);
// The retired High Roller cabinet kept its own ticket balance; fold any leftover free spins into
// the unified machine once, then zero the source so a restart cannot credit them twice.
const hrColumns=db.prepare('PRAGMA table_info(high_roller)').all().map(column=>column.name);
if(hrColumns.includes('free_spins')){
  const carry=db.prepare('SELECT player_id,free_spins FROM high_roller WHERE free_spins>0').all();
  if(carry.length){
    // Both writes ride one transaction: autocommitted separately, a restart between them would
    // leave the credit committed and the source still transferable, so the next start credits it again.
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const row of carry){
        db.prepare('INSERT INTO casino(player_id,spins,synced_at) VALUES(?,?,?) ON CONFLICT(player_id) DO UPDATE SET spins=spins+excluded.spins').run(row.player_id,row.free_spins,new Date().toISOString());
        db.prepare('UPDATE high_roller SET free_spins=0 WHERE player_id=?').run(row.player_id);
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
  }
}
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
// player_gear databases created before the uniqueness fix can hold duplicate grants;
// keep the earliest row per (player_id,item) and enforce uniqueness with an index,
// which constrains INSERT OR IGNORE exactly like the table-level UNIQUE does.
const gearTableSql=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='player_gear'").get();
if(gearTableSql&&!/UNIQUE\s*\(\s*player_id\s*,\s*item\s*\)/i.test(gearTableSql.sql||'')){
  db.exec(`DELETE FROM player_gear WHERE rowid NOT IN (SELECT MIN(rowid) FROM player_gear GROUP BY player_id,item)`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_player_gear_item ON player_gear(player_id,item)');
}
// Gear earned in the retired Christmas Mode keeps its unlock: the two seasonal items map
// onto the New Year pair in both the grant ledger and the equipped loadout. UPDATE OR
// IGNORE keeps one row when the new id is already granted; the DELETE drops the leftover.
db.exec(`
  UPDATE OR IGNORE player_gear SET item='title-resolve' WHERE item='title-festive';
  DELETE FROM player_gear WHERE item='title-festive';
  UPDATE OR IGNORE player_gear SET item='frame-fireworks' WHERE item='frame-frost';
  DELETE FROM player_gear WHERE item='frame-frost';
  UPDATE player_loadout SET title='title-resolve' WHERE title='title-festive';
  UPDATE player_loadout SET frame='frame-fireworks' WHERE frame='frame-frost';
`);
// Every bootstrap and wallet check aggregates one learner's activity, ledger and evidence,
// then reads the newest rows of each list. These cover those player-scoped filters so the
// queries stay index lookups as the history grows instead of full-table scans.
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_activity_player_created ON activity(player_id, created DESC);
  CREATE INDEX IF NOT EXISTS idx_activity_player_kind_week ON activity(player_id, kind, week);
  CREATE INDEX IF NOT EXISTS idx_ledger_player_created ON ledger(player_id, created DESC);
  CREATE INDEX IF NOT EXISTS idx_ledger_player_kind ON ledger(player_id, kind);
  CREATE INDEX IF NOT EXISTS idx_evidence_player_created ON evidence(player_id, created DESC);
  CREATE INDEX IF NOT EXISTS idx_claims_player_created ON claims(player_id, created DESC);
  CREATE INDEX IF NOT EXISTS idx_study_notes_player_created ON study_notes(player_id, created DESC);
  CREATE INDEX IF NOT EXISTS idx_daily_battle_results_day ON daily_battle_results(day);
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
function newYearFor(user) {
  const status = newYearStatus();
  if (!status.active) return status;
  if (user.role !== 'player') return {...status, promise:null};
  const p = getPlayer(user);
  if (!p) return {...status, promise:null};
  const row = one('SELECT xp, coins FROM newyear_promises WHERE player_id=? AND day=?', p.id, status.day);
  const opened = one('SELECT COUNT(*) AS n FROM newyear_promises WHERE player_id=? AND year=?', p.id, status.year).n;
  const bonusUnlocked = one("SELECT COUNT(DISTINCT item) AS n FROM player_gear WHERE player_id=? AND item IN ('title-resolve','frame-fireworks')", p.id).n >= 2;
  const spec = newYearPromise(p.id, status.year, status.day);
  return {
    ...status,
    promise: {
      day: status.day,
      available: !row,
      claimed: !!row,
      prompt: spec.prompt,
      reward: row ? {xp: row.xp, coins: row.coins, label: spec.label} : null,
      opened,
      goal: NEW_YEAR_PROMISE_GOAL,
      bonusUnlocked
    }
  };
}
const curriculum=JSON.parse(fs.readFileSync(path.join(ROOT,'curriculum.json'),'utf8'));
const courseMap=new Map(curriculum.map(c=>[c.id,c]));
// Every module the curriculum ships, whether or not the learner has touched it yet: a summary
// denominator of "touched" reads as "0 modules" to a new player and understates the plan.
const CURRICULUM_MODULES=curriculum.reduce((sum,c)=>sum+(c.modules?.length||0),0);
// The vault price points are fixed server-side; the Game Master can only rename the rewards.
// Names are persisted per id in reward_names, so a row that was never set reads the default.
const REWARD_PRICE_POINTS=[{id:'treat',name:'Little Treat',coins:10},{id:'shopping',name:'Shopping Credit',coins:20},{id:'food',name:'Food or Fun',coins:40},{id:'special',name:'Something Special',coins:60},{id:'saving',name:'Big Reward',coins:200}];
const rewardsList=()=>{const names=Object.fromEntries(all('SELECT reward_id,name FROM reward_names').map(r=>[r.reward_id,r.name]));return REWARD_PRICE_POINTS.map(r=>names[r.id]?{...r,name:names[r.id]}:{...r})};
const milestones=[{id:'first',name:'First course completed',courses:1,cents:750},{id:'second',name:'Second course completed',courses:2,cents:1000},{id:'third',name:'Third course completed',courses:3,cents:2000},...[6,9,12,15,18,21,24,27].map(n=>({id:'courses-'+n,name:n+' courses completed',courses:n,cents:2000})),{id:'half',name:'Halfway to diploma',credits:12,cents:3000}];
const now=()=>new Date().toISOString();
const uid=()=>crypto.randomUUID();
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const secret=()=>crypto.randomBytes(32).toString('base64url');
const passhash=p=>{const salt=crypto.randomBytes(16);return `${salt.toString('hex')}:${crypto.scryptSync(p,salt,64).toString('hex')}`};
const passcheck=(p,h)=>{const [salt,stored]=h.split(':');if(!salt||!stored||stored.length!==128)return false;return crypto.timingSafeEqual(crypto.scryptSync(p,Buffer.from(salt,'hex'),64),Buffer.from(stored,'hex'))};
// An unknown username still pays for one scrypt check, so login timing cannot enumerate accounts.
const DUMMY_HASH=passhash(crypto.randomBytes(24).toString('hex'));
// First-run setup: a configured token gates it from anywhere; without one, only this host may
// initialize, so a deployment reachable through Caddy cannot be claimed by its first visitor.
const SETUP_TOKEN=String(process.env.DQ_SETUP_TOKEN||'');
const SETUP_TOKEN_HASH=SETUP_TOKEN?hash(SETUP_TOKEN):'';
const LOOPBACK_ADDRESSES=new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
function setupAllowed(req,b){
  if(!SETUP_TOKEN)return LOOPBACK_ADDRESSES.has(req.socket.remoteAddress||'');
  const given=typeof b.token==='string'?b.token:'';
  if(!given)return false;
  return crypto.timingSafeEqual(Buffer.from(hash(given),'hex'),Buffer.from(SETUP_TOKEN_HASH,'hex'));
}
const validPass=p=>typeof p==='string'&&p.length>=12&&Buffer.byteLength(p)<=256;
const validUser=u=>typeof u==='string'&&/^[a-zA-Z0-9_.-]{3,30}$/.test(u);
const localDate=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
function weekId(d=new Date()){const str=localDate(d);const v=new Date(str+'T12:00:00Z');const offset=(v.getUTCDay()+6)%7;v.setUTCDate(v.getUTCDate()-offset);return v.toISOString().slice(0,10)}
function shiftDate(dateStr,days){const d=new Date(dateStr+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
const one=(sql,...params)=>db.prepare(sql).get(...params);
const all=(sql,...params)=>db.prepare(sql).all(...params);
const run=(sql,...params)=>db.prepare(sql).run(...params);
// Elective placeholders (ELEC, FTXXX-*) carry credit but no course of their own: evidence for them
// cannot be accepted until the Game Master maps the placeholder to the elective the learner took.
// The map renames the placeholder in every payload, so all three clients show the real course.
const isElectivePlaceholder=id=>id==='ELEC'||String(id||'').startsWith('FTXXX-');
const electiveMaps=()=>Object.fromEntries(all('SELECT placeholder_id,title,mapped_at FROM elective_maps').map(r=>[r.placeholder_id,{title:r.title,mappedAt:r.mapped_at}]));
const courseName=(id,maps=electiveMaps())=>(isElectivePlaceholder(id)&&maps[id]?.title)||courseMap.get(id)?.name||id;
const curriculumFor=()=>{const maps=electiveMaps();return Object.keys(maps).length?curriculum.map(c=>isElectivePlaceholder(c.id)&&maps[c.id]?{...c,name:maps[c.id].title,mappedElective:true}:c):curriculum};
const {EVIDENCE_QUOTA_BYTES,evidenceSize,totalEvidenceBytes,evidenceGradeNumber,briefGrade,evidenceFileFlag,auditEvidenceRow,scanUpload,saveEvidence,verifyEvidence}=createEvidence({one,all,run,tx,uid,now,hash,courseMap,DIR});
const observability=createObservability({dataDir:DIR});
// Expired sessions and invites are only filtered at read time otherwise; sweep them so the tables stay small.
function pruneExpired(){const nowMs=Date.now();try{run('DELETE FROM sessions WHERE expires<=?',nowMs);run('DELETE FROM invites WHERE expires<=?',nowMs);run('DELETE FROM mfa_challenges WHERE expires<=?',nowMs)}catch(e){console.error('prune failed',e)}}
pruneExpired();
if(process.env.DQ_TEST!=='1'){const pruneTimer=setInterval(pruneExpired,60*60*1000);pruneTimer.unref()}
// Evidence rows that predate the audit table get their pre-screen once at boot; per-row
// failures are swallowed so one bad file cannot keep the server from starting.
for(const row of db.prepare('SELECT e.id,e.player_id FROM evidence e LEFT JOIN evidence_audits a ON a.evidence_id=e.id WHERE a.evidence_id IS NULL').all()){
  try{ auditEvidenceRow(row.id,row.player_id); }catch{}
}
const err=(status,message,code)=>Object.assign(new Error(message),{status,...(code?{apiCode:code}:{})});
// Registration rejects a second player inside tx(); master views resolve that sole player.
function getPlayer(user){if(user.role==='player')return one('SELECT * FROM players WHERE user_id=?',user.id);return one('SELECT * FROM players ORDER BY rowid LIMIT 1')}
function auth(req){const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];if(!token)return null;const s=one('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.id_hash=? AND sessions.expires>?',hash(token),Date.now());return s||null}
function setCookie(res,token,clear=false){res.setHeader('Set-Cookie',`dq_session=${token}; HttpOnly; SameSite=Strict; Path=/; ${clear?'Max-Age=0':'Max-Age=604800'}${process.env.DQ_SECURE_COOKIE==='1'?'; Secure':''}`)}
function startSession(res,user){const token=secret();run('INSERT INTO sessions VALUES(?,?,?)',hash(token),user.id,Date.now()+7*86400000);setCookie(res,token)}
// ── two-step sign-in (DIP-175) ────────────────────────────────────────────
// The password proves the first factor; when a confirmed TOTP secret exists the login stops
// at a short-lived challenge instead of issuing a session, and only a code from the
// authenticator (or an unused recovery code) finishes it. Enrolling and disabling both
// re-check the password, so a stolen session cannot add or remove the second factor alone.
const MFA_CHALLENGE_MS=5*60*1000;
const MFA_MAX_ATTEMPTS=5;
const mfaRow=userId=>one('SELECT * FROM mfa_secrets WHERE user_id=?',userId);
function mfaView(userId){const row=mfaRow(userId);return {enabled:!!row?.confirmed,pending:!!row&&!row.confirmed,recoveryRemaining:one('SELECT COUNT(*) AS n FROM mfa_recovery WHERE user_id=? AND used IS NULL',userId).n}}
function userView(u){return {id:u.id,role:u.role,username:u.username,mfa:mfaView(u.id)}}
function startMfaChallenge(userId){const token=secret();run('INSERT INTO mfa_challenges VALUES(?,?,?,0)',hash(token),userId,Date.now()+MFA_CHALLENGE_MS);return token}
function mfaCodeAccepted(u,mfa,code,{replayGuard=true}={}){const given=String(code??'').trim();if(/^\d{6}$/.test(given)){const result=verifyTotp(mfa.secret,given,{lastStep:replayGuard?Number(mfa.last_step??-1):-1});if(result.ok)return {step:result.step}}const codeHash=hashRecovery(normalizeRecovery(given));const recovery=one('SELECT 1 FROM mfa_recovery WHERE user_id=? AND code_hash=? AND used IS NULL',u.id,codeHash);if(recovery){run('UPDATE mfa_recovery SET used=? WHERE user_id=? AND code_hash=?',now(),u.id,codeHash);return {step:0,recovery:true}}return null}
function json(res,status,data){
  const body=Buffer.from(JSON.stringify(data));
  const gzip=process.env.DQ_TRUST_PROXY!=='1'&&body.length>=1024&&/\bgzip\b/i.test(String(res.req?.headers?.['accept-encoding']||''));
  const payload=gzip?gzipSync(body):body;
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Content-Length':String(payload.length)};
  if(gzip){headers['Content-Encoding']='gzip';headers['Vary']='Accept-Encoding'}
  res.writeHead(status,headers);res.end(payload)
}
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
//
// The proxy also stamps X-DQ-Proxy-Secret. Without it any container on a shared
// network could forge X-Forwarded-For and hand itself a fresh per-address
// budget, which is exactly what the auth throttle keys on; a request whose
// secret does not match is treated as its socket address. An empty secret keeps
// the old behaviour for local runs and warns once at boot.
const PROXY_SECRET=String(process.env.DQ_PROXY_SECRET||'');
if(process.env.DQ_TRUST_PROXY==='1'&&!PROXY_SECRET)console.warn('DQ_TRUST_PROXY=1 without DQ_PROXY_SECRET: X-Forwarded-For is trusted from any peer');
function proxyStamped(req){
  if(!PROXY_SECRET)return true;
  const given=String(req.headers['x-dq-proxy-secret']||'');
  const a=Buffer.from(given),b=Buffer.from(PROXY_SECRET);
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
function clientIp(req){
  const forwarded=req.headers['x-forwarded-for'];
  if(process.env.DQ_TRUST_PROXY==='1'&&typeof forwarded==='string'&&proxyStamped(req)){
    const hops=forwarded.split(',').map(v=>v.trim()).filter(Boolean);
    if(hops.length)return hops[hops.length-1];
  }
  return req.socket.remoteAddress||'unknown';
}
const authAttempts=new Map();
function throttleAuth(req,pathname){
  if(!['/api/setup','/api/login','/api/login/mfa','/api/register'].includes(pathname))return;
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

const {notificationsPayload,notificationsSummary,notificationIds,markNotificationsRead,dismissNotifications,clearNotifications,openNotificationStream,revokeNotificationStreams,notifyPlayer,notifyMaster} = createNotificationService({one,all,run,uid,now,hash});
const {ledger,funding,regularEarn,arcadeEarn,focusPreset,payFocus,streakView,touchStreak,streakRepair,weeklyGoalView,weeklyGoalSet,weeklyGoalClaim,reviewSetsView,reviewSetSave,battleStart,battleAnswer,grantStreakShield,grantGear,activity,studyDays,moduleStates,reviewQueue,moduleSummary,account,dailyQuestFor,dailyQuestProgress,dailyQuestView,gearView,gearEquip,gearBuy,gearGrant,powerActive,powersView,powerGrant,powerRevoke,POWER_KINDS,casinoView,casinoSpin,casinoSelectMachine,casinoBuy,casinoGrantSpins,casinoVisit,casinoOfferClaim,casinoBonusPick,casinoBonusAnswer,casinoJackpotSeed,bossFund,bossStrike,focusPlot,focusPlotsView,proofPortfolio,dailyBattleView,dailyBattleAnswer,dailyBattleBoard,eventView,eventCreate,eventEnd,activeEvent,upcomingEvents,machineCatalog,DAILY_XP,REVIEW_AFTER_DAYS,REVIEW_DAILY_CAP,PRACTICE_DAILY_CAP,daysBetween,trailView,albumView,trailClaim} = createEconomy({one,all,run,tx,uid,now,localDate,weekId,shiftDate,courseMap,CURRICULUM_MODULES,err,courseTitle:courseName});
function requireWorldOpen(p,course){
  if(!course)return;
  const credits=account(p.id).credits;
  if(worldSealedFor(course,credits))throw err(403,worldSealMessage(course,credits));
}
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
// Version 2 (2026-12-17): the notice now says what the companion view sends to the model
// and names Google Cloud as the hosting processor. A bump asks every account to re-accept.
const POLICY_VERSION=2;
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
  ['DELETE FROM casino WHERE player_id=?','pid'],['DELETE FROM high_roller WHERE player_id=?','pid'],['DELETE FROM world_bosses WHERE player_id=?','pid'],
  ['DELETE FROM study_streaks WHERE player_id=?','pid'],['DELETE FROM streak_shields WHERE player_id=?','pid'],['DELETE FROM weekly_goals WHERE player_id=?','pid'],['DELETE FROM review_sets WHERE player_id=?','pid'],['DELETE FROM daily_battle_results WHERE player_id=?','pid'],['DELETE FROM player_gear WHERE player_id=?','pid'],['DELETE FROM player_loadout WHERE player_id=?','pid'],['DELETE FROM player_powers WHERE player_id=?','pid'],['DELETE FROM study_notes WHERE player_id=?','pid'],
  ['DELETE FROM focus_sessions WHERE player_id=?','pid'],['DELETE FROM focus_plots WHERE player_id=?','pid'],['DELETE FROM trail_claims WHERE player_id=?','pid'],
  ['DELETE FROM study_quizzes WHERE user_id=?','uid'],['DELETE FROM study_questions WHERE player_id=?','uid'],
  ['DELETE FROM study_checkins WHERE player_id=?','uid'],['DELETE FROM onboarding WHERE user_id=?','uid'],
  ['DELETE FROM birthday_events WHERE user_id=?','uid'],['DELETE FROM christmas_crackers WHERE player_id=?','pid'],['DELETE FROM newyear_promises WHERE player_id=?','pid'],['DELETE FROM notifications WHERE user_id=?','uid'],
  ['DELETE FROM notification_clears WHERE user_id=?','uid'],['DELETE FROM notification_prefs WHERE user_id=?','uid'],
  ['DELETE FROM consents WHERE player_id=?','pid'],['DELETE FROM policy_acceptance WHERE player_id=?','pid'],
  ['DELETE FROM ext_links WHERE player_id=?','pid'],['DELETE FROM ext_records WHERE player_id=?','pid'],
  ['DELETE FROM coursework_drafts WHERE player_id=?','pid'],['DELETE FROM coursework_checkpoints WHERE player_id=?','pid'],
  ['DELETE FROM usci_syncs WHERE player_id=?','pid'],['DELETE FROM mfa_recovery WHERE user_id=?','uid'],
  ['DELETE FROM mfa_challenges WHERE user_id=?','uid'],['DELETE FROM mfa_secrets WHERE user_id=?','uid'],
  ['DELETE FROM sessions WHERE user_id=?','uid'],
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
// MFA secrets, recovery-code hashes and login challenges are credentials like a session
// token, so the export omits them too; the manifest says whether two-step sign-in is on.
const EXPORT_EXCLUDED=new Set(['sessions','users','players','mfa_secrets','mfa_recovery','mfa_challenges']);
const EXPORT_SQL=PURGE_SQL
  .map(([sql,which])=>{const m=/^DELETE FROM (\w+) WHERE (.+)$/.exec(sql);return m?{table:m[1],sql:`SELECT * FROM ${m[1]} WHERE ${m[2]}`,which}:null})
  .filter(e=>e&&!EXPORT_EXCLUDED.has(e.table));
// The four tables the manifest has always carried in created order; the rest are unsorted,
// matching the purge's own ordering-agnostic view of them.
const EXPORT_SORTED=new Set(['activity','ledger','claims','evidence']);
const exportKey=table=>table.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());
function consentRows(playerId){
  const rows=all('SELECT category,granted,version,updated FROM consents WHERE player_id=?',playerId);
  return CONSENT_CATEGORIES.map(([key,label,detail,enforced])=>({key,label,detail,enforced,granted:rows.find(r=>r.category===key)?.granted===1,updated:rows.find(r=>r.category===key)?.updated||null}));
}
const consentGranted=(playerId,key)=>one('SELECT granted FROM consents WHERE player_id=? AND category=?',playerId,key)?.granted===1;
function streakRiskNote(pid){
  tx(()=>{
    const s=streakView(pid);
    if(s.current<7||!s.streakAtRisk)return;
    if(one('SELECT risk_notified FROM study_streaks WHERE player_id=?',pid)?.risk_notified===localDate())return;
    run('INSERT INTO study_streaks(player_id,risk_notified) VALUES(?,?) ON CONFLICT(player_id) DO UPDATE SET risk_notified=excluded.risk_notified',pid,localDate());
    notifyPlayer(pid,'streak-at-risk',{streak:s.current,shields:s.shields});
  });
}
function summarize(user){
  // Consent rides bootstrap so a client can render the gate without a second round trip.
  const player=user.role==='player'?getPlayer(user):undefined;
  // A notification write must never take the health probe or a state read down with it.
  if(player)try{streakRiskNote(player.id)}catch(e){console.error('streak_risk_note_failed',e?.message||e)}
  return {...summarizeBase(user,player),week:weekId(),today:localDate(),consent:player?consentRows(player.id):[],policy:player?policyState(player.id):null};
}
// Product version of the shipped web client; bump together with the Android versionName/versionCode.
const WEB_VERSION_NAME='0.6.0',WEB_VERSION_CODE=21;
// The APK manifest is optional metadata on its own bind mount: a missing, malformed or
// unreadable release.json must never take bootstrap (the container health probe) down.
const APK_DIR=process.env.DQ_APK_DIR||path.join(ROOT,'public','apk');
// The unsigned IPA is published into its own bind mount for the same reason as the APK: the
// image is read-only, so a sideload build lands in a directory the deploy owns.
const IPA_DIR=process.env.DQ_IPA_DIR||path.join(ROOT,'public','ipa');
function readPublishedRelease(){try{return publishedRelease(APK_DIR)}catch{return {available:false,readError:true}}}
function summarizeBase(user,knownPlayer){const p=knownPlayer===undefined?getPlayer(user):knownPlayer;if(!p)return {user:userView(user),birthday:birthdayFor(user),newyear:newYearFor(user),onboardingComplete:!!one('SELECT 1 FROM onboarding WHERE user_id=?',user.id),player:null,curriculum:curriculumFor(),rewards:rewardsList(),milestones,modules:{},moduleSummary:{practiced:0,reviewed:0,mastered:0,total:CURRICULUM_MODULES,mastered_this_week:0},reviewQueue:[],next_study_target:null,studyNotes:[],dailyQuest:null,weeklyGoal:null,reviewSets:[],gear:null,powers:null,focusPlots:null,proof:null,dailyBattle:null,event:eventView(),upcomingEvents:user.role==='master'?upcomingEvents():null,casinoMachines:user.role==='master'?machineCatalog():null,dailyBattleBoard:null,trail:null,album:null,usci:USCI_PROVIDER,notifications:notificationsSummary(user)};const a=account(p.id),modules=moduleStates(p.id),gear=gearView(p.id);const claimed=schoolSnapshot(p.id),verified=verifiedSchoolSnapshot(p.id);return {user:userView(user),birthday:birthdayFor(user),newyear:newYearFor(user),onboardingComplete:!!one('SELECT 1 FROM onboarding WHERE user_id=?',user.id),player:{id:p.id,name:p.name,avatar:p.avatar,title:gear.loadout.title,frame:gear.loadout.frame,...a},schoolSnapshot:claimed,verifiedSnapshot:verified,verifiedSchoolSnapshot:verified,claimedProgress:claimed?.summary||null,verifiedProgress:verified?.summary||null,streak:streakView(p.id),weeklyDays:[...studyDays(p.id,weekId())],curriculum:curriculumFor(),rewards:rewardsList(),milestones,activities:all("SELECT kind,ref,xp,coins,week,created FROM activity WHERE player_id=? AND kind!='casino' ORDER BY created DESC LIMIT 300",p.id),evidence:all(`SELECT e.id,e.course_id,e.status,e.grade,e.source,e.filename,e.state,e.reviewer,e.reviewed_at,e.created,a.confidence,a.verdict,a.course_code AS audit_course_code,a.grade AS audit_grade,a.gpa AS audit_gpa,a.notes AS audit_notes,a.flags AS audit_flags FROM evidence e LEFT JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.player_id=? ORDER BY e.created DESC LIMIT 100`,p.id).map(r=>({...r,audit_flags:r.audit_flags?(()=>{try{return JSON.parse(r.audit_flags)}catch{return []}})():[]})),claims:all('SELECT claims.*,birthday_wishes.wish AS birthday_wish FROM claims LEFT JOIN birthday_wishes ON birthday_wishes.claim_id=claims.id WHERE claims.player_id=? ORDER BY claims.created DESC LIMIT 100',p.id),funds:all('SELECT week,amount_cents FROM weekly_funds WHERE player_id=? ORDER BY week DESC LIMIT 52',p.id),ledger:all('SELECT kind,coins,amount_cents,detail,created FROM ledger WHERE player_id=? ORDER BY created DESC LIMIT 100',p.id),casino:casinoView(p.id,a),dailyQuest:dailyQuestView(p.id),weeklyGoal:weeklyGoalView(p.id),reviewSets:reviewSetsView(p.id,modules),gear,powers:powersView(p.id,{catalog:user.role==='master'}),focusPlots:focusPlotsView(p.id),proof:user.role==='master'?proofPortfolio(p.id):null,dailyBattle:user.role==='player'?dailyBattleView(p.id):null,event:eventView(),dailyBattleBoard:user.role==='master'?dailyBattleBoard():null,upcomingEvents:user.role==='master'?upcomingEvents():null,casinoMachines:user.role==='master'?machineCatalog():null,modules,moduleSummary:moduleSummary(modules,p.id),reviewQueue:reviewQueue(p.id,modules).slice(0,20),next_study_target:nextStudyTarget(p.id,modules),trail:trailView(p.id),album:albumView(p.id),studyNotes:all('SELECT id,course_id,module_name,prompt,response,mode,created FROM study_notes WHERE player_id=? ORDER BY created DESC LIMIT 50',p.id),usci:USCI_PROVIDER,notifications:notificationsSummary(user)} }
const {askEllie,explainEllie,quizEllie,quizScore,chatEllie,saveNote,deleteNote,companionEllie,generateReviewSet,cleanQuestions,nextStudyTarget}=createStudy({one,all,run,tx,uid,now,localDate,weekId,courseMap,curriculum,CURRICULUM_MODULES,account,moduleStates,reviewQueue,streakView,touchStreak,regularEarn,activity,dailyQuestView,moduleSummary,briefGrade,getPlayer,requirePlayer,json});
function requireUser(req,user){const u=user||auth(req);if(!u)throw err(401,'Sign in required');return u}
function requireMaster(u){if(u.role!=='master')throw err(403,'Game Master access required')}
function requirePlayer(u){const p=getPlayer(u);if(!p)throw err(409,'No player account yet');return p}
function parseCSV(data){if(typeof data!=='string'||data.length>120000)throw err(400,'CSV must be under 120KB');const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<data.length;i++){const c=data[i];if(c==='"'){if(quoted&&data[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&data[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}else cell+=c;if(cell.length>25000)throw err(400,'CSV field too long')}if(quoted)throw err(400,'Unterminated CSV quote');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);if(rows.length>300)throw err(400,'Too many CSV rows');const headers=rows.shift()?.map(v=>v.trim().toLowerCase().replace(/^\ufeff/,''))||[];const ix=headers.indexOf('course_code'),is=headers.indexOf('status'),ig=headers.indexOf('grade');if(ix<0||is<0)throw err(400,'CSV needs course_code,status columns');const seen=new Set(),matched=[],unknown=[];for(const row of rows){const code=(row[ix]||'').trim().toUpperCase(),course=curriculum.find(c=>c.code.toUpperCase()===code||c.id.toUpperCase()===code);if(!course){unknown.push(code);continue}if(seen.has(course.id))continue;seen.add(course.id);matched.push({course_id:course.id,status:(row[is]||'').trim().slice(0,60),grade:(row[ig]||'').trim().slice(0,60)})}return {matched,unknown}}

function route(req,res){return (async()=>{const url=new URL(req.url,'http://localhost');const pathname=url.pathname;
// Every response names the origin that produced it; see INSTANCE above and the deploy gate.
res.setHeader('X-DQ-Instance',INSTANCE);
// The release metadata routes live on both sides of the /api split, so their budget is
// applied here, before either branch, rather than in two places.
if(req.method==='GET')throttleRelease(req,pathname);
if(req.method==='GET'&&pathname==='/api/bootstrap'){const user=auth(req);return json(res,200,{release:{web:{versionName:WEB_VERSION_NAME,versionCode:WEB_VERSION_CODE},published:readPublishedRelease()},initialized:!!one('SELECT 1 FROM users LIMIT 1'),setupRequiresToken:!!SETUP_TOKEN,authenticated:!!user,lockWallpaper:lockWallpaperUrl(),newyear:newYearStatus(),...(user?summarize(user):{})})};
if(pathname.startsWith('/api/')){
const current=auth(req);
if(req.method!=='GET'){forbidCrossSite(req);throttleAuth(req,pathname);}
throttleApi(req,current);
if(req.method==='GET'&&pathname==='/api/app-release'){const release=readPublishedRelease();if(release.readError)throw err(503,'Release metadata unreadable');return json(res,200,release)}
if(req.method==='GET'&&pathname==='/api/ios-release')return json(res,200,publishedIosRelease(IPA_DIR));
// Public on purpose: the lock surface has no account, and the countdown carries no player data.
if(req.method==='GET'&&pathname==='/api/countdown')return json(res,200,{...countdownPayload(),newyear:newYearStatus()});
if(req.method==='GET'&&pathname==='/api/countdown.png')return countdownImage(req,res);
if(req.method==='POST'&&pathname==='/api/setup'){if(one('SELECT 1 FROM users LIMIT 1'))throw err(409,'Already initialized');const b=await body(req);if(!setupAllowed(req,b))throw err(403,SETUP_TOKEN?'Setup requires the operator token':'Setup is only available from this host until it is initialized');if(!validUser(b.username)||!validPass(b.password))throw err(400,'Username 3–30 characters, password at least 12 characters');const id=uid();return tx(()=>{if(one('SELECT 1 FROM users LIMIT 1'))throw err(409,'Already initialized');run('INSERT INTO users VALUES(?,?,?,?,?)',id,b.username,passhash(b.password),'master',now());startSession(res,{id});json(res,201,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/login'){const b=await body(req);const u=one('SELECT * FROM users WHERE username=?',String(b.username||''));const ok=passcheck(typeof b.password==='string'?b.password:'',u?.hash||DUMMY_HASH);if(!u||!ok)throw err(401,'Invalid login');if(mfaRow(u.id)?.confirmed)return json(res,200,{mfaRequired:true,challenge:startMfaChallenge(u.id),expiresIn:MFA_CHALLENGE_MS/1000});startSession(res,u);return json(res,200,{ok:true})}
// The second step of a two-step login. A wrong code burns an attempt and the challenge dies
// after five, so a six-digit space cannot be walked one guess at a time.
if(req.method==='POST'&&pathname==='/api/login/mfa'){const b=await body(req,2048);const token=typeof b.challenge==='string'?b.challenge:'';const challenge=token?one('SELECT * FROM mfa_challenges WHERE id_hash=?',hash(token)):null;if(!challenge||challenge.expires<=Date.now()){if(challenge)run('DELETE FROM mfa_challenges WHERE id_hash=?',hash(token));throw err(401,'That sign-in expired. Sign in again','mfa_expired')}const u=one('SELECT * FROM users WHERE id=?',challenge.user_id);const mfa=u?mfaRow(u.id):null;if(!u||!mfa?.confirmed){run('DELETE FROM mfa_challenges WHERE id_hash=?',challenge.id_hash);throw err(401,'Sign in again')}const accepted=mfaCodeAccepted(u,mfa,b.code);if(!accepted){const attempts=Number(challenge.attempts)+1;if(attempts>=MFA_MAX_ATTEMPTS)run('DELETE FROM mfa_challenges WHERE id_hash=?',challenge.id_hash);else run('UPDATE mfa_challenges SET attempts=? WHERE id_hash=?',attempts,challenge.id_hash);throw err(401,'That code did not match')}run('DELETE FROM mfa_challenges WHERE id_hash=?',challenge.id_hash);if(accepted.step)run('UPDATE mfa_secrets SET last_step=? WHERE user_id=?',accepted.step,u.id);startSession(res,u);return json(res,200,{ok:true,mfa:true,recoveryRemaining:mfaView(u.id).recoveryRemaining})}
if(req.method==='POST'&&pathname==='/api/logout'){const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];if(token){const idHash=hash(token);run('DELETE FROM sessions WHERE id_hash=?',idHash);revokeNotificationStreams(idHash)}setCookie(res,'',true);return json(res,200,{ok:true})}
if(req.method==='POST'&&pathname==='/api/register'){const b=await body(req);if(!validUser(b.username)||!validPass(b.password)||typeof b.invite!=='string')throw err(400,'Invalid registration');if(b.acceptPolicy!==true)throw err(400,'Accept the privacy notice and terms to register');return tx(()=>{const invite=one('SELECT * FROM invites WHERE hash=? AND used=0 AND expires>?',hash(b.invite),Date.now());if(!invite)throw err(403,'Invitation expired or invalid');if(one('SELECT 1 FROM players LIMIT 1'))throw err(409,'This release supports one player account');const id=uid(),playerId=uid();run('INSERT INTO users VALUES(?,?,?,?,?)',id,b.username,passhash(b.password),'player',now());run('INSERT INTO players(id,user_id,name,avatar) VALUES(?,?,?,?)',playerId,id,String(b.name||'Player One').slice(0,30),'🦊');run('UPDATE invites SET used=1 WHERE hash=?',invite.hash);recordPolicy(playerId);startSession(res,{id});json(res,201,{ok:true})})}
const u=requireUser(req,current);if(req.method==='GET'&&pathname==='/api/state')return json(res,200,summarize(u));
// Password rotation (DIP-171): a learner whose password is compromised can change it without
// the Game Master. The new hash is written only after the current password verifies, and
// every session row for the user is deleted except the caller's, so a stale device holding the
// old password (or an old session) signs out while the rotating device stays signed in. Any
// two-step challenge issued before the change dies with it, so a pending code cannot finish a
// sign-in against the old password.
// Enrollment hands back the secret and its otpauth:// URI once; nothing is active until a
// code from that secret confirms it, so a mistyped secret cannot lock the account out.
if(req.method==='POST'&&pathname==='/api/mfa/enroll'){const b=await body(req,2048);if(typeof b.password!=='string'||!passcheck(b.password,u.hash))throw err(403,'Password does not match');if(mfaRow(u.id)?.confirmed)throw err(409,'Two-step sign-in is already on');const value=newMfaSecret();run('INSERT INTO mfa_secrets(user_id,secret,confirmed,last_step,created) VALUES(?,?,NULL,0,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,confirmed=NULL,last_step=0,created=excluded.created',u.id,value,now());return json(res,200,{secret:value,otpauth:otpauthUri({secret:value,account:u.username}),digits:6,period:TOTP_STEP_SECONDS})}
// Confirming switches it on and returns the recovery codes in the clear exactly once; the
// database keeps only their hashes, so losing them means an operator reset, not a reprint.
if(req.method==='POST'&&pathname==='/api/mfa/confirm'){const b=await body(req,2048);const row=mfaRow(u.id);if(!row)throw err(409,'Start enrollment first');if(row.confirmed)throw err(409,'Two-step sign-in is already on');if(!verifyTotp(row.secret,String(b.code??'')).ok)throw err(400,'That code did not match');const codes=newRecoveryCodes();tx(()=>{run('UPDATE mfa_secrets SET confirmed=?,last_step=0 WHERE user_id=?',now(),u.id);run('DELETE FROM mfa_recovery WHERE user_id=?',u.id);for(const code of codes)run('INSERT INTO mfa_recovery(user_id,code_hash,used,created) VALUES(?,?,NULL,?)',u.id,hashRecovery(code),now())});return json(res,200,{enabled:true,recoveryCodes:codes.map(formatRecovery),recoveryCodeCount:RECOVERY_CODE_COUNT})}
// Turning it off needs the password and a code the account has not already used to sign in,
// and signs out every other device: a learner whose phone was stolen removes the factor and
// every stale session in one step, while a captured code cannot be replayed into a downgrade.
if(req.method==='POST'&&pathname==='/api/mfa/disable'){const b=await body(req,2048);if(typeof b.password!=='string'||!passcheck(b.password,u.hash))throw err(403,'Password does not match');const row=mfaRow(u.id);if(!row?.confirmed)throw err(409,'Two-step sign-in is not on');if(!mfaCodeAccepted(u,row,b.code))throw err(400,'That code did not match');const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];const keep=token?hash(token):null;tx(()=>{run('DELETE FROM mfa_secrets WHERE user_id=?',u.id);run('DELETE FROM mfa_recovery WHERE user_id=?',u.id);run('DELETE FROM mfa_challenges WHERE user_id=?',u.id);if(keep)run('DELETE FROM sessions WHERE user_id=? AND id_hash<>?',u.id,keep);else run('DELETE FROM sessions WHERE user_id=?',u.id)});return json(res,200,{enabled:false})}
if(req.method==='POST'&&pathname==='/api/password'){if(u.role!=='player')throw err(403,'Player only');const b=await body(req,2048);if(typeof b.current!=='string'||!passcheck(b.current,u.hash))throw err(403,'Password does not match');if(!validPass(b.new))throw err(400,'New password must be at least 12 characters');const token=/\bdq_session=([^;]+)/.exec(req.headers.cookie||'')?.[1];const keep=token?hash(token):null;tx(()=>{run('UPDATE users SET hash=? WHERE id=?',passhash(b.new),u.id);run('DELETE FROM mfa_challenges WHERE user_id=?',u.id);if(keep)run('DELETE FROM sessions WHERE user_id=? AND id_hash<>?',u.id,keep);else run('DELETE FROM sessions WHERE user_id=?',u.id)});return json(res,200,{ok:true})}
// The inbox is one contract for every client: read it, mark it read, dismiss one, or
// clear everything. Clear is a watermark, so it also hides anything a slower device
// has not synced yet and cannot resurrect an older entry.
// Operations (DIP-195). Master-only: request counts and latency, the host gauges, and the
// recent 5xx traces. Nothing here carries learner content, and the response never leaves
// the operator's session.
if(req.method==='GET'&&pathname==='/api/ops/metrics'){requireMaster(u);return json(res,200,observability.snapshot())}
if(req.method==='GET'&&pathname==='/api/ops/errors'){requireMaster(u);return json(res,200,{errors:observability.errors()})}
// The activation funnel (DIP-23), counted from rows the ledger already keeps: no analytics
// vendor, no per-request event stream, no learner content. Each step is a count of accounts
// that reached it, so a drop-off is visible without shipping anything off the host.
if(req.method==='GET'&&pathname==='/api/ops/funnel'){requireMaster(u);const count=(sql,...params)=>one(sql,...params).n;const registered=count('SELECT COUNT(*) AS n FROM players');const onboarded=count('SELECT COUNT(*) AS n FROM onboarding');// Study kinds only: a raid or a casino payout is an activity row too, and an account that
// never studied must not advance the study step.
const firstActivity=count("SELECT COUNT(DISTINCT player_id) AS n FROM activity WHERE kind IN ('focus','module','quiz','course','daily','weekly')");const firstFocus=count('SELECT COUNT(DISTINCT player_id) AS n FROM activity WHERE kind=\'focus\'');const firstEvidence=count('SELECT COUNT(DISTINCT player_id) AS n FROM evidence');const weeklyActive=count("SELECT COUNT(DISTINCT player_id) AS n FROM activity WHERE created>=? AND kind IN ('focus','module','quiz','course','daily','weekly')",new Date(Date.now()-7*86400000).toISOString());return json(res,200,{steps:[{key:'registered',label:'Account created',count:registered},{key:'onboarded',label:'Walkthrough finished',count:onboarded},{key:'first_activity',label:'First study action',count:firstActivity},{key:'first_focus',label:'First focus block',count:firstFocus},{key:'first_evidence',label:'First evidence upload',count:firstEvidence}],weeklyActive,generatedAt:now()})}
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
if(req.method==='GET'&&pathname==='/api/newyear')return json(res,200,newYearFor(u));
if(req.method==='POST'&&pathname==='/api/newyear/promise'){
if(u.role!=='player')throw err(403,'Player only');
const p=requirePlayer(u),status=newYearStatus();
if(!status.active)throw err(409,'New Year Mode is not active right now');
return tx(()=>{
const day=status.day;
if(one('SELECT 1 FROM newyear_promises WHERE player_id=? AND day=?',p.id,day))throw err(409,'Today\'s New Year promise is already open');
const reward=newYearPromise(p.id,status.year,day);
const granted=reward.coins>0?arcadeEarn(p.id,reward.coins,'New Year promise'):0;
const xp=reward.xp;
activity(p.id,'newyear',`newyear-promise:${day}`,xp,0,weekId());
run('INSERT INTO newyear_promises(player_id,year,day,xp,coins,created) VALUES(?,?,?,?,?,?)',p.id,status.year,day,xp,granted,now());
const opened=one('SELECT COUNT(*) AS n FROM newyear_promises WHERE player_id=? AND year=?',p.id,status.year).n;
let milestone=null;
if(opened>=NEW_YEAR_PROMISE_GOAL){
const already=!!one("SELECT 1 FROM player_gear WHERE player_id=? AND item='title-resolve'",p.id);
grantGear(p.id,'title-resolve');grantGear(p.id,'frame-fireworks');
if(!already)milestone={unlocked:['title-resolve','frame-fireworks'],label:"New Year's Resolve and Midnight Fireworks unlocked"};
}
return json(res,201,{ok:true,prompt:reward.prompt,reward:{xp,coins:granted,label:reward.label},milestone,newyear:newYearFor(u)});
});
}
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
if(req.method==='POST'&&pathname==='/api/focus'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),preset=focusPreset(b);let courseId='';if(b.course_id!==undefined&&b.course_id!==null&&b.course_id!==''){const course=courseMap.get(String(b.course_id));if(!course)throw err(400,'Unknown course');requireWorldOpen(p,course);courseId=course.id}return tx(()=>{json(res,201,{...payFocus(p,preset,courseId),offline:true})})}
// The timed path: the server owns the clock, so a single tap cannot earn a 45-minute reward.
if(req.method==='POST'&&pathname==='/api/focus/start'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),preset=focusPreset(b);let courseId='';if(b.course_id!==undefined&&b.course_id!==null&&b.course_id!==''){const course=courseMap.get(String(b.course_id));if(!course)throw err(400,'Unknown course');requireWorldOpen(p,course);courseId=course.id}return tx(()=>{const existing=one('SELECT * FROM focus_sessions WHERE player_id=?',p.id);if(existing&&Date.parse(existing.ends_at)>Date.now())throw err(409,'A focus session is already running');if(existing){focusPlot(p.id,'withered',existing.preset,existing.course_id);run('DELETE FROM focus_sessions WHERE player_id=?',p.id)}const token=secret(),started=new Date(),ends=new Date(started.getTime()+preset.minutes*60000);run('INSERT INTO focus_sessions VALUES(?,?,?,?,?,?)',p.id,hash(token),preset.name,started.toISOString(),ends.toISOString(),courseId);json(res,201,{sessionId:token,preset:preset.name,minutes:preset.minutes,startedAt:started.toISOString(),endsAt:ends.toISOString()})})}
if(req.method==='POST'&&pathname==='/api/focus/complete'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),token=typeof b.sessionId==='string'?b.sessionId:'';return tx(()=>{const session=token?one('SELECT * FROM focus_sessions WHERE player_id=? AND token_hash=?',p.id,hash(token)):null;if(!session)throw err(409,'That focus session is not active — start a new one','focus_not_active');const preset=focusPreset({preset:session.preset});const elapsed=Date.now()-Date.parse(session.started);if(elapsed<preset.minutes*60000-30000)throw err(409,'That session is not finished yet','focus_not_finished');focusPlot(p.id,'grown',session.preset,session.course_id||'');run('DELETE FROM focus_sessions WHERE player_id=?',p.id);notifyMaster('session-cheer',{playerName:p.name,minutes:preset.minutes});json(res,201,{...payFocus(p,preset,session.course_id||''),offline:false,elapsedSec:Math.floor(elapsed/1000)})})}
// Master cheer (DQ-11): one tap sends the server's prewritten line. The endpoint never
// takes text — a free-text field is refused — and the rotation is server-owned, so the
// first tap is always the first line and every client renders the same voice.
if(req.method==='POST'&&pathname==='/api/cheer'){requireMaster(u);const p=requirePlayer(u);const b=await body(req,2048);if(b&&['line','text','message','cheer'].some(k=>typeof b[k]==='string'&&b[k].trim()))throw err(400,'Cheer lines are prewritten — one tap, no free text');const owner=one('SELECT user_id FROM players WHERE id=?',p.id)?.user_id||'';const sent=owner?Number(one("SELECT COALESCE(SUM(event_count),0) n FROM notifications WHERE user_id=? AND kind='cheer'",owner).n):0;const line=CHEER_LINES[sent%CHEER_LINES.length];notifyPlayer(p.id,'cheer',{line});return json(res,201,{ok:true,line})}
if(req.method==='POST'&&pathname==='/api/focus/cancel'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048),token=typeof b.sessionId==='string'?b.sessionId:'';return tx(()=>{const session=token?one('SELECT * FROM focus_sessions WHERE player_id=? AND token_hash=?',p.id,hash(token)):null;if(!session)throw err(409,'That focus session is not active — start a new one','focus_not_active');focusPlot(p.id,'withered',session.preset,session.course_id||'');run('DELETE FROM focus_sessions WHERE player_id=?',p.id);json(res,200,{cancelled:true})})}
if(req.method==='POST'&&pathname==='/api/daily/claim'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),day=localDate(),quest=dailyQuestView(p.id,day);return tx(()=>{if(quest.claimed)throw err(409,'Today\'s quest is already claimed');if(quest.progress<quest.target)throw err(409,'Today\'s quest is not finished yet');const xp=DAILY_XP+(powerActive(p.id,'quest-xp')?POWER_KINDS['quest-xp'].bonusXp:0)+(activeEvent()?.quest_bonus||0);activity(p.id,'daily',`daily:${day}:${quest.id}`,xp,0,weekId());json(res,201,{ok:true,xp,coins:0,dailyQuest:dailyQuestView(p.id,day)})})}
if(req.method==='POST'&&pathname==='/api/trail/claim'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);return json(res,200,trailClaim(p,await body(req)))}
if(req.method==='POST'&&pathname==='/api/streak/repair'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);return json(res,201,streakRepair(p))}
if(req.method==='POST'&&pathname==='/api/weekly-goal'){requireMaster(u);const p=requirePlayer(u),b=await body(req,2048);return json(res,201,weeklyGoalSet(p,b))}
if(req.method==='POST'&&pathname==='/api/weekly-goal/claim'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);const r=weeklyGoalClaim(p);notifyPlayer(p.id,r.remainingCoins>0?'weekly-goal-partial':'weekly-goal',{coins:r.coins,remaining:r.remainingCoins});return json(res,201,r)}
if(req.method==='POST'&&pathname==='/api/gear/equip'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req);return json(res,200,gearEquip(p,b))}
if(req.method==='POST'&&pathname==='/api/gear/buy'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req);if(!b||typeof b!=='object'||Array.isArray(b))throw err(400,'Invalid gear purchase');return json(res,200,gearBuy(p,b))}
if(req.method==='POST'&&pathname==='/api/gear/grant'){requireMaster(u);const p=requirePlayer(u),b=await body(req);return json(res,201,gearGrant(p,b))}
if(req.method==='POST'&&pathname==='/api/powers'){requireMaster(u);const p=requirePlayer(u),b=await body(req);const r=powerGrant(p,b);notifyPlayer(p.id,'power-granted',{name:r.power.label,detail:r.power.detail,hours:b.hours});return json(res,201,r)}
if(req.method==='POST'&&pathname==='/api/powers/revoke'){requireMaster(u);const p=requirePlayer(u),b=await body(req);return json(res,200,powerRevoke(p,b))}
if(req.method==='GET'&&pathname==='/api/review-sets'){const p=requirePlayer(u);return json(res,200,{sets:reviewSetsView(p.id)})}
if(req.method==='POST'&&pathname==='/api/review-sets'){requireMaster(u);const p=requirePlayer(u),b=await body(req,65536);return json(res,201,reviewSetSave(p,{course_id:b.course_id,index:b.index,title:b.title,questions:cleanQuestions(b.questions,400),source:'gm'}))}
if(req.method==='POST'&&pathname==='/api/review-sets/generate'){requireMaster(u);const p=requirePlayer(u),b=await body(req,2048);const g=await generateReviewSet(u,b);return json(res,201,reviewSetSave(p,{course_id:g.course.id,index:g.index,title:g.module+' review',questions:g.questions,source:'generated'}))}
if(req.method==='POST'&&pathname==='/api/battle/start'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,200,battleStart(p,b.set_id))}
if(req.method==='POST'&&pathname==='/api/battle/answer'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,65536);return json(res,201,battleAnswer(p,b))}
if(req.method==='POST'&&pathname==='/api/daily-battle/answer'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,65536);return json(res,201,dailyBattleAnswer(p,b))}
if(req.method==='POST'&&pathname==='/api/events'){requireMaster(u);const b=await body(req,4096);return json(res,201,eventCreate(b))}
if(req.method==='POST'&&pathname==='/api/events/end'){requireMaster(u);const b=await body(req,2048);return json(res,200,eventEnd(b))}
if(req.method==='POST'&&pathname==='/api/practice'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req),course=courseMap.get(b.course_id);if(!course||!Number.isInteger(b.index)||b.index<0||b.index>=course.modules.length)throw err(400,'Invalid module');requireWorldOpen(p,course);const w=weekId(),key=`${course.id}::${b.index}`,today=localDate();return tx(()=>{
const prior=one("SELECT ref,created FROM activity WHERE player_id=? AND kind='module' AND (ref=? OR ref LIKE ?) ORDER BY created DESC LIMIT 1",p.id,key,`${key}#review:%`);
if(prior){
const days=daysBetween(localDate(new Date(prior.created)),today);
if(days<REVIEW_AFTER_DAYS)throw err(409,`Review unlocks ${REVIEW_AFTER_DAYS} days after practice (last was ${days} day${days===1?'':'s'} ago)`);
const reviews=one("SELECT COUNT(*) n FROM activity WHERE player_id=? AND kind='module' AND ref LIKE ?",p.id,`%#review:${today}:%`).n;
if(reviews>=REVIEW_DAILY_CAP)throw err(409,'Maximum three module reviews per day');
const streak=touchStreak(p.id);const coins=regularEarn(p.id,3+streak.bonusCoins,w);const r=activity(p.id,'module',`${key}#review:${today}:${reviews+1}`,15+streak.bonusXp,coins,w);const spins=casinoGrantSpins(p.id,2);return json(res,201,{...r,spins,streak:streakView(p.id),review:true,days_since:days});
}
const newToday=all("SELECT ref,created FROM activity WHERE player_id=? AND kind='module'",p.id).filter(row=>!row.ref.includes('#review:')&&localDate(new Date(row.created))===today).length;
if(newToday>=PRACTICE_DAILY_CAP)throw err(409,`Maximum ${PRACTICE_DAILY_CAP} new module practices a day — spaced reviews are still open`);
const streak=touchStreak(p.id);const coins=regularEarn(p.id,8+streak.bonusCoins,w);const r=activity(p.id,'module',key,40+streak.bonusXp,coins,w);const spins=casinoGrantSpins(p.id,5);return json(res,201,{...r,spins,streak:streakView(p.id),review:false});
})}
if(req.method==='POST'&&pathname==='/api/weekly'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),w=weekId();return tx(()=>{if(!funding(p.id,w))throw err(409,'This week is not funded yet - the Game Master must fund it before the vault opens');const days=studyDays(p.id,w);if(days.size<4)throw err(409,'Four different study days required');if(one('SELECT 1 FROM mystery_claims WHERE player_id=? AND week=?',p.id,w))throw err(409,'Mystery already claimed');const reserve=account(p.id).mysteryReserveCents;if(reserve<250)throw err(409,'Mystery reserve insufficient');run('INSERT INTO mystery_claims VALUES(?,?)',p.id,w);const streak=touchStreak(p.id);const coins=regularEarn(p.id,4+streak.bonusCoins,w);const surprise=[{label:'10 bonus coins',bonusCoins:10,cents:250,extraXP:0},{label:'5 coins + 75 bonus XP',bonusCoins:5,cents:125,extraXP:75},{label:'100 bonus XP',bonusCoins:0,cents:0,extraXP:100}][crypto.randomInt(3)];activity(p.id,'weekly',w,75+surprise.extraXP+streak.bonusXp,coins,w);ledger(p.id,'mystery',surprise.bonusCoins,surprise.cents,'Mystery Vault: '+surprise.label);const spins=casinoGrantSpins(p.id,10);grantStreakShield(p.id,'weekly-vault');json(res,201,{coins:coins+surprise.bonusCoins,xp:75+surprise.extraXP+streak.bonusXp,spins,prize:surprise.label,streak:streakView(p.id)})})}
if(req.method==='POST'&&pathname==='/api/casino/spin'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoSpin(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/machine'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoSelectMachine(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/buy'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoBuy(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/visit'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);return json(res,201,casinoVisit(p))}
if(req.method==='POST'&&pathname==='/api/casino/offer/claim'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoOfferClaim(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/bonus/pick'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoBonusPick(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/bonus/answer'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoBonusAnswer(p,b))}
if(req.method==='POST'&&pathname==='/api/casino/jackpot/seed'){requireMaster(u);const p=requirePlayer(u),b=await body(req,2048);return json(res,201,casinoJackpotSeed(p,b))}
if(req.method==='POST'&&pathname==='/api/boss/fund'){requireMaster(u);const p=requirePlayer(u),b=await body(req,2048);const r=bossFund(p,b);notifyPlayer(p.id,'boss-spawned',{name:r.boss.name,hp:r.boss.hp,bounty:r.boss.bounty});return json(res,201,r)}
if(req.method==='POST'&&pathname==='/api/boss/strike'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u);const r=bossStrike(p);if(r.slain)notifyPlayer(p.id,'boss-slain',{name:r.boss.name,coins:r.coins});return json(res,201,r)}
if(req.method==='POST'&&pathname==='/api/redeem'){if(u.role!=='player')throw err(403,'Player only');const p=requirePlayer(u),b=await body(req),r=rewardsList().find(r=>r.id===b.id);if(!r)throw err(400,'Unknown reward');return tx(()=>{if(account(p.id).studyCoins<r.coins)throw err(409,'Insufficient study coins — arcade coins are play money');run('INSERT INTO claims VALUES(?,?,?,?,?,?,?)',uid(),p.id,r.id,r.coins,r.coins*25,0,now());ledger(p.id,'redeem',-r.coins,0,r.name);notifyMaster('reward-redeemed',{name:r.name,coins:r.coins,playerName:p.name});json(res,201,{ok:true})})}
// Native clients paste the portal table as text; the web client still sends the parsed rows.
// Both paths land here so the same validator and integrity checks own every snapshot.
function scheduleInput(input){
  if(typeof input.schedule==='string'){
    const courses=parseSchedule(input.schedule);
    return {courses,summary:input.summary||courses.summary||null};
  }
  return {courses:validateSchedule(input.courses),summary:input.summary||null};
}
if(req.method==='POST'&&pathname==='/api/import/schedule'){
  if(u.role!=='player')throw err(403,'Sign in as the player to save a schedule.');
  const p=requirePlayer(u), input=await body(req,8000000);
  let parsed;
  try { parsed=scheduleInput(input) } catch (e) { throw err(400,e?.message||'Invalid school schedule.') }
  const courses=parsed.courses, summary=parsed.summary;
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
    summary,
    evidenceHash:evidence_hash,
    priorSnapshots
  });
  const prevChecks=prevRow?JSON.parse(prevRow.integrity_checks||'{}'):null;
  const prevSummary=prevChecks?.portal_summary||null;
  const currentSummary=normalizePortalSummary(summary);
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
  const snapshotId=uid();
  const savedTime=now();
  const evidence_ref=bytes?uid()+ext:null;
  const target=bytes?path.join(DIR,'evidence',evidence_ref):null;
  if(target)fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
  try{
    tx(()=>{
      // The quota is measured inside the write transaction so two imports that
      // interleave around the awaits above cannot both pass a stale total.
      if(bytes){
        const used=totalEvidenceBytes(p.id);
        if(used+bytes.length>EVIDENCE_QUOTA_BYTES)throw err(409,`Evidence storage is full (${evidenceSize(used)} of ${evidenceSize(EVIDENCE_QUOTA_BYTES)} used)`);
      }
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
  let parsed;
  try { parsed=scheduleInput(input) } catch (e) { throw err(400,e?.message||'Invalid school schedule.') }
  const courses=parsed.courses, summary=parsed.summary;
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
    const currentSummary=normalizePortalSummary(summary);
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
    summary,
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
  if(!consentGranted(p.id,'coursework'))throw err(403,'Grant coursework consent in Profile & Settings before saving a draft','consent_required');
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
    ...workspaceView({curriculum:curriculumFor(),claimed,verified,practice:moduleStates(p.id),checkpoints,drafts,courseId,history,now:Date.now(),staleDays:staleCopyDays(process.env)})});
}
if(req.method==='POST'&&pathname==='/api/import/preview'){const b=await body(req,160000);return json(res,200,parseCSV(b.csv))}
if(req.method==='POST'&&pathname==='/api/import/stage'){const p=requirePlayer(u),b=await body(req,160000),parsed=parseCSV(b.csv),records=[];const seen=new Set(all("SELECT course_id||'|'||status||'|'||COALESCE(grade,'') AS k FROM evidence WHERE player_id=? AND source='portal_export' AND state='pending'",p.id).map(r=>r.k));let duplicates=0;for(const r of parsed.matched){const status=r.status.toLowerCase().replaceAll(' ','_');if(!['completed','in_progress'].includes(status))continue;const key=r.course_id+'|'+status+'|'+r.grade;if(seen.has(key)){duplicates++;continue}seen.add(key);records.push(saveEvidence(p.id,{course_id:r.course_id,status,grade:r.grade,source:'portal_export'}))}return json(res,201,{records,duplicates,unknown:parsed.unknown,note:'Metadata-only CSV. Completed rows require separate original evidence attachment before manual acceptance.'})}
if(req.method==='GET'&&pathname==='/api/proof'){requireMaster(u);const p=requirePlayer(u);return json(res,200,proofPortfolio(p.id))}
if(req.method==='POST'&&pathname==='/api/evidence'){const p=requirePlayer(u),b=await body(req);await scanUpload(b.file);const saved=saveEvidence(p.id,b);const courseId=one('SELECT course_id FROM evidence WHERE id=?',saved.id)?.course_id||'';const prior=one(`SELECT a.verdict,a.grade,a.flags,a.notes,a.created FROM evidence_audits a JOIN evidence e ON e.id=a.evidence_id WHERE a.player_id=? AND e.course_id=? AND a.evidence_id!=? ORDER BY e.created DESC LIMIT 1`,p.id,courseId,saved.id);let priorAudit=null;if(prior&&prior.verdict!=='accept_recommended'){let flags=[],flagsError=false;try{const f=JSON.parse(prior.flags);if(Array.isArray(f))flags=f;else flagsError=true}catch{flagsError=true}priorAudit={verdict:prior.verdict,grade:prior.grade,flags,flagsError,notes:prior.notes||'',created:prior.created}}return json(res,201,{...saved,priorAudit})}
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
if(req.method==='POST'&&pathname==='/api/rewards/name'){requireMaster(u);const b=await body(req);const id=String(b.id||'');const name=String(b.name||'').trim();if(!REWARD_PRICE_POINTS.some(r=>r.id===id))throw err(400,'Unknown reward');if(name.length<2||name.length>40)throw err(400,'Reward name must be 2-40 characters');return tx(()=>{run('INSERT INTO reward_names(reward_id,name,updated_at) VALUES(?,?,?) ON CONFLICT(reward_id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at',id,name,now());return json(res,200,{ok:true,id,name})})}
if(req.method==='POST'&&pathname==='/api/electives/map'){requireMaster(u);const b=await body(req);const placeholder=String(b.placeholder||'');const title=String(b.title||'').trim().slice(0,80);if(!courseMap.has(placeholder)||!isElectivePlaceholder(placeholder))throw err(400,'Unknown elective allocation');if(title.length<2)throw err(400,'Name the actual elective course');return tx(()=>{run('INSERT INTO elective_maps(placeholder_id,title,mapped_at) VALUES(?,?,?) ON CONFLICT(placeholder_id) DO UPDATE SET title=excluded.title,mapped_at=excluded.mapped_at',placeholder,title,now());for(const row of all("SELECT id,player_id FROM evidence WHERE course_id=? AND state='pending'",placeholder))try{auditEvidenceRow(row.id,row.player_id)}catch{}const p=getPlayer(u);if(p)notifyPlayer(p.id,'system',{title:'Elective mapped',body:`${courseMap.get(placeholder)?.name||placeholder} is now recorded as ${title}. Evidence for it can be reviewed.`,tone:'info',action:'import'});return json(res,200,{ok:true,placeholder,title,curriculum:curriculumFor()})})}
if(req.method==='POST'&&pathname==='/api/evidence/review'){requireMaster(u);const b=await body(req),p=requirePlayer(u);return tx(()=>{const e=one('SELECT * FROM evidence WHERE id=? AND player_id=?',b.id,p.id);if(!e||e.state!=='pending')throw err(409,'Evidence not pending');if(!['accept','reject'].includes(b.decision))throw err(400,'Invalid decision');if(b.decision==='accept'&&(!e.filename||e.status!=='completed'))throw err(409,'Completion requires original attached evidence and completed status');if(b.decision==='accept'&&isElectivePlaceholder(e.course_id)&&!electiveMaps()[e.course_id])throw err(409,'Map this elective allocation to the actual course she took before awarding its credit');if(b.decision==='accept'){const bytes=verifyEvidence(e);if(e.filename.endsWith('.pdf')){const verdict=pdfVerdict(bytes);if(!verdict.ok){console.log(JSON.stringify({event:'evidence_pdf_rejected',reason:verdict.reason,detail:verdict.detail,bytes:bytes.length}));throw err(409,'Stored evidence failed verification')}}}run('UPDATE evidence SET state=?,reviewer=?,reviewed_at=? WHERE id=?',b.decision==='accept'?'accepted':'rejected',u.username,now(),e.id);let xp=0,firstAward=false;if(b.decision==='accept'){
run('INSERT INTO official VALUES(?,?,?,?) ON CONFLICT(player_id,course_id) DO UPDATE SET evidence_id=excluded.evidence_id,reviewed_at=excluded.reviewed_at',p.id,e.course_id,e.id,now());const prior=one('SELECT 1 FROM course_xp WHERE player_id=? AND course_id=?',p.id,e.course_id);if(!prior){run('INSERT INTO course_xp VALUES(?,?)',p.id,e.course_id);activity(p.id,'course',e.course_id,250,0,weekId());xp=250;firstAward=true}
// Awarding credit changes what the pre-screen should say about every other pending row
// for this course, so refresh them while still inside the transaction.
for(const row of all("SELECT id,player_id FROM evidence WHERE course_id=? AND state='pending'",e.course_id))try{auditEvidenceRow(row.id,row.player_id)}catch{}}
let spins=0;if(b.decision==='accept'){if(firstAward)spins=casinoGrantSpins(p.id,15);notifyPlayer(p.id,'evidence-accepted',{course:courseName(e.course_id),xp,key:e.course_id})}else notifyPlayer(p.id,'evidence-rejected',{course:courseName(e.course_id)});return json(res,200,{ok:true,xp,spins,method:'manual review; not independently USCI authenticated'})})}
if(req.method==='POST'&&pathname==='/api/milestone'){requireMaster(u);const p=requirePlayer(u),b=await body(req),m=milestones.find(m=>m.id===b.id);if(!m)throw err(400,'Unknown milestone');return tx(()=>{const a=account(p.id);if(m.courses&&a.verified.length<m.courses||m.credits&&a.credits<m.credits)throw err(409,'Milestone not eligible');if(a.milestoneReserveCents<m.cents)throw err(409,'Milestone pool not yet funded');if(one('SELECT 1 FROM milestone_claims WHERE player_id=? AND milestone_id=?',p.id,m.id))throw err(409,'Milestone already claimed');run('INSERT INTO milestone_claims VALUES(?,?)',p.id,m.id);run('INSERT INTO claims VALUES(?,?,?,?,?,?,?)',uid(),p.id,'milestone:'+m.id,0,m.cents,0,now());ledger(p.id,'milestone',0,m.cents,m.name);notifyPlayer(p.id,'milestone-reached',{name:m.name,cents:m.cents});json(res,201,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/fulfill'){requireMaster(u);const p=requirePlayer(u),b=await body(req);return tx(()=>{if(one("SELECT 1 FROM claims WHERE id=? AND player_id=? AND reward_id='birthday-wish-2026' AND NOT EXISTS(SELECT 1 FROM birthday_wishes WHERE claim_id=claims.id)",b.id,p.id))throw err(409,'Tay needs to choose her birthday wish before it can be fulfilled');const r=run('UPDATE claims SET fulfilled=1 WHERE id=? AND player_id=? AND fulfilled=0',b.id,p.id);if(!r.changes)throw err(404,'Pending claim not found');const claim=one('SELECT reward_id FROM claims WHERE id=? AND player_id=?',b.id,p.id);notifyPlayer(p.id,'reward-fulfilled',{name:rewardsList().find(x=>x.id===claim?.reward_id)?.name||'Your reward'});return json(res,200,{ok:true})})}
if(req.method==='POST'&&pathname==='/api/study/ask')return askEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/explain')return explainEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/quiz')return quizEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/quiz/score')return quizScore(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/chat')return chatEllie(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/notes')return saveNote(u,res,await body(req));
if(req.method==='POST'&&pathname==='/api/study/notes/delete')return deleteNote(u,res,await body(req));
if((req.method==='POST'||req.method==='GET')&&pathname==='/api/companion')return companionEllie(u,res,req.method==='POST'?await body(req):{},req);
throw err(404,'Endpoint not found')}
if(req.method==='GET'&&pathname==='/'){const wantsWeb=new URL(req.url,'http://x').searchParams.has('web')||(req.headers.cookie||'').includes('dq_web=1');if(wantsWeb)res.setHeader('Set-Cookie','dq_web=1; Path=/; Max-Age=31536000; SameSite=Lax');return serveFile(req,res,path.join(ROOT,'public',wantsWeb?'index.html':'landing.html'),'text/html; charset=utf-8',{headers:{'Content-Security-Policy':CSP}})}
// Both manifest URLs are public aliases of the same file, so an older install link cannot
// drift from the manifest the app actually ships.
if(req.method==='GET'&&/^\/manifest\.(?:webmanifest|json)$/.test(pathname))return serveFile(req,res,path.join(ROOT,'public','manifest.webmanifest'),'application/manifest+json; charset=utf-8',{headers:{'Content-Security-Policy':"default-src 'none'"}});
if(req.method==='GET'&&(pathname==='/privacy'||pathname==='/terms'))return serveFile(req,res,path.join(ROOT,'public',pathname.slice(1)+'.html'),'text/html; charset=utf-8',{headers:{'Content-Security-Policy':CSP}});
if(req.method==='GET'&&pathname==='/ios')return serveFile(req,res,path.join(ROOT,'public','ios.html'),'text/html; charset=utf-8',{headers:{'Content-Security-Policy':CSP}});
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
  return serveFile(req,res,file,'text/html; charset=utf-8',{headers:{'Content-Security-Policy':CSP}});
}
if(req.method==='GET'&&pathname==='/lock/sw.js'){
  const file=path.join(ROOT,'public','lock','sw.js');
  return serveFile(req,res,file,'text/javascript; charset=utf-8',{headers:{'Service-Worker-Allowed':'/lock/','Content-Security-Policy':CSP}});
}
if(req.method==='GET'&&/^\/lock\/[\w.-]+\.(?:js|css|png|webmanifest)$/.test(pathname)){
  const file=path.join(ROOT,'public',pathname.slice(1));
  const mime=pathname.endsWith('.png')?'image/png':pathname.endsWith('.css')?'text/css; charset=utf-8':pathname.endsWith('.webmanifest')?'application/manifest+json; charset=utf-8':'text/javascript; charset=utf-8';
  return serveFile(req,res,file,mime,{headers:{'Content-Security-Policy':CSP}});
}
if(req.method==='GET'&&(pathname==='/app.js'||pathname==='/arcade.js'||pathname==='/usci-schedule.js'||pathname==='/usci-verify.js'||pathname==='/landing.js'||pathname==='/intro.js'||pathname==='/icons.js'||pathname==='/birthday.js'||pathname==='/newyear.js'||pathname==='/notifications.js'||pathname==='/sw.js'||pathname==='/style.css'||pathname==='/favicon.png'||pathname==='/apple-touch-icon.png'||pathname==='/icon-192.png'||pathname==='/icon-512.png'||pathname.startsWith('/fonts/')||pathname.startsWith('/apk/')||pathname.startsWith('/art/'))){
  const safe=pathname.slice(1);
  if(safe.startsWith('fonts/')&&!/^fonts\/[\w.-]+\.woff2$/.test(safe)||safe.startsWith('apk/')&&!/^apk\/[\w.-]+\.apk$/.test(safe)||safe.startsWith('art/')&&!/^art\/[a-z0-9-]+\.(?:svg|webp)$/.test(safe)){res.writeHead(404,{'Content-Type':'text/plain'});return res.end('not found')}
  const file=path.join(safe.startsWith('apk/')?APK_DIR:path.join(ROOT,'public'),safe.startsWith('apk/')?safe.slice(4):safe);
  const mime=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.svg')?'image/svg+xml; charset=utf-8':file.endsWith('.webp')?'image/webp':file.endsWith('.png')?'image/png':file.endsWith('.woff2')?'font/woff2':file.endsWith('.apk')?'application/vnd.android.package-archive':(file.endsWith('.json')||file.endsWith('.webmanifest'))?'application/manifest+json; charset=utf-8':'text/css; charset=utf-8';
  return serveFile(req,res,file,mime,{cache:safe.startsWith('apk/')?'no-store':'no-cache',headers:{'Content-Security-Policy':CSP}});
}
throw err(404,'Not found')})().catch(e=>{const status=e.status||(e.code==='ERR_SQLITE_ERROR'&&[2067,1555].includes(e.errcode)?409:500);const errorId=status>=500?observability.capture(req,status,e):null;if(status>=500)console.error(errorId||'',e);if(!res.headersSent){if(errorId)res.setHeader('X-DQ-Error-Id',errorId);if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));json(res,status,{error:status>=500?'Internal server error':e.message,...(e.apiCode?{code:e.apiCode}:{}),...(errorId?{errorId}:{})})}})}
// Every response is counted with its latency, and a 5xx is recorded with a short id that the
// handler puts on the response, so a reported error maps to a stack without a tracker.
const httpServer=http.createServer((req,res)=>{const started=performance.now();res.on('finish',()=>observability.record(res.statusCode,performance.now()-started));route(req,res)});
if(process.env.DQ_TEST!=='1')httpServer.listen(PORT,HOST,()=>console.log(`Diploma Quest v3 http://${HOST}:${PORT}`));
export {route,db,parseCSV,weekId,account,regularEarn,dailyQuestFor,dailyQuestProgress,ROOT};

