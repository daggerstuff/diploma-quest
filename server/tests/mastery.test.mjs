import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer,waitFor} from './testkit.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function start(t) {
  const srv = await startServer(t, {prefix: 'dq-mastery-'});
  const {tmp, base} = srv;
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
  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,
    invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'
  }, 'player')).status, 201);
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.ok(boot.player, 'player committed');
  assert.equal((await req('POST', 'fund', {})).status, 201);
  const db = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  t.after(() => db.close());
  const {player,user}=await waitFor(()=>{
    const p=db.prepare('SELECT id FROM players LIMIT 1').get();
    const u=db.prepare("SELECT id FROM users WHERE role='player' LIMIT 1").get();
    return p&&u?{player:p,user:u}:null;
  },'player and user rows');
  const backdate = (course, index) => {
    const created = new Date(Date.now() - 8 * 86400000).toISOString();
    db.prepare("UPDATE activity SET created=? WHERE player_id=? AND kind='module' AND ref=?").run(created, player.id, `${course}::${index}`);
  };
  return {req, db, player, user, backdate};
}

test('module mastery: first pass, seven-day review gate, daily cap, and quiz mastery', async t => {
  const {req, db, player, user, backdate} = await start(t);

  const first = await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player');
  assert.equal(first.status, 201);
  assert.equal(first.body.xp, 40);
  assert.equal(first.body.coins, 8);
  assert.equal(first.body.review, false);
  assert.equal(first.body.spins, 5);

  const tooSoon = await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player');
  assert.equal(tooSoon.status, 409);
  assert.match(tooSoon.body.error, /7 days/);

  let boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.modules['EL001::0'].state, 'practiced');
  assert.ok(boot.moduleSummary.practiced >= 1);
  assert.equal(boot.reviewQueue.length, 0, 'a fresh practice is not due');

  backdate('EL001', 0);
  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  const due = boot.reviewQueue.find(item => item.course_id === 'EL001' && item.index === 0);
  assert.ok(due, 'the stale module is due');
  assert.ok(due.days_since >= 7);

  const review = await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player');
  assert.equal(review.status, 201);
  assert.equal(review.body.review, true);
  assert.equal(review.body.xp, 15);
  assert.equal(review.body.coins, 3);
  assert.equal(review.body.spins, 2);

  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.modules['EL001::0'].state, 'reviewed');
  assert.equal(boot.reviewQueue.some(item => item.course_id === 'EL001' && item.index === 0), false);
  assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player')).status, 409, 'a review resets the seven-day clock');

  // Three reviews per day, across modules.
  for (const index of [1, 2, 3]) {
    assert.equal((await req('POST', 'practice', {course_id: 'EL001', index}, 'player')).status, 201);
    backdate('EL001', index);
  }
  assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: 1}, 'player')).status, 201);
  assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: 2}, 'player')).status, 201);
  const capped = await req('POST', 'practice', {course_id: 'EL001', index: 3}, 'player');
  assert.equal(capped.status, 409);
  assert.match(capped.body.error, /three module reviews/);

  // A perfect quiz masters the module and removes it from the review queue.
  assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: 5}, 'player')).status, 201);
  backdate('EL001', 5);
  const payload = JSON.stringify({questions: [
    {question: 'Q1', options: ['a', 'b'], correctIndex: 1, explanation: 'e1'},
    {question: 'Q2', options: ['a', 'b'], correctIndex: 0, explanation: 'e2'},
    {question: 'Q3', options: ['a', 'b'], correctIndex: 1, explanation: 'e3'},
  ]});
  db.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created) VALUES(?,?,?,?,?,0,?)')
    .run('mastery-quiz', user.id, 'EL001', 5, payload, new Date().toISOString());
  const scored = await req('POST', 'study/quiz/score', {quiz_id: 'mastery-quiz', answers: [1, 0, 1]}, 'player');
  assert.equal(scored.status, 201);
  assert.equal(scored.body.score, 3);
  assert.equal(scored.body.mastered, true);
  // The server writes the response inside the transaction and commits right after,
  // so a second connection can briefly read the pre-commit row. Wait for the commit.
  let stored;
  for (let i = 0; i < 200; i++) {
    stored = db.prepare('SELECT score FROM study_quizzes WHERE id=?').get('mastery-quiz');
    if (stored.score === 3) break;
    await sleep(10);
  }
  assert.equal(stored.score, 3, 'the score is stored for later mastery derivation');

  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.modules['EL001::5'].state, 'mastered');
  assert.equal(boot.reviewQueue.some(item => item.course_id === 'EL001' && item.index === 5), false);
  assert.ok(boot.moduleSummary.mastered >= 1);
  assert.equal(boot.moduleSummary.mastered_this_week, 1, 'a module scored this week is counted once in the weekly mastery line');
  db.prepare('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created,score,scored) VALUES(?,?,?,?,?,1,?,3,?)')
    .run('old-mastery-quiz', user.id, 'EL001', 4, '{}', new Date().toISOString(), '2025-01-01');
  boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  assert.equal(boot.moduleSummary.mastered_this_week, 1, 'mastery scored in an earlier week does not count toward this week');
  assert.ok(boot.moduleSummary.reviewed >= 1);
});

test('new module practices are capped per day while spaced reviews stay open', async t => {
  const {req, backdate} = await start(t);
  for (let i = 0; i < 6; i++) {
    assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: i}, 'player')).status, 201);
  }
  for (const index of [0, 1, 2, 3]) {
    assert.equal((await req('POST', 'practice', {course_id: 'EL002', index}, 'player')).status, 201);
  }
  // The cap is on new practices only: a due review still goes through at the cap.
  const capped = await req('POST', 'practice', {course_id: 'EL002', index: 4}, 'player');
  assert.equal(capped.status, 409, 'an eleventh new module in one day waits for tomorrow');
  assert.match(capped.body.error, /10 new module practices/);
  backdate('EL001', 0);
  const review = await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player');
  assert.equal(review.status, 201, 'a spaced review stays open after the new-practice cap');
  assert.equal(review.body.review, true);
});

test('bootstrap carries the ranked next study target', async t => {
  const {req, db, player, backdate} = await start(t);
  const target = async () => (await req('GET', 'bootstrap', undefined, 'player')).body.next_study_target;

  // A fresh learner holds no credits, so worlds 1-5 are sealed. The curriculum's first
  // course (HS002, The Skill Trials) is sealed: the ranked target lands on the first
  // module of an open world instead, so the board's line always names a course the
  // player can actually open.
  let next = await target();
  assert.equal(next?.type, 'next_module', 'an untouched curriculum ranks its first open module');
  assert.deepEqual([next.course_id, next.index, next.name], ['EL001', 0, 'Reading for meaning']);

  assert.equal((await req('POST', 'practice', {course_id: 'EL001', index: 0}, 'player')).status, 201);
  next = await target();
  assert.deepEqual([next.type, next.course_id, next.index], ['next_module', 'EL001', 1], 'a fresh practice is not due, so the next untouched module ranks');

  backdate('EL001', 0);
  next = await target();
  assert.deepEqual([next.type, next.course_id, next.index], ['review', 'EL001', 0], 'a due review outranks an untouched module');
  assert.match(next.reason, /Due for spaced-repetition review/);

  // A sealed world refuses practice at the API, so its modules never enter the review
  // queue or the ranked target until verified credits open the region.
  const sealed = await req('POST', 'practice', {course_id: 'HS002', index: 0}, 'player');
  assert.equal(sealed.status, 403);
  assert.match(sealed.body.error, /The Skill Trials is sealed until 12 verified credits/);
  next = await target();
  assert.deepEqual([next.type, next.course_id, next.index], ['review', 'EL001', 0], 'a sealed world module never becomes the next step');

  // Every module touched today and nothing due: the payload reports no target, which is
  // what lets the board hide its line instead of showing a stale one.
  const boot = (await req('GET', 'bootstrap', undefined, 'player')).body;
  const insert = db.prepare('INSERT OR REPLACE INTO activity(id,player_id,kind,ref,xp,coins,week,created) VALUES(?,?,?,?,?,?,?,?)');
  const created = new Date().toISOString();
  let n = 0;
  for (const course of boot.curriculum) {
    for (let index = 0; index < (course.modules || []).length; index++) {
      insert.run(`next-target-${n++}`, player.id, 'module', `${course.id}::${index}`, 40, 0, boot.week, created);
    }
  }
  assert.equal(await target(), null, 'a fully touched curriculum with nothing due has no next target');
});
