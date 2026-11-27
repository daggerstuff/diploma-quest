# Diploma Quest for iOS · SwiftUI Native Client (v0.1)

This is a **native SwiftUI iOS app**, not a webview or a PWA wrapper. It is an additional frontend for **Diploma Quest v3** and shares that application's server-controlled XP, coins, claims, course curriculum, evidence records, and role permissions.

## Requirements

- Mac with **Xcode 16 or later** (recommended), iOS 17+ deployment target
- Node.js 22.13+ for the existing v3 backend
- To install on a device, either an Apple development team/certificate (update the bundle identifier and signing team in Xcode) or a sideload market such as SideStore, which re-signs an unsigned build with a free Apple ID — see `docs/IOS_SIDELOAD.md`
- Physical iPhone: a privately deployed **HTTPS** version of the v3 API. **Do not expose the existing local prototype server to the public Internet without hardening** (see backend README).

## Open in Xcode

1. Start the v3 backend on your Mac: `cd server && npm start`.
2. Open `DiplomaQuest.xcodeproj` in Xcode.
3. Select the `DiplomaQuest` target and an iPhone simulator running iOS 17+.
4. In **Signing & Capabilities**, select your development team if needed.
5. Run the application. Open **Configure server connection** and use `http://127.0.0.1:3000` in the simulator (the default).
6. Sign in with the Game Master or player account already created on the v3 website. If no account exists, select **Join** to initialize the first Game Master.

The iOS client does not create a separate progress store. It uses `GET /api/bootstrap` and the server's session cookie, and persists only the server URL in UserDefaults. It does **not** store USCI account credentials.

## Native features

- Dark-mode SwiftUI dashboard: avatar, level, XP, coin wallet, verified academic credits
- Seven native navigation worlds: 28 courses and 170 original study-guide modules are provided by the v3 API
- Module progress and focus-session submission with real server-authorized XP / coins
- Mystery vault and funded reward shop
- CSV preview/staging and evidence file upload via iOS Files app
- Original evidence Quick Look preview and Game Master review flow
- Game Master invitation, weekly funding, milestone awards, and reward fulfillment
- Protected hidden Easter egg: seven quick taps on the dashboard avatar reveal the hidden birthday message

## Important boundaries

- This client speaks the **existing v3 API**. It does not implement a connection to USCI's school system. CSV rows are pending/unverified until reviewed. An accepted record is manual review, not independent proof of authenticity.
- Its local HTTP setting is intentionally allowed only for `localhost` / `127.0.0.1` / `::1`. A physical iPhone must use HTTPS.
- The `NSAllowsLocalNetworking` exception is solely for local development. Do not use a public plain-HTTP endpoint.
- The server has development-grade account and evidence security. Harden and deploy it privately before allowing remote devices, adding school records, or distributing beyond a trusted test group.
- No signed `.ipa` is committed, and this Linux checkout cannot build one. `release/unsigned-ipa.sh` on a Mac (or the Codemagic `ios-unsigned-ipa` workflow) produces the unsigned `.ipa` that SideStore, AltStore and TrollStore install, and `ios/qa/check_ios_release.py` verifies a published build before anyone installs it. The full runbook is `docs/IOS_SIDELOAD.md`.

## Project layout

- `DiplomaQuest.xcodeproj/`: native Xcode project
- `DiplomaQuest/DiplomaQuestApp.swift`: app entry point
- `DiplomaQuest/Models/Models.swift`: typed API and curriculum models
- `DiplomaQuest/Services/QuestAPI.swift`: authenticated API client
- `DiplomaQuest/Services/ServerOrigin.swift`: server origin rules (device default, HTTPS enforcement), Foundation-only so Linux tooling can compile them
- `DiplomaQuest/Views/`: native pages, worlds, rewards, quests, evidence and Game Master
- `DiplomaQuest/Resources/Info.plist`: bundle and local-network configuration
- `DiplomaQuest/Resources/Assets.xcassets/`: single 1024px app icon (Ellie on the dark theme with a gold frame)
- `DiplomaQuest/Resources/PrivacyInfo.xcprivacy`: no tracking, no collected data, UserDefaults reason CA92.1
- `DiplomaQuestTests/`: XCTest coverage for model decoding and server-origin validation
- `release/unsigned-ipa.sh`: unsigned `.ipa` for sideload markets; `release/archive.sh` + `release/TESTFLIGHT.md` for the signed TestFlight route
- `qa/check_ios_release.py`: verifies a published archive against its `release.json`

## Tests run here

- `swiftc -frontend -parse` on all seven Swift sources: **passed** (syntax only)
- XCTest suite (`DiplomaQuestTests`): defined but **not run** here; `.github/workflows/ios.yml` runs it on `macos-15`
- `python3 qa/check_ios_project.py`: **passed** (object and file references, `PRODUCT_NAME` on both targets, resource membership, `TEST_HOST`, scheme blueprints, opaque 1024px icon, privacy manifest, generator idempotence)
- Core curriculum mapping: **28/28 courses** covered once, **170 modules**
- Existing v3 `npm test`: **passed**
- Xcode compilation, simulator, device, UI automation and App Store validation: **not run** (Apple tooling unavailable)

## Next engineering priorities

1. Compile in Xcode and fix any SDK-specific type-check issues.
2. Add Keychain-backed token auth rather than relying exclusively on cookie-based sessions for production mobile API access.
3. Build native evidence review audit marks and photo-library scanning when permitted.
4. Harden and deploy the backend with TLS, encrypted evidence, backups, rate limiting, migrations, and a managed database.
5. TestFlight distribution and on-device usability testing.

## Generated resources and XCTest

Build changes belong in `create_project.py`. Run `python3 create_project.py` and commit the generated project; keep the shared scheme target IDs in sync. Regeneration retains the asset catalog, privacy manifest, and `DiplomaQuestTests` target. The Ellie icon composition still needs owner approval before TestFlight.

On macOS, run `xcodebuild -project DiplomaQuest.xcodeproj -scheme DiplomaQuest -destination 'platform=iOS Simulator,name=<available iPhone>' CODE_SIGNING_ALLOWED=NO build test`. The `iOS simulator tests` workflow selects an available iPhone automatically and checks the built resource bundle. Linux structural checks do not establish an Xcode or XCTest pass.

Hosted macOS jobs are currently refused before execution by a GitHub billing/spending-limit block. The workflow's `structure` job still runs the gate above on the self-hosted Linux runner and the simulator job needs it, so re-dispatch the workflow once billing is restored.
