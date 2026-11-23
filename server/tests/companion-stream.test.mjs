import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const ROOT = path.resolve(import.meta.dirname, '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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

test('companion SSE: a failed stream resets partial text, a completed stream does not', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-companion-stream-'));
  const provider = await stubProvider(parsed => {
    const last = parsed.messages.at(-1).content;
    return last.includes('STREAM FAIL') ? 'Fallback after failed stream' : 'Provider answer';
  });
  const gooseScript = path.join(tmp, 'fake-goose.mjs');
  const gooseBin = path.join(tmp, 'goose');
  fs.writeFileSync(gooseScript, [
    "import readline from 'node:readline';",
    'const out = msg => process.stdout.write(JSON.stringify(msg) + String.fromCharCode(10));',
    "readline.createInterface({input: process.stdin}).on('line', line => {",
    '  const msg = JSON.parse(line);',
    "  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});",
    "  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});",
    "  if (msg.method === 'session/prompt') {",
    '    const text = JSON.stringify(msg.params?.prompt || []);',
    "    if (text.includes('STREAM FAIL')) {",
    "      out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'PARTIAL FROM GOOSE'}}}});",
    '      setTimeout(() => process.exit(1), 20);',
    '      return;',
    '    }',
    "    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'Complete Goose answer'}}}});",
    "    out({jsonrpc: '2.0', id: msg.id, result: {stopReason: 'end_turn'}});",
    '  }',
    '});',
    ''
  ].join('\n'));
  fs.writeFileSync(gooseBin, '#!/bin/sh\nexec "' + process.execPath + '" "' + gooseScript + '" "$@"\n', {mode: 0o755});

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
      USE_GOOSE_ACP: '1',
      GOOSE_PATH: gooseBin,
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
  async function sse(payload) {
    const r = await fetch(base + '/api/companion', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Accept: 'text/event-stream', ...(cookies.player ? {Cookie: cookies.player} : {})},
      body: JSON.stringify(payload),
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text.event-stream/);
    const text = await r.text();
    return text.split('\n\n').map(frame => frame.trim()).filter(Boolean)
      .map(frame => JSON.parse(frame.replace(/^data: /, '')));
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

  const failed = await sse({message: 'STREAM FAIL'});
  assert.ok(failed.some(event => event.chunk === 'PARTIAL FROM GOOSE'), 'the partial chunk reaches the client');
  const failedDone = failed.at(-1);
  assert.equal(failedDone.done, true);
  assert.equal(failedDone.answer, 'Fallback after failed stream');
  assert.equal(failedDone.reset, true, 'the final event tells the client to discard the partial text');

  const completed = await sse({message: 'Tell me about today'});
  assert.ok(completed.some(event => event.chunk === 'Complete Goose answer'), 'a successful turn streams too');
  const completedDone = completed.at(-1);
  assert.equal(completedDone.done, true);
  assert.equal(completedDone.answer, 'Complete Goose answer');
  assert.ok(!completedDone.reset, 'a completed stream is authoritative and needs no reset');
});
