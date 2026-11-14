# Diploma Quest

Study-companion development project. Never publish student records, evidence attachments, credentials, reward budgets tied to an actual student, or screenshots with personal information.

## Project layout

- `diploma-quest-android/`: **primary** native Kotlin/Jetpack Compose client.
- `diploma-quest-v3/`: Node 22 backend, server-owned ledger, curriculum, and web client.
- `diploma-quest-ios/`: SwiftUI testing client.
- `diploma-quest-expo/`: Expo/React Native client (SDK 58) with EAS build profiles.
- `deployment/`: HTTPS reverse-proxy configuration; public service is hosted at `https://quest.pixelthis.app` (verify health before use).
- `.github/workflows/`: Android APK and backend integration build checks.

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

PLAYER_NAME_PLACEHOLDER’s birthday event is gated by server time in America/New_York. The original reveal is limited to November 16, 2026; later birthdays use annual copy. Views and dismissals persist across web and Android. Game Master preview does not change player state. See [event behavior and verification](docs/BIRTHDAY.md) and [artwork provenance](docs/ELLIE_ARTWORK.md).

## Before the birthday reveal

1. Keep the repository private and use a test player account, never real student records.
2. Complete a green backend integration build **and** an Android Gradle build.
3. Test sign-in, course map, focus timer, session limits, quest rewards, mystery vault, claims, logout/login, and evidence staging on an emulator.
4. Deploy the API to a real HTTPS host, initialize a Master account privately, and configure the app's endpoint.
5. Make a private invitation and test the **entire** player signup path on a clean device/emulator.
6. Verify persisted account and coins by restarting the app and server.
7. Test airplane-mode failure, network interruption, token expiry, slow network, small screens, and screen reader labels.
8. Validate USCI import with redacted **test** evidence; do not imply official API sync.
9. Make a clean Android release build, verify signing and installation, test upgrades, and use internal distribution.
10. Preserve the concealed 'CONCEALED_EGG_PHRASE' interaction without putting its trigger in user-facing onboarding.

### Important limitations

This remains a development project, **not** yet a ready-to-gift app. Backend integration, Android debug build, and Android emulator smoke workflows have passed. A public HTTPS origin and debug APK distribution are configured, but full player onboarding, real-device use, production release signing, and post-deployment data persistence are not yet established. USCI has no confirmed supported synchronization API. Be careful with evidence and student data.

