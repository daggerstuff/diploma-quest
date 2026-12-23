# android

## OVERVIEW
Primary native client: single-activity Jetpack Compose, no WebView, speaking to the v3 API over HTTPS. Earned a file: 28 Kotlin source files and ~48 top-level symbols in the main package, 16 instrumented test classes, the most UI churn, and platform rules the other clients do not have.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| App entry + shell | `app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt` | activity, tab routing (bottom bar or rail), onboarding, birthday and easter-egg dialogs |
| Player screens | `app/src/main/java/com/diplomaquest/nativeapp/PlayerScreens.kt` | Home, Worlds, Quests, Rewards, Records (schedule paste + optional proof, CSV stage, evidence upload, study notes) and their cards |
| Game Master screen | `app/src/main/java/com/diplomaquest/nativeapp/MasterScreen.kt` | funding, invitations, account status/users, read-only ops metrics/errors/funnel, evidence queue, schedule snapshot verify/flag, milestones, claims |
| Configure/login | `app/src/main/java/com/diplomaquest/nativeapp/AuthAndConfigScreens.kt` | server origin and sign-in |
| Theme, fonts, shared UI | `app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt` | `QuestColors` tokens, Press Start 2P / Pixelify Sans, `EllieMascot`, `Header`, `QuestCard`, `StatCard`, `EllieClues` |
| Arcade | `app/src/main/java/com/diplomaquest/nativeapp/SlotsScreen.kt` + `ArcadeScene.kt`/`ArcadePresentation.kt` | dedicated `Arcade` tab: one animated stage, lever pull/swipe, reels, trap digs, bank-or-risk, camp badges; server owns all outcomes |
| High Roller | `app/src/main/java/com/diplomaquest/nativeapp/HighRollerScreen.kt` + `QuestViewModel.spinHighRoller` | 5x3, 20-payline mode opened from the arcade; Crown-style purple/gold/neon skin |
| Ellie study suite | `app/src/main/java/com/diplomaquest/nativeapp/EllieStudy.kt` | Chat/explain/quiz modes plus saved notes from a course module; all model calls and quiz scoring stay on `/api/study/*`, never a client SDK |
| State and actions | `app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt` | Compose `mutableStateOf`, `viewModelScope`, `working` guard; pure JSON/notification helpers live in `QuestViewModelSupport.kt`, and the focus state machine in `FocusController.kt` |
| HTTP, cookies, upload | `app/src/main/java/com/diplomaquest/nativeapp/QuestApi.kt` | `HttpURLConnection`, manual `Set-Cookie` parsing |
| Encrypted session | `app/src/main/java/com/diplomaquest/nativeapp/SecureSessionStore.kt` | AES-GCM key in AndroidKeyStore |
| Pre-login landing | `app/src/main/java/com/diplomaquest/nativeapp/GiftLanding.kt` | reads `app/src/main/assets/curriculum.json` |
| Birthday UI | `app/src/main/java/com/diplomaquest/nativeapp/BirthdayScreen.kt` | `firstReveal` vs Game Master `preview` |
| Static QA gate | `qa/check_android_sources.py` | source/asset contracts incl. curriculum.json parity with the web copy |
| Widget coverage rule | `qa/check_android_sources.py` | tree-sitter call-node check: the instrumented suite must call `QuestCountdownWidget.render`; that it executes is proven by the connected test gate, not by this rule |
| Launcher icon builder | `qa/build_icons.py` | derives adaptive layers and web icons from the iOS master |
| Build config | `app/build.gradle.kts` | SDK 37.1/37/26, AGP 9.5.3, Kotlin 2.5.0, versionCode 19, versionName 0.5.1 (signed releases build on GCP after exact-commit verification) |
| Backup rules | `app/src/main/res/xml/data_extraction_rules.xml` + `backup_rules.xml` | pre-12 and 12+ exclusion of `dq_session_v1`/`dq_arcade` from cloud backup and device transfer |
| World mapping | `app/src/main/java/com/diplomaquest/nativeapp/Worlds.kt` | single course-ID to world index; unmatched falls back to Wildcard |
| Countdown widget + sync | `app/src/main/java/com/diplomaquest/nativeapp/QuestCountdownWidget.kt` (contains `CountdownStore` and `CountdownSyncWorker`) | snapshot keyed by origin; `res/layout/widget_countdown.xml` is the one XML layout |
| App updates | `app/src/main/java/com/diplomaquest/nativeapp/AppUpdates.kt` (contains `AppUpdateWorker`) | checks `/api/app-release`; never guesses the download origin |
| Character progression / focus | `CharacterProgression.kt`, `FocusTimer.kt` (contains `FocusTimerCalculator`), `FocusController.kt`, `StudyProgressCards.kt` | XP bar, level-up dialog, focus presets; timing from `SystemClock.elapsedRealtime()` in the controller |
| Instrumentation tests | `app/src/androidTest/java/com/diplomaquest/nativeapp/` | 16 test classes plus 3 helpers (`JourneyTree`, `ArcadeCapture`, `ArcadeDisplayProfile`); JVM unit tests live in `app/src/test/` |

## CONVENTIONS
- Kotlin is linted with ktlint 1.8.0 (`.editorconfig` in this directory; run `ktlint "app/src/**/*.kt"` from here, or rely on `.github/workflows/native-lint.yml`). Compose wildcard imports and PascalCase composables are intentionally allowed; run `ktlint --format` before committing.
- Main content consumes safe system-bar/cutout insets; preserve reachable header controls under edge-to-edge rendering.
- All emulator checks must pass `scripts/verify_connected_tests.py`: every expected unique test, no failures/errors/skips, no stale reports.
- One activity, `when (tab)` string routing across `PlayerScreens`, `MasterScreen` and `AuthAndConfigScreens`. No Navigation library, Fragments, or XML layouts, except the RemoteViews widget layout `res/layout/widget_countdown.xml`, which uses direct hex colors and bundled fonts rather than Compose `QuestColors` tokens.
- JSON via `org.json` (`JSONObject`/`JSONArray`), not kotlinx.serialization/Retrofit/Moshi.
- No DI: `QuestApi` is constructed inside the ViewModel; `JSONObject` is used as Compose state.
- Mutations: `api.action(...)` then `api.call("bootstrap")` to replace the whole state.
- Slot spins, digs, gambles and purchases follow the same rule: `vm.spinSlots()`/`vm.digSpot(n)`/`vm.gambleRaid(risk)`/`vm.buyArcade(item)` post to `/api/casino/*`, keep the result in `vm.lastSpin`/`vm.lastDig` for the UI, then re-fetch bootstrap. Never compute reel or coin results client-side.
- Server URL must be an HTTPS origin only (no path/query/userinfo/fragment); default `https://quest.pixelthis.app/`.
- Shared UI primitives live in `ui/theme/Theme.kt` (`QuestCard`, `StatCard`, `Header`, `EllieMascot`, `EllieClues`) alongside the `QuestColors` tokens and the bundled pixel fonts; screens reference tokens rather than new literals.
- Navigation is one activity with a `tab` string: a bottom bar under 720dp and a `NavigationRail` at or above it, both driven by `tabIcon`/`TabContent`.
- JVM unit tests live in `app/src/test/` (10 files: `ArcadeCampTest`, `ArcadeRevealTest`, `ArcadeSynthTest`, `CountdownScheduleTest`, `EvidenceSourceTest`, `FocusPersistenceTest`, `PrivacyActionsTest`, `QuestNotesTest`, `StudyProgressTest`, `WorldMappingTest`). Instrumentation transport tests use MockWebServer + okhttp-tls with a self-signed cert, swapping the default SSL factory/verifier and restoring both in `finally`; journey helpers freeze rotation and density via `withArcadeDisplay` and append semantics-tree dumps (`JourneyTree`) to failures.

## RELEASE DECISIONS
- `isMinifyEnabled` stays `false` until R8 is rehearsed against the exact-commit signed release gate; enabling it unverified risks breaking the production signing pipeline. Revisit deliberately.

## ANTI-PATTERNS
- Never write `vm.toast =` (private setter); call `vm.setNotice(...)`.
- Never move CSV I/O off `Dispatchers.IO` or raise the 120 KB import cap.
- Never replace `SystemClock.elapsedRealtime()` focus timing.
- Never enable cleartext or Android backup; QA enforces `usesCleartextTraffic="false"` and `allowBackup="false"`.
- Never reference retired `R.drawable.ellie_hero`; use `EllieMascot` with `drawable-nodpi/ellie_*.webp`.
- Never treat the client focus timer as anti-abuse proof on its own: the timer now starts and completes a server session (`/api/focus/start|complete`) and the server checks elapsed wall time, but the offline path remains self-reported and labelled.
- World-to-course-ID mapping lives in `Worlds.indexOf()`; both screens call it.

## COMMANDS
```bash
uv run --no-project --python 3.11 --with tree-sitter==0.27.0 --with tree-sitter-kotlin==1.1.0 -- python3 qa/check_android_sources.py
python3 qa/build_icons.py [--preview DIR]    # regenerate launcher and web icons
gradle --no-daemon :app:testDebugUnitTest :app:assembleDebug
gradle :app:connectedDebugAndroidTest      # emulator/device
# no wrapper JAR/scripts committed; use Android Studio Gradle or CI setup-gradle 9.9.4
```

## NOTES
- QA compares the six Ellie WebPs byte-for-byte with `server/public/art/` and validates RIFF lengths; regenerate both sides together.
- The launcher icon is generated, not hand-drawn: `qa/build_icons.py` uses the iOS master's framed square (gold frame, navy panel, Ellie) as the adaptive foreground at 86% of the canvas, where the launcher mask clips the frame corners in exchange for a larger Ellie, over an amber `#FFC259` background layer, with an Ellie-only monochrome layer; it also emits `favicon.png` (32px, Ellie's head) and `apple-touch-icon.png` (180px, the framed master). Rerun it after any master change; the output is deterministic.
- `app/src/main/assets/curriculum.json` currently matches `server/curriculum.json`; re-copy after curriculum edits.
- CI: root `.github/workflows/android-debug.yml` runs the QA script and `assembleDebug`; `.github/workflows/android-emulator.yml` runs API 36 hosted compatibility instrumentation; `android-emulator-selfhosted.yml` gates publication on API 35; `current-platform-acceptance.yml` checks API 37 separately; `.github/workflows/android-publish.yml` requires an exact-commit emulator pass.
- `DEFAULT_SERVER` is preconfigured to production; `configure()` rejects anything non-HTTPS.
