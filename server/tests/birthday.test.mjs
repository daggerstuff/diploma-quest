import {test} from 'node:test';
import assert from 'node:assert/strict';
import {birthdayStatus} from '../birthday.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';

test('birthday window uses New York midnight, independent of host timezone', () => {
  for (const [instant,eligible] of [
    ['2025-11-16T17:00:00Z',false],
    ['2026-11-15T17:00:00Z',false],
    ['2026-11-16T04:59:59.999Z',false],
    ['2026-11-16T05:00:00Z',true],
    ['2026-11-17T04:59:59.999Z',true],
    ['2026-11-17T05:00:00Z',false],
    ['2026-11-17T17:00:00Z',false]
  ]) {
    const status=birthdayStatus({instant:new Date(instant)});
    assert.equal(status.eligible,eligible,instant);
    assert.equal(Boolean(status.hints?.length),instant >= '2026-11-16T05:00:00Z',`hint availability at ${instant}`);
  }
  const nextYear=birthdayStatus({instant:new Date('2027-11-16T17:00:00Z')});
  assert.equal(nextYear.firstReveal,false);
  assert.equal(nextYear.eventId,'tailer-2027');
});

test('event authorization, persistence, preview isolation and annual replay', async t => {
  const data=mkdtempSync(join(tmpdir(),'dq-event-'));
  process.env.DQ_TEST='1'; process.env.DQ_DATA_DIR=data;
  const {route,db}=await import('../server.mjs');
  const server=http.createServer(route);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();rmSync(data,{recursive:true,force:true})});
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-15T17:00:00Z')});
  const base=`http://127.0.0.1:${server.address().port}/api/`,cookies={};
  async function request(path,who='player',payload) {
    const r=await fetch(base+path,{method:payload===undefined?'GET':'POST',
      headers:{...(cookies[who]?{cookie:cookies[who]}:{}),'content-type':'application/json'},
      body:payload===undefined?undefined:JSON.stringify(payload)});
    if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];
    return {status:r.status,body:await r.json()};
  }
  assert.equal((await request('birthday')).status,401);
  assert.equal((await request('birthday/present','guest',{})).status,401);
  assert.equal((await request('birthday/wish','guest',{wish:'A day out'})).status,401);
  await request('setup','master',{username:'master',password:'test-password-1234'});
  const invitation=(await request('invite','master',{})).body.invite;
  await request('register','player',{acceptPolicy:true,username:'tailer',name:'Tailer',password:'test-password-1234',invite:invitation});
  assert.equal((await request('birthday/present','player',{})).status,409);
  await request('onboarding/complete','player',{});
  assert.deepEqual((await request('birthday')).body,{eligible:false},'onboarding cannot reveal event early');
  assert.equal((await request('birthday/dismiss','player',{eventId:'tailer-2026'})).status,409);
  assert.equal((await request('admin/birthday-preview')).status,403);
  const preview=await request('admin/birthday-preview','master');
  assert.equal(preview.body.preview,true);
  assert.equal(preview.body.firstReveal,true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM birthday_events').get().n,0,'preview never writes');
  t.mock.timers.setTime(new Date('2026-11-16T05:00:00Z').getTime());
  const event=(await request('birthday')).body;
  assert.equal(event.eligible,true); assert.equal(event.shouldShow,true);
  assert.equal(event.hints.length,3);
  assert.deepEqual((await request('bootstrap')).body.birthday.hints,event.hints);
  assert.equal((await request('bootstrap')).body.birthday.eventId,'tailer-2026');
  assert.deepEqual((await request('birthday','master')).body,{eligible:false});
  assert.equal((await request('birthday/viewed','master',{eventId:event.eventId})).status,403);
  assert.equal((await request('birthday/viewed','player',{eventId:'tailer-2027'})).status,409);
  await request('birthday/viewed','player',{eventId:event.eventId});
  const viewed=(await request('birthday')).body;
  assert.ok(viewed.viewedAt); assert.equal(viewed.shouldShow,true,'interrupted reveal resumes until dismissed');
  await request('birthday/viewed','player',{eventId:event.eventId});
  assert.equal((await request('birthday')).body.viewedAt,viewed.viewedAt,'view is idempotent');
  const dismissed=(await request('birthday/dismiss','player',{eventId:event.eventId})).body;
  assert.equal(dismissed.shouldShow,false); assert.equal(dismissed.eligible,true,'reentry remains available today');
  await request('logout','player',{});
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  assert.equal((await request('bootstrap')).body.birthday.shouldShow,false,'login restores server state');
  await request('admin/birthday-preview','master');
  assert.deepEqual((await request('birthday')).body,dismissed,'preview cannot alter live dismissal');
  t.mock.timers.setTime(new Date('2026-11-17T05:00:00Z').getTime());
  assert.deepEqual((await request('birthday')).body,{eligible:false,hints:event.hints},'clues remain available after the birthday');
  assert.equal((await request('birthday/dismiss','player',{eventId:event.eventId})).status,409);
  t.mock.timers.setTime(new Date('2027-11-16T17:00:00Z').getTime());
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  const annual=(await request('birthday')).body;
  assert.equal(annual.firstReveal,false); assert.equal(annual.shouldShow,true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ledger').get().n,0,'birthday never changes reward economy');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM birthday_events').get().n,1);
  await request('login','master',{username:'master',password:'test-password-1234'});
  assert.equal((await request('birthday/present','master',{})).status,403);
  const before=(await request('bootstrap')).body.player;
  assert.equal((await request('birthday/wish','player',{wish:'A day out'})).status,409);
  const gifts=await Promise.all(Array.from({length:5},()=>request('birthday/present','player',{})));
  assert.ok(gifts.every(g=>g.status===200));
  assert.equal(new Set(gifts.map(g=>g.body.gift.id)).size,1,'concurrent retries award one voucher');
  const gift=gifts[0].body.gift;
  assert.equal(gift.reward_id,'birthday-wish-2026');
  assert.equal(gift.coins,0);assert.equal(gift.amount_cents,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM birthday_gift_claims').get().n,1);
  assert.equal((await request('bootstrap')).body.claims.filter(c=>c.reward_id==='birthday-wish-2026').length,1);
  assert.equal((await request('birthday/wish','master',{wish:'A different present'})).status,403);
  assert.equal((await request('fulfill','master',{id:gift.id})).status,409,'the voucher cannot be closed before Tay chooses her wish');
  for(const wish of ['', '   ', 'a'.repeat(501), 12])assert.equal((await request('birthday/wish','player',{wish})).status,400);
  assert.equal((await request('birthday/wish','player',{wish:'  A day at the beach  '})).status,200);
  assert.equal((await request('bootstrap','master')).body.claims.find(c=>c.id===gift.id).birthday_wish,'A day at the beach');
  assert.equal((await request('birthday/wish','player',{wish:'A trip to the aquarium'})).status,200);
  await request('logout','player',{});
  await request('login','player',{username:'tailer',password:'test-password-1234'});
  assert.equal((await request('bootstrap')).body.claims.find(c=>c.id===gift.id).birthday_wish,'A trip to the aquarium');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM birthday_wishes').get().n,1);
  const after=(await request('bootstrap')).body.player;
  for(const key of ['xp','coins','credits','milestoneReserveCents'])assert.equal(after[key],before[key]);
  assert.equal((await request('fulfill','player',{id:gift.id})).status,403);
  assert.equal((await request('fulfill','master',{id:gift.id})).status,200);
  assert.equal((await request('birthday/present','player',{})).body.gift.fulfilled,1);
  assert.equal((await request('birthday/wish','player',{wish:'A new wish'})).status,409);
});
