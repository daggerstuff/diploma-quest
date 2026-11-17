# Diploma Quest

Personal study-companion project: a Node 24 server-owned ledger, a vanilla web client, native Android/iOS clients, and an Expo client for a single-player study game. Never publish student records, evidence attachments, credentials, reward budgets tied to a real student, or screenshots with personal information.

## Project layout

- `diploma-quest-android/`: **primary** native Kotlin/Jetpack Compose client.
- `diploma-quest-v3/`: Node 24 backend, server-owned ledger, curriculum, and web client.
- `diploma-quest-ios/`: SwiftUI testing client.
- `diploma-quest-expo/`: experimental Expo/React Native client (SDK 58). Not in CI, not part of any release path, unverified against the API; kept for evaluation only.
- `deployment/`: HTTPS reverse-proxy configuration; public service is hosted at `https://quest.pixelthis.app` (verify health before use).
- `.github/workflows/`: backend integration, web UI, Android debug/emulator, signed release, VPS deploy, public health, and maintenance checks.

## Local test

```sh
cd diploma-quest-v3 && npm test
python3 diploma-quest-android/qa/check_android_sources.py
```

## Expo client

The Expo app lives in `diploma-quest-expo/`. EAS resolves `eas.json` from the
current directory, so run EAS commands there, or use the wrapper from any
directory:

```sh
./scripts/eas.sh build --platform android --profile preview
```

The app has `development`, `development-simulator`, `preview`,
`preview-simulator`, and `production` profiles. See
[diploma-quest-expo/README.md](diploma-quest-expo/README.md). Do not run
`eas build:configure` at the repository root; it would create a second
`eas.json` without the app config.

## Android APK (after pushing repository)

The **Android debug APK** workflow remains a diagnostic build. **Signed release build** requires dedicated VPS emulator success for the exact commit, signs with the established production identity, verifies the pinned certificate, and uploads a release manifest. **Publish verified Android APK** accepts only that signed artifact, rejects stale candidates, verifies its manifest and emulator evidence, atomically updates `https://quest.pixelthis.app/apk/diploma-quest-latest.apk`, and compares the public download hash. **Published signed Android acceptance** then checks the public certificate, non-debuggable release installation, launch, and same-version replacement on the dedicated emulator. This is direct APK distribution; physical-device and cross-version upgrade acceptance remain separate. Do not invoke the legacy root `refresh_apk` helper: it selects debug artifacts.

## November 16 event

The birthday event is gated by server time in America/New_York, never the device clock. The original reveal is limited to November 16, 2026; later birthdays use annual copy. Views and dismissals persist across web and Android. Game Master preview does not change player state.

## Launch checklist

1. Use a test player account, never real student records.
2. Complete a green backend integration build **and** an Android Gradle build.
3. Test sign-in, course map, focus timer, session limits, quest rewards, mystery vault, claims, logout/login, and evidence staging on an emulator.
4. Deploy the API to a real HTTPS host, initialize a Master account privately, and configure the app's endpoint.
5. Make a private invitation and test the **entire** player signup path on a clean device/emulator.
6. Verify persisted account and coins by restarting the app and server.
7. Test airplane-mode failure, network interruption, token expiry, slow network, small screens, and screen reader labels.
8. Validate USCI import with redacted **test** evidence; do not imply official API sync.
9. Make a clean Android release build, verify signing and installation, test upgrades, and use internal distribution.
10. Preserve the concealed easter egg interaction without putting its trigger in user-facing onboarding.

### Important limitations

The app is live: the signed Android release (currently 0.3.10 / code 13) is publicly installable from `https://quest.pixelthis.app`, and the server runs on GCP behind Caddy with automatic in-app update notices. Remaining caveats: physical-device installation and cross-version upgrade acceptance are still unobserved, and USCI has no confirmed supported synchronization API — all school-record verification is manual. Be careful with evidence and student data.

