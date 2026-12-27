# Pilot acceptance runbook — read-only coursework workspace

This runbook is for running a pilot of Diploma Quest's USCI coursework workspace and
recording, step by step, what actually happened. It is written to be followed and
checked, not admired.

**Read this first: the pilot demonstrates a fallback, not a live school connection.**
There is no approved USCI read or write access. The outreach to USCI's registrar from
2026-11-22 has not been answered. So this pilot does not demonstrate live bidirectional
sync. It demonstrates the path that shipped: a player pastes their USCI course schedule,
the app matches it against its own curriculum by course code or id only, a Game Master
verifies the pasted copy, and the course card shows the school record labelled as a
manual copy with **claimed** and **verified** kept as separate things. Nothing is fetched
from USCI, nothing is submitted to USCI, and no grade or credit arrives from the school.

DIP-58's acceptance condition is the one this runbook serves: *"If the school lacks
approved write access, pilot read-only + manual handoff rather than marking
bidirectional submission complete."* That quote comes from the DIP-58 ticket, which is
not in this repository; the committed records for the USCI state are
[`USCI_CONNECTION.md`](USCI_CONNECTION.md) and
[`USCI_WORKSPACE_ACCEPTANCE.md`](USCI_WORKSPACE_ACCEPTANCE.md).

A pilot runner who reads this document and a pilot runner who reads the app should come
away with the same understanding of what the app does. If they do not, this document is
wrong and should be fixed before the pilot runs.

## What was verified for this runbook, and how

| Claim | How it was checked | Result |
|---|---|---|
| The server starts on a disposable data directory and serves the API | Started `server/server.mjs` from commit `912662f` with `DQ_DATA_DIR` pointed at an empty temp directory; `GET /api/bootstrap` returned 200 with `initialized:false` | Observed |
| Setup → invite → register → consent → paste → verify works end to end | `scripts/check-pilot-workspace.mjs` against a running server on an empty `DQ_DATA_DIR` | 31/31 passed |
| The web course workspace renders the manual copy, resumes, and hands off | `server/tests/workspace.browser.mjs` ran in CI on `master` for this exact commit ([run 47059918088](https://github.com/daggerstuff/diploma-quest/actions/runs/47059918088), job `ui-smoke`, conclusion `success`) | Passed in CI, not re-run locally |
| The server test suite passes at this commit | `npm test` in `server/` | 163/163 passed |
| Reconciliation flags a changed-after-verification copy, a stale copy and a dropped course without a silent merge | `server/tests/reconcile.test.mjs` (13 tests) and the "replay and chaos" fixture in `server/tests/workspace.test.mjs`, both green on CI for the DIP-55 merge (PR #133) | Passed in CI (in-repo tests) |
| The Android course card renders the six accepted behaviours | Recorded in [`USCI_WORKSPACE_ACCEPTANCE.md`](USCI_WORKSPACE_ACCEPTANCE.md), an emulator pass on `bf2fbd2` | Recorded there; the pilot re-proves it on hardware |

The 31-assertion walk is committed as `scripts/check-pilot-workspace.mjs` and reproduced
in [Appendix A](#appendix-a--the-verification-walk). It is not a substitute for the
checklist below: it checks the server contract, not a person's experience of the screens.

### What could not be verified here

- **The browser UI was driven headlessly, not by hand.** On 2026-12-03 the workspace
  browser acceptance (`server/tests/workspace.browser.mjs`) re-ran locally against
  `master` `595b4f0` with the Playwright Chromium build and passed, and the checklist
  below was walked end to end in headless Chromium with synthetic data. A headless run
  proves the behaviour, not a person's experience of the screens, so the pilot still
  has to be run on the hardware it will use.
- **No physical Android device.** The emulator pass in
  `USCI_WORKSPACE_ACCEPTANCE.md` is the only device evidence, and it is an emulator.
- **No USCI access of any kind.** Every USCI-facing step below is a paste, a link, or a
  manual action in the official portal. Nothing here can be exercised against the school.

## 1. What the pilot is

The workspace joins four things the player already owns, on the server, with no school
connection in the path:

1. **The local curriculum** — 28 course entries, 170 modules, 24 credits, bundled with
   the app.
2. **The pasted school schedule** — a snapshot the player copies out of the USCI portal
   and saves. It is stored with the date it was saved.
3. **Module checkpoints** — which lesson the player last opened.
4. **Lesson drafts** — text the player writes in the app, keyed to a lesson.

For each curriculum course the workspace shows a **School record** panel. When a pasted
schedule row matches the course, the panel shows that row's grade, submission counts and
completion, labelled `FROM USCI · MANUAL COPY` on the web and
`SCHOOL RECORD · FROM USCI` on Android, with a line saying it is a copy the player
pasted and not a live connection.

**Matching is by course code or id only, never by title.** The portal's schedule uses a
versioned code such as `EL001-1`; the curriculum uses the base `EL001`. The matcher
strips one trailing version segment, and only accepts the result when exactly one
curriculum course owns that base. Two fitness electives share the base `FTXXX`, so a
bare `FTXXX-1` row matches neither rather than guessing. A row whose title happens to
equal a course name is still unmatched.

**Claimed and verified are separate fields and separate UI states.** A pasted row is
*claimed* the moment it is saved. It becomes *verified* only after a Game Master reviews
the snapshot with `POST /api/import/schedule/review` and decides `verify`. The player
cannot verify their own snapshot; the server returns 403. The course card shows a
verified line only when the verified snapshot exists, so a claimed-but-unreviewed grade
is visibly not the same as a reviewed one.

The purpose of the pilot is to confirm that this fallback behaves correctly on real
hardware, for a real learner, without ever implying that the school is connected.

## 2. What is explicitly not supported

Scan this table before promising anything to a pilot participant.

| Not supported | What that means in practice |
|---|---|
| **Live USCI read** | Nothing is fetched from USCI. The schedule is a paste the player makes by hand. There is no refresh; the player updates the copy in Records & Evidence after working in the portal. |
| **Submission to USCI** | Nothing is submitted. A lesson draft can be copied as text or exported as JSON, and the player pastes it into the official assignment themselves. |
| **Grades received from the school** | The app never receives a grade. It stores the grade text the player pasted, and shows it as a manual copy. |
| **Deep links to a specific assignment** | Blocked on USCI's ids (DIP-48/DIP-51). Every external link opens the portal origin only, never a course or assignment. |
| **Any school authentication** | Diploma Quest never asks for a USCI password, token or session. Do not enter one anywhere in this app. |
| **OAuth, API or scheduled export** | `docs/USCI_CONNECTION.md` records what was probed and what remains necessary. No client, token or school communication was created. |
| **Automatic credit or completion** | In-app lessons are practice. Course completion credit still requires Game Master evidence review through the separate evidence workflow. Practice XP and coins are never credit. |

The app states the first three of these to the player itself. Bootstrap carries
`usci.connected: false` and the notice "Diploma Quest has no USCI connection. Anything
marked 'Opens USCI' happens in the official portal; nothing here is submitted to the
school." The pilot runner should see that notice, not just read it here.

## 3. Setup for a pilot run

Use the product's own paths. Do not invent endpoints or reach into the database.

### 3.1 Decide where it will run

- **Local-only rehearsal** (one machine, one browser): `http://127.0.0.1:3000` is fine.
  The session cookie is not marked `Secure`, and the server binds to loopback by default.
- **Any pilot with a second device, or anyone other than the operator:** you need an
  **HTTPS origin**. The Android client refuses plain HTTP and the manifest sets
  `usesCleartextTraffic="false"`; the iOS client allows loopback only. Set
  `DQ_SECURE_COOKIE=1` behind TLS. The production topology in `deployment/README.md`
  (Caddy in front of the container) is the reference. Do not expose this server on
  prototype security; `docs/PILOT_READINESS.md` lists the blockers that must close
  before a non-owner account exists.

### 3.2 Stand up the server with a disposable data directory

Node 24 is required. The server has no dependencies to install.

```bash
export DQ_DATA_DIR="$(mktemp -d /tmp/dq-pilot-XXXXXX)"
export PORT=3000 HOST=127.0.0.1
export DQ_SECURE_COOKIE=1          # only behind TLS; omit for a loopback rehearsal
node server/server.mjs
```

`DQ_DATA_DIR` is where `quest.sqlite` and `evidence/` are created. Point it at a fresh
directory for every pilot run so no previous account, snapshot or draft leaks in. Do not
point it at `server/data/`, which holds the real database.

Verify it is up and uninitialised:

```bash
curl -s http://127.0.0.1:3000/api/bootstrap | head -c 200
# → {"release":{...},"initialized":false,"authenticated":false,...}
```

`initialized:false` means no account exists yet. If it says `true`, you are pointed at a
data directory that already has an account; start over with a fresh directory.

### 3.3 Create the Game Master

Open the site in a browser. The first-run screen asks for a username and a password of at
least 12 characters. The account created here is the **Game Master** (`master` role).
There is exactly one of each role: the server refuses a second player
(`409 This release supports one player account`).

```bash
# equivalent API call, if you are scripting the setup
curl -s -X POST http://127.0.0.1:3000/api/setup \
  -H 'Content-Type: application/json' \
  -d '{"username":"master","password":"a-long-enough-password"}'
# → 201 {"ok":true}
```

### 3.4 Invite and register the player

As the Game Master, open **Game Master → Invite the player → Generate invitation**. The
code is single-use and expires in 72 hours.

Sign out, and register the player with that code. The player's name and username are
theirs; the password must be at least 12 characters.

The UI is the intended path. If you are scripting the setup instead, keep the session
cookie each call returns and send it back on the next one:

```bash
# Game Master session (the setup call above set this cookie)
curl -s -c /tmp/dq-master.jar -X POST http://127.0.0.1:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"master","password":"a-long-enough-password"}'

curl -s -b /tmp/dq-master.jar -X POST http://127.0.0.1:3000/api/invite
# → 201 {"invite":"...","expiresHours":72}

curl -s -c /tmp/dq-player.jar -X POST http://127.0.0.1:3000/api/register \
  -H 'Content-Type: application/json' \
  -d '{"invite":"<code>","name":"Tay","username":"tailer","password":"a-long-enough-password","acceptPolicy":true}'
# → 201 {"ok":true}
```

### 3.5 Grant coursework consent (required before any draft can be saved)

This step is easy to miss and it blocks the draft half of the pilot.

Draft text is stored on the server, so the server requires an explicit **coursework**
consent before it will save one. Until it is granted, `POST /api/drafts` returns
`403 Grant coursework consent in Profile & Settings before saving a draft`.

All three clients can grant it: the Android client has the consent rows in **Settings →
Consent** and a coursework consent card on the Coursework screen, the iOS client has the
consent panel in **Privacy**, and the web client has it in **Profile & Settings → Privacy
& consent → Coursework drafts → Allowed**. The native clients can also paste a schedule
themselves in **Records** (COURSE SCHEDULE COPY), so the player can run the checklist on
any of the three clients; see [section 7](#7-what-this-runbook-does-not-cover) for what
was actually exercised in the acceptance pass. Record consent and the paste in the
checklist as setup steps done by the operator when the operator runs them, not by the
player.

In the web client: **Profile & Settings → Privacy & consent → Coursework drafts → Allowed.**

```bash
curl -s -b /tmp/dq-player.jar -X POST http://127.0.0.1:3000/api/consent \
  -H 'Content-Type: application/json' \
  -d '{"category":"coursework","granted":true}'
# → 200, categories[].coursework.granted == true
```

The other four categories (course progress, grades, schedule, evidence) are not enforced
today because nothing reads from the school. They do not need to be granted for this
pilot, and granting them does not create a connection.

### 3.6 Paste a schedule

In the web client, **Records & Evidence → USCI course schedule** (Android and iOS:
**Records → COURSE SCHEDULE COPY**). Copy the Course Schedule table from the USCI portal
starting with the summary header (for example
`0.5 of 24 credits 2% complete 91% cumulative grade 4.0 GPA`) or with the column
headings (`Course Grade Submitted...`) through the final course row, and paste it into
the box. Optionally attach the portal screenshot or PDF export as proof. Select
**Preview schedule**, review the integrity analysis, then **Save this schedule**.

```bash
# what the browser does, in order
POST /api/import/schedule/preview   # integrity analysis, no write
POST /api/import/schedule           # saves the snapshot, returns its id
```

The browser strips instructor names and normalizes the table before sending the reviewed
fields. Never send raw portal page text to the API.

**Read the preview status before saving.** It is one of `unverified_paste`,
`evidence_attached`, `flagged` or `verified`, and a `flagged` result means an automated
integrity check failed. The stock two-course fixture used by the repository's own tests
comes back **`flagged`** — its header claims 1 earned credit and a 3.7 GPA, while its
single completed course computes to 0.5 credits and a 4.0 GPA. That is the check
working, not a bug. A pilot paste taken from a real portal page should come back
`unverified_paste` (or `evidence_attached` with proof attached); if it is `flagged`,
read the `failures` list and fix the paste before saving, rather than saving a copy you
know disagrees with itself.

### 3.7 Verify the setup before inviting the player to the checklist

As the player, open **Chapter Map → The Wordsmith Citadel → English 9**. You should see
a **School record** panel labelled `FROM USCI · MANUAL COPY` with the pasted figures and
the line about it being a copy you pasted. If you see "No schedule copy includes this
course yet", the paste did not match: check that the pasted course code is the one you
expect, and remember that matching is by code or id only.

### 3.8 For a native-app pilot, point the app at the server

The Android client accepts only HTTPS origins. On an emulator the host is `10.0.2.2`;
on a device it is your TLS origin. You need a certificate the device trusts. The
acceptance pass used a debug-only network security config and a local CA, and **did not
commit either**, because committing them would weaken debug-build TLS trust for every
developer. If you repeat that, keep the same rule: debug source set only, never in a
release build.

## 4. The acceptance checklist

Each step lists the expected result, leaves a column for what the pilot runner actually
saw, and a pass/fail. **A step that was not run is recorded as not run, never as pass.**

Copy this table into your pilot record and fill in the last three columns. Attach the
evidence named under [section 5](#5-what-to-do-when-something-fails).

Steps 1–3 are setup, done once by the operator. Steps 4–16 are the acceptance proper.
Steps 6–11 are the six behaviours the Android emulator pass already verified, restated
here so the pilot re-proves them on the hardware it will actually run on rather than
taking them on trust. Steps 15–16 are the DIP-55 reconciliation and cross-device
checkpoint behaviours; step 16 needs a second device and is recorded as not run when
there is only one.

| # | Step | Expected result | Actual result | Pass / fail | Evidence |
|---|---|---|---|---|---|
| 1 | Operator: server up on a fresh `DQ_DATA_DIR` | `GET /api/bootstrap` returns 200 with `initialized:false` | | | |
| 2 | Operator: create Game Master, invite player, register player | Both accounts exist; player bootstrap shows `role: player` | | | |
| 3 | Operator: grant **coursework** consent; paste a schedule and save it | Preview is not `flagged`; save returns a snapshot id | | | |
| 4 | Player: sign in on the pilot hardware | The app loads; bootstrap shows `usci.connected: false` and the no-connection notice | | | |
| 5 | Player: open the course with a pasted row (e.g. English 9) | School record panel labelled as a manual copy, with the pasted grade, submission counts and completion | | | |
| 6 | Player: compare claimed and verified | The record is present but **no** "Verified by your Game Master" line appears yet; claimed and verified read as different states | | | |
| 7 | Player: open a lesson, then leave and return to the course | The opened lesson is marked `LAST OPENED` / `Last opened`; the resume control names that lesson | | | |
| 8 | Player: tap the resume control | It returns to the lesson the checkpoint names, not to lesson 1 | | | |
| 9 | Player: open a lesson draft, type text, leave without pressing save | The text is saved before navigating away (a server revision exists; the card shows `Draft r<n>`) | | | |
| 10 | Player: sign out, sign in as Game Master, open the same course | Only "School record, resume checkpoints and drafts belong to the player." No grade figures, no `LAST OPENED`, no draft or resume controls | | | |
| 11 | Player: sign back in as the player | The draft reopens with the server's current body; no stale in-memory copy from before the sign-out | | | |
| 12 | Player: tap every `Opens USCI` link | Each opens the portal origin in the external browser; no assignment or course deep link exists. On the web the course-level link reads `Open USCI portal ↗` and each lesson has its own `Opens USCI ↗`; on Android the course-level control reads `Open USCI ↗` and each lesson has `Opens USCI ↗`. All of them open the same origin. | | | |
| 13 | Game Master: review the snapshot and choose **Verify snapshot** | The player's course card gains the verified line; claimed figures are unchanged | | | |
| 14 | Player: rotate the device, then set the largest system text size | The school record, its footnote and the external link stay on screen and readable; every lesson action control remains reachable. On Android this is the fix from #131 (the lesson action row wraps instead of clipping); on the web the action row and the page both wrap. | | | |
| 15 | Player: after the Game Master has verified (step 13), re-paste the schedule with one grade changed, or with one course row dropped | The course card shows **NEEDS ATTENTION** with an item naming what changed; a grade change shows both the verified and the new number, and the verified figures do not change until the Game Master re-reviews. A dropped course appears as missing from the newest copy, with the action "re-paste to confirm", not as deleted. | | | |
| 16 | Player (two devices, same account): open a lesson on the second device, then reload the course on the first | The first device shows the newer position — the lesson the second device opened. Resaving the position it already had is a no-op: the server answers `unchanged: true` and does not bump the revision. The explicit 409 "checkpoint changed on another device" path needs a *different* position value for the same lesson, which the shipped clients never write (see [section 7](#7-what-this-runbook-does-not-cover)). | | | |

### DIP-58 continuity matrix

DIP-58 names behaviours the table above does not provoke on its own. Each row is one
observed run; a row that cannot be provoked is recorded as not run with the reason.

| Case | How to provoke it | Expected | Actual | Pass/fail |
|---|---|---|---|---|
| Offline (Android) | Airplane mode, then open the app and the Quests tab | The last snapshot stays readable with the offline banner; no write is attempted; the retry button re-reads when the network returns | | |
| Offline (web) | Airplane mode, reload | The read-only offline shell appears (the web client caches no learner snapshot); it does not claim to show live data | | |
| Flaky network | Toggle airplane mode during a draft save | The save either lands or reports a retryable error; the draft text stays in the editor either way | | |
| Expired authorization (Android/iOS) | Wait out the session (or delete the session row on the server) and act | One 401, back to sign-in, and the draft or deep link is kept where the client promises to keep it | | |
| Expired authorization (web) | Same, then save a draft | The action reports the failure; the page keeps the draft text in the editor. The web client does not force a return to sign-in on a single 401, so record what it actually does rather than a pass | | |
| Reinstall | Uninstall and reinstall the Android app | No local account state survives; the focus receipt and the public countdown are the only cached values; sign-in returns the same record | | |
| Duplicate request (draft) | Resend a draft save with the same revision | 409 or a no-op; never two drafts (revision check on `POST /api/drafts`) | | |
| Duplicate request (focus) | Tap Record session twice quickly | **Not idempotent**: each tap is a new ref, so two rewarded rows can be written. Record it as observed, and treat an accidental double record as a manual correction | | |
| Changed assignment | Re-paste a schedule with one course row dropped, after verification | **NEEDS ATTENTION** with the item named, verified figures unchanged (step 15 above) | | |
| Partial submission | N/A until a submission adapter exists | Recorded as not applicable: there is no write path (DIP-54 is gated on provider approval) | | |
| Retakes | Re-paste the schedule with a different grade for a completed course | Step 15's **NEEDS ATTENTION** path: both numbers shown, the verified figure unchanged until the Game Master re-reviews | | |
| Stale source record | Only through `POST /api/bridge/sync` (the read-only bridge, not the manual paste): send a document whose `sourceTime` is older than the last applied sync | The sync is refused as stale and the applied snapshot does not move; `server/tests/usci-sync.test.mjs` holds the rule. A manual paste carries no `sourceTime` comparison, so on the paste path the newest copy is a new snapshot and step 15 is the guard - record this row as not run when no bridge grant exists | | |

### Sign-off

```
Pilot runner: ______________________  Date: ______________
Build / commit under test: ______________________________
Server origin (scheme + host): __________________________
Device and OS version: __________________________________
Number of steps recorded pass: ____   fail: ____   not run: ____

Signature: ______________________
```

The run is accepted only when every step is marked pass, or every non-pass is recorded
with evidence and an explanation. A run with an unexplained gap is not accepted.

### CI artifact hygiene

DIP-58's acceptance condition is the signed checklist *and no sensitive records in CI
artifacts*. The rule that keeps it true:

- **Committed tests use synthetic fixtures only** (the `scheduleText` fixture in
  `workspace.test.mjs`, the bridge fixtures). No real schedule data lives in the
  repository.
- **CI logs carry test names and workflow runs, never portal content.**
- **A pilot's observed real data goes in the private record**, in a ledger outside this
  repository (gitignored), never in a tracked file, issue, pull request or workflow log.
- The failure evidence captured under section 5 is part of the pilot record for that
  reason; a screenshot that identifies a student or shows a real schedule is not
  committed and not pasted into a workflow log.

## 5. What to do when something fails

**Record it as it happened.** A failed or unverifiable step is written down as failed or
not run. It is never marked pass, never skipped silently, and never "worked around" by
re-running until it looks right.

To capture evidence:

1. **Screenshot the screen** where the step went wrong, including the URL or the app
   screen name.
2. **Write down the exact step number** from the checklist and the time it happened.
3. **Capture the server's answer** where the step is a network action. In a browser,
   open the developer tools network panel and copy the request and response for the
   failing call. Do not paste cookies, passwords, or session values into the report.
4. **Copy the server log line** if the server printed one. Do not include secrets.
5. **Note the build.** The commit hash from the app's release info, or the server's
   `git rev-parse HEAD`.

Then classify it:

| Classification | Meaning | What happens next |
|---|---|---|
| **Product defect** | The app did something other than what this runbook or the app's own copy says it does | Report it to the maintainer with the evidence. Do not fix it in the pilot record. |
| **Setup error** | The step failed because the setup was wrong (no consent, no paste, wrong course code) | Fix the setup, note what was wrong, and re-run the step. |
| **Unverifiable** | The step needs something the pilot does not have, such as a USCI assignment id | Record it as not run with the reason. It is not a failure of the app. |
| **Environment limitation** | The pilot hardware cannot do it (for example, no second device for the sign-out test) | Record it as not run and say why. |

Two failure modes deserve a name because they are the ones that would make a pilot
misleading:

- **A step that "passes" because the app showed nothing.** If the course card is blank,
  that is a fail, not a pass with no evidence. The expected result column says what
  should appear.
- **A step that "passes" because the runner trusted the code.** The runbook exists so
  the runner sees the behaviour. If a step was not seen, it is not run.

## 6. The boundary to USCI

This is the part the pilot must not blur.

**Diploma Quest is not the school.** It is a study companion that stores a copy of
information the player chose to paste, and it never talks to USCI. The following stay
the player's own actions in the official portal, every time:

| The player must still, in the USCI portal | Because |
|---|---|
| Submit every assignment | Diploma Quest does not submit. A lesson draft is text the player copies over. |
| Read their grades and completion | Diploma Quest never receives them; it shows what the player pasted. |
| Check the course schedule and deadlines | The copy in Diploma Quest is a snapshot from the last time the player pasted. |
| Track official credits and GPA | Only USCI's records are authoritative. |

**Standing rule: Diploma Quest practice progress and coins are never official grades or
credit.** XP, study coins, arcade coins, mastery badges and streaks measure practice
inside this app. They are not credit, not a grade, and not a school record. Course
completion credit still requires the separate Game Master evidence workflow, and even an
accepted evidence record means manual review, not independent school authentication.

The app says this on the workspace itself: *"In-app lessons are Diploma Quest practice.
Anything marked 'Opens USCI' happens in the official portal; USCI remains the authority
for submissions, grades and completion."*

If a pilot participant, a parent, or a school reader comes away believing the app is
connected to USCI, the pilot failed regardless of how many checklist steps passed.

## 7. What this runbook does not cover

Stated plainly, so a reader does not assume it was tested:

- **Live USCI sync of any kind.** Not built, not approved, not exercised.
- **Assignment deep links.** Blocked on USCI's ids (DIP-48/DIP-51).
- **iOS.** The SwiftUI client shares the API and has the course workspace, school-record
  panel, lesson checkpoints, drafts, schedule paste and consent toggles. It was not part
  of the acceptance pass, so the checklist is not signed off on iOS here.
- **Multi-device checkpoint conflict.** The shipped web and Android clients only ever
  write the position `opened` for a lesson, and the server treats an equal position as
  an idempotent no-op. Two devices therefore cannot bump a lesson checkpoint's
  revision, so the 409 path and the clients' "changed on another device" handling are
  defensive code today. The 409 contract is covered by `server/tests/workspace.test.mjs`
  and by a direct API check; step 16 checks the reproducible two-device behaviour
  instead of promising a banner no shipped screen can produce.
- **The separate evidence and CSV-import workflow.** It is documented in
  `docs/STUDENT_RECORDS.md` and `docs/PILOT_READINESS.md`; this runbook does not restate
  it.
- **Production hosting.** `deployment/README.md` covers the topology;
  `docs/PILOT_READINESS.md` lists what must close before a non-owner account exists.

## Appendix A — the verification walk

The server contract was checked against a running server at commit `912662f` with
`DQ_DATA_DIR` pointing at an empty directory, using the committed script:

```bash
export DQ_DATA_DIR="$(mktemp -d /tmp/dq-pilot-XXXXXX)"
PORT=3000 HOST=127.0.0.1 node server/server.mjs &
node scripts/check-pilot-workspace.mjs http://127.0.0.1:3000
```

Its output, verbatim from the run recorded for this runbook:

```
PASS  1. fresh server — initialized=false
PASS  2. master setup — status 201
PASS  3. invite — expiresHours=72
PASS  3b. register — status 201
PASS  3c. player role — role=player
PASS  3d. provider claims no connection — connected=false portal=https://my.uscareerinstitute.edu/
PASS  4. consent gate — status 403
PASS  4b. grant coursework consent — status 200
PASS  5. paste parses — 2 course rows
PASS  5b. preview flags the inconsistent fixture — status=flagged failures=2
PASS  5c. save snapshot — status=flagged
PASS  6. claimed record — status 200 claimed grade=91 verified=null
PASS  6b. claimed and verified are distinct — school keys=claimed,verified,saved,verified_at
PASS  7. no title matching — status 200 claimed=null
PASS  8. master refused workspace — status 403
PASS  9. checkpoint write — status 200
PASS  9b. draft create — revision=1
PASS  9c. workspace joins checkpoint+draft — status 200 checkpoint=opened
PASS  9d. lastVisited — index=0
PASS  10. revision bump — revision=2
PASS  10b. stale revision refused — status 409
PASS  11. export notice — status 200 format=diploma-quest-draft/v1
PASS  12. master verify — status 200 score=85
PASS  12b. verified now distinct from claimed — status 200 verified_at=2026-12-03T11:11:28.301Z
PASS  13. player cannot verify — status 403
PASS  14. course index — status 200 28 courses
PASS  15. discard needs revision — status 400
PASS  15b. discard with revision — status 200
PASS  15c. discarded draft leaves workspace — status 200 draft=null
PASS  16. traversal refused — status 400
PASS  16b. unknown course — status 404

31/31 checks passed
```

Run against a data directory that already has an account, the script stops at step 1
with `Aborting: … is not a fresh server` and exit code 1, rather than producing a
misleading cascade.

The `flagged` preview on step 5b is the fixture's own header disagreeing with its rows,
as explained in [section 3.6](#36-paste-a-schedule): the header claims 1 earned credit
and a 3.7 GPA, while its one completed course computes to 0.5 credits and a 4.0 GPA. A
consistent paste returns `unverified_paste` with an empty `failures` list; that was
checked separately against the same server with the same parser (header
`0.5 of 24 credits 2% complete 91% cumulative grade 4.0 GPA` → `unverified_paste`,
score 80, no failures).

## Appendix B — source of each behaviour claim

For a reader who wants to check the claims in this runbook against the code rather than
against this document:

| Behaviour | Where it lives |
|---|---|
| Matching by code or id only; ambiguous bases stay unmatched; titles never match | `server/workspace.mjs` `matchSchoolRows`, exercised by `server/tests/workspace.test.mjs` |
| The provider always reports `connected: false` | `server/workspace.mjs` `providerInfo`, asserted in `server/tests/workspace.test.mjs` |
| Portal links accept an HTTPS origin only | `server/workspace.mjs` `normalizePortal`, `DQ_USCI_PORTAL` |
| Claimed and verified are separate | `server/server.mjs` `schoolSnapshot` / `verifiedSchoolSnapshot`; the review route is `POST /api/import/schedule/review` and is `requireMaster` |
| Draft save requires coursework consent | `server/server.mjs` `POST /api/drafts` → `consentGranted(p.id,'coursework')` |
| Draft export carries the not-submitted notice | `server/server.mjs` `GET /api/drafts/{id}/export` |
| The workspace never exposes player data to a master | `server/server.mjs` `GET /api/workspace*` → `Player only`; browser acceptance in `server/tests/workspace.browser.mjs` |
| The Android course card's six behaviours and the 200%-text fix | `android/app/src/main/java/com/diplomaquest/nativeapp/PlayerScreens.kt` `CourseCard`; the pass is recorded in `docs/USCI_WORKSPACE_ACCEPTANCE.md` |
| The USCI access findings and what remains necessary | `docs/USCI_CONNECTION.md` |
