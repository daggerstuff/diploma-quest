# PROJECT KNOWLEDGE BASE

**Generated:** 2026-11-11T19:16:32Z
**Commit:** eedf81d
**Branch:** master

## OVERVIEW
Private study-companion project: Node 24 server-owned ledger + vanilla-JS web client, native Kotlin/Compose Android (primary client), and a SwiftUI iOS test client. Single player, one Game Master, no USCI integration.

## STRUCTURE
```
diploma-quest/
├── diploma-quest-v3/      # Node 24 API + SQLite + vanilla JS/CSS web client (no build step)
├── diploma-quest-android/ # primary native client: single-activity Compose
├── diploma-quest-ios/     # SwiftUI test client against the same API
├── diploma-quest-expo/    # experimental Expo client; not in CI or any release path
├── deployment/            # Caddy + compose template, signing/backup ops scripts
├── .github/workflows/     # 28 workflows: CI, VPS deploy, release, health, signing
├── design/                # brand contract (DESIGN.md) + token bindings for design work
├── docs/                  # HANDOFF status ledger, pilot-readiness review, birthday/Ellie/release notes, OpenDesign ops
└── scripts/               # one-time repo publish bootstrap
```

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| API routes, auth, schema, economy | `diploma-quest-v3/server.mjs` | single file; `route()` holds the API chain and static branches |
| Birthday eligibility/persistence | `diploma-quest-v3/birthday.mjs` | server-owned, America/New_York, Nov 16 |
| Web UI screens | `diploma-quest-v3/public/app.js` | `render()` dispatch; `diploma-quest-v3/public/style.css` hand-rolled |
| Android screens | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt` | tab routing + overlays; screens live in dedicated files (PlayerScreens, MasterScreen, FocusTimer…) |
| Android transport/cookies | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/QuestApi.kt` | HttpURLConnection, HTTPS only |
| iOS screens | `diploma-quest-ios/DiplomaQuest/Views/` | TabView + Theme |
| Deploy / release / health triggers | `deployment/*-request.txt` | editing the file IS the trigger |
| Live status + evidence ledger | `docs/HANDOFF.md` | checked/unchecked claims with run IDs |
| Production topology | `deployment/README.md` | quest.pixelthis.app, VPS, Caddy |
| Design-agent workspace (OpenDesign) | `docs/OPEN_DESIGN.md` | local daemon on 127.0.0.1:7456, `opendesign` CLI, MCP wiring |
| Brand contract for design/prototype work | `design/DESIGN.md` + `design/tokens.css` | derived from the shipped clients; imported into OpenDesign as `user:diploma-quest` |

## CODE MAP
Refs = files containing the symbol (no LSP configured for this repo).

| Symbol | Type | Location | Refs | Role |
|--------|------|----------|------|------|
| `birthdayStatus` | fn | `diploma-quest-v3/birthday.mjs` | 3 | event policy from injected clock |
| `route` | fn | `diploma-quest-v3/server.mjs` | 1 | all HTTP routing, auth, static |
| `summarize` | fn | `diploma-quest-v3/server.mjs` | 1 | `/api/state` + bootstrap payload |
| `QuestApi` | class | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/QuestApi.kt` | 5 | HTTPS + cookie transport |
| `QuestViewModel` | class | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt` | 3 | Compose state + actions |
| `QuestApp` | composable | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt:54` | 2 | tab switch root |
| `EllieMascot` | composable | `diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt:467` | 5 | mood-based mascot art |
| `QuestAPI` | class | `diploma-quest-ios/DiplomaQuest/Services/QuestAPI.swift` | 6 | `@MainActor` API client |
| `RootView` | struct | `diploma-quest-ios/DiplomaQuest/Views/MainViews.swift` | 2 | auth gate + 5 tabs |

## CONVENTIONS
- Server is authoritative for XP, coins, and credits. Clients never compute balances; after every mutation they re-fetch `/api/bootstrap`.
- Time: `America/New_York` via `Intl` on the server for week IDs and birthday eligibility. Never use device locale.
- Web: no framework, no build step, ES modules, inline SVG icons in `diploma-quest-v3/public/icons.js`; all assets self-hosted.
- Session cookie `dq_session` is HttpOnly + SameSite=Strict; set `DQ_SECURE_COOKIE=1` behind HTTPS.
- Android: one activity, private composables switched by a `tab` string, `org.json` instead of a serialization lib, HTTPS mandatory, session cookie encrypted with AndroidKeyStore.
- iOS: `@MainActor` `ObservableObject`; `AppState` mirrors `/api/bootstrap`; snake_case JSON properties kept verbatim.
- Native clients persist only the server URL; session state lives in the cookie (Android additionally encrypts it at rest).
- Ellie WebP bytes must be identical between `diploma-quest-v3/public/art/` and `diploma-quest-android/app/src/main/res/drawable-nodpi/`; the QA script enforces it.
- App icons are generated, never hand-drawn: `diploma-quest-android/qa/build_icons.py` derives the Android adaptive layers and the web `favicon.png`/`apple-touch-icon.png` from the iOS master `diploma-quest-ios/DiplomaQuest/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png`. Rerun it after changing the master.

## ANTI-PATTERNS (THIS PROJECT)
- NEVER expose the API on prototype security alone. HTTPS + `DQ_SECURE_COOKIE=1` before any remote client.
- NEVER use plain HTTP on physical devices. Android rejects cleartext; iOS allows loopback only.
- NEVER commit `.env`, keystores/signing material, student records, evidence files, or screenshots with personal data.
- NEVER treat CSV imports or accepted evidence as independently verified USCI data; staged rows stay pending.
- NEVER regenerate the production signing key as routine setup; reuse the configured `DQ_RELEASE_*` identity.
- NEVER truncate `deployment/*-request.txt`; they are append-history ledgers whose edits trigger workflows.
- NEVER move the concealed easter egg's trigger into onboarding or user-facing labels.
- Do not run `./gradlew`: no wrapper JAR or scripts are committed.
- Do not install dependencies in `diploma-quest-v3`; it has none (`playwright-core` is installed ad hoc in CI).

## UNIQUE STYLES
- Retro pixel RPG: chunky 4dp/4px borders, purple/gold, pixel fonts. No gradients, glassmorphism, rounded-everything, or Inter.
- Emoji are replaced by hand-drawn inline SVG; Ellie (pixel elephant, gold bow) is the mascot and narrator.
- Personal voice ("Tay") is intentional; never genericize copy. Affiliation disclaimer "Not affiliated with USCI" is required.

## COMMANDS
```bash
# backend + web
cd diploma-quest-v3 && npm start          # http://127.0.0.1:3000, data/quest.sqlite
cd diploma-quest-v3 && npm run dev        # node --watch
cd diploma-quest-v3 && npm test           # node --test tests/*.test.mjs
cd diploma-quest-v3 && CHROME_PATH=... node tests/birthday.browser.mjs

# android (no wrapper committed; use Android Studio Gradle or CI 9.9.1)
python3 diploma-quest-android/qa/check_android_sources.py
python3 scripts/check_world_map.py   # from the repo root; checks web/expo/android/ios world assignment
gradle --no-daemon :app:testDebugUnitTest :app:assembleDebug
gradle :app:connectedDebugAndroidTest     # emulator/device

# ios (macOS only)
cd diploma-quest-ios && python3 create_project.py && open DiplomaQuest.xcodeproj

# deploy / health: edit and push the request file on master
#   deployment/release-request.txt | deployment/public-health-request.txt
```

## NOTES
- Node 24 is required; production and CI use the latest stable patch in the 24 series.
- CI: backend integration (`node --check` + `npm test`), web UI integrity, browser regression, Android debug + emulator smoke, signed release, VPS deploy/health/maintenance, plus `native-lint.yml` (ktlint + SwiftLint + world-map parity). iOS compile/test gate is Codemagic (`codemagic.yaml`, `ios-simulator` workflow, mac_mini_m2), triggered manually (automatic builds are disabled for this app); GitHub-hosted macOS does not run on this account. Only root `.github/workflows` runs; the nested `diploma-quest-android/.github` stub was removed (2026-11-17).
- VPS deploy runs on the self-hosted `diploma-quest-deploy` runner; `dq-deploy` requires `production` environment approval. Domain: `quest.pixelthis.app`.
- Android: default server `https://quest.pixelthis.app/`, minSdk 26, target 37, compile 37, JDK 25, Gradle 9.9.1, AGP 9.5.1, Kotlin 2.4.21, versionCode 13, versionName 0.3.10.
- Hosting: Google Cloud `diploma-quest-vm` (`n2-standard-4`, us-central1-a, nested virtualization) runs production, both runners and the emulator. See `deployment/gcp/README.md`. The old Azure host and `deployment/android-runner/` are historical.
- iOS identity: committed `diploma-quest-ios/DiplomaQuest.xcodeproj/project.pbxproj` and `diploma-quest-ios/create_project.py` both use `com.diplomaquest.app`; regeneration is byte-identical. Replace it with a team-owned ID for device builds.
- Web CSP is shared by HTML documents and static assets (`script-src 'self'`); the landing page script is external at `diploma-quest-v3/public/landing.js`.
- Curriculum: 28 entries / 170 modules / 24 credits. Android bundles a copy at `diploma-quest-android/app/src/main/assets/curriculum.json`; iOS fetches it from the API.
- Public APK at `/apk/diploma-quest-latest.apk` uses the pinned production signing identity. Signed release requires exact-commit dedicated emulator success; the publisher validates provenance and public bytes before reporting success. NEVER invoke the legacy root `refresh_apk` helper: it selects debug artifacts and can overwrite signed distribution. Maintenance no longer exposes it. Physical-device and cross-version upgrade acceptance remain separate.
