# Student records: privacy, consent and data-handling contract

Linear: DIP-57. Written 2026-12-01 against master, before any USCI-connected
capability exists. This document is the contract that DIP-49 (account linking),
DIP-50 (curriculum bridge), DIP-53 (drafts/checkpoints), DIP-55 (reconciliation)
and DIP-52 (workspace) must satisfy. `docs/PILOT_READINESS.md` remains the
pilot gate; this file covers only the student-record surface the epic adds.

Nothing in this document authorizes a production connection. The discovery
stage of DIP-47 is still open: no USCI client registration, token or academic
API access has been confirmed (see `docs/USCI_CONNECTION.md`).

## Data categories and consent matrix

Each category below needs its own consent capture before it is collected.
Consent is per-category, revocable, and recorded with timestamp and scope
version; a single "connect USCI" toggle is not sufficient.

| Category | Examples | Sensitivity | Consent basis needed | Storage rule |
| --- | --- | --- | --- | --- |
| Link metadata | USCI enrollment id, link status, granted scopes | personal | explicit connect action | server-only, never sent to clients |
| Credentials | OAuth tokens / personal access token | secret | explicit connect action | encrypted at rest, never logged, never returned by any API |
| Academic records | courses, lessons, assignments, due dates, grades, completion | school record, PII | per-category read consent | server-only; clients receive rendered progress, not raw records where avoidable |
| Coursework drafts | text, notes, attachments-in-progress | personal, potentially sensitive | implicit in draft feature + disclosed | server-side drafts, revisioned; modeled separately from submissions |
| Checkpoints | last lesson, reading position, resume point | behavioural | implicit in feature | server-side, per-device merge rules in DIP-55 |
| Audit events | link/unlink/revoke/sync timestamps, access log | operational | covered by terms | append-only, no content payloads |

Rules that apply to every category:

- **Never store a school password.** Only provider-issued tokens obtained
  through an approved flow (DIP-49). Session-cookie or credential harvesting
  is prohibited.
- **USCI is authoritative.** Grades, submissions, official progress and
  completion come from USCI. Diploma Quest coins, XP and local "complete"
  marks are a separate ledger and must never be presented as school results.
- **No silent writes.** No submission, grade claim or progress mutation
  without the learner's explicit confirmation in that session.
- **Provenance.** Every stored academic fact records its source
  (`usci_api`, `manual_snapshot`, `master_review`, `local_entry`), the
  observation timestamp, and the provider record version/id where one exists.
  A title match never manufactures a grade (DIP-50 acceptance).

## Threat model additions

`PILOT_READINESS.md` covers the current surface. The integration adds these
assets and risks; each must be re-reviewed when its issue lands.

New assets:

- USCI tokens and link metadata (credential-grade).
- Academic records and coursework drafts (school record + personal content).
- The mapping tables that join USCI ids to local curriculum ids.

| Risk | Required control | Issue |
| --- | --- | --- |
| Token compromise | encrypted at rest, scoped minimum, refresh/revoke, expiry handling, never in logs/client payloads/URLs | DIP-49 |
| Cross-account leakage | every new table carries `player_id`/`user_id` and is covered by `tests/deletion.test.mjs`'s schema sweep; ownership checked server-side on every read/write | DIP-49/50/53 |
| CSRF on link/unlink and draft writes | existing `forbidCrossSite` Origin/Host + `Sec-Fetch-Site` check covers all non-GET `/api/*`; new routes inherit it — no exceptions | all |
| XSS via school-supplied content (course titles, assignment text) | all client rendering through `esc()`/textContent; no `innerHTML` with provider data; CSP unchanged | DIP-52 |
| Malicious upload via draft attachments | reuse evidence pipeline: magic bytes, size cap, quota, SHA-256; drafts that may be submitted get the same scan as evidence | DIP-53 |
| Offline storage exposure | native clients keep only the public countdown today; draft/checkpoint caching on device must be opt-in, encrypted where the platform allows, and excluded from backups/cloud sync unless the learner asks | DIP-53/52 |
| Provider outage / revoked grant | link states: `disconnected`, `expired`, `revoked`, `missing_scope`; UI shows recovery path; manual snapshot import remains usable; no credential fallback | DIP-49/55 |
| Confused deputy / over-broad scope | request minimum scopes; record granted scopes; downgrade detection (`missing_scope` state); unlink deletes stored token material | DIP-49 |
| Log leakage | server logs are JSON events without payloads today; the rule extends: never log tokens, record bodies, draft text, or provider responses — event names and ids only | all |
| Deletion gaps | every new learner-keyed table joins the deletion runbook; `tests/deletion.test.mjs` fails if a `player_id`/`user_id` table survives the documented sequence | all |

## Retention and minimization

- Tokens: stored only while the link is active; deleted on unlink, revoke
  detection, or account deletion. Refresh tokens rotated per provider policy.
- Academic records: cached copies are a convenience mirror, not the system of
  record. Retain the latest observation per record plus a bounded history
  (proposal: 90 days or 10 observations, whichever is smaller) unless the
  learner pins a record; grades and completion keep provenance forever.
- Drafts: retained until the learner discards them, submits through an
  approved path, or deletes the account. Discard is a tombstone — title,
  body and attachment metadata are purged while the row keeps only its id,
  assignment reference and revision counter so stale devices cannot
  resurrect old work; account deletion removes tombstones with everything
  else. A draft never implies submission.
- Audit events: retained for the life of the account plus the backup window;
  they contain no content.
- Backups: the existing 7-local/14-remote window applies; the deletion
  runbook's purge step covers new tables automatically because it deletes by
  learner id across every table (enforced by the test).

## Export and deletion

- `docs/PILOT_READINESS.md`'s export/delete runbook is extended, not replaced:
  new tables are added to both the inventory and the ordered `DELETE` list.
  `server/tests/deletion.test.mjs` seeds a row in every learner-keyed table,
  runs a copy of the documented `DELETE` sequence, and asserts zero rows
  remain — it also sweeps the live schema for any `player_id`/`user_id`
  table the list missed, so a new table cannot silently escape deletion.
  The test's SQL is a maintained copy, not parsed from the runbook: a
  runbook edit that drops a table fails the schema sweep only if the table
  is also missing from the test's seed list.
- Account disconnect (DIP-49) deletes token material and link metadata but
  keeps local drafts/notes unless the learner also asks to delete them; the
  unlink UX must state this choice explicitly.
- Export includes link status and consent record alongside existing learner
  data.

## Consent UX

**Implemented 2026-12-01.** Consent is recorded per category in the `consents` table
(`player_id`, `category`, `granted`, `version`, `updated`) with the copy a player agreed to,
served from the API so every client shows the same words. `GET /api/consent` reads it,
`POST /api/consent {category, granted}` sets one category, and bootstrap carries the whole
set so a client can render the gate on first paint. The web Profile & Settings screen has
the written consent panel; Android and iOS read the same payload.

One category is enforced today because it is the one that stores content: `coursework`.
Without it, `POST /api/drafts` returns 403 and nothing is written. Withdrawing it never
hides or destroys what is already stored — `GET /api/drafts`, `GET /api/drafts/{id}` and
`DELETE` stay available, so a player can always read and remove their own words. Evidence
uploads are listed in the matrix but not yet gated; they already require a Game Master
review, and gating them would strand the existing evidence flow before the connect flow
exists.

The connect flow (DIP-49, blocked on provider confirmation) must show, before any
authorization redirect:

> **Connect your USCI account?** Diploma Quest will read your course list,
> assignments and grades to show your progress here. It cannot submit
> coursework or change grades. You can disconnect at any time; disconnecting
> deletes the stored connection but keeps your local drafts. Diploma Quest is
> not affiliated with USCI; grades shown come from USCI.

The toggles for gradebook read, assignment list and draft sync exist in that panel and
default to off; the read categories stay unenforced until the provider confirms the scope
exists, which is why their rows say what they cover instead of pretending to gate a
connection that does not exist. Revocation and expiry states get their own screen copy
when DIP-49 lands ("clear recovery instructions").

## Copy and claims rules

- Every surface that shows school data labels its source: "From USCI" vs
  "Your Diploma Quest practice". The "Not affiliated with USCI" disclaimer
  stays on every surface.
- No certification, accreditation, or "official progress" language for local
  state. Checklist/progress UI uses "practice" and "study" wording.
- AI-assisted drafting is allowed for original practice; graded assessments
  and proctored activities stay in official USCI flows (USCI academic code,
  cited in DIP-52). The UI must not offer AI completion of graded work.

## Open dependencies

- Provider confirmation of a supported authorization method gates DIP-49 and
  everything downstream. Until then, only the schema/mapping work in DIP-50
  and local drafts in DIP-53 may proceed, using sanitized fixtures.
- Legal review (FERPA/COPPA/GDPR applicability) remains a pilot blocker in
  `PILOT_READINESS.md`; this document does not close it.
