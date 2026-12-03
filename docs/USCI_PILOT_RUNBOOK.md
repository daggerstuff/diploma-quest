# USCI connected-learning pilot: acceptance runbook

Linear: DIP-58. Written 2026-12-03 against master.

This is the operating checklist for the pilot. It records what has been
observed, how, and what still needs a person with a device or a school
account. The security posture and remaining security gaps live in
[PILOT_READINESS.md](PILOT_READINESS.md); the reconciliation policy it relies
on lives in [USCI_CONNECTION.md](USCI_CONNECTION.md#reconciliation-dip-55).

## Pilot mode: read-only + manual handoff

USCI has not approved any write access, and the inquiry sent 2026-11-22 is
still awaiting a response (DIP-48/49/51/54). The pilot therefore runs in the
mode the epic requires for exactly this situation:

- **Reading** the school record is manual: the player copies the Course
  Schedule table in the portal and pastes it into Diploma Quest. The server
  stores it as a snapshot with its own integrity checks.
- **Writing to the school** is manual: the player works and submits in the
  official portal ("Opens USCI" links); the app exports lesson drafts as text
  or JSON to paste into the official assignment.
- **Bidirectional submission is NOT part of this pilot and must not be
  reported as complete.** No code in the repository submits anything to USCI.

The connected-learning capability (DIP-47) is accepted at this pilot scope.
Bidirectional submission remains open until USCI grants written integration
permission.

## Capability matrix

| Capability | Pilot state | Where |
|---|---|---|
| Manual schedule copy (paste) with integrity checks and proof score | Supported | `POST /api/import/schedule`, `server/public/usci-verify.js` |
| Game Master verification of a pasted copy (claimed vs verified) | Supported | `POST /api/import/schedule/review` (master-only) |
| Cross-system reconciliation: explicit conflicts, stale copies, missing courses, no double import | Supported | `server/reconcile.mjs`, `/api/workspace` |
| Lesson resume checkpoints with optimistic concurrency | Supported | `PUT /api/checkpoints` (`base_revision` -> 409) |
| Lesson drafts, server-owned revisions, export for manual paste | Supported | `/api/drafts` |
| Read-only USCI bridge import (CSV/fixture/master) for records | Supported | `/api/bridge/sync` (DIP-50) |
| Countdown, study helper, rewards, arcade | Supported, independent of USCI | existing |
| Hands-off read sync (app reads the portal without pasting) | **Not supported** - needs a school-approved read grant (DIP-48/49) | - |
| Submitting work to USCI from the app | **Not supported** - needs written integration permission (DIP-54) | - |
| Pushing local XP/coins/completion as USCI credit | **Never** - design invariant, not a feature to enable | - |

## Pilot operation

For each pilot week:

1. **Player:** after studying in the portal, copy the Course Schedule table
   and paste it in Records & Evidence (web). Preview, optionally attach the
   portal screenshot/PDF, save.
2. **Player:** work courses from the course workspace. Open lessons resume at
   the checkpoint; lesson drafts export as text/JSON for the official
   assignment.
3. **Game Master:** review the snapshot in the review queue, verify or flag
   it with notes.
4. **Both:** any "Needs attention" item on a course (a grade changed after
   verification, a stale copy, a course missing from the newest copy) gets a
   named action: re-paste the copy, or the Game Master re-reviews.
5. **Operator:** record the week's observed outcomes in the checklist below
   (or the private ledger outside this repository) before the week closes.

## Acceptance checklist

Statuses: `PASS` = observed, with the evidence pointer. `DEVICE-PENDING` =
needs a physical device or the school account; the exact steps are given so
the outcome can be recorded in one sitting.

| # | Item | Status | Evidence / how to observe |
|---|---|---|---|
| 1 | No double import on repeated paste | PASS | `server/tests/workspace.test.mjs` "replay and chaos" - replaying the same paste returns `idempotent: true` with the same snapshot id |
| 2 | No lost drafts across repeated imports and a server restart | PASS | same test (draft body intact after the chaos pass); `server/tests/recovery.test.mjs` (restart) |
| 3 | Explicit conflicts, never silent merges | PASS | `reconcile.test.mjs` + chaos test: a late grade change after verification surfaces `changed_after_verification` with both numbers; a dropped course surfaces `course_missing_from_copy` |
| 4 | Consistent display after reconnects and stale-tab re-imports | PASS | chaos test: a stale tab re-pasting an older copy flips the display to the latest server-stamped copy; web `workspace.browser.mjs` covers the reconnect re-read |
| 5 | No double action on retried checkpoint writes | PASS | chaos test: same-position resave is an idempotent no-op; a stale `base_revision` gets 409 with the current row |
| 6 | No device clock can move a reconciliation decision | PASS | `reconcile.test.mjs` - fixed-input determinism; all compared timestamps are server-stamped |
| 7 | Attention items render in the web workspace | PASS | `workspace.browser.mjs` acceptance; attention panel in `server/public/app.js` `courseWorkspace()` |
| 8 | Attention items render in the Android course card | DEVICE-PENDING | install the debug/signed APK, paste a schedule, verify it, then paste a changed one; the course card shows NEEDS ATTENTION with the item text |
| 9 | Android 409 checkpoint path (two devices, same account) | DEVICE-PENDING | open the same lesson on a second device, advance it, then resume from the first; the first device shows "A checkpoint changed on another device" and the winning position |
| 10 | Flaky-network drill: import started, connection drops mid-flight | DEVICE-PENDING | paste a schedule, pull the network before Save completes, restore and retry; the retry is idempotent (item 1) and no partial snapshot is left |
| 11 | Expired authorization: session expires mid-work, re-login resumes | DEVICE-PENDING | let the 7-day session lapse (or clear time), re-login; workspace, checkpoints and drafts are server-side and come back |
| 12 | Reinstall: encrypted session store and countdown replay | DEVICE-PENDING | uninstall/reinstall the APK; the encrypted `dq_session` cookie restores the session and the last public countdown replays for the widget |
| 13 | iOS client workspace pass | DEVICE-PENDING | simulator gate runs in CI (Codemagic); physical pass: workspace renders, drafts export, checkpoints resume |
| 14 | No sensitive records in CI artifacts | PASS by construction | all tests use synthetic fixtures (`scheduleText` in `workspace.test.mjs`, bridge fixtures); the only live schedule data ever observed is in private, gitignored ledgers outside this repository; CI logs carry test names and workflow runs, never portal content. Keep it that way: never paste a real schedule table or student-identifying screenshot into a tracked file or a workflow log |
| 15 | Bidirectional submission explicitly out of scope | PASS | no write path to USCI exists in the repository; the capability matrix above states it; DIP-54 stays open until USCI grants written permission |

The checklist is signed when every `PASS` is backed by the named evidence and
every `DEVICE-PENDING` row has an observed outcome recorded in the private
ledger (the row stays `DEVICE-PENDING` here until it is merged and the ledger
reference is committed alongside it).

## Sign-off

| Role | Name | Date | Outcome |
|---|---|---|---|
| Pilot operator (Game Master) | | | |
| Learner | | | |

Sign-off records that the pilot ran in read-only + manual handoff mode, that
the checklist outcomes above were observed as recorded, and that no
bidirectional submission was represented as available.
