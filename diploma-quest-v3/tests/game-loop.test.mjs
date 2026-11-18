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
const shiftDate = (dateStr, days) => {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

async function start(t, prefix) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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
  // The register response is written inside the transaction, before COMMIT; read the
  // player back through the API so the separate test connection sees the commit.
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.ok(boot.player, 'player is committed');
  const db = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  t.after(() => db.close());
  const player = db.prepare('SELECT id FROM players LIMIT 1').get();
  const user = db.prepare("SELECT id FROM users WHERE role='player' LIMIT 1").get();
  return {req, db, player, user, base};
}

test('progression: the server owns level and rank at every boundary', async t => {
  const {req, db, player} = await start(t, 'dq-progress-');
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.player.level, 1);
  assert.equal(boot.player.xpIntoLevel, 0);
  assert.equal(boot.player.xpForNext, 300);
  assert.equal(boot.player.rank, 'Apprentice Scholar');
  assert.equal(boot.player.nextRank, 'Trailblazer');
  assert.equal(boot.player.nextRankLevel, 3);

  db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)')
    .run('seed-rank', player.id, 'focus', 'seed#1:sprint', 0, 0, boot.week, new Date().toISOString());
  const setXp = db.prepare('UPDATE activity SET xp=? WHERE id=?');
  const read = async () => (await req('GET', 'state', undefined, 'player')).body.player;

  setXp.run(299, 'seed-rank');
  let p = await read();
  assert.equal(p.level, 1);
  assert.equal(p.xpIntoLevel, 299);
  assert.equal(p.rank, 'Apprentice Scholar');

  setXp.run(300, 'seed-rank');
  p = await read();
  assert.equal(p.level, 2);
  assert.equal(p.xpIntoLevel, 0);
  assert.equal(p.rank, 'Apprentice Scholar');

  setXp.run(900, 'seed-rank');
  p = await read();
  assert.equal(p.level, 4);
  assert.equal(p.rank, 'Trailblazer');
  assert.equal(p.nextRank, 'Lorekeeper');
  assert.equal(p.nextRankLevel, 6);

  setXp.run(4200, 'seed-rank');
  p = await read();
  assert.equal(p.level, 15);
  assert.equal(p.rank, 'Diploma Grandmaster');
  assert.equal(p.nextRank, null);
  assert.equal(p.nextRankLevel, null);
});

test('study days: a quiz advances the streak and the vault counts mixed activity', async t => {
  const {req, db, player, user} = await start(t, 'dq-studyday-');
  assert.equal((await req('POST', 'fund', {})).status, 201);

  const payload = JSON.stringify({questions: [
    {question: 'What is a goal?', options: ['A dream', 'An outcome'], correctIndex: 1, explanation: 'An outcome.'},
  ]});
  db.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created) VALUES(?,?,?,?,?,?,?)')
    .run('seed-quiz', user.id, 'HS002', 0, payload, 0, new Date().toISOString());
  const score = await req('POST', 'study/quiz/score', {quiz_id: 'seed-quiz', answers: [1]}, 'player');
  assert.equal(score.status, 201);
  assert.equal(score.body.score, 1);
  assert.equal(score.body.streak.current, 1, 'the quiz starts the streak');
  assert.equal(score.body.streak.studiedToday, true);

  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  const today = boot.today;
  const week = boot.week;
  const otherDays = [0, 1, 2, 3, 4, 5, 6].map(i => shiftDate(week, i)).filter(d => d !== today).slice(0, 3);
  const insert = db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)');
  insert.run('day-a', player.id, 'focus', `${otherDays[0]}#1:sprint`, 20, 0, week, new Date().toISOString());
  insert.run('day-b', player.id, 'module', 'HS002::0', 40, 0, week, `${otherDays[1]}T12:00:00Z`);
  insert.run('day-c', player.id, 'focus', `${otherDays[2]}#1:sprint`, 20, 0, week, new Date().toISOString());

  const opened = await req('POST', 'weekly', {}, 'player');
  assert.equal(opened.status, 201, 'four mixed study days open the vault');
  assert.equal(typeof opened.body.prize, 'string');
});

test('unfunded week: XP still counts, coins do not, and the message names funding', async t => {
  const {req, db, player} = await start(t, 'dq-unfunded-');
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.player.regularFunded, false);

  const focus = await req('POST', 'focus', {preset: 'sprint'}, 'player');
  assert.equal(focus.status, 201, focus.body.error);
  assert.ok(focus.body.xp >= 20, 'XP is still awarded');
  assert.equal(focus.body.coins, 0, 'no coins without funding');

  const insert = db.prepare('INSERT INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)');
  const otherDays = [0, 1, 2, 3, 4, 5, 6].map(i => shiftDate(boot.week, i)).filter(d => d !== boot.today).slice(0, 3);
  for (let i = 0; i < otherDays.length; i++) {
    insert.run('unfunded-' + i, player.id, 'focus', `${otherDays[i]}#2:sprint`, 20, 0, boot.week, new Date().toISOString());
  }
  const refused = await req('POST', 'weekly', {}, 'player');
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /not funded/i);

  assert.equal((await req('POST', 'fund', {})).status, 201);
  const funded = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(funded.player.regularFunded, true);
  const second = await req('POST', 'focus', {preset: 'classic'}, 'player');
  assert.equal(second.status, 201);
  assert.equal(second.body.coins, 10, 'funded focus pays the preset coins');
});
