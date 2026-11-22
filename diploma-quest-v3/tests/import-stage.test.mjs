import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const ROOT = path.resolve(import.meta.dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

test('re-staging the same CSV does not duplicate pending evidence rows', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-import-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {...process.env, PORT: String(port), DQ_DATA_DIR: tmp},  // spawned child listens; DQ_TEST stays unset by design
    stdio: 'pipe',
  });
  t.after(() => {
    child.kill();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  const base = `http://127.0.0.1:${port}`;
  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who = 'master') {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {
        ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
        ...(cookies[who] ? {Cookie: cookies[who]} : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookies[who] = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }

  let started = false;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(base + '/api/bootstrap');
      if (r.ok) { started = true; break; }
    } catch {}
    await sleep(35);
  }
  assert.ok(started, 'server started');

  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register', {
    invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'
  }, 'player')).status, 201);

  const {parseSchedule} = await import('../public/usci-schedule.js');
  const header='Course Grade Submitted % Complete Started Canceled Deadline Completed';
  const row='ZZ123-4 Sample course\nInstructor: Example\n0.00% 0 of 8 0% complete 1/1/2025 - 2/1/2025 -';
  const courses=parseSchedule(header+'\n'+row);
  assert.equal(courses[0].title, 'Sample course');
  assert.equal(courses[0].grade, 0);
  const row2='ZZ124-5 Second course\nInstructor: Example\n90% 7 of 8 88% complete 1/1/2025 - 2/1/2025 3/1/2025';
  assert.equal(parseSchedule(header+'\n'+row+'\n'+row2).length,2);
  assert.throws(()=>parseSchedule(header+'\n'+row+row2));
  const rowNoInstr='ZZ125-6 Third course\n0.00% 0 of 8 0% complete 1/1/2025 - 2/1/2025 -';
  const mixed=parseSchedule(header+'\n'+row+'\n'+rowNoInstr);
  assert.equal(mixed.length,2);
  assert.equal(mixed[1].title,'Third course');
  assert.throws(()=>parseSchedule(header+'\n'+rowNoInstr+row2));
  assert.throws(()=>parseSchedule(header+'\n'+row+'\n'+row));
  assert.throws(()=>parseSchedule(header+'\n'+row.slice(0,-2)));
  assert.equal((await req('POST','import/schedule',{courses})).status,403);
  assert.equal((await req('POST','import/schedule',{courses},'player')).status,200);
  const before=(await req('GET','state',undefined,'player')).body;
  assert.deepEqual(before.schoolSnapshot.courses,courses);
  assert.equal(before.evidence.length,0);
  assert.equal((await req('POST','import/schedule',{courses},'player')).status,200);
  assert.equal((await req('POST','import/schedule',{courses:[...courses,...courses]},'player')).status,400);
  const after=(await req('GET','state',undefined,'player')).body;
  assert.deepEqual(after.schoolSnapshot,before.schoolSnapshot);
  assert.deepEqual(after.player,before.player);

  const csv = 'course_code,status,grade\nHS002,completed,91%\nMT001,in_progress,';
  const first = await req('POST', 'import/stage', {csv}, 'player');
  assert.equal(first.status, 201);
  assert.equal(first.body.records.length, 2);
  assert.equal(first.body.duplicates, 0);

  const second = await req('POST', 'import/stage', {csv}, 'player');
  assert.equal(second.status, 201);
  assert.equal(second.body.records.length, 0, 're-staging must not create duplicate pending rows');
  assert.equal(second.body.duplicates, 2);

  const state = (await req('GET', 'state', undefined, 'player')).body;
  const pending = (state.evidence || []).filter(e => e.state === 'pending');
  assert.equal(pending.length, 2);
});
