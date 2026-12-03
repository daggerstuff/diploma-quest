// Cross-system reconciliation (DIP-55): the deterministic state machine that
// compares the school side (pasted schedule snapshots) against the verified
// school copy and the local side (checkpoints, drafts). Inputs are
// server-stamped rows only, so no device clock can move a decision, and
// nothing here ever pushes local practice, XP or coins as USCI credit: every
// item states which side owns the numbers, and the only actions it can ask
// for are "re-paste the copy" and "ask your Game Master to re-review".
//
// There is no USCI write path today (DIP-54 is gated on provider approval),
// so the state machine ends at "school record + local work-in-progress". The
// dead-letter / uncertain-outcome policy for a future submission adapter is
// written in docs/USCI_CONNECTION.md, not in code.

import {matchSchoolRows} from './workspace.mjs';

export const DAY_MS = 86400000;
export const DEFAULT_STALE_COPY_DAYS = 21;

// Deployments (and tests) can tighten the staleness window; the value is in
// whole days and must be at least 1, anything else falls back to the default.
export function staleCopyDays(env = {}) {
  const raw = Number(env.DQ_STALE_COPY_DAYS);
  return Number.isInteger(raw) && raw >= 1 ? raw : DEFAULT_STALE_COPY_DAYS;
}

// A school row is active while the portal says the course has started and is
// neither completed nor canceled. Only active courses can be "stale": a
// completed grade is final and a canceled course is out of scope.
export function schoolRowIsActive(row) {
  return Boolean(row) && row.started !== '-' && row.completed === '-' && row.canceled === '-';
}

// Fields that describe the official school state of a course row. Presence
// (the row itself) is handled separately.
const COMPARED_FIELDS = ['grade', 'submitted', 'total', 'percent', 'started', 'canceled', 'deadline', 'completed'];

// Diff two school rows for one course; returns the changed field names, or
// null when the rows describe the same official state.
export function rowDiff(a, b) {
  if (!a && !b) return null;
  if (!a || !b) return ['presence'];
  const fields = COMPARED_FIELDS.filter(field => a[field] !== b[field]);
  return fields.length ? fields : null;
}

const dateOf = stamp => (stamp ? String(stamp).slice(0, 10) : 'a previous copy');

// Reconcile one curriculum course against the player's snapshot history,
// newest first. Each entry of `history` is a formatted snapshot view
// ({id, saved, verification_status, verified_at, courses}). `now` and
// `staleDays` are injected so the result is a pure function of its inputs.
// Returns {status, items}: status is 'attention' when any item is present,
// 'in-sync' when the latest copy includes the course and nothing needs
// attention, 'no-copy' when no snapshot includes it.
export function reconcileCourse(course, {history = [], now = Date.now(), staleDays = DEFAULT_STALE_COPY_DAYS} = {}) {
  const items = [];
  const latest = history[0] || null;
  const claimed = latest ? matchSchoolRows([course], latest).get(course.id) || null : null;
  const verifiedSnap = history.find(snap => snap.verification_status === 'verified') || null;
  const verified = verifiedSnap ? matchSchoolRows([course], verifiedSnap).get(course.id) || null : null;

  // 1. Changed after verification: the newest copy is not the one the Game
  //    Master verified, and the course row differs from the verified one.
  //    Late grade changes and retakes can legitimately move a grade in either
  //    direction, so the item shows both numbers and never picks a winner.
  if (claimed && verified && latest && latest.id !== verifiedSnap.id) {
    const fields = rowDiff(claimed, verified);
    if (fields) {
      const gradeNote = fields.includes('grade') && claimed.grade != null && verified.grade != null
        ? ` It now shows ${claimed.grade}% where the verified copy showed ${verified.grade}% - late grade changes can go either way.`
        : '';
      items.push({
        id: 'changed-after-verification',
        kind: 'changed_after_verification',
        severity: 'warn',
        source: 'school_copy',
        fields,
        text: `The school copy changed after your Game Master verified it (${dateOf(verifiedSnap.verified_at)}).${gradeNote} Ask them to re-review the new copy.`,
        action: 'review',
      });
    }
  }

  // 2. Stale copy: an active course whose newest copy is older than the
  //    window. The copy is server-stamped, so the age cannot be skewed by a
  //    device clock.
  if (latest && claimed && schoolRowIsActive(claimed)) {
    const ageDays = Math.floor((now - Date.parse(latest.saved)) / DAY_MS);
    if (Number.isFinite(ageDays) && ageDays >= staleDays) {
      items.push({
        id: 'copy-stale',
        kind: 'copy_stale',
        severity: 'info',
        source: 'school_copy',
        days: ageDays,
        text: `This course is still active at the school, but your copy is ${ageDays} days old. Re-paste it from the portal so the record stays honest.`,
        action: 'update_copy',
      });
    }
  }

  // 3. Missing from the newest copy: an earlier copy included the course, the
  //    latest does not. Archived, dropped or an incomplete paste - the copy
  //    can't tell, so the player re-pastes to confirm instead of guessing.
  if (latest && !claimed && history.slice(1).some(snap => matchSchoolRows([course], snap).has(course.id))) {
    items.push({
      id: 'course-missing-from-copy',
      kind: 'course_missing_from_copy',
      severity: 'warn',
      source: 'school_copy',
      text: 'This course was in an earlier copy but not the latest one. It may be archived or the paste may be incomplete - re-paste the portal schedule to confirm.',
      action: 'update_copy',
    });
  }

  const status = items.length ? 'attention' : claimed ? 'in-sync' : 'no-copy';
  return {status, items};
}
