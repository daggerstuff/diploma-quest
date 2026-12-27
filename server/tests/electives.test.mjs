import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT,waitFor} from './testkit.mjs';

// Elective placeholders (ELEC, FTXXX-*) carry credit but no course of their own. The Game
// Master maps the placeholder to the real elective the learner took before its evidence can
// be accepted, so the 24-credit diploma stays reachable without awarding generic credit.
test('elective placeholders: mapped before credit, paid once, and the note counts courses',async t=>{
  const srv=await startServer(t,{prefix:'dq-electives-'});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];return {status:r.status,body:await r.json()};
  }
  const notes=()=>{const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');const rows=d.prepare("SELECT body,event_count,event_keys FROM notifications WHERE kind='evidence-accepted' ORDER BY created DESC").all();d.close();return rows};
  const icon=name=>fs.readFileSync(path.join(ROOT,'public',name)).toString('base64');
  const iconA=icon('icon-192.png'),iconB=icon('icon-512.png'),iconC=icon('apple-touch-icon.png');
  const upload=(course,file)=>req('POST','evidence',{course_id:course,status:'completed',grade:'90%',source:'portal_screenshot',file},'player');

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);

  // The placeholder is refused until the Game Master names the real elective.
  const elective=await upload('ELEC',iconA);
  assert.equal(elective.status,201);
  const blocked=await req('POST','evidence/review',{id:elective.body.id,decision:'accept'},'master');
  assert.equal(blocked.status,409);
  assert.match(blocked.body.error,/Map this elective/);

  // Only the Game Master maps, and only a real placeholder with a real name.
  assert.equal((await req('POST','electives/map',{placeholder:'ELEC',title:'Art Appreciation'},'player')).status,403);
  assert.equal((await req('POST','electives/map',{placeholder:'HS002',title:'Not an elective'},'master')).status,400);
  assert.equal((await req('POST','electives/map',{placeholder:'ELEC',title:' '},'master')).status,400);
  const mapped=await req('POST','electives/map',{placeholder:'ELEC',title:'Art Appreciation'},'master');
  assert.equal(mapped.status,200);
  assert.equal(mapped.body.title,'Art Appreciation');
  const boot=(await req('GET','bootstrap',undefined,'player')).body;
  const elec=boot.curriculum.find(c=>c.id==='ELEC');
  assert.equal(elec.name,'Art Appreciation','every client sees the mapped elective name');
  assert.equal(elec.credits,4.5,'the mapped elective keeps its credits');

  // Accepting it now awards the credit and the first-time reward.
  const accepted=await req('POST','evidence/review',{id:elective.body.id,decision:'accept'},'master');
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));
  assert.equal(accepted.body.xp,250);
  assert.equal(accepted.body.spins,15);
  let state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.player.credits,4.5);
  assert.deepEqual(state.player.verified,['ELEC']);
  assert.match(state.evidence.find(e=>e.id===elective.body.id).audit_notes,/Art Appreciation/,'the audit note uses the mapped elective title');
  assert.equal(state.album.stamps.find(s=>s.courseId==='ELEC').name,'Art Appreciation','the album stamp uses the mapped elective title');
  const master=(await req('GET','state',undefined,'master')).body;
  assert.equal(master.proof.courses.find(c=>c.courseId==='ELEC').name,'Art Appreciation','the master proof portfolio uses the mapped elective title');
  const firstNote=await waitFor(()=>notes().find(r=>r.body.includes('Art Appreciation is in your official ledger.')),'the acceptance note');
  assert.match(firstNote.body,/Art Appreciation is in your official ledger\. \+250 XP\./);

  // A second acceptance of the same course pays no XP and no tickets, and the note counts courses.
  const again=await upload('ELEC',iconB);
  assert.equal(again.status,201);
  const reaccepted=await req('POST','evidence/review',{id:again.body.id,decision:'accept'},'master');
  assert.equal(reaccepted.status,200);
  assert.equal(reaccepted.body.xp,0,'credit is granted once per course');
  assert.equal(reaccepted.body.spins,0,'a repeat acceptance pays no tickets');
  let note=await waitFor(()=>{const r=notes()[0];return r&&r.event_count===2?r:null},'the coalesced acceptance note');
  assert.equal(note.body,'1 course is in your official ledger.','the burst counts distinct courses, not events');

  // A different course adds a course to the same burst.
  const hs=await upload('HS002',iconC);
  assert.equal(hs.status,201);
  assert.equal((await req('POST','evidence/review',{id:hs.body.id,decision:'accept'},'master')).status,200);
  note=await waitFor(()=>{const r=notes()[0];return r&&r.event_count===3?r:null},'the three-event acceptance note');
  assert.equal(note.body,'2 courses are in your official ledger.');
  state=(await req('GET','state',undefined,'player')).body;
  assert.equal(state.player.credits,5,'4.5 for the mapped elective plus 0.5 for HS002');
});

test('a pre-upgrade acceptance note without subject history counts events, not subjects',async t=>{
  const srv=await startServer(t,{prefix:'dq-legacy-note-'});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,route,payload,who='master'){
    const r=await fetch(base+'/api/'+route,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];return {status:r.status,body:await r.json()};
  }
  const icon=name=>fs.readFileSync(path.join(ROOT,'public',name)).toString('base64');
  const upload=(course,file)=>req('POST','evidence',{course_id:course,status:'completed',grade:'90%',source:'portal_screenshot',file},'player');
  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invite=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);

  const first=await upload('HS002',icon('icon-192.png'));
  assert.equal(first.status,201);
  assert.equal((await req('POST','evidence/review',{id:first.body.id,decision:'accept'},'master')).status,200);
  // A row written before event_keys existed carries no subject history.
  const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');
  d.prepare("UPDATE notifications SET event_keys=NULL, event_count=1 WHERE kind='evidence-accepted'").run();
  d.close();
  const second=await upload('EL001',icon('icon-512.png'));
  assert.equal(second.status,201);
  assert.equal((await req('POST','evidence/review',{id:second.body.id,decision:'accept'},'master')).status,200);
  const row=await waitFor(()=>{
    const db=new DatabaseSync(path.join(tmp,'quest.sqlite'));db.exec('PRAGMA busy_timeout=5000');
    const r=db.prepare("SELECT body,event_count,event_keys FROM notifications WHERE kind='evidence-accepted'").get();
    db.close();return r&&r.event_count===2?r:null;
  },'the coalesced legacy note');
  assert.equal(row.body,'2 courses are in your official ledger.','an untracked row falls back to counting events');
  assert.equal(row.event_keys,null,'a legacy row stays untracked instead of seeding a one-subject list');
});
