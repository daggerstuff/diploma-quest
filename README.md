# Diploma Quest

Personal study-companion project: a Node 24 server-owned ledger, a vanilla web client, and native Android/iOS clients for a single-player study game. Never publish student records, evidence attachments, credentials, reward budgets tied to a real student, or screenshots with personal information.

## Project layout

- `server/`: Node 24 backend, server-owned ledger, curriculum, and web client.
- `android/`: **primary** native Kotlin/Jetpack Compose client.
- `ios/`: SwiftUI testing client.
- `deployment/`: HTTPS reverse-proxy configuration; public service is hosted at `https://quest.pixelthis.app` (verify health before use).
- `.github/workflows/`: backend integration, web UI, Android debug/emulator, signed release, VPS deploy, public health, and maintenance checks.

## Local test

```sh
npm --prefix server test
uv run --no-project --python 3.14 --with tree-sitter==0.27.0 --with tree-sitter-kotlin==1.1.0 python3 android/qa/check_android_sources.py
python3 scripts/check_world_map.py
```

## Android APK (after pushing repository)

The **Android debug APK** workflow remains a diagnostic build. **Signed release build** requires dedicated VPS emulator success for the exact commit, signs with the established production identity, verifies the pinned certificate, and uploads a release manifest. **Publish verified Android APK** accepts only that signed artifact, rejects stale candidates, verifies its manifest and emulator evidence, atomically updates `https://quest.pixelthis.app/apk/diploma-quest-latest.apk`, and compares the public download hash. **Published signed Android acceptance** then checks the public certificate, non-debuggable release installation, launch, and same-version replacement on the dedicated emulator. This is direct APK distribution; physical-device and cross-version upgrade acceptance remain separate. Do not invoke the legacy root `refresh_apk` helper: it selects debug artifacts.

## November 16 event

The birthday event is gated by server time in America/New_York, never the device clock. The original reveal is limited to November 16, 2026; later birthdays use annual copy. Views and dismissals persist across web and Android. Game Master preview does not change player state.

## New Year Mode

New Year Mode is server-owned and runs December 26 through January 7 in America/New_York, with a New Year's Eve countdown before January 1 and a celebration phase after it. Bootstrap, `/api/newyear` and `/api/countdown` expose the active season, phase, countdown target, self-improvement copy and the player's daily **Ellie's New Year's Promise** state. The web, lock PWA, Android and iOS clients apply the seasonal confetti/starlight pattern, midnight-indigo/gold accents and New Year headband Ellie art, and change the greeting and page copy while the season is on. One promise per New York day gives a deterministic XP and arcade-coin reward with a self-improvement prompt; opening 12 in a season unlocks the New Year's Resolve title and Midnight Fireworks frame. The seasonal art and pattern tile live in `server/public/art/`, Android `drawable-nodpi/` and the iOS asset catalog.

## Launch status

Done:

- Backend integration tests pass; Android debug build and emulator smoke tests pass in CI.
- Signed Android release pipeline is live; the public installer at `/apk/diploma-quest-latest.apk` is signature-verified on publish.
- HTTPS API on the GCP host (Caddy), public health endpoint, and PR checks on this repo's own runners.

Remaining before calling this done:

1. Validate the player signup path end-to-end on a clean physical device.
2. Verify persisted account and coins across app/server restarts.
3. Test airplane mode, network interruption, token expiry, slow network, small screens and screen reader labels.
4. Validate USCI import with redacted **test** evidence; do not imply official API sync.
5. Cross-version upgrade acceptance on a physical device (current release: fresh install and same-version replacement only).
6. Preserve the concealed easter egg interaction without putting its trigger in user-facing onboarding.

### Important limitations

The app is live: the signed Android release (currently 0.6.0 / code 21) is publicly installable from `https://quest.pixelthis.app`, the iOS client ships as an unsigned sideload build (currently 0.6.0 / build 10) from `/ios`, and the server runs on GCP behind Caddy with automatic in-app update notices. Remaining caveats: physical-device installation and cross-version upgrade acceptance are still unobserved, and USCI has no confirmed supported synchronization API — all school-record verification is manual. Be careful with evidence and student data.

