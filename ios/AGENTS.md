# ios

## OVERVIEW
SwiftUI test client for the v3 API; not the primary client. iOS 17+, Xcode 16. Earned a file: distinct platform domain with its own API client, theme system, and release path.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| App entry | `DiplomaQuest/DiplomaQuestApp.swift` | `@StateObject QuestAPI`, injects `RootView` |
| API client | `DiplomaQuest/Services/QuestAPI.swift` | `@MainActor ObservableObject`; URLSession cookies |
| Models | `DiplomaQuest/Models/Models.swift` | `AppState` mirrors `/api/bootstrap`; `World.all` hardcodes 7 |
| Dashboard/worlds/course | `DiplomaQuest/Views/MainViews.swift` | auth gate, five tabs including Arcade, concealed-gift long-press; course detail joins the local coursework workspace (pasted school claims, lesson checkpoints, drafts — no live USCI connection) and the study sheet covers chat/explain/quiz/notes |
| Auth/settings/quests/rewards | `DiplomaQuest/Views/MoreViews.swift` | sign-in, server URL, daily quest, server-timed focus, shop |
| Privacy + data rights | `DiplomaQuest/Views/PrivacyView.swift` | export zip, delete account, password change, policy accept, consent toggles; the copy and the payloads are the server's |
| Ellie's Slots (Arcade) | `DiplomaQuest/Views/SlotsView.swift` (`ArcadeView`) | dedicated tab: one 5x3 machine — tickets from study spin free (weekly vault allowance) or coin bets; reel-swap reveal; World Boss card; reduce-motion path |
| Arcade audio | `DiplomaQuest/Models/ArcadeSynth.swift` + `DiplomaQuest/Services/ArcadeAudio.swift` | synthesized cues mirror Android; AVAudioEngine with an `.ambient` session (silent-switch aware), `dq.arcade.sound` toggle, skipped under Reduce Motion |
| Records + Game Master | `DiplomaQuest/Views/RecordsAndMaster.swift` | schedule paste + optional proof with preview, saved-snapshot status and master verify/flag, study notes, evidence preview/review, funding, admin status/users |
| Theme/components | `DiplomaQuest/Views/Theme.swift` | `QuestTheme`, `QuestPanel`, `.questCanvas()` |
| Project generator | `create_project.py` | rewrites `project.pbxproj` and the shared scheme from globbed Swift files |
| Release | `release/archive.sh`, `release/unsigned-ipa.sh`, `release/TESTFLIGHT.md` | signed archive for TestFlight; unsigned `.ipa` + `release.json` for sideload markets (SideStore/AltStore re-sign) |
| Countdown models | `DiplomaQuest/Models/Countdown.swift` | `CountdownPayload`/`CountdownCalendar`/`CountdownCache`; America/New_York calendar days, never elapsed 24h blocks |
| Widget + Live Activity | `DiplomaQuestWidget/` | `CountdownLockWidget`, `CountdownLiveActivityWidget`; reads the App Group cache, never the network directly |
| Coursework + Quest Notes | `DiplomaQuest/Views/CourseworkView.swift`, `QuestNotes.swift` | draft editor, bell/sheet, per-kind tones |
| Events | `DiplomaQuest/Views/EventViews.swift` | birthday, treasure, onboarding sheets |
| Compile gate QA | `qa/codemagic_gate.py` + `qa/tests/test_codemagic_gate.py` | starts and waits on the Codemagic build; 37 pytest tests cover verdict/deadline/ancestry/cancel paths |

## CONVENTIONS
- Swift is linted with SwiftLint 0.65.1 (`.swiftlint.yml` in this directory; `swiftlint lint --config .swiftlint.yml`, enforced by `.github/workflows/native-lint.yml`). Warnings (mostly >160-char SwiftUI chains) are tolerated for now; errors are not.
- `@MainActor` `ObservableObject` with `@Published` state; every `submit()` POSTs then refreshes the whole `AppState`.
- Snake_case JSON properties are kept verbatim (`course_id`, `amount_cents`, `reviewed_at`) instead of `CodingKeys`.
- Every screen ends `.questCanvas()` (dark background + forced dark scheme); reuse `MetricView`, `ActionButton`, `PageHeader`.
- Server URL is origin-only; plain HTTP is allowed only for `localhost`/`127.0.0.1`/`::1` (simulator). Physical devices require HTTPS.
- No local progress store: the app `UserDefaults` keys are `dq.serverURL`, `dq.arcade.turbo` and `dq.arcade.sound` (presentation only) and `dq.lastAuthenticated.<origin>` (whether the last request was authenticated, keyed by the configured server URL), plus the OS cookie jar. The origin is written to the App Group suite `group.com.diplomaquest.app` as well, because the widget extension cannot read the app's own defaults. Two other non-account values persist: the public `/api/countdown` answer, cached in the App Group under a key that names the origin it came from so the widget and Live Activity keep counting while the server is unreachable; and the focus receipt (`FocusReceipt.swift`, key `dq.focusReceipt.<origin>`, the canonical origin key), so a block started before a task kill can be finished or cancelled after relaunch; the receipt also carries the client-side pause display state (`pausedLeft`/`pausedAt`), which freezes only this device's countdown while the server block keeps its wall clock.
- Bundle identity is two project-level settings: `DQ_APP_BUNDLE_ID` (`com.diplomaquest.app`) and `DQ_APP_GROUP` (`group.com.diplomaquest.app`). The app, test and widget targets build `$(DQ_APP_BUNDLE_ID)`, `$(DQ_APP_BUNDLE_ID).tests` and `$(DQ_APP_BUNDLE_ID).widget`; app and widget sign `DiplomaQuest/Resources/DiplomaQuest.entitlements` and `DiplomaQuestWidget/DiplomaQuestWidget.entitlements`, each declaring `com.apple.security.application-groups` = `$(DQ_APP_GROUP)`. Change the id in one place, not per target. `release/archive.sh` passes only `DQ_APP_BUNDLE_ID`; it overrides `DQ_APP_GROUP` only when that variable is exported, so an unset group leaves the project's own value in force.
- Curriculum comes from `GET /api/bootstrap`; nothing is bundled offline.

## ANTI-PATTERNS
- Do not expose the prototype server publicly; do not point a device at a plain-HTTP endpoint.
- Do not ship the committed `com.diplomaquest.app` identifier for device builds; set `DQ_APP_BUNDLE_ID` (and `DQ_APP_GROUP`) to team-owned values instead of overriding one target's `PRODUCT_BUNDLE_IDENTIFIER`, which would leave the widget on the committed id and break App Group sharing.
- Never commit certificates or signing material.
- Edit `create_project.py` for build changes, then regenerate the committed project. It emits both `project.pbxproj` and the shared `DiplomaQuest.xcscheme` (BuildAction, TestAction, launch/profile), so target IDs and the test action cannot drift; `qa/check_ios_project.py` fails if either file differs from the generator. The default ID remains `com.diplomaquest.app`.
- Keep evidence approval disabled until the file has been inspected; do not bypass that gate.

## COMMANDS
```bash
# Linux/macOS (with Swift toolchain installed): parse every .swift file; type-checks the Foundation-only model layer
qa/swift_check.sh

# Structural gate (any OS)
python3 qa/check_ios_project.py            # references, PRODUCT_NAME, bundle ids, App Groups, resources, test host, scheme, icon, manifest, idempotence

# macOS only
python3 create_project.py                  # regenerate project.pbxproj and the shared scheme
open DiplomaQuest.xcodeproj                # Xcode 16, iOS 17+ simulator
DEVELOPMENT_TEAM=... DQ_APP_BUNDLE_ID=... release/archive.sh
```

## NOTES
- `DiplomaQuestTests` covers bootstrap decoding, `QuestAPI.apiURL` origin rules and arcade synthesis. `DiplomaQuestUITests/ArcadeJourneyUITests.swift` drives the real app against the real seeded server started by `qa/arcade_ui_server.mjs` on `127.0.0.1:18993` (the Codemagic workflow runs it with `DQ_CASINO_TEST=1` and `DQ_CASINO_TEST_STOPS`). `.github/workflows/ios.yml` is the Linux structural gate, not a build: local structural validation does not establish an Xcode pass.
- `qa/swift_check.sh` parses every `.swift` file with `swiftc -parse` and type-checks `Models.swift` (Foundation-only); full compilation still requires macOS/Xcode — the Linux pass is a fast pre-filter, not a build.
- The repo-root `codemagic.yaml` runs the same gate, regeneration check, `xcodebuild test` and bundle assertions on Codemagic's macOS M2 workers (250 free Mac mini M2 minutes/month on a personal account since 2026-12-16, halved from 500), so the suite is not tied to the GitHub macOS runner. The gate builds once per iOS-touching PR: it no longer runs on master pushes, because branch protection keeps the PR up to date, so the merge commit's tree is the one the PR already compiled.
- `.github/workflows/ios-compile-gate.yml` starts that `ios-simulator` workflow through the Codemagic API (`qa/codemagic_gate.py`) for the commit under test and fails unless it finished green, so the compile is not a manual step. It needs the repository secret `CODEMAGIC_API_TOKEN` and fails loudly without it rather than reporting a pass. It reports on every PR (a required check on `master` since 2026-12-12) and skips the Codemagic step for changes outside `ios/**`, `codemagic.yaml` and its own workflow. `ios-unsigned-ipa` stays manual because it publishes an archive.
- `qa/check_ios_project.py` parses the generated `project.pbxproj` and fails on unresolved references, a missing `PRODUCT_NAME` (which makes Xcode emit an unnamed `.app`), absent resource membership, a broken `TEST_HOST`, stale scheme blueprints, a bundle id that does not derive from `DQ_APP_BUNDLE_ID`, a missing or placeholder-less App Group entitlement, a `ServerOrigin.appGroup` that disagrees with `DQ_APP_GROUP`, a non-opaque or non-1024px icon, a wrong privacy manifest, or a committed project or scheme that differs from the generator. Run it after any `create_project.py` change.
- The resources phase includes `Assets.xcassets` (opaque 1024px Ellie icon) and `PrivacyInfo.xcprivacy` (UserDefaults CA92.1). Icon artwork sign-off and distribution validation remain pending.
- `DiplomaQuest/Resources/Info.plist` sets only `NSAllowsLocalNetworking`; there is no `NSAllowsArbitraryLoads`.
- Concealed gift: long-press the Wildcard Realm world heading (player only) reveals the birthday treasure sheet, which claims the once-only wish voucher; the wish itself is chosen in Rewards. The old seven-tap avatar trigger is gone.
- Committed project and generator both derive every target id from `DQ_APP_BUNDLE_ID` = `com.diplomaquest.app`, with `DQ_APP_GROUP` = `group.com.diplomaquest.app`; regeneration is byte-identical. Use team-owned values for device builds.
- The current sideload build is `0.6.0` (build 10). The app reads `/api/ios-release` and compares `build` to `CFBundleVersion`; the banner links to `/ios`, never the Android APK.
- The icon is packaged from the existing approved Ellie master; owner approval of the icon composition remains required before TestFlight.
