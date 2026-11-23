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
      const parsed = JSON.parse(body || '{}');
      seen.push({headers: req.headers, body: parsed});
      const content = typeof answer === 'function' ? answer(parsed) : answer;
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {role: "assistant", content}}]}));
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

  // A greeting past the allowance is not an error - the app asks for it on its own - but it
  // must report an empty allowance instead of handing back a full one it will never honour.
  const ambientCapped = await req('GET', 'companion');
  assert.equal(ambientCapped.status, 200, 'a check-in past the cap still answers');
  assert.equal(ambientCapped.body.remaining, 0, 'the exhausted allowance is reported as zero');
  assert.match(ambientCapped.body.answer, /^Hi /, 'the local greeting answers when nothing can be dispatched');
  assert.equal(provider.seen.length, 2, 'no provider call is spent past the cap');
});

test('Ellie study suite: explain, quiz, chat, and notes stay server-owned', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-suite-'));
  const quizJson = JSON.stringify({questions: [
    {question: 'What is a goal?', options: ['A dream', 'An outcome', 'A grade', 'A quiz'], correctIndex: 1, explanation: 'A goal is an outcome.'},
    {question: 'What helps memory?', options: ['Spacing', 'Cramming', 'Skipping', 'Guessing'], correctIndex: 0, explanation: 'Spacing helps memory.'},
    {question: 'What is mastery?', options: ['Speed', 'Proof', 'Luck', 'Coins'], correctIndex: 1, explanation: 'Mastery is proof.'},
  ]});
  const provider = await stubProvider(parsed => {
    const last = parsed.messages.at(-1).content;
    if (last.includes('Create exactly 3')) return quizJson;
    if (last.includes('Walk me through')) return 'Walkthrough answer';
    return 'Chat answer';
  });
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {...process.env, PORT: String(port), DQ_DATA_DIR: tmp, STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`, STUDY_API_KEY: 'test-key', STUDY_DAILY_CAP: '10'},
    stdio: 'pipe',
  });
  t.after(() => { child.kill(); provider.server.close(); fs.rmSync(tmp, {recursive: true, force: true}); });

  const base = `http://127.0.0.1:${port}`;
  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who = 'player') {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {...(payload === undefined ? {} : {'Content-Type': 'application/json'}), ...(cookies[who] ? {Cookie: cookies[who]} : {})},
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookies[who] = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }
  let started = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {}
    await sleep(35);
  }
  assert.ok(started, 'server started');

  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register', {invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'})).status, 201);
  assert.equal((await req('POST', 'fund', {}, 'master')).status, 201);

  const explain = await req('POST', 'study/explain', {course_id: 'HS002', index: 0});
  assert.equal(explain.status, 200);
  assert.equal(explain.body.answer, 'Walkthrough answer');
  assert.equal(explain.body.course_id, 'HS002');
  assert.equal((await req('POST', 'study/explain', {course_id: 'HS002', index: 999})).status, 400);

  const quiz = await req('POST', 'study/quiz', {course_id: 'HS002', index: 1});
  assert.equal(quiz.status, 201);
  assert.equal(quiz.body.total, 3);
  assert.equal(quiz.body.questions.length, 3);
  assert.equal(quiz.body.questions[0].correctIndex, undefined, 'answers stay server-side');

  const score = await req('POST', 'study/quiz/score', {quiz_id: quiz.body.quiz_id, answers: [1, 0, 1]});
  assert.equal(score.status, 201);
  assert.equal(score.body.score, 3);
  assert.equal(score.body.xp, 25);
  assert.equal(score.body.coins, 2);
  assert.equal(score.body.results.every(r => r.correct), true);
  assert.equal((await req('POST', 'study/quiz/score', {quiz_id: quiz.body.quiz_id, answers: [1, 0, 1]})).status, 404, 'quiz scores once');

  const chat = await req('POST', 'study/chat', {
    question: 'Explain goals again', course: 'HS002', module: 'Motivation and goals', learn: 'Turn a vague reason into goals', mastery: 'State goals',
    history: [{role: 'user', content: 'hi'}, {role: 'assistant', content: 'hello'}],
  });
  assert.equal(chat.status, 200);
  assert.equal(chat.body.answer, 'Chat answer');
  const sent = provider.seen.at(-1).body.messages;
  assert.equal(sent[0].role, 'system');
  assert.equal(sent[1].role, 'user');
  assert.equal(sent[2].role, 'assistant');
  assert.equal(sent.at(-1).role, 'user');

  assert.equal((await req('POST', 'study/notes', {course_id: 'HS002', module_name: 'Motivation and goals', prompt: 'Walkthrough', response: 'Saved answer', mode: 'explain'})).status, 201);
  let boot = (await req('GET', 'bootstrap')).body;
  assert.equal(boot.studyNotes.length, 1);
  assert.equal((await req('POST', 'study/notes/delete', {id: boot.studyNotes[0].id})).status, 200);
  boot = (await req('GET', 'bootstrap')).body;
  assert.equal(boot.studyNotes.length, 0);

  // Companion endpoint: a player question reaches the provider with her live status and history.
  const beforeUsage = chat.body.usage;
  assert.ok(beforeUsage && typeof beforeUsage.questions === 'number');
  const companion = await req('POST', 'companion', {
    message: 'What should I do today?',
    history: [{role: 'user', content: 'hello'}, {role: 'assistant', content: 'Hi Tay!'}]
  });
  assert.equal(companion.status, 200);
  assert.equal(companion.body.answer, 'Chat answer', 'the provider answer is used, not the fallback greeting');
  assert.ok(companion.body.student_context);
  assert.match(companion.body.student_context, /Learner: (?:Tailer|Tay)/);
  assert.match(companion.body.student_context, /Level: 1/);
  // The curriculum is the denominator, not the handful of modules this learner touched.
  const curriculum = JSON.parse(fs.readFileSync(path.join(ROOT, 'curriculum.json'), 'utf8'));
  const curriculumModules = curriculum.reduce((sum, c) => sum + (c.modules?.length || 0), 0);
  assert.ok(curriculumModules > 0);
  assert.match(companion.body.student_context, new RegExp(`of ${curriculumModules} companion modules`));
  assert.ok(companion.body.mood);
  assert.ok(Array.isArray(companion.body.quick_prompts));
  assert.ok(companion.body.quick_prompts.length > 0);
  assert.ok(companion.body.recommended_action);
  assert.ok(companion.body.recommended_action.action_label);

  const companionSent = provider.seen.at(-1).body.messages;
  assert.equal(companionSent[0].role, 'system', 'companion ships a system prompt');
  assert.match(companionSent[0].content, /\[Student Quest Status\]/);
  assert.match(companionSent[0].content, /Learner: /);
  assert.deepEqual(companionSent.slice(1, 3).map(m => m.role), ['user', 'assistant'], 'history is forwarded');
  assert.equal(companionSent[1].content, 'hello');
  assert.equal(companionSent.at(-1).content, 'What should I do today?');
  assert.equal(companion.body.usage.questions, beforeUsage.questions + 1, 'a question is charged to the question ledger');
  assert.equal(companion.body.usage.checkins, beforeUsage.checkins, 'a question leaves the check-in ledger alone');
  assert.equal(companion.body.remaining, 10 - (companion.body.usage.questions + companion.body.usage.checkins));

  // Companion ambient check-in: the app's own greeting costs the check-in allowance, so it
  // never advances the "Ask Ellie one question" quest credit.
  const ambient = await req('GET', 'companion');
  assert.equal(ambient.status, 200);
  assert.equal(ambient.body.answer, 'Chat answer');
  assert.ok(ambient.body.mood);
  assert.ok(Array.isArray(ambient.body.quick_prompts));
  assert.ok(ambient.body.recommended_action);
  const ambientSent = provider.seen.at(-1).body.messages;
  assert.equal(ambientSent[0].role, 'system');
  assert.match(ambientSent.at(-1).content, /warm, encouraging check-in greeting/);
  assert.equal(ambient.body.usage.questions, companion.body.usage.questions, 'a check-in is not a question');
  assert.equal(ambient.body.usage.checkins, companion.body.usage.checkins + 1);
  assert.equal(ambient.body.remaining, 10 - (ambient.body.usage.questions + ambient.body.usage.checkins));
});

test('Ellie companion: a local Goose agent spends the same allowance as the provider', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-companion-acp-'));
  const acpScript = path.join(tmp, 'fake-goose.mjs');
  fs.writeFileSync(acpScript, `
import readline from 'node:readline';
const out = msg => process.stdout.write(JSON.stringify(msg) + '\\n');
readline.createInterface({input: process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return out({jsonrpc: '2.0', id: msg.id, result: {}});
  if (msg.method === 'session/new') return out({jsonrpc: '2.0', id: msg.id, result: {sessionId: 's1'}});
  if (msg.method === 'session/prompt') {
    out({jsonrpc: '2.0', method: 'session/update', params: {update: {sessionUpdate: 'agent_message_chunk', content: {text: 'Agent answer for Tay'}}}});
    return out({jsonrpc: '2.0', id: msg.id, result: {stopReason: 'end_turn'}});
  }
});
`);
  const goose = path.join(tmp, 'goose');
  fs.writeFileSync(goose, `#!/bin/sh\nexec "${process.execPath}" "${acpScript}" "$@"\n`, {mode: 0o755});
  const provider = await stubProvider('Provider answer');
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DQ_DATA_DIR: tmp,
      STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '4',
      USE_GOOSE_ACP: '1',
      GOOSE_PATH: goose,
    },
    stdio: 'pipe',
  });
  t.after(() => { child.kill(); provider.server.close(); fs.rmSync(tmp, {recursive: true, force: true}); });

  const base = `http://127.0.0.1:${port}`;
  const cookies = {master: '', player: ''};
  async function req(method, route, payload, who = 'player') {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {...(payload === undefined ? {} : {'Content-Type': 'application/json'}), ...(cookies[who] ? {Cookie: cookies[who]} : {})},
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookies[who] = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }
  let started = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {}
    await sleep(35);
  }
  assert.ok(started, 'server started');

  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register', {invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'})).status, 201);
  assert.equal((await req('POST', 'fund', {}, 'master')).status, 201);

  const asked = await req('POST', 'companion', {message: 'What should I do today?'});
  assert.equal(asked.status, 200);
  assert.equal(asked.body.answer, 'Agent answer for Tay', 'the local agent answer is used');
  assert.equal(asked.body.usage.questions, 1, 'the agent answer is charged to the question ledger');
  assert.equal(asked.body.remaining, 3, 'the agent answer spends the day allowance');
  assert.equal(provider.seen.length, 0, 'a successful agent turn never also bills the provider');

  const greeting = await req('GET', 'companion');
  assert.equal(greeting.status, 200);
  assert.equal(greeting.body.answer, 'Agent answer for Tay');
  assert.equal(greeting.body.usage.checkins, 1, 'a check-in is charged to the check-in ledger');
  assert.equal(greeting.body.usage.questions, 1, 'a check-in is not a question');
  assert.equal(greeting.body.remaining, 2);
});

test('one in-flight Ellie turn per account: a concurrent request cannot double-spend the last slot', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-study-turn-'));
  const seen = [];
  let releaseFirst;
  const firstAnswer = new Promise(r => { releaseFirst = r; });
  // The provider parks the first answer so the concurrent requests are judged while the
  // first turn is still in flight - the exact window that used to admit both.
  const hold = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      seen.push(JSON.parse(body || '{}'));
      if (seen.length === 1) {
        firstAnswer.then(() => {
          res.writeHead(200, {'Content-Type': 'application/json'});
          res.end(JSON.stringify({choices: [{message: {role: "assistant", content: 'Slow but sure.'}}]}));
        });
      } else {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({choices: [{message: {role: "assistant", content: 'Never reached.'}}]}));
      }
    });
  });
  const provider = await new Promise(resolve => hold.listen(0, '127.0.0.1', () => resolve(hold)));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DQ_DATA_DIR: tmp,
      STUDY_API_URL: `http://127.0.0.1:${hold.address().port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '1',
    },
    stdio: 'pipe',
  });
  t.after(() => { child.kill(); provider.close(); fs.rmSync(tmp, {recursive: true, force: true}); });

  const base = `http://127.0.0.1:${port}`;
  let cookie = '';
  async function req(method, route, payload) {
    const r = await fetch(base + '/api/' + route, {
      method,
      headers: {
        ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
        ...(cookie ? {Cookie: cookie} : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return {status: r.status, body: await r.json()};
  }
  let started = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {}
    await sleep(35);
  }
  assert.ok(started, 'server started');
  assert.equal((await req('POST', 'setup', {username: 'gmturn', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register', {invite, name: 'Turner', username: 'turner', password: 'player-password-1234'})).status, 201);

  const first = req('POST', 'companion', {message: 'What should I focus on today?'});
  for (let i = 0; i < 100 && seen.length === 0; i++) await sleep(20);
  assert.equal(seen.length, 1, 'the first turn reached the provider');

  const greeting = await req('GET', 'companion');
  assert.equal(greeting.status, 200);
  assert.ok(greeting.body.answer.includes('Ellie is by your side'), 'a concurrent check-in falls back to the local greeting');
  assert.ok(greeting.body.answer.includes('Turner'), 'the local greeting is for the signed-in player');

  const second = await req('POST', 'companion', {message: 'And what else?'});
  assert.equal(second.status, 429, 'a concurrent typed message is refused rather than double-spent');

  releaseFirst();
  const done = await first;
  assert.equal(done.status, 200);
  assert.equal(done.body.remaining, 0, 'the one slot is spent exactly once');
  assert.equal(seen.length, 1, 'the refused request never reached the provider');
});
