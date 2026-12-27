import {NOTIFICATION_KINDS,notificationCopy,notificationView,quietDeliverAfter} from './notifications.mjs';

// The server-owned inbox: one row per account, a per-user clear watermark, quiet hours and
// the SSE fan-out. The route chain passes the database, clock and cookie hash in once; copy
// and the client view stay in notifications.mjs.
export function createNotificationService({one,all,run,uid,now,hash}){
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
  // A burst counts events; when the caller names its subject (vars.key, e.g. a course id) the
  // copy can count distinct subjects instead, so accepting the same course twice is one course.
  const subject=typeof vars.key==='string'?vars.key:'';
  const existing=one('SELECT * FROM notifications WHERE user_id=? AND kind=? AND dismissed_at IS NULL AND (created>=? OR deliver_after>?) ORDER BY created DESC LIMIT 1',userId,kind,since,at);
  if(existing){
    const count=(existing.event_count||1)+1;
    // Subject history only exists for rows written since event_keys landed; a legacy row keeps
    // falling back to counting events instead of claiming a distinct count it never tracked.
    let keys=null;try{keys=JSON.parse(existing.event_keys||'null')}catch{keys=null}
    const tracked=Array.isArray(keys);
    if(tracked&&subject&&!keys.includes(subject))keys.push(subject);
    const distinct=tracked&&keys.length?keys.length:undefined;
    const copy=notificationCopy(kind,{...vars,count,...(distinct?{distinct}:{})});
    if(!copy)return null;
    run('UPDATE notifications SET title=?,body=?,tone=?,action=?,event_count=?,event_keys=?,read_at=NULL WHERE id=?',copy.title,copy.body,copy.tone,copy.action,count,keys?JSON.stringify(keys):null,existing.id);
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
  // streak-at-risk is exempt: quiet hours would hold it past the midnight it warns about.
  const deliverAfter=kind==='streak-at-risk'?null:quietDeliverAfter(new Date(at),QUIET_START,QUIET_END);
  run('INSERT INTO notifications(id,user_id,kind,title,body,tone,action,created,deliver_after,event_count,event_keys) VALUES(?,?,?,?,?,?,?,?,?,1,?)',id,userId,kind,copy.title,copy.body,copy.tone,copy.action,at,deliverAfter,subject?JSON.stringify([subject]):null);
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
  return {notificationsPayload,notificationsSummary,notificationIds,markNotificationsRead,dismissNotifications,clearNotifications,openNotificationStream,revokeNotificationStreams,notifyPlayer,notifyMaster};
}
