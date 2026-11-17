import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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

function stubProvider(answer) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      seen.push({headers: req.headers, body: JSON.parse(body || '{}')});
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {role: "assistant", content: answer}}]}));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({server, seen, port: server.address().port})));
}

test('Ellie study endpoint: auth, validation, provider call, and daily cap', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-study-'));
  const provider = await stubProvider('Start by rewriting the question in your own words.');
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DQ_DATA_DIR: tmp,
      STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '2',
    },
    stdio: 'pipe',
  });
  t.after(() => {
    child.kill();
    provider.server.close();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  const base = `http://127.0.0.1:${port}`;
  let cookie = '';
  async function req(method, route, payload, withCookie = true) {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {
        ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
        ...(withCookie && cookie ? {Cookie: cookie} : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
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

  const anonymous = await req('POST', 'study/ask', {question: 'What is a thesis statement?'}, false);
  assert.equal(anonymous.status, 401, 'study needs a signed-in user');

  const setup = await req('POST', 'setup', {username: 'tay', password: 'correct horse battery'});
  assert.equal(setup.status, 201);

  const empty = await req('POST', 'study/ask', {question: '   '});
  assert.equal(empty.status, 400, 'blank question is rejected');

  const first = await req('POST', 'study/ask', {
    question: 'How do I start an essay?',
    course: 'EL001',
    module: 'Thesis statements',
    learn: 'Turn a topic into a claim',
    mastery: 'Write one arguable sentence',
  });
  assert.equal(first.status, 200);
  assert.equal(first.body.answer, 'Start by rewriting the question in your own words.');
  assert.equal(first.body.remaining, 1);

  const sent = provider.seen.at(-1);
  assert.equal(sent.headers.authorization, 'Bearer test-key');
  assert.equal(sent.body.model, 'gemini-2.5-flash');
  assert.match(sent.body.messages[0].content, /Ellie/);
  assert.match(sent.body.messages[0].content, /official credit/i);
  const prompt = sent.body.messages[1].content;
  assert.match(prompt, /Course: EL001/);
  assert.match(prompt, /Module: Thesis statements/);
  assert.match(prompt, /Student question: How do I start an essay\?/);

  const second = await req('POST', 'study/ask', {question: 'And the conclusion?'});
  assert.equal(second.status, 200);
  assert.equal(second.body.remaining, 0);

  const capped = await req('POST', 'study/ask', {question: 'One more?'});
  assert.equal(capped.status, 429, 'daily cap is enforced');
  assert.match(capped.body.error, /tomorrow/i);
});
