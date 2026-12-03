// USCI coursework workspace (DIP-52) and zero-friction handoff (DIP-56).
//
// There is still no USCI connection (DIP-48/DIP-49), so this module never claims
// one. It joins the local curriculum with three things the player already owns:
// the manually copied school schedule, local lesson checkpoints and local drafts.
// A course row marked "From USCI" is a pasted snapshot, not a live read; a lesson
// marked "Opens USCI" happens in the official portal. Nothing here submits.

import {reconcileCourse} from './reconcile.mjs';

export const USCI_PORTAL_DEFAULT = 'https://my.uscareerinstitute.edu/';
export const USCI_NOTICE =
  'Diploma Quest has no USCI connection. Anything marked "Opens USCI" happens in the official portal; nothing here is submitted to the school.';

// A configured portal is only accepted as an HTTPS origin: a path, query,
// credentials or plain HTTP would turn a link into something else.
export function normalizePortal(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return USCI_PORTAL_DEFAULT;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return USCI_PORTAL_DEFAULT;
    return url.origin + '/';
  } catch {
    return USCI_PORTAL_DEFAULT;
  }
}

export function providerInfo(rawPortal) {
  return { name: 'USCI', portal: normalizePortal(rawPortal), connected: false, notice: USCI_NOTICE };
}

const matchKey = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// The portal's schedule uses a versioned code (`EL001-1`); the curriculum uses the
// base (`EL001`). Strip one trailing version segment, never more.
const baseCode = value => String(value ?? '').trim().replace(/-\d+$/, '');

// Match schedule rows to curriculum courses without guessing:
//   1. the exact code or id;
//   2. otherwise one version suffix off, but only when exactly one curriculum
//      course owns that base. `FTXXX-19` matches by id; a bare `FTXXX-1` matches
//      neither fitness elective because two courses share the base.
// Titles are never used: a title that resembles a code must not move a grade.
export function matchSchoolRows(curriculum, snapshot) {
  const matches = new Map();
  if (!snapshot || !Array.isArray(snapshot.courses)) return matches;
  const exact = new Map();
  const base = new Map();
  for (const course of curriculum) {
    for (const value of [course.id, course.code]) {
      const key = matchKey(value);
      if (!key) continue;
      if (!exact.has(key)) exact.set(key, []);
      exact.get(key).push(course.id);
      const baseKey = matchKey(baseCode(value));
      if (!base.has(baseKey)) base.set(baseKey, new Set());
      base.get(baseKey).add(course.id);
    }
  }
  for (const row of snapshot.courses) {
    const key = matchKey(row.code);
    if (!key) continue;
    const direct = exact.get(key);
    if (direct && direct.length === 1) {
      matches.set(direct[0], row);
      continue;
    }
    const owners = base.get(matchKey(baseCode(row.code)));
    if (owners && owners.size === 1) matches.set([...owners][0], row);
  }
  return matches;
}

// Drafts for a local lesson use a stable local reference. It is deliberately
// namespaced so a future provider-supplied assignment reference cannot collide
// with it, and the UI still calls the result a Diploma Quest draft.
export function lessonDraftRef(courseId, index) {
  return `usci:${courseId}/module-${index + 1}`;
}

const checkpointView = row => (row ? { position: row.position, updated: row.updated, revision: row.revision ?? 1 } : null);
const draftView = row => (row ? { id: row.id, revision: row.revision, updated: row.updated } : null);

// Build the player-facing view. `practice` is the server's module-state map
// (`courseId::index`), `checkpoints` and `drafts` are already learner-scoped rows.
// `history` is the player's snapshot history, newest first (formatted views);
// `reconcileCourse` turns it into the per-course "needs attention" items
// (DIP-55). `courseId` limits the payload to one course; without it every
// course is returned, which is what the course index needs.
export function workspaceView({ curriculum, claimed, verified, practice, checkpoints, drafts, courseId, history = [], now, staleDays }) {
  const nowMs = now ?? Date.now();
  const claimedRows = matchSchoolRows(curriculum, claimed);
  const verifiedRows = matchSchoolRows(curriculum, verified);
  const checkpointByRef = new Map(
    (checkpoints || []).filter(row => row.scope === 'module').map(row => [row.ref, row])
  );
  const draftByRef = new Map((drafts || []).map(row => [row.assignment_ref, row]));
  const courses = (courseId ? curriculum.filter(course => course.id === courseId) : curriculum).map(course => {
    const modules = (course.modules || []).map((module, index) => {
      const checkpoint = checkpointByRef.get(`${course.id}#${index}`);
      return {
        index,
        name: module.name,
        learn: module.learn,
        mastery: module.mastery,
        practice: (practice && practice[`${course.id}::${index}`]) || null,
        checkpoint: checkpointView(checkpoint),
        draft: draftView(draftByRef.get(lessonDraftRef(course.id, index))),
      };
    });
    const lastVisited =
      modules
        .filter(module => module.checkpoint)
        .sort((a, b) => String(b.checkpoint.updated).localeCompare(String(a.checkpoint.updated)))[0] || null;
    return {
      id: course.id,
      code: course.code || course.id,
      name: course.name,
      credits: course.credits,
      school: {
        claimed: claimedRows.get(course.id) || null,
        verified: verifiedRows.get(course.id) || null,
        saved: claimed?.saved || null,
        verified_at: verified?.verified_at || null,
      },
      reconciliation: reconcileCourse(course, {history, now: nowMs, staleDays}),
      modules,
      lastVisited: lastVisited ? { index: lastVisited.index, updated: lastVisited.checkpoint.updated } : null,
    };
  });
  // One number for the HUD: how many items need attention across the view.
  const attention = courses.reduce((count, course) => count + course.reconciliation.items.length, 0);
  return { courses, attention };
}
