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

1. In USCI, open Course Schedule. Select and copy the table starting with the Course column headings and ending with the final course row.
2. Sign in to the Diploma Quest web player and open the import screen. Paste under USCI course schedule and select Preview schedule.
3. Check the course list and select Save this schedule. Repeat after studying whenever you want to update the snapshot. The save replaces the player's previous snapshot. Its date is the time the saved courses last changed. Saving an unchanged schedule keeps the previous date.

The browser strips instructor names and normalizes the table before sending the reviewed fields to Diploma Quest. School credentials are unnecessary. The existing authenticated session protects the player-only write. The app retains the school's versioned course codes, including electives missing from the game curriculum. Zero and absent grades remain distinct. This snapshot is manually supplied information, stored separately from credits, evidence and rewards. The CSV and evidence workflows still serve manual review. The native apps have no schedule-paste screen.

## Verification and remaining blockers

The parser was exercised locally against the signed-in schedule's rendered table text. The test fixture in the repository is synthetic. A separate gradebook inspection confirmed that graded submission totals omit zero-weight practice. The importer covers course rows only. Program summary metrics and individual assignment rows are not imported. Copy behavior on a physical Android phone and production end-to-end import require separate verification.

Hands-off sync still requires a school-approved read-only grant or recurring export, a documented or authorized academic data contract, and a successful retrieval using that grant. Continue using the manual snapshot until these exist.
