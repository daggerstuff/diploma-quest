import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';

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

const localDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(d);
function shiftDate(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

test('study progress: focus presets, course tags, and server-owned streaks', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-progress-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {...process.env, PORT: String(port), DQ_DATA_DIR: tmp},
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
  assert.equal((await req('POST', 'fund', {})).status, 201);

  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.deepEqual(boot.streak, {
    current: 0,
    best: 0,
    lastStudyDate: '',
    studiedToday: false,
    streakAtRisk: false,
  });
  assert.equal(boot.today, localDate());

  assert.equal((await req('POST', 'focus', {preset: 'marathon'}, 'player')).status, 400);
  assert.equal((await req('POST', 'focus', {preset: 'sprint', course_id: 'NOPE'}, 'player')).status, 400);

  const sprint = await req('POST', 'focus', {preset: '15'}, 'player');
  assert.equal(sprint.status, 201);
  assert.equal(sprint.body.preset, 'sprint');
  assert.equal(sprint.body.minutes, 15);
  assert.equal(sprint.body.xp, 20);
  assert.equal(sprint.body.coins, 6);
  assert.equal(sprint.body.spins, 6);
  assert.equal(sprint.body.streak.current, 1);
  assert.equal(sprint.body.streak.studiedToday, true);

  const classic = await req('POST', 'focus', {preset: 'classic'}, 'player');
  assert.equal(classic.status, 201);
  assert.equal(classic.body.xp, 30);
  assert.equal(classic.body.coins, 10);
  assert.equal(classic.body.streak.current, 1, 'same-day focus does not increment the streak again');
  assert.equal((await req('POST', 'focus', {preset: 'classic'}, 'player')).status, 409, 'daily focus cap still applies');

  const db = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const today = localDate();
  const yesterday = shiftDate(today, -1);
  db.prepare('UPDATE study_streaks SET current=1,best=1,last_date=?').run(yesterday);
  db.close();

  const practice = await req('POST', 'practice', {course_id: 'HS002', index: 0}, 'player');
  assert.equal(practice.status, 201);
  assert.equal(practice.body.xp, 60, 'second streak day adds capped bonus XP');
  assert.equal(practice.body.coins, 9, 'second streak day adds one bonus coin inside the weekly budget');
  assert.equal(practice.body.streak.current, 2);

  const sameDay = await req('POST', 'practice', {course_id: 'HS002', index: 1}, 'player');
  assert.equal(sameDay.status, 201);
  assert.equal(sameDay.body.xp, 40);
  assert.equal(sameDay.body.streak.current, 2, 'later same-day study does not double-count the streak');

  const db2 = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  db2.exec('PRAGMA busy_timeout=5000');
  db2.prepare('UPDATE study_streaks SET current=6,best=6,last_date=?').run(yesterday);
  db2.prepare("UPDATE activity SET ref=?||'#'||substr(ref,12) WHERE kind='focus' AND ref LIKE ?||'#%'").run(yesterday, today);
  db2.close();

  const deep = await req('POST', 'focus', {preset: 'deep', course_id: 'HS002'}, 'player');
  assert.equal(deep.status, 201);
  assert.equal(deep.body.preset, 'deep');
  assert.equal(deep.body.minutes, 45);
  assert.equal(deep.body.xp, 105, 'day seven uses the five-day XP cap plus the preset XP');
  assert.equal(deep.body.coins, 17, 'day seven grants three streak coins inside the weekly budget');
  assert.equal(deep.body.streak.current, 7);
  assert.equal(deep.body.streak.best, 7);
  assert.equal(deep.body.streak.lastStudyDate, today);

  const state = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(state.streak.current, 7);
  assert.equal(state.streak.best, 7);
  assert.equal(state.streak.studiedToday, true);
  assert.equal(state.streak.streakAtRisk, false);
});
