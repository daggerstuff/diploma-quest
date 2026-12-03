# USCI connection investigation

Checked November 22, 2026. Authenticated browser retrieval verified. Background synchronization remains unverified.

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

## Verification and remaining blockers

The parser was exercised locally against the signed-in schedule's rendered table text. The test fixture in the repository is synthetic. A separate gradebook inspection confirmed that graded submission totals omit zero-weight practice. The importer covers course rows only. Program summary metrics and individual assignment rows are not imported. Copy behavior on a physical Android phone and production end-to-end import require separate verification.

Hands-off sync still requires a school-approved read-only grant or recurring export, a documented or authorized academic data contract, and a successful retrieval using that grant. Continue using the manual snapshot until these exist.
