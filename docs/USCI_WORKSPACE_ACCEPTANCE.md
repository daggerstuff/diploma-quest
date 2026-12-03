# USCI coursework workspace — Android acceptance pass

This record covers an emulator pass of the USCI coursework workspace on Android, the
one acceptance item the workspace PRs could not prove. PR #129 added the workspace and
the manual handoff; PR #130 fixed the review findings. Both merged on `master`
(`80328a0` and `bf2fbd2`), and their notes said: "No Android emulator or physical-device
pass for the new course card; per-course/assignment deep links still need USCI's ids."

This pass exercises the workspace on a real Android emulator, records what happened, and
fixes the one defect it exposed. Per-course/assignment deep links remain out of scope:
they are blocked on USCI's ids and belong to DIP-48/DIP-51.

## What was tested

- **Commit:** `bf2fbd2ac54674a05e7e4d1773a48a7e1017202b` (`Fix the workspace review
  findings across web and Android (#130)`), plus one fix committed on top of it in the
  same branch; that fix is described under "Defects found".
- **Emulator:** Android Emulator 37.3.10.0, AVD `dq-closeout` created from
  `system-images;android-35;google_apis;x86_64` (Google APIs, x86_64), booted headless
  with `-no-window -gpu swiftshader_indirect -no-snapshot -noaudio -no-boot-anim
  -no-metrics -cores 2`.
- **Device:** `sdk_gphone64_x86_64`, Android 15 / API 35, fingerprint
  `google/sdk_gphone64_x86_64/emu64xa:15/AE3A.240806.043/12960925:userdebug/dev-keys`.
- **Display:** 720x1600 at 280 dpi, the same geometry the repository's own
  `android-emulator-selfhosted.yml` workflow uses.
- **Build:** debug APK from the commit above, built with JDK 25 (Temurin 25.0.5.1+2) and
  Gradle 9.9.1, installed with `adb install -r`.

### How the app reached a seeded server

The Android client accepts only HTTPS origins and the manifest sets
`usesCleartextTraffic="false"`, so the pass could not point it at a plain-HTTP test
server. Two harness-only steps were needed and neither ships:

1. A local TLS terminator in front of a seeded server (a self-signed certificate for
   `10.0.2.2`), and a **debug-only** network security config that trusts that
   certificate. The config lives under `android/app/src/debug/` and is not part of any
   release build.
2. A disposable server data directory seeded through the public API: a Game Master, one
   invited player, a pasted schedule snapshot for `EL001` (grade 91, 8 of 8 submitted,
   100% complete) which the Game Master then verified, a module checkpoint on `EL001#0`,
   and one lesson draft.

The seed used the product's own `parseSchedule` so the pasted copy was authentic. The
server ran from the same commit under test.

**These harness files are not committed.** The debug trust config and the local CA exist
only to let an emulator talk to a local server; committing them would weaken debug-build
TLS trust for every developer. They were removed from the worktree after the pass.

## Steps and observed outcomes

Screenshots are in `/home/vivi/firstmate/data/dip-usci-closeout/evidence/` on the host
that ran the pass. They are not committed: they show a seeded account and are not
evidence a reader without that host can check.

| # | Step | Outcome | Screenshot |
|---|------|---------|------------|
| 1 | Sign in as the player, open English 9, confirm the School record | **Pass.** The record renders under `SCHOOL RECORD · FROM USCI` with Grade `91.0%`, Submitted `8 / 8`, Complete `100.0%`, the pasted-copy footnote, and a separate `✓ Verified by your Game Master` line. Claimed and verified stay distinct: the verified line only appears once the Game Master has reviewed the snapshot. | `45-step1-school-record-verified.png` |
| 2 | Resume from a lesson checkpoint | **Pass.** Opening lesson 2 recorded `EL001#1` and moved `LAST OPENED` from lesson 1 to lesson 2; the server's `lastVisited` index followed. Tapping lesson 2's `Resume lesson` kept it on lesson 2. | `46-step2-resume-marker.png`, `47-step2-resume-lesson2.png` |
| 3 | Open a lesson draft, edit it, leave with unsaved text | **Pass.** Editing and leaving sent `POST /api/drafts` before navigating; the server stored the new text (revision 3). Backgrounding the app with unsaved text also saved first through the lifecycle flush (revision 4). | `48-after-leave.png` (the card after leaving, showing `Draft r3`). The mid-edit frame was not captured against this server; the save itself is shown by the server revision and the request log. |
| 4 | Sign out, sign in as the Game Master, open the same course | **Pass.** The expanded card shows only "School record, resume checkpoints and drafts belong to the player." There is no school record, no grade figures, no `LAST OPENED`, and no draft or resume controls. The master's tab bar also drops the player-only Quests and Arcade tabs. **No player-only request was sent**: the request log for the whole master session contains no `/api/workspace` and no `/api/drafts` call. | `49-step4-master-no-player-data.png` |
| 5 | Sign back in as the player; previous learner's cached drafts must not surface | **Pass.** After signing out and back in, the course card reloaded from the server: `Draft r4` opened with exactly the server's current body, not any stale in-memory copy. Sign-out clears the encrypted session file (`dq_session_v1.xml` becomes an empty map) before the login screen returns. | `50-step5-draft-after-relogin.png`, `51-step5-course-after-relogin.png` |
| 6 | Rotate, and check the course card at a narrow width and 200% text | **One defect found and fixed** (see below). Landscape (1600x720) renders the record with all three figures and no overflow. At 200% text the record, footnote and `Open USCI` stay inside the screen. The lesson action row clipped the draft control until the fix described below. | `53-step6-landscape-record.png`, `55-step6-font200-record.png`, `57-step6-font200-actionrow.png` (before), `58-step6-font200-fixed.png` (after) |

## Defects found

### The lesson draft control is unreachable at 200% text

**Observed.** With the system font scale at 2.0, expanding a course showed the lesson
row with `Resume lesson` and `Opens USCI ↗` but **no draft button at all**. The control
was absent from the accessibility tree, not merely off-screen, so a player using large
text could not open or create a lesson draft from the course card.

**Cause.** The three lesson actions sit in a Compose `Row`. A `Row` does not wrap: when
its children exceed the available width, the ones that do not fit are laid out past the
edge and clipped. At 100% text the three fit; at 200% the draft button was the one
pushed off.

**Fix.** `PlayerScreens.kt` `CourseCard`: the lesson action row is now a `FlowRow`
(`ExperimentalLayoutApi`) so the controls wrap onto a second line instead of being
clipped. At 100% text the three still sit on one line, so nothing changes for the common
case.

**Verification.** Rebuilt and reinstalled; at 200% text the row now reads
`Resume lesson` on one line and `Opens USCI ↗` + `Draft r4` on the next, all three in the
accessibility tree with bounds inside the 720px width. At 100% the layout is unchanged.
`android/qa/check_android_sources.py`, `:app:testDebugUnitTest` and ktlint all pass.

**No test was added.** The existing suites have no home for a Compose layout assertion:
the instrumentation classes cover transport and state, not screen geometry, and the QA
script checks source contracts rather than rendering. Adding a layout test would mean a
new test harness rather than extending an existing one, which this pass deliberately
does not do. The fix is a layout change verified on the device and by the existing gates.

## What this pass does not cover

- **A physical device.** Everything here ran on an emulator. Touch, performance and
  real-device font rendering are unverified.
- **Real USCI deep links.** Per-course and per-assignment links still need USCI's ids
  (DIP-48/DIP-51). The workspace still opens the configured HTTPS portal origin and
  claims no connection.
- **iOS.** The SwiftUI client shares the API but was not part of this pass.
- **A release build.** The APK was a debug build. The debug-only TLS trust used to reach
  the local server is not present in release builds, and release signing was not
  exercised.
- **Multi-device draft conflict.** The revision-conflict path (a 409 from another device)
  was not driven on the emulator; it is covered by the server tests, not by this pass.
- **The web client.** `server/tests/workspace.browser.mjs` already covers the browser
  surface; this pass did not re-run it.

## Reproducing the pass

The steps above need a seeded server the app can reach over HTTPS. In outline:

1. Build the debug APK from the commit under test.
2. Run a Diploma Quest server with a disposable `DQ_DATA_DIR`, and put an HTTPS
   terminator in front of it with a certificate for the emulator's host alias
   (`10.0.2.2`).
3. Give the debug build a network security config that trusts that certificate (debug
   source set only).
4. Seed through the public API: Game Master setup, an invite, player registration,
   coursework consent, a schedule import, a Game Master verification of that snapshot,
   a module checkpoint, and a lesson draft.
5. Install, point the app at the HTTPS origin, and walk the six steps above.
