import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const nyDay = d => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);

function freePort() {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function stubProvider(answer) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      seen.push({headers: req.headers, body: parsed});
      const content = typeof answer === 'function' ? answer(parsed) : answer;
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {role: 'assistant', content}}]}));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({server, seen, port: server.address().port})));
}

test('companion debrief: only a focus session from today is celebrated', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-companion-debrief-'));
  // An empty completion forces the local fallback, which is what the mood assertions cover.
  let cheer = false;
  const provider = await stubProvider(() => (cheer
    ? 'Amazing work - you crushed it! Let us celebrate your win and go again!'
    : ''));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DQ_DATA_DIR: tmp,
      STUDY_API_URL: 'http://127.0.0.1:' + provider.port + '/generate',
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '10',
    },
    stdio: 'pipe',
  });
  t.after(() => {
    child.kill();
    provider.server.close();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  const base = 'http://127.0.0.1:' + port;
  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who) {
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
  function lastPrompt() {
    return provider.seen.at(-1).body.messages.at(-1).content;
  }
  function insertFocus(id, day, created) {
    const db = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
    db.exec('PRAGMA busy_timeout=5000');
    const player = db.prepare('SELECT id FROM players LIMIT 1').get();
    db.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)')
      .run(id, player.id, 'focus', day + '#1:classic', 30, 10, day, created);
    db.close();
  }

  let started = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {}
    await sleep(35);
  }
  assert.ok(started, 'server started');
  assert.equal((await req('POST', 'setup', {username: 'master', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register', {invite, name: 'Tay', username: 'tay', password: 'player-password-1234'}, 'player')).status, 201);
  assert.equal((await req('POST', 'fund', {}, 'master')).status, 201);

  const today = nyDay(new Date());
  const yesterday = nyDay(new Date(Date.now() - 86400000));

  // No focus row at all: the prompt must not claim a session happened today.
  const empty = await req('POST', 'companion', {action: 'debrief'}, 'player');
  assert.equal(empty.status, 200);
  assert.notEqual(empty.body.mood, 'celebrate', 'a debrief with no session behind it is not congratulated');
  const emptyPrompt = lastPrompt();
  assert.ok(!/finishing her study session today/i.test(emptyPrompt), 'the no-session prompt does not claim a session today');
  assert.ok(!/finished focus session/i.test(emptyPrompt), 'the no-session prompt does not describe a finished session');

  // A session from yesterday must not be celebrated today.
  insertFocus('focus-yesterday', yesterday, new Date(Date.now() - 86400000).toISOString());
  const stale = await req('POST', 'companion', {action: 'debrief'}, 'player');
  assert.equal(stale.status, 200);
  assert.notEqual(stale.body.mood, 'celebrate', 'yesterday\'s session is not celebrated today');
  const stalePrompt = lastPrompt();
  assert.ok(!stalePrompt.includes(yesterday + '#1:classic'), 'a session from another day is not celebrated');
  assert.ok(!/finished focus session/i.test(stalePrompt), 'the stale row is treated as no session today');

  // An upbeat reply is not a session: the mood rule follows the focus row, not the wording.
  cheer = true;
  const upbeat = await req('POST', 'companion', {action: 'debrief'}, 'player');
  cheer = false;
  assert.equal(upbeat.status, 200);
  assert.notEqual(upbeat.body.mood, 'celebrate', 'an upbeat reply with no session today is not celebrated');

  // A session logged today is still celebrated.
  insertFocus('focus-today', today, new Date().toISOString());
  const fresh = await req('POST', 'companion', {action: 'debrief'}, 'player');
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.mood, 'celebrate', 'today\'s session is celebrated by the fallback too');
  const todayPrompt = lastPrompt();
  assert.ok(todayPrompt.includes(today + '#1:classic'), 'the current session is celebrated');
});
