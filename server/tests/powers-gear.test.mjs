import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from './testkit.mjs';
test('gear unlocks by rule or GM grant, powers are timed server-side perks',async t=>{
  const srv=await startServer(t,{prefix:'dq-powers-',env:{DQ_CASINO_TEST:'1',DQ_TEST:'0',DQ_QUIET_START:'0',DQ_QUIET_END:'0'}});
  const {tmp,base}=srv;
  const cookies={master:'',player:''};
  async function req(method,reqPath,payload,who='master'){
    const r=await fetch(base+'/api/'+reqPath,{method,headers:{...(payload===undefined?{}:{'Content-Type':'application/json'}),...(cookies[who]?{Cookie:cookies[who]}:{})},body:payload===undefined?undefined:JSON.stringify(payload)});
    const set=r.headers.get('set-cookie');if(set)cookies[who]=set.split(';')[0];const j=await r.json();return {status:r.status,body:j};
  }
  function dbEdit(fn){const d=new DatabaseSync(path.join(tmp,'quest.sqlite'));d.exec('PRAGMA busy_timeout=5000');fn(d);d.close()}
  const state=async()=>(await req('GET','state',undefined,'player')).body;

  assert.equal((await req('POST','setup',{username:'master',password:'strong-password-1234'})).status,201);
  const invitation=(await req('POST','invite',{})).body.invite;
  assert.equal((await req('POST','register',{acceptPolicy:true,invite:invitation,name:'Tailer',username:'tailer',password:'player-strong-password'},'player')).status,201);
  await req('POST','fund',{},'master');

  // Bootstrap carries the gear catalog, an empty power list and the default loadout.
  let s=await state();
  const recruit=s.gear.items.find(g=>g.id==='title-recruit'),week=s.gear.items.find(g=>g.id==='title-week');
  assert.equal(recruit.unlocked,true,'the default title is always unlocked');
  assert.equal(week.unlocked,false,'a 7-day streak title stays locked at zero streak');
  assert.equal(s.gear.loadout.title,'title-recruit');
  assert.equal(s.player.title,'title-recruit','the equipped title rides the player view');
  assert.deepEqual(s.powers.active,[]);
  assert.equal(s.casino.spinsCap,50,'the spin cap starts at the casino default');

  // Equipping is player-only and rejects locked items until the GM grants them.
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-week'},'master')).status,403,'the Game Master cannot wear the loadout');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-week'},'player')).status,409,'a locked title cannot be equipped');
  assert.equal((await req('POST','gear/equip',{kind:'frame',item:'title-week'},'player')).status,400,'kind and item must match');
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-recruit'},'player')).status,200);
  s=await state();
  assert.equal(s.player.title,'title-recruit');

  // A GM grant unlocks the item; the player then equips it and the topbar fields follow.
  assert.equal((await req('POST','gear/grant',{item:'title-week'},'player')).status,403,'gear grants are master-only');
  assert.equal((await req('POST','gear/grant',{item:'title-week'},'master')).status,201);
  assert.equal((await req('POST','gear/equip',{kind:'title',item:'title-week'},'player')).status,200);
  s=await state();
  assert.equal(s.player.title,'title-week','the granted title is equipped');

  // Powers are master-granted, timed, and their effects are computed server-side.
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:24},'player')).status,403,'power grants are master-only');
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:0},'master')).status,400,'duration is bounded');
  assert.equal((await req('POST','powers',{kind:'spin-cap',hours:169},'master')).status,400,'duration is capped at a week');
  assert.equal((await req('POST','powers',{kind:'bogus',hours:24},'master')).status,400,'unknown powers are refused');
  const granted=await req('POST','powers',{kind:'spin-cap',hours:24,note:'weekend boost'},'master');
  assert.equal(granted.status,201);
  s=await state();
  assert.equal(s.powers.active.length,1);
  assert.equal(s.powers.active[0].kind,'spin-cap');
  assert.equal(s.casino.spinsCap,60,'spin surge raises the cap while active');
  const note=dbRowsSafe('SELECT kind,title FROM notifications WHERE kind=?','power-granted');
  assert.equal(note.length,1,'the grant produced a Quest Note');

  // The deep-focus power adds its XP bonus on the offline focus payout.
  assert.equal((await req('POST','powers',{kind:'focus-xp',hours:1},'master')).status,201);
  const focus=await req('POST','focus',{preset:'sprint'},'player');
  assert.equal(focus.status,201);
  assert.equal(focus.body.xp,30,'sprint 20 XP + 10 deep-focus bonus');

  // Expiry is enforced by the timestamp, not a sweeper: an elapsed power stops applying.
  dbEdit(d=>d.prepare("UPDATE player_powers SET expires_at=? WHERE kind='spin-cap'").run(new Date(Date.now()-1000).toISOString()));
  s=await state();
  assert.equal(s.casino.spinsCap,50,'an expired power no longer applies');
  assert.equal(s.powers.active.filter(p=>p.kind==='spin-cap').length,0,'expired powers leave the active list');

  // Revoking removes an active power; revoking again is a 404.
  const focusPower=s.powers.active.find(p=>p.kind==='focus-xp');
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'player')).status,403);
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'master')).status,200);
  assert.equal((await req('POST','powers/revoke',{id:focusPower.id},'master')).status,404);
  s=await state();
  assert.equal(s.powers.active.length,0);
  function dbRowsSafe(sql,param){let rows=[];dbEdit(d=>{rows=d.prepare(sql).all(param)});return rows}
});
