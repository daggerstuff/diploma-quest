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

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function tailerSchedule() {
  const summaryHeader = '2.5 of 24 credits 10% complete 89% cumulative grade 3.4 GPA';
  const tableHeader = 'Course Grade Submitted % Complete Started Canceled Deadline Completed';
  const completed = [
    ['HS002-1', 'Strategies for Academic Success', '92.00%', '8 of 8', '100% complete', '1/2/2025 - 2/15/2025', '1/20/2025'],
    ['EL008-1', 'Introduction to Writing', '91.00%', '10 of 10', '100% complete', '1/21/2025 - 3/1/2025', '2/10/2025'],
    ['MT001-1', 'Pre-Algebra', '88.00%', '8 of 8', '100% complete', '2/11/2025 - 4/1/2025', '3/5/2025'],
    ['SN003-1', 'Physical Science', '87.00%', '8 of 8', '100% complete', '3/6/2025 - 4/15/2025', '3/28/2025'],
    ['SS004-1', 'Geography', '88.00%', '8 of 8', '100% complete', '3/29/2025 - 5/1/2025', '4/22/2025'],
  ];
  const rows = completed.map(([code, title, grade, sub, pct, span, done]) =>
    `${code} ${title}\nInstructor: Jane Doe\n${grade} ${sub} ${pct} ${span} ${done}`);
  rows.push('SS001-1 Civics\nInstructor: Jane Doe\n- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -');
  for (let i = 1; i <= 30; i++) {
    rows.push(`UP${String(i).padStart(3, '0')}-1 Upcoming Course ${i}\nInstructor: Jane Doe\n- 0 of 8 - - - - -`);
  }
  return `${summaryHeader}\n${tableHeader}\n${rows.join('\n')}`;
}

test('Tailer cash-in: verified gradebook -> evidence credit -> milestones -> redeem -> fulfill', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-cashin-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {...process.env, PORT: String(port), DQ_DATA_DIR: tmp, DQ_TEST: '0'},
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
    let body = null;
    try { body = await r.json(); } catch {}
    return {status: r.status, body};
  }
  const state = async who => (await req('GET', 'state', undefined, who)).body;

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
  const courses = parseSchedule(tailerSchedule());
  assert.equal(courses.length, 36);

  // 1. Gradebook snapshot -> Game Master verifies it.
  const save = await req('POST', 'import/schedule', {courses, summary: courses.summary}, 'player');
  assert.equal(save.status, 200);
  const review = await req('POST', 'import/schedule/review', {id: save.body.id, decision: 'verified'}, 'master');
  assert.equal(review.status, 200);

  let s = await state('player');
  assert.equal(s.verifiedProgress.completedCourses, 5);
  assert.equal(s.verifiedProgress.earnedCredits, 2.5);

  // 2. Verified gradebook alone must not unlock rewards or milestones.
  assert.equal(s.player.studyCoins, 0);
  const earlyMilestone = await req('POST', 'milestone', {id: 'first'}, 'master');
  assert.equal(earlyMilestone.status, 409, 'milestones stay locked until official credit is accepted');
  const earlyRedeem = await req('POST', 'redeem', {id: 'treat'}, 'player');
  assert.equal(earlyRedeem.status, 409, 'no study coins before funded study');

  // 3. Fund the current week so study coins and the milestone reserve exist.
  assert.equal((await req('POST', 'fund', {})).status, 201);

  // 4. Tailer attaches original evidence for each completed course; GM accepts.
  const completed = [
    ['HS002', '92%'], ['EL008', '91%'], ['MT001', '88%'], ['SN003', '87%'], ['SS004', '88%'],
  ];
  for (const [course_id, grade] of completed) {
    const ev = await req('POST', 'evidence', {
      course_id, status: 'completed', grade, source: 'portal_screenshot', file: PNG,
    }, 'player');
    assert.equal(ev.status, 201, `evidence for ${course_id}`);
    const ok = await req('POST', 'evidence/review', {id: ev.body.id, decision: 'accept'}, 'master');
    assert.equal(ok.status, 200, `accept ${course_id}`);
  }

  s = await state('player');
  assert.equal(s.player.verified.length, 5);
  assert.equal(s.player.credits, 2.5);

  // 5. Milestones: 'first' fits the single funded week's $7.50 reserve; 'second'
  //    needs more funded weeks. Simulate prior funded weeks directly in the DB.
  const earlySecond = await req('POST', 'milestone', {id: 'second'}, 'master');
  assert.equal(earlySecond.status, 409, 'second milestone exceeds one week of reserve');

  const first = await req('POST', 'milestone', {id: 'first'}, 'master');
  assert.equal(first.status, 201);

  const db = new DatabaseSync(path.join(tmp, 'quest.sqlite'));
  db.exec('PRAGMA busy_timeout=5000');
  const playerId = s.player.id;
  // Total funded must reach $125 for the $37.50 milestone pool to cover all three awards.
  for (const w of ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09']) {
    db.prepare('INSERT INTO weekly_funds VALUES(?,?,?)').run(playerId, w, 2500);
  }
  db.close();

  for (const id of ['second', 'third']) {
    const r = await req('POST', 'milestone', {id}, 'master');
    assert.equal(r.status, 201, `milestone ${id}`);
  }
  // 'courses-6' needs six verified courses; Tailer has five.
  const sixth = await req('POST', 'milestone', {id: 'courses-6'}, 'master');
  assert.equal(sixth.status, 409);

  // 6. Tailer studies: two deep focus sessions + one module practice in the funded week.
  for (let i = 0; i < 2; i++) {
    const f = await req('POST', 'focus', {preset: 'deep'}, 'player');
    assert.equal(f.status, 201);
  }
  const practice = await req('POST', 'practice', {course_id: 'HS002', index: 0}, 'player');
  assert.equal(practice.status, 201);

  s = await state('player');
  assert.ok(s.player.studyCoins >= 30, `expected study coins, got ${s.player.studyCoins}`);

  // 7. Cash in: redeem rewards from the vault.
  const redeem1 = await req('POST', 'redeem', {id: 'treat'}, 'player');
  assert.equal(redeem1.status, 201);
  const afterTreat = await state('player');
  assert.equal(afterTreat.player.studyCoins, s.player.studyCoins - 10);

  const redeem2 = await req('POST', 'redeem', {id: 'shopping'}, 'player');
  assert.equal(redeem2.status, 201);

  // She cannot redeem more than she has.
  const broke = await req('POST', 'redeem', {id: 'saving'}, 'player');
  assert.equal(broke.status, 409);

  // 8. GM fulfills every pending claim; player sees them delivered.
  s = await state('master');
  const pending = s.claims.filter(c => c.fulfilled === 0);
  assert.equal(pending.length, 5, '3 milestones + 2 redemptions pending');
  for (const c of pending) {
    const f = await req('POST', 'fulfill', {id: c.id}, 'master');
    assert.equal(f.status, 200, `fulfill ${c.reward_id}`);
  }

  s = await state('player');
  assert.ok(s.claims.every(c => c.fulfilled === 1), 'all claims fulfilled');
  assert.equal(s.player.studyCoins, afterTreat.player.studyCoins - 20);
});
