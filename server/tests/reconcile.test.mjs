import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileCourse, rowDiff, schoolRowIsActive, staleCopyDays, DAY_MS, DEFAULT_STALE_COPY_DAYS} from '../reconcile.mjs';

const EL = {id: 'EL001', code: 'EL001', name: 'English', credits: 1, modules: [{name: 'm1'}, {name: 'm2'}]};
const SS = {id: 'SS001', code: 'SS001', name: 'Social Studies', credits: 1, modules: []};

const row = (code, grade, extra = {}) => ({
  code,
  title: 'Course',
  grade,
  submitted: 8,
  total: 8,
  percent: 100,
  started: '1/2/2025',
  canceled: '-',
  deadline: '5/2/2025',
  completed: '-',
  ...extra,
});

const snap = (id, saved, verification_status, courses, extra = {}) => ({
  id,
  saved,
  verification_status,
  verified_at: verification_status === 'verified' ? saved : null,
  courses,
  ...extra,
});

const NOW = Date.parse('2026-12-01T12:00:00Z');
const daysAgo = days => new Date(NOW - days * DAY_MS).toISOString();

test('no history is no-copy, with nothing to show', () => {
  const r = reconcileCourse(EL, {history: [], now: NOW});
  assert.deepEqual(r, {status: 'no-copy', items: []});
});

test('a course absent from every copy stays no-copy, not missing', () => {
  const history = [snap('s2', daysAgo(1), 'unverified_paste', [row('EL001', 91)]), snap('s1', daysAgo(2), 'unverified_paste', [row('EL001', 90)])];
  const r = reconcileCourse(SS, {history, now: NOW});
  assert.equal(r.status, 'no-copy');
  assert.equal(r.items.length, 0);
});

test('a single verified copy is in-sync', () => {
  const v = snap('s1', daysAgo(1), 'verified', [row('EL001', 91)]);
  const r = reconcileCourse(EL, {history: [v], now: NOW});
  assert.equal(r.status, 'in-sync');
  assert.equal(r.items.length, 0);
});

test('a re-paste identical to the verified copy is in-sync (idempotent replay)', () => {
  const v = snap('s1', daysAgo(2), 'verified', [row('EL001', 91)]);
  const replay = snap('s2', daysAgo(0.5), 'unverified_paste', [row('EL001', 91)]);
  const r = reconcileCourse(EL, {history: [replay, v], now: NOW});
  assert.equal(r.status, 'in-sync');
  assert.equal(r.items.length, 0);
});

test('a grade change after verification is an explicit conflict with both numbers', () => {
  const v = snap('s1', daysAgo(5), 'verified', [row('EL001', 91)]);
  const newer = snap('s2', daysAgo(0.2), 'unverified_paste', [row('EL001', 88)]);
  const r = reconcileCourse(EL, {history: [newer, v], now: NOW});
  assert.equal(r.status, 'attention');
  assert.equal(r.items.length, 1);
  const item = r.items[0];
  assert.equal(item.kind, 'changed_after_verification');
  assert.equal(item.severity, 'warn');
  assert.equal(item.source, 'school_copy');
  assert.deepEqual(item.fields, ['grade']);
  assert.equal(item.action, 'review');
  assert.match(item.text, /88% where the verified copy showed 91%/);
  assert.match(item.text, /2026-11-26/);
});

test('a submission regression (retake) flags the count fields, not the grade', () => {
  const v = snap('s1', daysAgo(5), 'verified', [row('EL001', 91, {submitted: 8, total: 8})]);
  const newer = snap('s2', daysAgo(0.2), 'unverified_paste', [row('EL001', 91, {submitted: 7, total: 9})]);
  const r = reconcileCourse(EL, {history: [newer, v], now: NOW});
  assert.deepEqual(r.items.map(i => i.kind), ['changed_after_verification']);
  assert.deepEqual(r.items[0].fields.sort(), ['submitted', 'total']);
  assert.doesNotMatch(r.items[0].text, /where the verified copy showed/);
});

test('a course missing from the newest copy is flagged only when an earlier copy had it', () => {
  const v = snap('s1', daysAgo(5), 'verified', [row('EL001', 91), row('SS001', 70, {completed: '4/2/2025'})]);
  const newer = snap('s2', daysAgo(0.2), 'unverified_paste', [row('EL001', 91)]);
  const ss = reconcileCourse(SS, {history: [newer, v], now: NOW});
  assert.equal(ss.status, 'attention');
  assert.deepEqual(ss.items.map(i => i.kind), ['course_missing_from_copy']);
  assert.equal(ss.items[0].action, 'update_copy');
  // The course that is still there is untouched.
  const el = reconcileCourse(EL, {history: [newer, v], now: NOW});
  assert.equal(el.status, 'in-sync');
});

test('an active course with an old copy is stale; a completed course is not', () => {
  const active = snap('s1', daysAgo(30), 'unverified_paste', [row('EL001', 91)]);
  const rActive = reconcileCourse(EL, {history: [active], now: NOW, staleDays: DEFAULT_STALE_COPY_DAYS});
  assert.deepEqual(rActive.items.map(i => i.kind), ['copy_stale']);
  assert.equal(rActive.items[0].days, 30);
  assert.equal(rActive.items[0].action, 'update_copy');

  const completed = snap('s2', daysAgo(30), 'unverified_paste', [row('EL001', 95, {completed: '5/2/2025'})]);
  const rDone = reconcileCourse(EL, {history: [completed], now: NOW, staleDays: DEFAULT_STALE_COPY_DAYS});
  assert.equal(rDone.items.length, 0);

  const fresh = snap('s3', daysAgo(20), 'unverified_paste', [row('EL001', 91)]);
  const rFresh = reconcileCourse(EL, {history: [fresh], now: NOW, staleDays: DEFAULT_STALE_COPY_DAYS});
  assert.equal(rFresh.items.length, 0);
});

test('items stack: changed after verification and stale both appear', () => {
  const v = snap('s1', daysAgo(40), 'verified', [row('EL001', 91)]);
  const newer = snap('s2', daysAgo(25), 'unverified_paste', [row('EL001', 90)]);
  const r = reconcileCourse(EL, {history: [newer, v], now: NOW, staleDays: 21});
  assert.deepEqual(r.items.map(i => i.kind).sort(), ['changed_after_verification', 'copy_stale']);
});

test('rowDiff: presence and field-level diffs', () => {
  assert.equal(rowDiff(null, null), null);
  assert.deepEqual(rowDiff(null, row('EL001', 91)), ['presence']);
  assert.deepEqual(rowDiff(row('EL001', 91), row('EL001', 91)), null);
  assert.deepEqual(rowDiff(row('EL001', 91, {canceled: '3/3/2025'}), row('EL001', 91)).sort(), ['canceled']);
});

test('schoolRowIsActive: started, not completed, not canceled', () => {
  assert.equal(schoolRowIsActive(null), false);
  assert.equal(schoolRowIsActive(row('EL001', 91)), true);
  assert.equal(schoolRowIsActive(row('EL001', 91, {started: '-'})), false);
  assert.equal(schoolRowIsActive(row('EL001', 91, {completed: '5/2/2025'})), false);
  assert.equal(schoolRowIsActive(row('EL001', 91, {canceled: '3/3/2025'})), false);
});

test('staleCopyDays: integer days at least 1, anything else falls back', () => {
  assert.equal(staleCopyDays({DQ_STALE_COPY_DAYS: '7'}), 7);
  assert.equal(staleCopyDays({DQ_STALE_COPY_DAYS: 7}), 7);
  assert.equal(staleCopyDays({DQ_STALE_COPY_DAYS: '0'}), DEFAULT_STALE_COPY_DAYS);
  assert.equal(staleCopyDays({DQ_STALE_COPY_DAYS: '2.5'}), DEFAULT_STALE_COPY_DAYS);
  assert.equal(staleCopyDays({DQ_STALE_COPY_DAYS: 'soon'}), DEFAULT_STALE_COPY_DAYS);
  assert.equal(staleCopyDays({}), DEFAULT_STALE_COPY_DAYS);
});

test('the result is a pure function of its inputs (replay determinism)', () => {
  const v = snap('s1', daysAgo(5), 'verified', [row('EL001', 91), row('SS001', 70)]);
  const newer = snap('s2', daysAgo(0.2), 'unverified_paste', [row('EL001', 88)]);
  const a = reconcileCourse(EL, {history: [newer, v], now: NOW});
  const b = reconcileCourse(EL, {history: [newer, v], now: NOW});
  assert.deepEqual(a, b);
  // Clock skew on the caller side never changes the output for fixed inputs.
  const c = reconcileCourse(EL, {history: [newer, v], now: NOW + 7 * DAY_MS});
  assert.equal(c.items[0].kind, 'changed_after_verification');
});
