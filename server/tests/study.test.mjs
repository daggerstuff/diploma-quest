import {test, mock} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,ROOT} from './testkit.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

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
  const provider = await stubProvider('Start by rewriting the question in your own words.');
  const srv = await startServer(t, {
    prefix: 'dq-study-',
    env: {STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`, STUDY_API_KEY: 'test-key', STUDY_DAILY_CAP: '2'},
  });
  t.after(() => provider.server.close());

  const base = srv.base;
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
  const srv = await startServer(t, {
    prefix: 'dq-suite-',
    env: {STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`, STUDY_API_KEY: 'test-key', STUDY_DAILY_CAP: '10'},
  });
  t.after(() => provider.server.close());

  const base = srv.base;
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
  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'})).status, 201);
  assert.equal((await req('POST', 'fund', {}, 'master')).status, 201);

  const explain = await req('POST', 'study/explain', {course_id: 'EL001', index: 0});
  assert.equal(explain.status, 200);
  assert.equal(explain.body.answer, 'Walkthrough answer');
  assert.equal(explain.body.course_id, 'EL001');
  assert.equal((await req('POST', 'study/explain', {course_id: 'EL001', index: 999})).status, 400);

  const quiz = await req('POST', 'study/quiz', {course_id: 'EL001', index: 1});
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
  assert.deepEqual(score.body.results.map(r => r.correctIndex), [1, 0, 1], 'the scored payload names each correct option');
  assert.deepEqual(score.body.results.map(r => r.explanation), ['A goal is an outcome.', 'Spacing helps memory.', 'Mastery is proof.']);
  assert.equal((await req('POST', 'study/quiz/score', {quiz_id: quiz.body.quiz_id, answers: [1, 0, 1]})).status, 404, 'quiz scores once');

  // A near-perfect score keeps the smaller reward: 25 XP is for a perfect 3/3 only.
  const retry = await req('POST', 'study/quiz', {course_id: 'EL001', index: 0});
  assert.equal(retry.status, 201);
  const almost = await req('POST', 'study/quiz/score', {quiz_id: retry.body.quiz_id, answers: [1, 0, 0]});
  assert.equal(almost.status, 201);
  assert.equal(almost.body.score, 2);
  assert.equal(almost.body.xp, 15, '2 of 3 does not pay the perfect-score XP');
  assert.equal(almost.body.coins, 1);
  assert.equal(almost.body.mastered, false, 'only a perfect score masters the module');
  assert.equal(almost.body.results[2].correctIndex, 1, 'a missed question still names the correct option');
  assert.equal(almost.body.results[2].correct, false);

  const chat = await req('POST', 'study/chat', {
    question: 'Explain goals again', course: 'EL001', module: 'Motivation and goals', learn: 'Turn a vague reason into goals', mastery: 'State goals',
    history: [{role: 'user', content: 'hi'}, {role: 'assistant', content: 'hello'}],
  });
  assert.equal(chat.status, 200);
  assert.equal(chat.body.answer, 'Chat answer');
  const sent = provider.seen.at(-1).body.messages;
  assert.equal(sent[0].role, 'system');
  assert.equal(sent[1].role, 'user');
  assert.equal(sent[2].role, 'assistant');
  assert.equal(sent.at(-1).role, 'user');

  assert.equal((await req('POST', 'study/notes', {course_id: 'EL001', module_name: 'Motivation and goals', prompt: 'Walkthrough', response: 'Saved answer', mode: 'explain'})).status, 201);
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
  const srv = await startServer(t, {
    prefix: 'dq-companion-acp-',
    tmp,
    env: {
      STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '4',
      USE_GOOSE_ACP: '1',
      GOOSE_PATH: goose,
    },
  });
  t.after(() => { provider.server.close(); fs.rmSync(tmp, {recursive: true, force: true}); });

  const base = srv.base;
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
  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'})).status, 201);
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
  const srv = await startServer(t, {
    prefix: 'dq-study-turn-',
    env: {
      STUDY_API_URL: `http://127.0.0.1:${hold.address().port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '1',
    },
  });
  t.after(() => provider.close());

  const base = srv.base;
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
  assert.equal((await req('POST', 'setup', {username: 'gmturn', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Turner', username: 'turner', password: 'player-password-1234'})).status, 201);

  const first = req('POST', 'companion', {message: 'What should I focus on today?'});
  for (let i = 0; i < 100 && seen.length === 0; i++) await sleep(20);
  assert.equal(seen.length, 1, 'the first turn reached the provider');

  const greeting = await req('GET', 'companion');
  assert.equal(greeting.status, 200);
  assert.ok(greeting.body.answer.includes('Ellie is by your side'), 'a concurrent check-in falls back to the local greeting');
  assert.ok(greeting.body.answer.includes('Turner'), 'the local greeting is for the signed-in player');

  // The reservation is shared with the lesson study routes, not just the companion one.
  const state = await req('GET', 'state');
  const course = state.body.curriculum.find(c => c.id === 'EL001');
  const lesson = await req('POST', 'study/explain', {course_id: course.id, index: 0});
  assert.equal(lesson.status, 429, 'a concurrent lesson request is refused rather than double-spent');
  assert.ok((lesson.body.error || '').includes('still answering'), 'the refusal names the in-flight turn');

  const second = await req('POST', 'companion', {message: 'And what else?'});
  assert.equal(second.status, 429, 'a concurrent typed message is refused rather than double-spent');

  releaseFirst();
  const done = await first;
  assert.equal(done.status, 200);
  assert.equal(done.body.remaining, 0, 'the one slot is spent exactly once');
  assert.equal(seen.length, 1, 'the refused request never reached the provider');
});

test('the one in-flight Ellie turn is shared by the companion and the lesson study routes', async t => {
  const seen = [];
  const held = [];
  const hold = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      seen.push(JSON.parse(body || '{}'));
      held.push(() => {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({choices: [{message: {role: "assistant", content: 'One turn at a time.'}}]}));
      });
    });
  });
  const provider = await new Promise(resolve => hold.listen(0, '127.0.0.1', () => resolve(hold)));
  const srv = await startServer(t, {
    prefix: 'dq-study-slot-',
    env: {
      STUDY_API_URL: `http://127.0.0.1:${hold.address().port}/generate`,
      STUDY_API_KEY: 'test-key',
      STUDY_DAILY_CAP: '3',
    },
  });
  t.after(() => provider.close());

  const base = srv.base;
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
  assert.equal((await req('POST', 'setup', {username: 'gmslot', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Slotter', username: 'slotter', password: 'player-password-1234'})).status, 201);
  const state = await req('GET', 'state');
  const course = state.body.curriculum.find(c => c.id === 'EL001');

  // An admitted companion turn holds the one slot across routes: the lesson study
  // request made while it is in flight is refused, not double-spent.
  const companion = req('POST', 'companion', {message: 'What should I focus on today?'});
  for (let i = 0; i < 100 && held.length === 0; i++) await sleep(20);
  assert.equal(seen.length, 1, 'the admitted companion turn reached the provider');
  const lesson = await req('POST', 'study/explain', {course_id: course.id, index: 0});
  assert.equal(lesson.status, 429, 'a concurrent lesson request is refused rather than double-spent');
  assert.ok((lesson.body.error || '').includes('still answering'), 'the refusal names the in-flight turn');
  assert.equal(seen.length, 1, 'the refused lesson request never reached the provider');
  held.shift()();
  const admitted = await companion;
  assert.equal(admitted.status, 200, 'exactly one of the contending turns is admitted');
  assert.equal(admitted.body.remaining, 2, 'the cap spent one of the three allowed turns');

  // The same slot in the other direction: an admitted lesson study turn refuses
  // the companion route typed message while it is in flight.
  const explain = req('POST', 'study/explain', {course_id: course.id, index: 0});
  for (let i = 0; i < 100 && held.length === 0; i++) await sleep(20);
  assert.equal(seen.length, 2, 'the admitted lesson turn reached the provider');
  const typed = await req('POST', 'companion', {message: 'And what about tomorrow?'});
  assert.equal(typed.status, 429, 'a concurrent typed message is refused rather than double-spent');
  assert.ok((typed.body.error || '').includes('still answering'), 'the refusal names the in-flight turn');
  assert.equal(seen.length, 2, 'the refused companion request never reached the provider');
  held.shift()();
  const explained = await explain;
  assert.equal(explained.status, 200, 'exactly one of the contending turns is admitted');
  assert.equal(explained.body.remaining, 1, 'the cap spent a second of the three allowed turns');

  // The reservation is released when the turn is charged, so the last allowed turn
  // is admitted - and the refusal that follows is the daily cap, not a stuck slot.
  const last = req('POST', 'study/ask', {question: 'Is the slot free again?'});
  for (let i = 0; i < 100 && seen.length < 3; i++) await sleep(20);
  assert.equal(seen.length, 3, 'the freed slot admits the last allowed turn to the provider');
  held.shift()();
  const final = await last;
  assert.equal(final.status, 200, 'the freed slot admits the last allowed turn');
  assert.equal(final.body.remaining, 0, 'the last allowed turn is spent exactly once');
  const capped = await req('POST', 'study/ask', {question: 'One more?'});
  assert.equal(capped.status, 429);
  assert.match(capped.body.error, /tomorrow/i, 'a refusal after the slot is free is the daily cap, not the reservation');
});

test('a midnight-crossing answer charges and reports its allowance on the day the answer completes', async t => {
  const unit = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-study-day-'));
  const saved = ['DQ_TEST', 'DQ_DATA_DIR', 'STUDY_API_KEY', 'STUDY_DAILY_CAP', 'STUDY_API_URL']
    .map(key => [key, process.env[key]]);
  process.env.DQ_TEST = '1';
  process.env.DQ_DATA_DIR = unit;
  process.env.STUDY_API_KEY = 'test-key';
  process.env.STUDY_DAILY_CAP = '4';
  process.env.STUDY_API_URL = 'http://study.day.invalid/generate';
  t.after(() => {
    for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    fs.rmSync(unit, {recursive: true, force: true});
  });
  const srv = await import('../server.mjs');
  const server = http.createServer(srv.route);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const nyDay = d => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);
  const admitted = new Date('2026-11-23T04:59:59.500Z');
  const dayBefore = nyDay(admitted);
  const dayAfter = nyDay(new Date(admitted.getTime() + 1000));
  assert.notEqual(dayAfter, dayBefore, 'the one-second provider delay crosses the New York midnight');

  // The in-process server sees the frozen clock: admission happens just before New
  // York midnight, and the stub provider answers only once the day has rolled over.
  mock.timers.enable({apis: ['Date'], now: admitted});
  t.after(() => mock.timers.reset());
  let providerCalls = 0;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (String(input).includes('study.day.invalid')) {
      providerCalls += 1;
      // The fourth answer is the one that crosses midnight: the stub holds the reply
      // back until the frozen clock has rolled the New York day over.
      if (providerCalls === 4) mock.timers.tick(1000);
      const content = providerCalls === 4 ? 'Answered past midnight.' : 'Answered before midnight.';
      return new Response(JSON.stringify({choices: [{message: {role: "assistant", content}}]}),
        {status: 200, headers: {'Content-Type': 'application/json'}});
    }
    return realFetch(input, init);
  });

  const base = `http://127.0.0.1:${server.address().port}`;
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
  for (let i = 0; i < 100; i++) { try { const r = await fetch(base + '/api/bootstrap'); if (r.ok) { started = true; break; } } catch {} await sleep(35); }
  assert.ok(started, 'server started');
  assert.equal((await req('POST', 'setup', {username: 'daymaster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Dayla', username: 'dayla', password: 'player-password-1234'})).status, 201);

  // Two questions are asked and answered while the clock is frozen just before midnight,
  // so the admission day's ledger carries real usage that a midnight-crossing reply must
  // not be reported against.
  const first = await req('POST', 'study/ask', {question: 'What is a thesis statement?'});
  assert.equal(first.status, 200);
  assert.equal(first.body.answer, 'Answered before midnight.');
  assert.equal(first.body.remaining, 3, 'the first of four turns is spent before midnight');
  const second = await req('POST', 'study/ask', {question: 'And the conclusion?'});
  assert.equal(second.status, 200);
  assert.equal(second.body.remaining, 2, 'the second of four turns is spent before midnight');

  // A greeting the app asks for spends the same shared cap through the check-in bucket,
  // so the admission day's ledger also carries a check-in the stale counts would report.
  const greeting = await req('GET', 'companion');
  assert.equal(greeting.status, 200);
  assert.equal(greeting.body.remaining, 1, 'the check-in spends the third of four turns');

  // The fourth request is admitted just before midnight with one turn of the cap left, and
  // the provider answers only once the New York day has rolled over. The charge lands on
  // the fresh day, so the reported allowance - and the usage breakdown beside it - must
  // be the fresh day's, not the admission day's stale counts.
  const question = await req('POST', 'study/ask', {question: 'How do I start an essay?'});
  assert.equal(question.status, 200);
  assert.equal(question.body.answer, 'Answered past midnight.');
  assert.equal(question.body.remaining, 3, 'the allowance is reported for the day the charge is written to, not the admission day');
  assert.deepEqual(question.body.usage, {questions: 1, checkins: 0, cap: 4}, 'the usage breakdown is the completion day\'s ledger, not the admission day\'s stale counts');

  const rows = srv.db.prepare('SELECT day, count FROM study_questions').all();
  assert.equal(rows.length, 2, 'one ledger row per day touched');
  const byDay = Object.fromEntries(rows.map(row => [row.day, row.count]));
  assert.equal(byDay[dayBefore], 2, 'the pre-midnight answers charge the admission day');
  assert.equal(byDay[dayAfter], 1, 'the midnight-crossing answer charges the day it completes on');
  const checkins = srv.db.prepare('SELECT day, count FROM study_checkins').all();
  assert.equal(checkins.length, 1, 'the check-in charges only the admission day');
  assert.equal(checkins[0].day, dayBefore, 'the check-in never reaches the fresh day');
  assert.equal(checkins[0].count, 1);
  const pid = (await req('GET', 'state')).body.player.id;
  assert.equal(srv.dailyQuestProgress(pid, dayAfter, 'ask'), 1, 'the fresh day quest counts the answer');
  assert.equal(srv.dailyQuestProgress(pid, dayBefore, 'ask'), 2, 'the admission day quest counts only its own answers');
});

test('Ellie quiz generation refuses a quiz that is not exactly three questions', async t => {
  let questionCount = 2;
  const provider = await stubProvider(() => JSON.stringify({questions: Array.from({length: questionCount}, (_, index) => ({
    question: `Question ${index + 1}?`,
    options: ['One', 'Two', 'Three', 'Four'],
    correctIndex: 0,
    explanation: 'One.',
  }))}));
  const srv = await startServer(t, {
    prefix: 'dq-quiz-length-',
    env: {STUDY_API_URL: `http://127.0.0.1:${provider.port}/generate`, STUDY_API_KEY: 'test-key', STUDY_DAILY_CAP: '10'},
  });
  t.after(() => provider.server.close());

  const base = srv.base;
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
  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'}, 'master')).status, 201);
  const invite = (await req('POST', 'invite', {}, 'master')).body.invite;
  assert.equal((await req('POST', 'register', {acceptPolicy: true, invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'})).status, 201);

  assert.equal((await req('POST', 'study/quiz', {course_id: 'EL001', index: 0})).status, 502, 'a two-question quiz is refused');
  questionCount = 5;
  assert.equal((await req('POST', 'study/quiz', {course_id: 'EL001', index: 0})).status, 502, 'a five-question quiz is refused');
  const db = new DatabaseSync(path.join(srv.tmp, 'quest.sqlite'));
  assert.equal(db.prepare('SELECT count(*) AS c FROM study_quizzes').get().c, 0, 'a refused quiz stores no row');
  db.close();

  questionCount = 3;
  const exact = await req('POST', 'study/quiz', {course_id: 'EL001', index: 0});
  assert.equal(exact.status, 201);
  assert.equal(exact.body.total, 3, 'the accepted quiz has exactly three questions');
});
