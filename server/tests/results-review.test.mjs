import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {startServer} from './testkit.mjs';

// A stub chat-completions provider answers Ellie's quiz generation so the scored payload can
// be checked without a model key. Every question uses a different correct option, so a result
// row that reported the wrong index (or none) cannot pass by coincidence.
const quizQuestions = [
  {question: 'Which option is C?', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'C is right.'},
  {question: 'Which option is A?', options: ['A', 'B', 'C', 'D'], correctIndex: 0, explanation: 'A is right.'},
  {question: 'Which option is D?', options: ['A', 'B', 'C', 'D'], correctIndex: 3, explanation: 'D is right.'},
];
function stubProvider(answer) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({choices: [{message: {role: 'assistant', content: answer}}]}));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({server, port: server.address().port})));
}

test('scored quizzes and battles return the correct option only after an answer', async t => {
  const provider = await stubProvider(JSON.stringify({questions: quizQuestions}));
  const srv = await startServer(t, {
    prefix: 'dq-results-',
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
  assert.equal((await req('POST', 'fund', {}, 'master')).status, 201);

  // Quiz: the generated payload stays stripped, the scored payload names every correct option.
  const quiz = await req('POST', 'study/quiz', {course_id: 'HS002', index: 0});
  assert.equal(quiz.status, 201);
  assert.equal(quiz.body.questions.length, 3);
  assert.equal(quiz.body.questions.every(q => !('correctIndex' in q) && !('explanation' in q)), true, 'a quiz question never carries its answer before scoring');
  const scored = await req('POST', 'study/quiz/score', {quiz_id: quiz.body.quiz_id, answers: [2, 1, 3]});
  assert.equal(scored.status, 201);
  assert.deepEqual(scored.body.results.map(r => r.correctIndex), [2, 0, 3], 'the scored quiz names each correct option');
  assert.deepEqual(scored.body.results.map(r => r.correct), [true, false, true]);
  assert.deepEqual(scored.body.results.map(r => r.explanation), ['C is right.', 'A is right.', 'D is right.']);

  // Battle: the started battle stays stripped, the scored payload names every correct option.
  const authored = [2, 0, 3].map((correctIndex, i) => ({question: `Battle ${i}?`, options: ['A', 'B', 'C', 'D'], correctIndex, explanation: `Battle reason ${i}.`}));
  assert.equal((await req('POST', 'review-sets', {course_id: 'HS002', index: 1, title: 'Review me', questions: authored}, 'master')).status, 201);
  const battle = await req('POST', 'battle/start', {});
  assert.equal(battle.status, 200);
  assert.equal(battle.body.questions.length, 3);
  assert.equal(battle.body.questions.every(q => !('correctIndex' in q) && !('explanation' in q)), true, 'a battle question never carries its answer mid-battle');
  const answer = await req('POST', 'battle/answer', {set_id: battle.body.setId, version: battle.body.version, answers: [2, 1, 3]});
  assert.equal(answer.status, 201);
  assert.deepEqual(answer.body.results.map(r => r.correctIndex), [2, 0, 3], 'the scored battle names each correct option');
  assert.deepEqual(answer.body.results.map(r => r.correct), [true, false, true]);
  assert.deepEqual(answer.body.results.map(r => r.explanation), ['Battle reason 0.', 'Battle reason 1.', 'Battle reason 2.']);
  assert.equal(answer.body.score, 2, 'the review fields leave scoring untouched');
  assert.equal(answer.body.xp, 25, '15 base + 5 per correct answer, streak bonus zero on day one');
  assert.equal(answer.body.coins, 2, 'a partial battle keeps the middle coin tier');
});
