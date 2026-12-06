import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './testkit.mjs';
import {
  matchSchoolRows,
  lessonDraftRef,
  normalizePortal,
  providerInfo,
  USCI_PORTAL_DEFAULT,
  workspaceView,
} from '../workspace.mjs';

const curriculum = [
  {id: 'EL001', code: 'EL001', name: 'English 9', credits: 1, modules: [{name: 'Reading', learn: 'Read closely.', mastery: 'Explain a theme.'}]},
  {id: 'SS001', code: 'SS001', name: 'Civics', credits: 1, modules: [{name: 'Government', learn: 'How it works.', mastery: 'Describe a branch.'}]},
  {id: 'FTXXX-19', code: 'FTXXX', name: 'Fitness Elective A', credits: 0.5, modules: []},
  {id: 'FTXXX-20', code: 'FTXXX', name: 'Fitness Elective B', credits: 0.5, modules: []},
];

test('school rows match by code or id, never by title or an ambiguous base', () => {
  const snapshot = {
    saved: '2026-12-02T00:00:00.000Z',
    courses: [
      {code: 'EL001-1', title: 'English 9', grade: 91},
      {code: 'FTXXX-19', title: 'Fitness Elective A', grade: 88},
      {code: 'ZZ999-1', title: 'English 9', grade: 100},
    ],
  };
  const matched = matchSchoolRows(curriculum, snapshot);
  assert.equal(matched.get('EL001').grade, 91, 'a versioned schedule code maps to its base course');
  assert.equal(matched.get('FTXXX-19').grade, 88, 'an exact id wins over the shared base code');
  assert.equal(matched.has('FTXXX-20'), false);
  assert.equal(matched.has('SS001'), false);
  // A row whose title happens to equal a course name is still unmatched: the code is the only key.
  assert.equal([...matched.values()].some(row => row.code === 'ZZ999-1'), false);
  // A bare shared base is ambiguous and must not attach one fitness grade to both courses.
  assert.equal(matchSchoolRows(curriculum, {courses: [{code: 'FTXXX-1', title: 'Fitness'}]}).size, 0);
  assert.equal(matchSchoolRows(curriculum, null).size, 0);
});

test('the workspace view joins school rows, checkpoints and lesson drafts', () => {
  const claimed = {saved: '2026-12-02T00:00:00.000Z', courses: [{code: 'EL001-1', title: 'English 9', grade: 91}]};
  const verified = {saved: '2026-12-02T00:00:00.000Z', verified_at: '2026-12-03T00:00:00.000Z', courses: [{code: 'EL001-1', title: 'English 9', grade: 91}]};
  const view = workspaceView({
    curriculum,
    claimed,
    verified,
    practice: {'EL001::0': {state: 'practiced', daysSince: 2}},
    checkpoints: [
      {scope: 'module', ref: 'EL001#0', position: 'opened', updated: '2026-12-02T12:00:00.000Z'},
      {scope: 'course', ref: 'EL001', position: 'module-1', updated: '2026-12-02T11:00:00.000Z'},
    ],
    drafts: [{id: 'd1', assignment_ref: lessonDraftRef('EL001', 0), revision: 3, updated: '2026-12-02T12:30:00.000Z'}],
    courseId: 'EL001',
  });
  assert.equal(view.courses.length, 1);
  const [course] = view.courses;
  assert.equal(course.school.claimed.grade, 91);
  assert.equal(course.school.verified.grade, 91);
  assert.equal(course.school.verified_at, verified.verified_at);
  assert.equal(course.modules[0].practice.state, 'practiced');
  assert.equal(course.modules[0].checkpoint.position, 'opened');
  assert.equal(course.modules[0].draft.revision, 3);
  assert.equal(course.lastVisited.index, 0);
  // A course-scoped checkpoint is not a lesson checkpoint and must not become "last visited".
  const withoutModule = workspaceView({curriculum, checkpoints: [{scope: 'course', ref: 'EL001', position: 'x', updated: '2026-12-02T11:00:00.000Z'}], courseId: 'EL001'});
  assert.equal(withoutModule.courses[0].lastVisited, null);
});

test('a configured portal is accepted only as an HTTPS origin', () => {
  assert.equal(normalizePortal(undefined), USCI_PORTAL_DEFAULT);
  assert.equal(normalizePortal('http://plain.example/path'), USCI_PORTAL_DEFAULT);
  assert.equal(normalizePortal('https://user:pass@portal.example/'), USCI_PORTAL_DEFAULT);
  assert.equal(normalizePortal('not a url'), USCI_PORTAL_DEFAULT);
  assert.equal(normalizePortal('https://portal.example/path?x=1'), 'https://portal.example/');
  const info = providerInfo('https://portal.example/path');
  assert.deepEqual(Object.keys(info).sort(), ['connected', 'name', 'notice', 'portal']);
  assert.equal(info.connected, false);
});

async function harness(t, env = {}) {
  const srv = await startServer(t, {prefix: 'dq-workspace-', env: {DQ_TEST: '0', ...env}});
  const {base} = srv;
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
  assert.equal((await req('POST', 'setup', {username: 'master', password: 'strong-password-1234'})).status, 201);
  const invite = (await req('POST', 'invite', {})).body.invite;
  assert.equal((await req('POST', 'register',{acceptPolicy:true,invite, name: 'Tay', username: 'tailer', password: 'player-strong-password'}, 'player')).status, 201);
  assert.equal((await req('POST', 'consent', {category: 'coursework', granted: true}, 'player')).status, 200);
  return {req};
}

const scheduleText = `1 of 24 credits 4% complete 91% cumulative grade 3.7 GPA
Course Grade Submitted % Complete Started Canceled Deadline Completed
EL001-1 English 9
Instructor: Jane Doe
91.00% 8 of 8 100% complete 1/2/2025 - 2/15/2025 1/20/2025
SS001-1 Civics
Instructor: Jane Doe
- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -`;

test('workspace API: bootstrap provider, school snapshot, checkpoints, drafts and verification', async t => {
  const {req} = await harness(t);
  const {parseSchedule} = await import('../public/usci-schedule.js');
  const courses = parseSchedule(scheduleText);
  assert.equal(courses.length, 2);

  const boot = await req('GET', 'bootstrap', undefined, 'player');
  assert.equal(boot.body.usci.portal, USCI_PORTAL_DEFAULT);
  assert.equal(boot.body.usci.connected, false);
  assert.match(boot.body.usci.notice, /no USCI connection/i);

  assert.equal((await req('GET', 'workspace', undefined, 'master')).status, 403);
  const empty = await req('GET', 'workspace', undefined, 'player');
  assert.equal(empty.status, 200);
  assert.equal(empty.body.courses.length, 28);
  assert.ok(empty.body.courses.every(course => course.school.claimed === null));
  assert.equal(empty.body.provider.connected, false);

  const one = await req('GET', 'workspace/EL001', undefined, 'player');
  assert.equal(one.status, 200);
  assert.equal(one.body.courses.length, 1);
  assert.ok(one.body.courses[0].modules.length > 0);
  assert.equal((await req('GET', 'workspace/NOPE', undefined, 'player')).status, 404);
  assert.equal((await req('GET', 'workspace/..%2Fetc', undefined, 'player')).status, 400);
  assert.equal((await req('GET', 'workspace/%E0%A4%A', undefined, 'player')).status, 400);

  const saved = await req('POST', 'import/schedule', {courses, summary: courses.summary}, 'player');
  assert.equal(saved.status, 200);
  const claimed = await req('GET', 'workspace/EL001', undefined, 'player');
  assert.equal(claimed.body.courses[0].school.claimed.code, 'EL001-1');
  assert.equal(claimed.body.courses[0].school.claimed.grade, 91);
  assert.equal(claimed.body.courses[0].school.claimed.submitted, 8);
  assert.equal(claimed.body.courses[0].school.claimed.total, 8);
  assert.ok(claimed.body.courses[0].school.saved);
  assert.equal(claimed.body.courses[0].school.verified, null);
  const civics = await req('GET', 'workspace/SS001', undefined, 'player');
  assert.equal(civics.body.courses[0].school.claimed.code, 'SS001-1');
  // No title matching: an untouched course keeps no school row.
  assert.equal((await req('GET', 'workspace/EL002', undefined, 'player')).body.courses[0].school.claimed, null);

  assert.equal((await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'opened'}, 'player')).status, 200);
  const draft = await req('POST', 'drafts', {assignment_ref: lessonDraftRef('EL001', 0), title: 'Reading notes', body: 'A theme is...'}, 'player');
  assert.equal(draft.status, 201);
  const resumed = await req('GET', 'workspace/EL001', undefined, 'player');
  assert.equal(resumed.body.courses[0].modules[0].checkpoint.position, 'opened');
  assert.equal(resumed.body.courses[0].modules[0].draft.id, draft.body.draft.id);
  assert.equal(resumed.body.courses[0].lastVisited.index, 0);
  // The lesson's draft and checkpoint stay on that lesson.
  const other = await req('GET', 'workspace/EL002', undefined, 'player');
  assert.equal(other.body.courses[0].modules[0].checkpoint, null);
  assert.equal(other.body.courses[0].modules[0].draft, null);

  const verified = await req('POST', 'import/schedule/review', {id: saved.body.id, decision: 'verify'}, 'master');
  assert.equal(verified.status, 200);
  const after = await req('GET', 'workspace/EL001', undefined, 'player');
  assert.equal(after.body.courses[0].school.verified.code, 'EL001-1');
  assert.ok(after.body.courses[0].school.verified_at);
});

// DIP-55 replay/chaos fixture: a reconnect redelivering the same paste must not
// double-import, a late grade change must surface as an explicit conflict, a
// stale-tab re-paste must flip the display back on the latest copy, and the
// local work (drafts, checkpoints) must survive all of it.
test('replay and chaos: no double import, explicit conflicts, revision-checked checkpoints, drafts survive', async t => {
  const {req} = await harness(t);
  const {parseSchedule} = await import('../public/usci-schedule.js');

  // Baseline copy A, verified by the Game Master.
  const A = parseSchedule(scheduleText);
  const savedA = await req('POST', 'import/schedule', {courses: A, summary: A.summary}, 'player');
  assert.equal(savedA.status, 200);
  assert.equal((await req('POST', 'import/schedule/review', {id: savedA.body.id, decision: 'verify'}, 'master')).status, 200);

  // Local work-in-progress that must survive the rest of the chaos.
  const firstCp = await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'opened'}, 'player');
  assert.equal(firstCp.status, 200);
  assert.equal(firstCp.body.revision, 1);
  const draft = await req('POST', 'drafts', {assignment_ref: lessonDraftRef('EL001', 0), title: 'Reading notes', body: 'A theme is...'}, 'player');
  assert.equal(draft.status, 201);

  // Copy B: a late grade change plus a submission regression on EL001 (a
  // retake: 8 of 8 completed becomes 7 of 9 in progress), and SS001 dropped
  // from the paste.
  const B = parseSchedule(`Course Grade Submitted % Complete Started Canceled Deadline Completed
EL001-1 English 9
Instructor: Jane Doe
88.00% 7 of 9 78% complete 1/2/2025 - 2/15/2025 -`);
  const savedB = await req('POST', 'import/schedule', {courses: B}, 'player');
  assert.equal(savedB.status, 200);
  assert.notEqual(savedB.body.id, savedA.body.id);

  const el = (await req('GET', 'workspace/EL001', undefined, 'player')).body.courses[0];
  assert.equal(el.reconciliation.status, 'attention');
  assert.deepEqual(el.reconciliation.items.map(i => i.kind), ['changed_after_verification']);
  assert.equal(el.reconciliation.items[0].source, 'school_copy');
  assert.deepEqual(el.reconciliation.items[0].fields.slice().sort(), ['completed', 'grade', 'percent', 'submitted', 'total']);
  assert.match(el.reconciliation.items[0].text, /88% where the verified copy showed 91%/);
  const ss = (await req('GET', 'workspace/SS001', undefined, 'player')).body.courses[0];
  assert.equal(ss.reconciliation.status, 'attention');
  assert.deepEqual(ss.reconciliation.items.map(i => i.kind), ['course_missing_from_copy']);
  const root = await req('GET', 'workspace', undefined, 'player');
  assert.equal(root.body.attention, 2);

  // Exact replay of B (a reconnect redelivering the same paste): the same
  // snapshot comes back and nothing new is appended.
  const replayB = await req('POST', 'import/schedule', {courses: B}, 'player');
  assert.equal(replayB.status, 200);
  assert.equal(replayB.body.idempotent, true);
  assert.equal(replayB.body.id, savedB.body.id);
  const elAfterReplay = (await req('GET', 'workspace/EL001', undefined, 'player')).body.courses[0];
  assert.deepEqual(elAfterReplay.reconciliation, el.reconciliation);

  // A stale tab re-pastes the older copy A: the latest copy flips back, the
  // verified course is in-sync again, and the missing course returns.
  const reA = await req('POST', 'import/schedule', {courses: A, summary: A.summary}, 'player');
  assert.equal(reA.status, 200);
  assert.equal(reA.body.idempotent, undefined);
  assert.notEqual(reA.body.id, savedA.body.id);
  const elBack = (await req('GET', 'workspace/EL001', undefined, 'player')).body.courses[0];
  assert.equal(elBack.reconciliation.status, 'in-sync');
  const ssBack = (await req('GET', 'workspace/SS001', undefined, 'player')).body.courses[0];
  assert.equal(ssBack.reconciliation.status, 'in-sync');
  assert.equal((await req('GET', 'workspace', undefined, 'player')).body.attention, 0);

  // Checkpoint optimistic concurrency: revision 1 is on file from above.
  const c2 = await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'module-1', base_revision: 1}, 'player');
  assert.equal(c2.status, 200);
  assert.equal(c2.body.revision, 2);
  const staleCp = await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'module-2', base_revision: 1}, 'player');
  assert.equal(staleCp.status, 409);
  assert.equal(staleCp.body.revision, 2);
  assert.equal(staleCp.body.position, 'module-1');
  // The other device's position is what stayed on file.
  const cp = (await req('GET', 'workspace/EL001', undefined, 'player')).body.courses[0].modules[0].checkpoint;
  assert.equal(cp.position, 'module-1');
  assert.equal(cp.revision, 2);
  // Resaving the same position with the fresh revision is an idempotent no-op.
  const same = await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'module-1', base_revision: 2}, 'player');
  assert.equal(same.status, 200);
  assert.equal(same.body.unchanged, true);
  assert.equal(same.body.revision, 2);

  // The draft survived every step of the chaos.
  const drafts = (await req('GET', 'drafts', undefined, 'player')).body;
  assert.equal(drafts.drafts.length, 1);
  assert.equal(drafts.drafts[0].id, draft.body.draft.id);
  assert.equal(drafts.drafts[0].excerpt, 'A theme is...');
});

test('workspace portal follows a valid HTTPS deployment setting and refuses a downgrade', async t => {
  const plain = await harness(t, {DQ_USCI_PORTAL: 'http://plain.example/path'});
  const downgraded = await plain.req('GET', 'bootstrap', undefined, 'player');
  assert.equal(downgraded.body.usci.portal, USCI_PORTAL_DEFAULT);

  const custom = await harness(t, {DQ_USCI_PORTAL: 'https://portal.example/path?x=1'});
  const upgraded = await custom.req('GET', 'bootstrap', undefined, 'player');
  assert.equal(upgraded.body.usci.portal, 'https://portal.example/');
});

test('the workspace reports the read-only sync status instead of implying a connection', async t => {
  const {req} = await harness(t);
  const before = await req('GET', 'workspace', undefined, 'player');
  assert.equal(before.status, 200);
  assert.deepEqual([before.body.sync.status, before.body.sync.stale], ['unknown', true], 'no sync yet is unknown and stale, never "connected"');

  const document = {sourceTime: new Date().toISOString(), courses: [{code: 'EL001-1', title: 'English 9', grade: 'A', percent: 40}]};
  const synced = await req('POST', 'bridge/sync', {source: 'fixture', document}, 'master');
  assert.deepEqual([synced.body.status, synced.body.applied], ['ok', true]);

  const after = await req('GET', 'workspace', undefined, 'player');
  assert.deepEqual([after.body.sync.status, after.body.sync.applied, after.body.sync.stale], ['ok', true, false]);
  assert.equal(after.body.sync.ageDays, 0);

  const refused = await req('POST', 'bridge/sync', {source: 'fixture', document: {sourceTime: '2020-01-01T00:00:00.000Z', courses: []}}, 'master');
  assert.deepEqual([refused.body.status, refused.body.applied], ['stale', false]);
  const still = await req('GET', 'workspace', undefined, 'player');
  assert.deepEqual([still.body.sync.status, still.body.sync.stale], ['stale', false], 'a refused attempt is shown, and the applied data keeps its real age');
});
