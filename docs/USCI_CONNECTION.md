# USCI connection investigation

Checked November 22, 2026. Authenticated browser retrieval verified. Background synchronization remains unverified. Updated December 31, 2026: Student Services replied to the authorization thread and a follow-up asked the read-only API/export questions; no approved interface has been confirmed.

## Capability matrix (DIP-48 acceptance)

Status values: **Supported** means an approved, evidenced path exists; **Unsupported**
means an authoritative source forbids it or no approved path exists and building one is
not permitted; **Unknown** means no authoritative answer yet. Evidence cites what was
observed. A 401, a route name or a partner page is never evidence of permission.

| Operation | Status | Evidence | Next owner/action |
| --- | --- | --- | --- |
| Read a student's grades and course progress, hands-off (API or feed) | Unknown | Portal uses internal `/api/v1/` behind a session and CSRF header (401 without auth); SIMS proves a first-party authorization-code redirect to `/oauth/authorize`, not third-party client registration; no public student API, client registration or per-student scheduled feed found (Nov 22 public-source review). Student Services replied Dec 29-30: the learner completed the Overview → Authorizations step, and Student Services confirmed the verify-and-locate path; portal study access is gated by account status. A Dec 31 follow-up in that thread asks for a read-only API or scheduled export, the Student Information Release route, and whether account status affects a read-only export (Gmail `1a2cb24d1d2f0d9d`); no answer yet. | USCI Student Services: answer the Dec 31 follow-up and route the API/export question to the right team. No token or client created. |
| View course content (embedded lessons, deep links) | Unknown | `/courses/{id}` document paths verified in an authenticated session. Content-use rules are not published; catalog and academic code are silent on embedding or reuse. Deep links out are ordinary navigation, not a content grant. | Ask for content-use permission in the same thread. Until answered, link out only, labelled `Opens USCI`. |
| Store the learner's own drafts and checkpoints locally | Supported | Local feature, no school data or credential: coursework drafts keyed `usci:{courseId}/module-{n}` and `PUT /api/checkpoints` with optimistic concurrency (DIP-53/DIP-56), described under "Workspace and manual handoff". | None. Shipped and covered by tests. |
| Submit coursework from Diploma Quest (write path) | Unsupported today | No approved submission interface. Public student support says high-school students submit assignments inside the online classroom; the academic code prohibits third parties logging in as the student. No write was attempted. | Only with written integration permission (DIP-54). No adapter is built or enabled. |
| Automated submission of AI-generated work | Unsupported (prohibited) | USCI academic code prohibits submitting AI-generated work as the learner's own and unauthorized assistance on graded work. | None. Do not build. Drafts are copy-out only. |
| Scheduled grade/progress export or partner report | Unknown | Partner pages advertise individualized student records, extensive quiz data and custom integrations (one case study describes a separate SharePoint progress feed); no per-student self-service export found. | Partner team (Rob Fershtman route): confirm whether one adult student can receive a recurring export. |
| Student Information Release authorization | Supported as a disclosure authorization, not a technical grant | 2026 HS catalog (page 45) publishes the form for a named individual or company with expiry and revocation. | Chad/Tailer: file it only if USCI names a recipient or mechanism that needs it. |
| Rate limits, token expiry, error contract, retention rules, sanctioned test environment | Unknown | No token was issued; nothing observed. | Record from the provider's written answer before any client is written. |
| Manual fallback (paste a schedule snapshot with proof and review) | Supported (shipped, local) | Snapshot paste with deterministic integrity checks, tiered proof states, Game-Master-only review, workspace and reconciliation (DIP-52/55/56). No credential and no school write. | Physical-device and production acceptance remain, tracked separately. |

**Verdict:** no-go for automated integration today - there is no approved read grant and
no write permission. Go for the manual, learner-initiated fallback, which ships now.
Nothing below is inferred from a 401 response or an undocumented route name; the
evidence sections that follow record how each row was reached.

## Verified public infrastructure

- The [portal's public JavaScript](https://my.uscareerinstitute.edu/js/app.js)
  calls `/api/v1/` routes using Axios and a CSRF header. It handles HTTP 401 by
  returning the user to login.
- `GET /api/v1/get_num_unread_messages` returns HTTP 401 without authorization.
  This is a known read operation, not an academic-record endpoint.
- The [SIMS sign-in flow](https://sims.uscareerinstitute.edu/auth/cloudole/redirect)
  redirects to `https://my.uscareerinstitute.edu/oauth/authorize` using an
  authorization code flow with a registered SIMS callback.
- `GET /oauth/token` returns HTTP 405 with `Allow: POST`.
- Unauthenticated JSON GET requests to `/oauth/scopes`, `/oauth/clients`, and
  `/oauth/personal-access-tokens` return HTTP 401.
  A deliberately nonexistent `/oauth/` route returns 404, providing a negative
  control against a blanket authentication response for arbitrary paths.
- These route names match [Laravel Passport's JSON API](https://laravel.com/docs/8.x/passport#personal-access-tokens).
  Passport documents personal-token creation from an authenticated application
  session. This is a candidate, not confirmation that USCI enables student token
  creation, exposes academic records through bearer tokens, or grants external
  application registration. A 401 alone does not establish those capabilities.

## Earlier checks (November 16)

The session observation below predates the November 22 authenticated investigation.

## Avenues checked

| Avenue | Observed result | What remains necessary |
| --- | --- | --- |
| Student API | Internal API confirmed; known read endpoint returns 401 | Authorized access and observed academic endpoints |
| OAuth application | Authorization-code entry point confirmed | Our own client registration, permissions and renewal behavior |
| Personal access token | Token-management routes require authentication | Verify account permissions and available scopes after authorized login |
| Existing browser session | No attached school browser available in this terminal environment | An existing authorized browser/session |
| Runtime configuration | No USCI/school credential configuration found among environment key names | A school-issued credential configured privately |
| Repository secrets | Only the four Android signing-secret names are present | No school credential was available through this route |
| Connected email | Narrow search found no matching school messages | A real school report/notification source |
| Connected Drive | Search for USCI documents returned no results | A real exported record; this would be a snapshot, not ongoing sync |
| Public developer/community material | No working USCI client, grade export procedure or connector found in searched Reddit, GitHub/grep.app, Postman or vendor material | Verified implementation evidence |
| School reporting | [Partner reporting](https://www.uscareerinstitute.edu/partners) advertised | Confirm a scheduled export/feed for this enrollment |

GitHub repositories named Cloudole were also inspected. For example,
[cloudole_backend](https://github.com/eistonCloudole/cloudole_backend/blob/master/README.md)
documents a Shopify application, not USCI's LMS; these name matches do not
provide a school connector.

No student passwords, session values, academic records or token values are
stored in this document. No school token or client was created.

## Reproducible connection check

Run from the repository root:

```sh
node scripts/check-usci-connection.mjs
```

The command makes only GET requests to the exact school origin, refuses
redirects, discards response bodies and prints status metadata. If an approved
bearer token is already configured privately in `DQ_USCI_TOKEN`, it can check
that credential without printing it. Do not put a token in source control or a
command-line argument. Exit 2 means authorization is required; exit 1 means
academic sync is still unverified. The check never reports a working academic
connection from a login page or successful unrelated endpoint.

## Authenticated portal findings (November 22)

The student dashboard links to Course Schedule at `/schedule`. Its visible summary contains satisfied and required credits, completion percentage, cumulative grade and GPA. The table contains versioned course codes, titles, grades, submission counts, completion percentages and four dates. Upcoming rows use dashes. My Courses opens the current course at `/courses/{id}`. Its Gradebook at `/courses/{id}/grades` lists activities, quizzes, points, weights and submission dates. Zero-weight practice can have a submission date while the schedule's graded submission count is still zero.

These are verified browser document paths. The connected browser exposed no request inspector. Academic XHR methods, response schemas, and bearer-token acceptance remain unknown. The student menu and profile showed no OAuth client or personal-token setup. No public student API documentation or scheduled report was found. A registered school client and a password-protected portal do not establish third-party authorization. No client, token or school communication was created.

## Copy a school snapshot

1. In USCI, open Course Schedule. Select and copy the table starting with the summary header (e.g. `2.5 of 24 credits 10% complete 89% cumulative grade 3.4 GPA`) or the column headings (`Course Grade Submitted...`) through the final course row.
2. Sign in to the Diploma Quest web player and open the import screen. Paste under USCI course schedule, optionally attach an original portal screenshot or PDF export as proof, and select Preview schedule.
3. Review the automated integrity analysis, proof score, and course list, then select Save this schedule. Repeat after studying whenever you want to update the snapshot. Saving changed courses, portal summary, or attached proof inserts a new snapshot that becomes current while earlier snapshots remain stored in history. Its date is the time the snapshot was saved. Saving an unchanged schedule (identical courses, summary, and proof attachment) keeps the previous date (identical saves are idempotent).

The browser strips instructor names and normalizes the table before sending the reviewed fields to Diploma Quest. School credentials are unnecessary. The existing authenticated session protects the player-only write. The app retains the school's versioned course codes, including electives missing from the game curriculum. Zero and absent grades remain distinct. This snapshot is manually supplied information, stored separately from credits, evidence and rewards. The CSV and evidence workflows still serve manual review. The native apps have no schedule-paste screen.

## Gradebook Proof Metric & Verification Layer

To prevent self-reported claims from being mistaken for authenticated grades without adding student friction, schedule snapshots are evaluated through deterministic integrity checks and a tiered proof metric.

### Proof States

| State | Score Band | Meaning |
|---|---|---|
| `unverified_paste` | 50–80 | Plain pasted table that passed internal math consistency and monotonicity, but lacks attached proof. |
| `evidence_attached` | 80–100 | Clean schedule paste with an attached portal screenshot or PDF proof identified and deduplicated by SHA-256. |
| `verified` | 85–100 | Inspected and confirmed by the Game Master / reviewer. |
| `flagged` | 0–35 | One or more hard automated checks failed (math mismatch, progress regression, unbacked jump, or artifact hash reuse), or manually flagged by a Game Master. |

### Automated Integrity Checks

The pure verification module (`public/usci-verify.js`) runs deterministically on import preview and save:
1. **Math consistency:**
   - Completed course count and earned credits are checked against the summary header (e.g. `2.5 of 24 credits`, `10% complete`).
   - Completed course grades are checked against reported cumulative grade (within 1.5%) and standard 4.0 GPA (within 0.25).
   - Incomplete graded submissions (`< total`) or missing grades on completed courses are caught.
2. **Monotonicity & delta checks (vs. previous snapshot):**
   - **Regressions:** Decreases in earned credits or completed courses trigger an immediate flag.
   - **Implausible jumps:** Multiple courses newly completed in a single snapshot without attached evidence are flagged (`unbacked_jump`).
   - **Submission deltas:** Graded submission progress on active courses (e.g. Civics `0 of 8` -> `2 of 8`) is tracked without conflating zero-weight practice exercises.
3. **Artifact deduplication:**
   - Attached proof files (PDF, PNG, JPEG) are hashed with SHA-256 and indexed in `school_snapshots(evidence_hash)`.
   - Reusing the same evidence hash on a snapshot with differing credit or course progress triggers a deduplication flag.

### Review Workflow & Reward Separation

- **Claimed vs. Verified Progress:** Read endpoints (`/api/state`, `/api/bootstrap`, `/api/import/schedule`) expose both `claimedProgress` (latest snapshot) and `verifiedProgress` (latest `verified` snapshot). The UI displays a clear distinction between claimed student pacing and verified records.
- **RBAC:** The review endpoint (`POST /api/import/schedule/review`) is restricted to the Game Master role (`master`). The student/player role cannot self-verify (returns HTTP 403).
- **Ledger Decoupling:** Schedule snapshot imports, previews, and verifications never directly touch the reward ledger, study coins, arcade coins, or official credit records. Official credits remain governed by Game Master inspection through the dedicated evidence workflow.

## Workspace and manual handoff (DIP-52/DIP-56)

The course screen now has a workspace built from data the player already owns, with no
connection to the school:

- `GET /api/workspace` (and `/api/workspace/{courseId}`) joins the local curriculum, the
  latest pasted schedule snapshot, module checkpoints and lesson drafts. Schedule codes
  such as `EL001-1` match the curriculum's `EL001` by code or id only; a shared base such
  as `FTXXX` stays unmatched rather than guessing which elective owns a grade.
- Each course shows a **School record** panel labelled `FROM USCI · MANUAL COPY`, with the
  pasted grade, submission counts and completion, plus whether a Game Master verified the
  snapshot. A course with no matching row says so instead of showing a blank record.
- **Open USCI** links to the verified portal origin (`DQ_USCI_PORTAL`, HTTPS only). Every
  link that leaves the app is labelled `Opens USCI`; in-app lessons stay local practice.
- Opening a lesson writes a module checkpoint (`PUT /api/checkpoints`) so the next visit
  resumes at that lesson. A lesson's **Lesson draft** is a normal coursework draft keyed
  by `usci:{courseId}/module-{n}`; it can be copied as text or exported as JSON and pasted
  into the official assignment. Nothing is submitted, and no grade or credit is inferred.
- Returning to the tab re-reads the pasted copy and saved state. There is no live refresh:
  the player updates the copy in Records & Evidence after working in the portal.

This is the fallback the epic asks for when third-party writes are unavailable. It does
not close DIP-48/DIP-49: hands-off sync still needs a school-approved read grant, and
submission still needs written integration permission.

## Reconciliation (DIP-55)

The state machine that keeps the school side and the local side honest when the two
disagree. It is pure server code (`server/reconcile.mjs`) over server-stamped rows,
so no device clock can move a decision, and it never turns local practice, XP or
coins into USCI credit: every item states which side owns the numbers, and the only
actions it can ask for are re-pasting the copy and asking the Game Master to
re-review.

### States and items

Each course in `/api/workspace` carries `reconciliation: {status, items}`:

| Status | Meaning |
|---|---|
| `in-sync` | The newest copy includes the course and nothing disagrees with the verified copy. |
| `attention` | One or more items need a person. The root payload carries an `attention` count. |
| `no-copy` | No snapshot includes the course yet; there is nothing to reconcile. |

| Item | Trigger | Action offered |
|---|---|---|
| `changed_after_verification` | The newest copy is not the verified one and the course row differs (per-field list; a grade change shows both numbers). Late grade changes and retakes can move a grade either way, so the item shows both and never picks a winner. | Review: the verified copy stays on record until the Game Master re-reviews the new one. |
| `copy_stale` | An active course (started, not completed or canceled) whose newest copy is older than the staleness window (`DQ_STALE_COPY_DAYS`, whole days, default 21). Age comes from the server-stamped `saved`, not a device clock. | Update the schedule copy. |
| `course_missing_from_copy` | An earlier copy included the course, the newest does not. Archived, dropped or an incomplete paste - the copy cannot tell, so the player re-pastes to confirm instead of guessing. | Update the schedule copy. |

Local work (checkpoints, drafts) is never an input to these items: it is the local
side of the split, owned by the player, and it is never compared against the school
record as if it were one.

### Conflict policies

- **Retakes and late grade changes.** A grade is not monotonic by policy - it can
genuinely move either way - so a change after verification is surfaced, not
rejected, and never auto-overwrites the verified copy. The integrity checks on
import still flag submission regressions and unbacked jumps in the snapshot's own
`integrity_checks`; reconciliation adds the player-visible item on top.
- **Archived or deleted courses.** A course missing from the newest copy is flagged
`course_missing_from_copy` rather than deleted locally; re-pasting confirms or
resolves it. Nothing is removed on a single missing row.
- **Clock skew.** All timestamps compared by the state machine are server-stamped
(`saved`, `verified_at`, checkpoint `updated`). A skewed device clock cannot create
or clear an item.
- **Repeated imports.** Saving identical courses, summary and proof is idempotent:
the same snapshot id comes back and no new row is appended (`idempotent: true`), so
a reconnect redelivering the same paste cannot double-import. A stale tab re-pasting
an older copy inserts a new snapshot that becomes current - the display always
reflects the latest server-stamped copy - and reconciliation re-evaluates against
the verified one.
- **Retry after outage.** Writes that the server did not commit are simply retried
by the client; drafts and checkpoints are idempotent when the position or body is
unchanged, so a retry cannot double-apply.
- **Dead-letter / uncertain submission outcomes.** No USCI write path exists today
(DIP-54 is gated on provider approval), so there is no live dead letter. The policy
for a future submission adapter is: every submission intent carries a client-generated
idempotency key the provider must deduplicate; a request with no readable receipt
becomes an explicit `needs attention` row (dead letter) that a human resolves
against the portal before any retry, and a retry never happens automatically from
an uncertain outcome.
- **Checkpoints (optimistic concurrency).** `PUT /api/checkpoints` accepts an
optional `base_revision` - the revision the client last saw. A stale revision gets
HTTP 409 with the current position and revision instead of overwriting the newer
write; resaving the position already on file is an idempotent no-op. Clients that
omit the field keep the legacy last-write-wins save, so older builds keep working.

### What it is not

Reconciliation never pushes local progress to USCI, never computes a combined
"true" grade from claimed and local numbers, and never blocks the player from
working in the portal. It is a display-and-review aid on data the player already
owns.

## Verification and remaining blockers

The parser was exercised locally against the signed-in schedule's rendered table text. The test fixture in the repository is synthetic. A separate gradebook inspection confirmed that graded submission totals omit zero-weight practice. The importer covers course rows only. Program summary metrics and individual assignment rows are not imported. Copy behavior on a physical Android phone and production end-to-end import require separate verification.

Hands-off sync still requires a school-approved read-only grant or recurring export, a documented or authorized academic data contract, and a successful retrieval using that grant. Continue using the manual snapshot until these exist.

## Student Services thread (December 2026)

Student Services replied on 2026-12-29 and 2026-12-30 to the authorization thread
opened on 2026-12-28. The reply confirmed the authorization path (Overview →
Authorizations), said that once the authorization is complete the authorized person
can email or call to verify and locate the student account, and explained that
portal study access is currently gated by account status. The authorization was
completed on 2026-12-29. A follow-up on 2026-12-30 confirmed the authorization and
asked about the account-status timing; Student Services answered on 2026-12-30.

On 2026-12-31 a read-only follow-up was sent in the same thread (Gmail message
`1a2cb24d1d2f0d9d`). It asks whether CloudOLE supports a student-authorized read-only
API or scheduled export for grades and course progress, whether the Student
Information Release form is the right instrument and where it goes, whether a
recurring report or export can be requested instead, whether any coursework
upload/submission integration is permitted, and whether account status affects a
read-only export as well as portal study access. No answer has been received yet;
the capability matrix stays Unknown until the provider answers in writing.

## Registrar/partner follow-up draft (not sent)

The first two messages went to `hsregistrar@uscareerinstitute.edu` (CC
`partners@uscareerinstitute.edu`) on 2026-11-22 and 2026-12-03 and are unanswered.
This is the text to send on that existing thread if the Student Services route does
not answer the API/export questions; it is kept here so sending is a paste, and
nothing is sent automatically. The sender identity stays in the operator's private
record, not in this file, and the placeholder below is replaced at send time.

> **To:** hsregistrar@uscareerinstitute.edu · **CC:** partners@uscareerinstitute.edu
> **Thread:** the existing December 3 exchange

> Subject: Re: Read-only gradebook access for a single authorized student
>
> Hello,
>
> I am following up on my message of December 3 about read-only access to my own
> grades and course progress for a single adult high-school student. I am not
> asking for a write integration, a bulk export of any other student, or an
> automated submission path.
>
> To make this easy to answer, the four questions are:
>
> 1. Does CloudOLE support a student-authorized, read-only API or scheduled
>    export for grades and course progress for one student? If so, who can
>    approve it?
> 2. Is the Student Information Release form in the 2026 High School Catalog the
>    right instrument, and to whom should it be submitted?
> 3. If no API exists, is there a recurring report or export a student can
>    request on a schedule?
> 4. Separately, is any integration that uploads or submits coursework permitted
>    at all? If not, I will keep the manual, student-driven workflow.
>
> A short answer to any of the four is enough to move this forward.
>
> Thank you,
> [sender name]

Record the reply, the date and the person in this file. A capability only moves
from Unknown to Supported when the answer is in writing.
