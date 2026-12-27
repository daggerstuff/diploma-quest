#!/usr/bin/env node
// Walks the pilot-acceptance checklist's server contract against a running server.
// It is proof for docs/PILOT_RUNBOOK.md, not a replacement for the human checklist:
// it checks what the API does, not what a pilot runner sees on a screen.
//
//   DQ_DATA_DIR=$(mktemp -d) PORT=3000 node server/server.mjs &
//   node scripts/check-pilot-workspace.mjs http://127.0.0.1:3000
//
// The target must be a server on a fresh data directory. Every assertion prints the
// observation it made, so a reader can see what actually happened.
import {parseSchedule} from '../server/public/usci-schedule.js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const cookies = {master: '', player: '', anon: ''};
const results = [];

async function req(method, path, payload, who = 'master') {
  const response = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      ...(payload === undefined ? {} : {'Content-Type': 'application/json'}),
      ...(cookies[who] ? {Cookie: cookies[who]} : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const set = response.headers.get('set-cookie');
  if (set && who !== 'anon') cookies[who] = set.split(';')[0];
  let body = null;
  try { body = await response.json(); } catch {}
  return {status: response.status, body};
}

function check(step, ok, detail) {
  results.push({step, ok});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step} — ${detail}`);
}

// The repository's own two-course fixture. Its header (1 credit, 3.7 GPA) disagrees with
// its rows (one completed 0.5-credit course at 91%), so the integrity check flags it.
// That is expected and is asserted below; it is not a defect.
const scheduleText = `1 of 24 credits 4% complete 91% cumulative grade 3.7 GPA
Course Grade Submitted % Complete Started Canceled Deadline Completed
EL001-1 English 9
Instructor: Jane Doe
91.00% 8 of 8 100% complete 1/2/2025 - 2/15/2025 1/20/2025
SS001-1 Civics
Instructor: Jane Doe
- 0 of 8 0% complete 4/25/2025 - 6/1/2025 -`;

let r = await req('GET', 'bootstrap', undefined, 'anon');
check('1. fresh server', r.body?.initialized === false, `initialized=${r.body?.initialized}`);
// Every later step assumes no account exists yet. Without this guard a stale data
// directory produces a cascade of misleading results instead of one clear failure.
if (r.body?.initialized !== false) {
  console.error(`\nAborting: ${base} is not a fresh server (initialized=${r.body?.initialized}).`);
  console.error('Start it with an empty DQ_DATA_DIR, as shown at the top of this script.');
  process.exit(1);
}

r = await req('POST', 'setup', {username: 'master', password: 'strong-password-1234'});
check('2. master setup', r.status === 201, `status ${r.status}`);

r = await req('POST', 'invite', {});
const invite = r.body?.invite;
check('3. invite', r.status === 201 && typeof invite === 'string', `expiresHours=${r.body?.expiresHours}`);

r = await req('POST', 'register', {invite, name: 'Tay', username: 'tailer', password: 'player-strong-password', acceptPolicy: true}, 'player');
check('3b. register', r.status === 201, `status ${r.status}`);

r = await req('GET', 'bootstrap', undefined, 'player');
check('3c. player role', r.body?.user?.role === 'player', `role=${r.body?.user?.role}`);
check('3d. provider claims no connection', r.body?.usci?.connected === false && /no USCI connection/i.test(r.body?.usci?.notice || ''),
  `connected=${r.body?.usci?.connected} portal=${r.body?.usci?.portal}`);

r = await req('POST', 'drafts', {assignment_ref: 'usci:EL001/module-1', title: 'x', body: 'x'}, 'player');
check('4. consent gate', r.status === 403, `status ${r.status}`);
r = await req('POST', 'consent', {category: 'coursework', granted: true}, 'player');
check('4b. grant coursework consent', r.status === 200 && r.body?.categories?.find(c => c.key === 'coursework')?.granted === true, `status ${r.status}`);

const parsed = parseSchedule(scheduleText);
check('5. paste parses', parsed.length === 2, `${parsed.length} course rows`);
r = await req('POST', 'import/schedule/preview', {courses: parsed, summary: parsed.summary}, 'player');
check('5b. preview flags the inconsistent fixture', r.body?.verification_status === 'flagged',
  `status=${r.body?.verification_status} failures=${r.body?.integrity_checks?.failures?.length ?? 0}`);
r = await req('POST', 'import/schedule', {courses: parsed, summary: parsed.summary}, 'player');
const snapshotId = r.body?.id;
check('5c. save snapshot', r.status === 200 && !!snapshotId, `status=${r.body?.verification_status}`);

r = await req('GET', 'workspace/EL001', undefined, 'player');
let course = r.body?.courses?.[0];
check('6. claimed record', r.status === 200 && course?.school?.claimed?.grade === 91 && course?.school?.verified === null,
  `status ${r.status} claimed grade=${course?.school?.claimed?.grade} verified=${JSON.stringify(course?.school?.verified)}`);
check('6b. claimed and verified are distinct', 'claimed' in (course?.school || {}) && 'verified' in (course?.school || {}),
  `school keys=${Object.keys(course?.school || {}).join(',')}`);

r = await req('GET', 'workspace/EL002', undefined, 'player');
check('7. no title matching', r.status === 200 && r.body?.courses?.[0]?.school?.claimed === null, `status ${r.status} claimed=${JSON.stringify(r.body?.courses?.[0]?.school?.claimed)}`);

r = await req('GET', 'workspace', undefined, 'master');
check('8. master refused workspace', r.status === 403, `status ${r.status}`);

r = await req('PUT', 'checkpoints', {scope: 'module', ref: 'EL001#0', position: 'opened'}, 'player');
check('9. checkpoint write', r.status === 200, `status ${r.status}`);
r = await req('POST', 'drafts', {source: 'usci', assignment_ref: 'usci:EL001/module-1', title: 'English 9 · Reading', body: 'A theme is the idea under the story.'}, 'player');
const draftId = r.body?.draft?.id;
check('9b. draft create', r.status === 201 && !!draftId, `revision=${r.body?.draft?.revision}`);

r = await req('GET', 'workspace/EL001', undefined, 'player');
course = r.body?.courses?.[0];
check('9c. workspace joins checkpoint+draft', r.status === 200 && course?.modules?.[0]?.checkpoint?.position === 'opened' && course?.modules?.[0]?.draft?.id === draftId,
  `status ${r.status} checkpoint=${course?.modules?.[0]?.checkpoint?.position}`);
check('9d. lastVisited', r.status === 200 && course?.lastVisited?.index === 0, `index=${course?.lastVisited?.index}`);

r = await req('POST', 'drafts', {source: 'usci', assignment_ref: 'usci:EL001/module-1', title: 'English 9 · Reading', body: 'Edited.', revision: 1, draft_id: draftId}, 'player');
check('10. revision bump', r.status === 200 && r.body?.draft?.revision === 2, `revision=${r.body?.draft?.revision}`);
r = await req('POST', 'drafts', {source: 'usci', assignment_ref: 'usci:EL001/module-1', title: 'English 9 · Reading', body: 'Stale.', revision: 1, draft_id: draftId}, 'player');
check('10b. stale revision refused', r.status === 409, `status ${r.status}`);

r = await req('GET', `drafts/${draftId}/export`, undefined, 'player');
check('11. export notice', r.status === 200 && /Not submitted to USCI/.test(r.body?.notice || ''), `status ${r.status} format=${r.body?.format}`);

r = await req('POST', 'import/schedule/review', {id: snapshotId, decision: 'verify'}, 'master');
check('12. master verify', r.status === 200 && r.body?.verification_status === 'verified', `status ${r.status} score=${r.body?.proof_score}`);
r = await req('GET', 'workspace/EL001', undefined, 'player');
course = r.body?.courses?.[0];
check('12b. verified now distinct from claimed', r.status === 200 && course?.school?.verified?.grade === 91 && !!course?.school?.verified_at,
  `status ${r.status} verified_at=${course?.school?.verified_at}`);

r = await req('POST', 'import/schedule/review', {id: snapshotId, decision: 'verify'}, 'player');
check('13. player cannot verify', r.status === 403, `status ${r.status}`);

r = await req('GET', 'workspace', undefined, 'player');
check('14. course index', r.status === 200 && r.body?.courses?.length === 28 && r.body?.provider?.connected === false, `status ${r.status} ${r.body?.courses?.length} courses`);

r = await req('DELETE', `drafts/${draftId}`, undefined, 'player');
check('15. discard needs revision', r.status === 400, `status ${r.status}`);
r = await req('DELETE', `drafts/${draftId}?revision=2`, undefined, 'player');
check('15b. discard with revision', r.status === 200, `status ${r.status}`);
r = await req('GET', 'workspace/EL001', undefined, 'player');
course = r.body?.courses?.[0];
check('15c. discarded draft leaves workspace', r.status === 200 && course?.modules?.[0]?.draft === null, `status ${r.status} draft=${JSON.stringify(course?.modules?.[0]?.draft)}`);

r = await req('GET', 'workspace/..%2Fetc', undefined, 'player');
check('16. traversal refused', r.status === 400, `status ${r.status}`);
r = await req('GET', 'workspace/NOPE', undefined, 'player');
check('16b. unknown course', r.status === 404, `status ${r.status}`);

const failures = results.filter(result => !result.ok);
console.log(`\n${results.length - failures.length}/${results.length} checks passed`);
process.exitCode = failures.length ? 1 : 0;
