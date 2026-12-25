# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-09
**Commit:** 7fa06ef
**Branch:** master

## OVERVIEW
Private study-companion project: Node 24 server-owned ledger + vanilla-JS web client, native Kotlin/Compose Android (primary client), and a SwiftUI iOS test client. Single player, one Game Master, no USCI integration. A separate commercial prototype (Adventure Packs) lives under `experiments/` with its own package, SQLite and ledger; it shares no data or code with the game.

## STRUCTURE
```
diploma-quest/
├── server/                # Node 24 API + SQLite + vanilla JS/CSS web client (no build step)
├── android/               # primary native client: single-activity Compose
├── ios/                   # SwiftUI test client against the same API
├── deployment/            # Caddy + compose template, signing/backup ops scripts
├── .github/workflows/     # 32 workflows: CI, VPS deploy, release, health, signing
├── bitbucket-pipelines.yml # second CI line: zero-secret outside-in public-surface attestation
├── design/                # brand contract (DESIGN.md) + token bindings for design work
├── docs/                  # pilot-readiness review, arcade/brand notes, signing and handoff request ledgers, OpenDesign ops
├── experiments/           # isolated commercial prototype: adventure-packs (own pnpm package + SQLite)
├── quest-to-the-cap/      # submodule: the standalone landing and lock-screen page product
└── scripts/               # QA checkers, docs-truth check, repo publish helpers
```

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| API routes, auth, evidence | `server/server.mjs` | `route()` holds the API chain and static branches; schema, economy, evidence, study, notifications and static delivery are sibling modules |
| Birthday eligibility/persistence | `server/birthday.mjs` | server-owned, America/New_York, Nov 16 |
| Web UI screens | `server/public/app.js` | `render()` dispatch; `server/public/style.css` hand-rolled |
| Android screens | `android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt` | tab routing + overlays; screens live in dedicated files (PlayerScreens, MasterScreen, FocusTimer…) |
| Android transport/cookies | `android/app/src/main/java/com/diplomaquest/nativeapp/QuestApi.kt` | HttpURLConnection, HTTPS only |
| iOS screens | `ios/DiplomaQuest/Views/` | TabView + Theme |
| Deploy / release / health triggers | `deployment/*-request.txt` | editing the file IS the trigger |
| Pilot-readiness review (DIP-24) | `docs/PILOT_READINESS.md` | security, privacy, deployment and operations verdict, with the blockers for outside learners |
| Adventure Packs commercial prototype (DIP-19) | `experiments/adventure-packs/` | isolated pnpm package with its own SQLite and ledger (`docs/STATUS.md`); content pack in `src/expedition-pack.ts`, player in `src/backend/ui/`; landed to master by PRs from the now-deleted `commercial/adventure-packs` branch |
| Production topology | `deployment/README.md` | quest.pixelthis.app, VPS, Caddy |
| Design-agent workspace (OpenDesign) | `docs/OPEN_DESIGN.md` | local daemon on 127.0.0.1:7456, `opendesign` CLI, MCP wiring |
| Brand contract for design/prototype work | `design/DESIGN.md` + `design/tokens.css` | derived from the shipped clients; imported into OpenDesign as `user:diploma-quest` |

## CODE MAP
Refs = files containing the symbol (no LSP configured for this repo).

| Symbol | Type | Location | Refs | Role |
|--------|------|----------|------|------|
| `birthdayStatus` | fn | `server/birthday.mjs` | 3 | event policy from injected clock |
| `route` | fn | `server/server.mjs` | 1 | all HTTP routing, auth, static |
| `summarize` | fn | `server/server.mjs` | 1 | `/api/state` + bootstrap payload |
| `QuestApi` | class | `android/app/src/main/java/com/diplomaquest/nativeapp/QuestApi.kt` | 5 | HTTPS + cookie transport |
| `QuestViewModel` | class | `android/app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt` | 3 | Compose state + actions |
| `QuestApp` | composable | `android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt:82` | 2 | tab switch root |
| `EllieMascot` | composable | `android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt:122` | 5 | mood-based mascot art |
| `QuestAPI` | class | `ios/DiplomaQuest/Services/QuestAPI.swift` | 6 | `@MainActor` API client |
| `RootView` | struct | `ios/DiplomaQuest/Views/MainViews.swift` | 2 | auth gate + 5 tabs |

## CONVENTIONS
- Server is authoritative for XP, coins, and credits. Clients never compute balances; after every mutation they re-fetch `/api/bootstrap`.
- Time: `America/New_York` via `Intl` on the server for week IDs and birthday eligibility. Never use device locale.
- Web: no framework, no build step, ES modules, inline SVG icons in `server/public/icons.js`; all assets self-hosted.
- Session cookie `dq_session` is HttpOnly + SameSite=Strict; set `DQ_SECURE_COOKIE=1` behind HTTPS.
- Android: one activity, private composables switched by a `tab` string, `org.json` instead of a serialization lib, HTTPS mandatory, session cookie encrypted with AndroidKeyStore.
- iOS: `@MainActor` `ObservableObject`; `AppState` mirrors `/api/bootstrap`; snake_case JSON properties kept verbatim.
- Native clients persist only the server URL, the public countdown and the focus receipt (the server-issued handle on a running block, so a task kill does not strand it); session state lives in the cookie (Android additionally encrypts it at rest). The countdown (`/api/countdown`) is public and server-owned, so its last answer is kept per origin for the widget and Live Activity to replay while offline (iOS App Group defaults keyed by origin, Android `CountdownStore`), and no account state ever goes there.
- Ellie WebP bytes must be identical between `server/public/art/` and `android/app/src/main/res/drawable-nodpi/`; the QA script enforces it. Six assets are shared byte-for-byte, the five poses plus `ellie-master.webp`, with hyphen/underscore filename mapping between the two directories; `server/public/ipa/` holds only `.gitkeep`.
- App icons are generated, never hand-drawn: `android/qa/build_icons.py` derives the Android adaptive layers and the web `favicon.png`/`apple-touch-icon.png` from the iOS master `ios/DiplomaQuest/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png`. Rerun it after changing the master.

## ANTI-PATTERNS (THIS PROJECT)
- NEVER expose the API on prototype security alone. HTTPS + `DQ_SECURE_COOKIE=1` before any remote client.
- NEVER use plain HTTP on physical devices. Android rejects cleartext; iOS allows loopback only.
- NEVER commit `.env`, keystores/signing material, student records, evidence files, or screenshots with personal data.
- NEVER treat CSV imports or accepted evidence as independently verified USCI data; staged rows stay pending.
- NEVER regenerate the production signing key as routine setup; reuse the configured `DQ_RELEASE_*` identity.
- NEVER truncate `deployment/*-request.txt`; they are append-history ledgers whose edits trigger workflows.
- NEVER move the concealed easter egg's trigger into onboarding or user-facing labels.
- Do not run `./gradlew`: no wrapper JAR or scripts are committed.
- Do not install dependencies in `server`; it has none (`playwright-core` is installed ad hoc in CI).

## UNIQUE STYLES
- Lockscreen nocturnal glass + pixel-RPG craft (`design/DESIGN.md`): `#080612` OLED ground, violet/teal/gold ambient lighting, frosted-glass cards with `1px` hairlines and pill chrome, paired with Ellie, hand-drawn inline SVG crests (`icons.js`), and `Press Start 2P` micro-eyebrows (the base pixel-RPG layer in `server/public/style.css` keeps its 2–4px pixel borders, while the active Lockscreen theme and cartridge skins add radii, glass blur, and gradients).
- Emoji are replaced by hand-drawn inline SVG; Ellie (pixel elephant, gold bow) is the mascot and narrator.
- Personal voice ("Tay") is intentional; never genericize copy. Affiliation disclaimer "Not affiliated with USCI" is required.

## COMMANDS
```bash
# backend + web
cd server && npm start          # http://127.0.0.1:3000, data/quest.sqlite
cd server && npm run dev        # node --watch
cd server && npm run dev:env    # same, with the encrypted repo .env injected
cd server && npm test           # node --test tests/*.test.mjs
cd server && CHROME_PATH=... node tests/birthday.browser.mjs

# android (no wrapper committed; use Android Studio Gradle or CI 9.9.4)
uv run --no-project --python 3.14 --with tree-sitter==0.27.0 --with tree-sitter-kotlin==1.1.0 -- python3 android/qa/check_android_sources.py
python3 scripts/check_world_map.py   # from the repo root; checks web/android/ios world assignment
gradle --no-daemon :app:testDebugUnitTest :app:assembleDebug
gradle :app:connectedDebugAndroidTest     # emulator/device

# ios (macOS only)
cd ios && python3 create_project.py && open DiplomaQuest.xcodeproj

# adventure-packs (isolated commercial prototype; own package + SQLite, never the game ledger)
cd experiments/adventure-packs && pnpm install && pnpm test
cd experiments/adventure-packs && pnpm test:browser   # Playwright; needs Chromium 1255+ (pnpm exec playwright install chromium)

# deploy / health: edit and push the request file on master
#   deployment/release-request.txt | deployment/public-health-request.txt
```

## NOTES
- Secrets: the repo `.env` is dotenvx-encrypted in place (`.env.keys` is `0600` and git-ignored, never committed), so `node --env-file=.env` loads ciphertext — use `dotenvx run --` or `npm --prefix server run dev:env`. Production keeps its plaintext `docker compose --env-file`. Details and the per-host setup: `docs/DOTENVX.md`.
- Node 24 is required; production and CI use the latest stable patch in the 24 series.
- CI: backend integration (`node --check` + `npm test`), web UI integrity, browser regression, Android debug + emulator smoke, signed release, VPS deploy/health/maintenance, plus `native-lint.yml` (ktlint + SwiftLint + world-map parity). iOS compile/test gate is Codemagic (`codemagic.yaml`, `ios-simulator` workflow, mac_mini_m2), started by `ios-compile-gate.yml` through the Codemagic API for the commit under test (`CODEMAGIC_API_TOKEN` secret, and the gate fails rather than passing without it); GitHub-hosted macOS does not run on this account (a `macos-15` probe job failed after 5s) and Codemagic's own automatic builds are disabled. Since 2026-12-12 `codemagic` is a required check on `master`, so the gate reports on every PR: the workflow scopes in-job by changed paths (`ios/**`, `codemagic.yaml`, its own file), skips the Codemagic step green for non-iOS changes, and also triggers on `merge_group`. Only root `.github/workflows` runs; the nested `android/.github` stub was removed (2026-11-17). A second, zero-secret CI line lives in `bitbucket-pipelines.yml`: a Bitbucket Cloud `public-attestation` pipeline (runs weekly once its schedule is created in the Bitbucket UI) runs `scripts/attest_public_surface.py` from outside GitHub to verify the served APK against the pinned signing certificate, the published IPA, the public routes/headers/TLS, and that the GitHub watchdogs have run recently; `scripts/tests/test_bitbucket_pipeline.py` guards it (digest-pinned image, no secrets, read-only).
- VPS deploy runs on the self-hosted `diploma-quest-deploy` runner; `dq-deploy` targets the `production` environment, which today enforces only a branch policy (no required reviewer — a documented single-owner gap, see `docs/PILOT_READINESS.md`). Domain: `quest.pixelthis.app`.
- Android: default server `https://quest.pixelthis.app/`, minSdk 26, target 37, compile 37.1, JDK 25, Gradle 9.9.4, AGP 9.5.3, Kotlin 2.5.0, versionCode 20, versionName 0.5.2.
- Hosting: Google Cloud `diploma-quest-vm` (`n2-standard-4`, us-central1-a, nested virtualization) runs production, both runners and the emulator. See `deployment/gcp/README.md`. The old Azure host and `deployment/android-runner/` are historical.
- iOS: sideload build 0.5.2 (build 9) served from `/ios`, `/altstore.json` and `/ipa/`; the update prompt reads `/api/ios-release`. Identity: committed `ios/DiplomaQuest.xcodeproj/project.pbxproj` and `ios/create_project.py` both use `com.diplomaquest.app`; regeneration is byte-identical. Replace it with a team-owned ID for device builds.
- Web CSP is shared by HTML documents and static assets (`script-src 'self'`); the landing page script is external at `server/public/landing.js`.
- Curriculum: 28 entries / 170 modules / 24 credits. Android bundles a copy at `android/app/src/main/assets/curriculum.json`; iOS fetches it from the API.
- Private narrative docs live outside this repository and are gitignored (`.gitignore`): the birthday notes, the handoff status ledger, device and emulator acceptance, the release and hardening notes, and the artwork notes. Committed docs cite committed evidence — a workflow run, a test, a drill log — never one of those files, so nothing here dangles for a reader without them.
- Subdirectory knowledge bases exist and stay closer to the code than this root file: `server/AGENTS.md`, `server/public/AGENTS.md`, `server/tests/AGENTS.md` (75 files; naming encodes the runner; 9 browser scripts), `android/AGENTS.md` (17 instrumented classes + 3 helpers, 9 JVM unit test files), `ios/AGENTS.md`, `deployment/AGENTS.md`, `docs/AGENTS.md`, `experiments/adventure-packs/AGENTS.md`, and `.github/workflows/AGENTS.md` (uniform pinned-checkout shape; `test_workflow_runner_guard.py` fails a PR job on self-hosted runners). Read the child file before editing a subtree.
- `quest-to-the-cap` is a **submodule** pointing at `daggerstuff/quest-to-the-cap`, its own repository with its own deploys. Nothing in this repo builds or tests it, so a plain checkout without `--recurse-submodules` works; run `git submodule update --init quest-to-the-cap` to work on it, and commit there before updating the pointer here.
- Public APK at `/apk/diploma-quest-latest.apk` uses the pinned production signing identity. Signed release requires exact-commit dedicated emulator success; the publisher validates provenance and public bytes before reporting success. NEVER invoke the legacy root `refresh_apk` helper: it selects debug artifacts and can overwrite signed distribution. Maintenance no longer exposes it. Physical-device and cross-version upgrade acceptance remain separate.
