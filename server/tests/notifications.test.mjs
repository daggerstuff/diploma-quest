import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
import {CHEER_LINES,notificationCopy,notificationView,quietDeliverAfter} from '../notifications.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test('notification copy is server-owned, toned and bounded',()=>{
  const funded=notificationCopy('week-funded',{cents:2500});
  assert.equal(funded.tone,'good');
  assert.equal(funded.action,'quests');
  assert.match(funded.title,/vault/i);
  assert.match(funded.body,/\$25/);
  assert.doesNotMatch(funded.body,/\$25\.00/,'whole dollars stay short');
  const rejected=notificationCopy('evidence-rejected',{course:'US History'});
  assert.equal(rejected.tone,'warn');
  assert.match(rejected.body,/US History/);
  assert.equal(rejected.action,'import');
  assert.equal(notificationCopy('unknown-kind'),null);
  const redeemed=notificationCopy('reward-redeemed',{reward:'Movie night'});
  assert.equal(redeemed.action,'claims','a redemption note lands on the claims surface');
  assert.equal(notificationCopy('birthday-claimed',{tier:'gold'}).action,'claims');
  const custom=notificationCopy('system',{title:'x'.repeat(200),body:'y'.repeat(400)});
  assert.equal(custom.title.length,80);
  assert.equal(custom.body.length,240);
  assert.equal(custom.tone,'info');
  // A coalesced burst is one sentence with a count, not a stack of identical rows.
  const burst=notificationCopy('evidence-rejected',{course:'US History',count:3});
  assert.match(burst.body,/^3 records need another look/);
  assert.equal(burst.title,notificationCopy('evidence-rejected',{course:'US History'}).title,'the heading stays the same');
  assert.equal(notificationCopy('week-funded',{cents:2500,count:2}).body,notificationCopy('week-funded',{cents:2500}).body,'a kind with no burst copy keeps its body');
  assert.equal(notificationCopy('evidence-accepted',{course:'US History',count:2,distinct:1}).body,'1 course is in your official ledger.','a repeat acceptance is still one course');
  assert.equal(notificationCopy('evidence-accepted',{course:'US History',count:3,distinct:2}).body,'2 courses are in your official ledger.');
  assert.deepEqual(notificationView({id:'a',kind:'system',title:'t',body:'b',tone:'info',action:null,created:'2026-01-01T00:00:00.000Z',read_at:'2026-01-02T00:00:00.000Z'}),{id:'a',kind:'system',title:'t',body:'b',tone:'info',action:null,created:'2026-01-01T00:00:00.000Z',read:true,readAt:'2026-01-02T00:00:00.000Z'});
});

// The window is pure: a fixed instant in, the release instant out, so the policy can be
// pinned without depending on the hour the suite happens to run.
const nyWall=iso=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));
test('quiet hours resolve to 07:00 New York on the correct day',()=>{
  // 02:00 EST on Dec 1 (07:00Z) is the small hours: the morning that is still ahead.
  assert.equal(nyWall(quietDeliverAfter(new Date('2026-12-01T07:00:00Z'))),'07:00');
  assert.equal(quietDeliverAfter(new Date('2026-12-01T07:00:00Z')),'2026-12-01T12:00:00.000Z');
  // 00:30 EST on Dec 2 is still the small hours of the 2nd.
  assert.equal(quietDeliverAfter(new Date('2026-12-02T05:30:00Z')),'2026-12-02T12:00:00.000Z');
  // 23:00 EST on Dec 1 (04:00Z on the 2nd) waits for the next morning.
  assert.equal(quietDeliverAfter(new Date('2026-12-02T04:00:00Z')),'2026-12-02T12:00:00.000Z');
  // 22:00 EST on Dec 1 is the evening half: tomorrow morning is the 2nd.
  assert.equal(quietDeliverAfter(new Date('2026-12-02T03:00:00Z')),'2026-12-02T12:00:00.000Z');
  // Midday is outside the window, and equal ends disable it entirely.
  assert.equal(quietDeliverAfter(new Date('2026-12-01T17:00:00Z')),null);
  assert.equal(quietDeliverAfter(new Date('2026-12-01T07:00:00Z'),0,0),null);
  // A window inside one day ends later the same day.
  assert.equal(quietDeliverAfter(new Date('2026-12-01T18:30:00Z'),780,840),'2026-12-01T19:00:00.000Z');
});

test('the notification inbox stays in sync across devices',async t=>{
  // Quiet hours would hold the notes this test inspects; the window is exercised on its own below.
  const srv=await startServer(t,{prefix:'dq-notes-',env:{DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {base}=srv;
  const jars={master:'',playerA:'',playerB:''};
  async function req(method,path,payload,who='master'){
    const r=await fetch(base+'/api/'+path,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(jars[who]?{Cookie:jars[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)jars[who]=set.split(';')[0];
    const text=await r.text();
    let body=null;try{body=JSON.parse(text)}catch{body=text}
    return {status:r.status,body};
  }
  const asset=await fetch(base+'/notifications.js');
  assert.equal(asset.status,200,'the web notification module is served');
  assert.match(asset.headers.get('content-type'),/text\/javascript/);
  assert.match(await asset.text(),/createNotificationCenter/);

  assert.equal((await req('GET','notifications',undefined,'playerA')).status,401,'the inbox requires a session');
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tay',username:'tay',password:'player-strong-password'},'playerA')).status,201);
  assert.equal((await req('POST','onboarding/complete',{},'playerA')).status,200);

  // A second device for the same account: the session is the only difference.
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'tay',password:'player-strong-password'})});
  assert.equal(login.status,200);
  jars.playerB=login.headers.get('set-cookie').split(';')[0];
  assert.notEqual(jars.playerB,jars.playerA);

  const boot=(await req('GET','bootstrap',undefined,'playerA')).body;
  assert.ok(boot.notifications,'bootstrap carries the inbox for the first paint');
  assert.deepEqual(boot.notifications.items,[]);
  assert.equal(boot.notifications.unread,0);

  // Funding is a master action that changes the player's week: one note, no receipt spam.
  assert.equal((await req('POST','fund',{})).status,201);
  const inbox=(await req('GET','notifications',undefined,'playerA')).body;
  assert.equal(inbox.items.length,1);
  assert.equal(inbox.items[0].kind,'week-funded');
  assert.equal(inbox.items[0].tone,'good');
  assert.equal(inbox.items[0].read,false);
  assert.equal(inbox.unread,1);
  assert.match(inbox.items[0].body,/\$25/);
  assert.equal((await req('GET','notifications',undefined,'master')).body.items.length,0,'the inbox is per account');

  // Reading is account-wide: device B sees device A's read.
  const read=await req('POST','notifications/read',{ids:[inbox.items[0].id]},'playerA');
  assert.equal(read.status,200);
  assert.equal(read.body.unread,0);
  assert.equal(read.body.items[0].read,true);
  assert.equal((await req('GET','notifications',undefined,'playerB')).body.unread,0);
  assert.equal((await req('POST','notifications/read',{ids:['does-not-exist']},'playerA')).status,200,'an unknown id is harmless');

  // A master review decision reaches the player, and dismissing it hides it everywhere.
  const evidence=await req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_export',grade:'90'},'playerA');
  assert.equal(evidence.status,201);
  assert.equal((await req('POST','evidence/review',{id:evidence.body.id,decision:'reject'})).status,200);
  const flagged=(await req('GET','notifications',undefined,'playerA')).body;
  assert.equal(flagged.items.length,2,'a read note stays in the panel until it is dismissed');
  assert.equal(flagged.items[0].kind,'evidence-rejected');
  assert.equal(flagged.items[0].tone,'warn');
  assert.match(flagged.items[0].body,/Strategies for Academic Success/);
  assert.equal(flagged.unread,1);
  const dismissed=await req('POST','notifications/dismiss',{id:flagged.items[0].id},'playerA');
  assert.equal(dismissed.status,200);
  assert.equal(dismissed.body.items.length,1);
  assert.equal(dismissed.body.items[0].kind,'week-funded','dismissing one note keeps the rest');
  assert.equal((await req('GET','notifications',undefined,'playerB')).body.items.length,1);
  assert.equal((await req('POST','notifications/dismiss',{ids:[]},'playerA')).status,400,'dismiss needs an id');

  // Clearing on one device clears it for every device, including notes it has not seen.
  assert.equal((await req('POST','notifications/clear',{},'playerB')).status,200);
  const afterClear=(await req('GET','notifications',undefined,'playerA')).body;
  assert.deepEqual(afterClear.items,[]);
  assert.equal(afterClear.unread,0);
  assert.ok(afterClear.clearedAt,'the clear watermark is persisted for the account');

  // The watermark cannot swallow notes that arrive afterwards.
  await sleep(5);
  const second=await req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_export',grade:'88'},'playerA');
  assert.equal(second.status,201);
  assert.equal((await req('POST','evidence/review',{id:second.body.id,decision:'reject'})).status,200);
  const fresh=(await req('GET','notifications',undefined,'playerA')).body;
  assert.equal(fresh.items.length,1,'a note created after the clear still arrives');
  assert.equal(fresh.unread,1);

  // The stream hands the same payload to the web/PWA panel as its first frame.
  const controller=new AbortController();
  const stream=await fetch(base+'/api/notifications/stream',{headers:{Cookie:jars.playerA},signal:controller.signal});
  assert.equal(stream.status,200);
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  const reader=stream.body.getReader();
  const first=Buffer.from((await reader.read()).value).toString('utf8');
  assert.match(first,/event: notifications/);
  assert.match(first,/evidence-rejected/);
  controller.abort();
  try{await reader.cancel()}catch{}

  // Signing out ends the delivery, not just the login: the stream opened by that
  // session is closed, and the same account's other live session keeps receiving.
  const streamA=await fetch(base+'/api/notifications/stream',{headers:{Cookie:jars.playerA},signal:new AbortController().signal});
  const streamB=await fetch(base+'/api/notifications/stream',{headers:{Cookie:jars.playerB},signal:new AbortController().signal});
  const readA=streamA.body.getReader(),readB=streamB.body.getReader();
  const text=chunk=>Buffer.from(chunk.value||[]).toString('utf8');
  assert.match(text(await readA.read()),/event: notifications/, 'the panel gets its first frame on connect');
  assert.match(text(await readB.read()),/event: notifications/, 'both sessions start with a snapshot');
  assert.equal((await req('POST','logout',{},'playerA')).status,200);
  const third=await req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_export',grade:'91'},'playerB');
  assert.equal(third.status,201);
  assert.equal((await req('POST','evidence/review',{id:third.body.id,decision:'reject'})).status,200);
  const live=await readB.read();
  assert.match(text(live),/evidence-rejected/,'a signed-in session still receives the note');
  const revoked=await readA.read();
  assert.equal(revoked.done,true,'the revoked session is disconnected instead of reading on');
});

test('quiet hours hold notes, a burst coalesces, and an opt-out silences one kind only',async t=>{
  // A window that contains the moment the test runs, so the result does not depend on the
  // hour: it starts now and ends two hours later, wrapping past midnight if it must.
  const nyMinute=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).reduce((a,x)=>(a[x.type]=x.value,a),{});return Number(p.hour)*60+Number(p.minute)};
  const quietStart=nyMinute(),quietEnd=(quietStart+120)%1440;
  const endLabel=`${String(Math.floor(quietEnd/60)).padStart(2,'0')}:${String(quietEnd%60).padStart(2,'0')}`;
  const logs=[];
  const srv=await startServer(t,{prefix:'dq-notes-quiet-',env:{DQ_TEST:'0',DQ_QUIET_START:String(quietStart),DQ_QUIET_END:String(quietEnd)},onOutput:(s,which)=>{if(which==='stdout')logs.push(s)}});
  const {tmp,base}=srv;
  const jars={master:'',player:''};
  async function req(method,path,payload,who='master'){
    const r=await fetch(base+'/api/'+path,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(jars[who]?{Cookie:jars[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)jars[who]=set.split(';')[0];
    const text=await r.text();
    let parsed=null;try{parsed=JSON.parse(text)}catch{parsed=text}
    return {status:r.status,body:parsed};
  }
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tay',username:'tay',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','onboarding/complete',{},'player')).status,200);

  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(tmp,'quest.sqlite'),{readOnly:true});
  t.after(()=>db.close());

  // Opting out silences one kind without silencing the event behind it.
  const prefs=await req('POST','notifications/prefs',{kind:'week-funded',enabled:false},'player');
  assert.equal(prefs.status,200);
  assert.equal(prefs.body.prefs['week-funded'],false);
  assert.equal(prefs.body.prefs['evidence-rejected'],true,'the rest stay on');
  assert.equal((await req('POST','notifications/prefs',{kind:'nope'},'player')).status,400,'only known kinds can be set');
  assert.equal((await req('POST','fund',{})).status,201,'the funding still happens');
  assert.equal((await req('POST','fund',{})).status,409,'and only once');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind='week-funded'").get().n,0,'a muted kind writes no note');

  // Two rejections inside the hour are one note that counts them, held until morning.
  for(const grade of ['90','88']){
    const evidence=await req('POST','evidence',{course_id:'HS002',status:'completed',source:'portal_export',grade},'player');
    assert.equal(evidence.status,201);
    assert.equal((await req('POST','evidence/review',{id:evidence.body.id,decision:'reject'})).status,200);
  }
  // The route answers before its transaction commits, so under a loaded runner the second
  // review can land a moment after the first response. Poll briefly rather than assuming
  // the write is visible the instant the HTTP reply arrives.
  const readRejected=()=>db.prepare("SELECT body,deliver_after,event_count FROM notifications WHERE kind='evidence-rejected'").all();
  let rejected=readRejected();
  for(let i=0;i<40&&(rejected.length!==1||rejected[0].event_count!==2);i++){
    await sleep(50);
    rejected=readRejected();
  }
  assert.equal(rejected.length,1,`a burst is one row (got ${JSON.stringify(rejected)})`);
  assert.equal(rejected[0].event_count,2);
  assert.match(rejected[0].body,/^2 records need another look/);
  const held=(await req('GET','notifications',undefined,'player')).body;
  assert.deepEqual(held.items,[],'a held note does not reach any client');
  assert.equal(held.unread,0);
  assert.ok(Date.parse(rejected[0].deliver_after)>Date.now(),'it waits for a later instant');
  const ny=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(rejected[0].deliver_after));
  assert.equal(ny,endLabel,'the held note is released at the configured end of the window');

  // The counters describe use without naming a course or a note.
  await sleep(20);
  const log=logs.join('');
  assert.match(log,/"event":"quest_note_produced"/);
  assert.match(log,/"event":"quest_note_coalesced"/);
  assert.doesNotMatch(log,/Strategies for Academic Success/,'no title or body reaches the log');
  assert.doesNotMatch(log,/official ledger/);
});

test('master cheer: finishing a session prompts the master, one tap sends a prewritten line',async t=>{
  const srv=await startServer(t,{prefix:'dq-cheer-',env:{DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const jars={master:'',player:''};
  async function req(method,path,payload,who='master'){
    const r=await fetch(base+'/api/'+path,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(jars[who]?{Cookie:jars[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)jars[who]=set.split(';')[0];
    const text=await r.text();
    let parsed=null;try{parsed=JSON.parse(text)}catch{parsed=text}
    return {status:r.status,body:parsed};
  }
  function backdate(minutes){const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));db.exec('PRAGMA busy_timeout=5000');db.prepare('UPDATE focus_sessions SET started=?, ends_at=?').run(new Date(Date.now()-minutes*60000).toISOString(),new Date(Date.now()-1000).toISOString());db.close()}
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tay',username:'tay',password:'player-strong-password'},'player')).status,201);
  assert.equal((await req('POST','onboarding/complete',{},'player')).status,200);

  assert.equal((await req('POST','cheer',{},'player')).status,403,'only the Game Master sends cheers');

  const start=await req('POST','focus/start',{preset:'sprint'},'player');
  assert.equal(start.status,201);
  backdate(15);
  assert.equal((await req('POST','focus/complete',{sessionId:start.body.sessionId},'player')).status,201);
  const masterInbox=(await req('GET','notifications',undefined,'master')).body;
  const prompt=masterInbox.items.find(i=>i.kind==='session-cheer');
  assert.ok(prompt,'the master is told the session is in the books');
  assert.equal(prompt.tone,'good');
  assert.equal(prompt.action,'master','the note routes to the Game Master screen');
  assert.equal(prompt.title,'Tay finished a session');
  assert.equal(prompt.body,'A 15-minute session is in the books. Send a cheer?');

  // Both new kinds sit in the prefs list, so opt-out works for them like every other kind.
  const prefs=(await req('GET','bootstrap',undefined,'player')).body.notifications.prefs;
  assert.equal(prefs['session-cheer'],true);
  assert.equal(prefs['cheer'],true);
  assert.equal((await req('POST','notifications/prefs',{kind:'cheer',enabled:false},'player')).status,200,'a new kind can be muted');
  // A muted kind is dropped server-side: the tap still lands for the master, but no
  // note - and no coalesced row - ever reaches the player inbox.
  const quietInbox=(await req('GET','notifications',undefined,'player')).body;
  const muted=await req('POST','cheer',{});
  assert.equal(muted.status,201,'the tap still lands while the player has the kind muted');
  const mutedInbox=(await req('GET','notifications',undefined,'player')).body;
  assert.equal(mutedInbox.items.some(i=>i.kind==='cheer'),false,'a muted cheer never reaches the player inbox');
  assert.equal(mutedInbox.items.length,quietInbox.items.length,'the muted cheer adds no note and no coalesced row');
  assert.equal((await req('POST','notifications/prefs',{kind:'cheer',enabled:true},'player')).status,200,'re-enabling the kind restores delivery');

  const first=await req('POST','cheer',{});
  assert.equal(first.status,201);
  assert.ok(CHEER_LINES.includes(first.body.line),'the line is one of the prewritten set');
  assert.equal(first.body.line,CHEER_LINES[0],'the first tap is the first line');
  const playerInbox=(await req('GET','notifications',undefined,'player')).body;
  const note=playerInbox.items.find(i=>i.kind==='cheer');
  assert.ok(note,'the player inbox carries the cheer');
  assert.equal(note.title,'A cheer from the Game Master');
  assert.equal(note.body,CHEER_LINES[0],'the note body is the prewritten line, not free text');
  assert.equal(note.tone,'celebrate');
  assert.equal(note.action,'quests');

  assert.equal((await req('POST','cheer',{line:'custom free text'})).status,400,'posted lines are refused');
  assert.equal((await req('POST','cheer',{text:'free text'})).status,400,'posted text is refused');
  const second=await req('POST','cheer',{});
  assert.equal(second.status,201);
  assert.equal(second.body.line,CHEER_LINES[1],'cheers rotate through the prewritten set');
});
