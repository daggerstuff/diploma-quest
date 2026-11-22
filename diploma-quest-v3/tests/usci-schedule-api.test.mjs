import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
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

test('USCI schedule API verification: proof metrics, RBAC, admin review, and idempotency', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-schedule-api-'));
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
    let body = null;
    try { body = await r.json(); } catch {}
    return {status: r.status, body};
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

  // Setup master and player
  assert.equal((await req('POST', 'setup', {username: 'gmster', password: 'master-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register', {
    invite, name: 'Tailer', username: 'tailer', password: 'player-password-1234'
  }, 'player')).status, 201);

  const {parseSchedule} = await import('../public/usci-schedule.js');

  const summaryHeader = '2.5 of 24 credits 10% complete 89% cumulative grade 3.4 GPA';
  const tableHeader = 'Course Grade Submitted % Complete Started Canceled Deadline Completed';
  const completedRows = [
    'HS002-1 Strategies for Academic Success\nInstructor: Jane Doe\n92.00% 8 of 8 100% complete 1/2/2025 - 2/15/2025 1/20/2025',
    'EL008-1 Introduction to Writing\nInstructor: Jane Doe\n91.00% 10 of 10 100% complete 1/21/2025 - 3/1/2025 2/10/2025',
    'MT001-1 Pre-Algebra\nInstructor: Jane Doe\n88.00% 8 of 8 100% complete 2/11/2025 - 4/1/2025 3/5/2025',
    'SN003-1 Physical Science\nInstructor: Jane Doe\n87.00% 8 of 8 100% complete 3/6/2025 - 4/15/2025 3/28/2025',
    'SS004-1 Geography\nInstructor: Jane Doe\n88.00% 8 of 8 100% complete 3/29/2025 - 5/1/2025 4/22/2025',
  ];
  const activeRow = 'SS001-1 Civics\nInstructor: Jane Doe\n- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -';
  const upcomingRows = [];
  for (let i = 1; i <= 30; i++) {
    upcomingRows.push(`UP${String(i).padStart(3, '0')}-1 Upcoming Course ${i}\nInstructor: Jane Doe\n- 0 of 8 - - - - -`);
  }
  const scheduleText = `${summaryHeader}\n${tableHeader}\n${[...completedRows, activeRow, ...upcomingRows].join('\n')}`;
  const courses = parseSchedule(scheduleText);
  assert.equal(courses.length, 36);

  // 1. Preview endpoint returns proof score, status, and integrity checks before save
  const previewRes = await req('POST', 'import/schedule/preview', {
    courses,
    summary: courses.summary,
  }, 'player');
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.body.verification_status, 'unverified_paste');
  assert.ok(previewRes.body.proof_score >= 75);
  assert.equal(previewRes.body.integrity_checks.failures.length, 0);
  assert.equal(previewRes.body.summary.earnedCredits, 2.5);

  // 2. Save unverified_paste snapshot
  const initialPlayerState = (await req('GET', 'state', undefined, 'player')).body;
  const initialCoins = initialPlayerState.player.coins;
  const initialXp = initialPlayerState.player.xp;

  const saveUnverified = await req('POST', 'import/schedule', {
    courses,
    summary: courses.summary,
  }, 'player');
  assert.equal(saveUnverified.status, 200);
  assert.equal(saveUnverified.body.count, 36);
  assert.equal(saveUnverified.body.verification_status, 'unverified_paste');
  const snap1Id = saveUnverified.body.id;

  // Verify state after unverified save
  const stateAfterUnverified = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(stateAfterUnverified.schoolSnapshot.id, snap1Id);
  assert.equal(stateAfterUnverified.schoolSnapshot.verification_status, 'unverified_paste');
  assert.equal(stateAfterUnverified.schoolSnapshot.summary.earnedCredits, 2.5);
  assert.equal(stateAfterUnverified.schoolSnapshot.summary.completedCourses, 5);
  assert.equal(stateAfterUnverified.claimedProgress.earnedCredits, 2.5);
  assert.equal(stateAfterUnverified.verifiedProgress, null); // None verified yet
  assert.equal(stateAfterUnverified.player.coins, initialCoins, 'Unverified paste must not alter coin balance');
  assert.equal(stateAfterUnverified.player.xp, initialXp, 'Unverified paste must not alter XP');

  // Verify GET /api/import/schedule
  const scheduleEndpointRes = await req('GET', 'import/schedule', undefined, 'player');
  assert.equal(scheduleEndpointRes.status, 200);
  assert.equal(scheduleEndpointRes.body.claimed.id, snap1Id);
  assert.equal(scheduleEndpointRes.body.verified, null);
  assert.equal(scheduleEndpointRes.body.history.length, 1);

  // 3. Repeating identical save is idempotent and leaves balances untouched
  const saveIdempotent = await req('POST', 'import/schedule', {
    courses,
    summary: courses.summary,
  }, 'player');
  assert.equal(saveIdempotent.status, 200);
  assert.equal(saveIdempotent.body.idempotent, true);
  assert.equal(saveIdempotent.body.id, snap1Id);

  const stateAfterIdempotent = (await req('GET', 'state', undefined, 'player')).body;
  assert.deepEqual(stateAfterIdempotent.schoolSnapshot, stateAfterUnverified.schoolSnapshot);
  assert.deepEqual(stateAfterIdempotent.player, stateAfterUnverified.player);

  // 4. Save evidence_attached snapshot with valid PNG file
  // Minimal valid 1x1 PNG (base64)
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const saveEvidence = await req('POST', 'import/schedule', {
    courses,
    summary: courses.summary,
    file: pngBase64,
  }, 'player');
  assert.equal(saveEvidence.status, 200);
  assert.equal(saveEvidence.body.verification_status, 'evidence_attached');
  assert.equal(saveEvidence.body.proof_score, 100);
  const snap2Id = saveEvidence.body.id;
  assert.notEqual(snap2Id, snap1Id);

  const stateAfterEvidence = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(stateAfterEvidence.schoolSnapshot.id, snap2Id);
  assert.equal(stateAfterEvidence.schoolSnapshot.verification_status, 'evidence_attached');
  assert.equal(stateAfterEvidence.schoolSnapshot.proof_score, 100);
  assert.ok(stateAfterEvidence.schoolSnapshot.evidence_hash);

  // 5. Enforce RBAC: Player role must NOT be able to self-verify or flag snapshot (return 403)
  const playerReviewSelf = await req('POST', 'import/schedule/review', {
    id: snap2Id,
    decision: 'verified',
  }, 'player');
  assert.equal(playerReviewSelf.status, 403, 'Player role must receive 403 on review endpoint');

  // 6. Reviewer / admin can transition snapshot to verified
  const adminVerify = await req('POST', 'import/schedule/review', {
    id: snap2Id,
    decision: 'verified',
    review_notes: 'Gradebook proof verified by Game Master',
  }, 'master');
  assert.equal(adminVerify.status, 200);
  assert.equal(adminVerify.body.verification_status, 'verified');

  // Verify read endpoints distinguish Claimed vs Verified
  const stateAfterVerify = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(stateAfterVerify.schoolSnapshot.id, snap2Id);
  assert.equal(stateAfterVerify.schoolSnapshot.verification_status, 'verified');
  assert.ok(stateAfterVerify.verifiedSchoolSnapshot);
  assert.equal(stateAfterVerify.verifiedSchoolSnapshot.id, snap2Id);
  assert.equal(stateAfterVerify.verifiedSchoolSnapshot.verification_status, 'verified');
  assert.equal(stateAfterVerify.verifiedProgress.earnedCredits, 2.5);
  assert.equal(stateAfterVerify.verifiedProgress.completedCourses, 5);
  assert.equal(stateAfterVerify.claimedProgress.earnedCredits, 2.5);

  // Verify reward ledger remains untouched (decoupled)
  assert.equal(stateAfterVerify.player.coins, initialCoins);
  assert.equal(stateAfterVerify.player.xp, initialXp);

  // 7. Reviewer / admin can transition snapshot to flagged
  const adminFlag = await req('POST', 'import/schedule/review', {
    id: snap2Id,
    decision: 'flagged',
    review_notes: 'Discrepancy detected during manual review',
  }, 'master');
  assert.equal(adminFlag.status, 200);
  assert.equal(adminFlag.body.verification_status, 'flagged');

  const stateAfterFlag = (await req('GET', 'state', undefined, 'player')).body;
  assert.equal(stateAfterFlag.schoolSnapshot.verification_status, 'flagged');
  assert.equal(stateAfterFlag.schoolSnapshot.review_notes, 'Discrepancy detected during manual review');
  // Latest verified is now null since snap2 was flagged and snap1 was unverified
  assert.equal(stateAfterFlag.verifiedSchoolSnapshot, null);
  assert.equal(stateAfterFlag.verifiedProgress, null);
});
