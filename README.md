# Diploma Quest

Private birthday-gift development project. Keep this repository **private** until after the surprise. Never publish student records, evidence attachments, credentials, reward budgets tied to an actual student, or screenshots with personal information.

## Project layout

- `diploma-quest-android/`: **primary** native Kotlin/Jetpack Compose client.
- `diploma-quest-v3/`: Node 22 backend, server-owned ledger, curriculum, and web client.
- `diploma-quest-ios/`: SwiftUI testing client.
- `deployment/`: HTTPS reverse-proxy configuration; public service is hosted at `https://quest.pixelthis.app` (verify health before use).
- `.github/workflows/`: Android APK and backend integration build checks.

## Local test

```sh
cd diploma-quest-v3 && npm test
python3 diploma-quest-android/qa/check_android_sources.py
```

## Android APK (after pushing repository)

The **Android debug APK** workflow builds and uploads `diploma-quest-android-debug`, then requires emulator success for that commit. **Publish verified Android APK** runs after the completed successful workflow and verifies the installer commit. The **Android emulator smoke test** workflow checks first launch, birthday presentation and every packaged Ellie pose decoding. The installer is also distributed from `https://quest.pixelthis.app/apk/diploma-quest-latest.apk`, but its published commit may lag the latest CI run. Verify the maintenance `refresh_apk` logs before claiming the site serves the newest build. This is a debug-signed APK, not a Play Store release.

## November 16 event

Tailer’s birthday event is gated by server time in America/New_York. The original reveal is limited to November 16, 2026; later birthdays use annual copy. Views and dismissals persist across web and Android. Game Master preview does not change player state. See [event behavior and verification](docs/BIRTHDAY.md) and [artwork provenance](docs/ELLIE_ARTWORK.md).

## Before the birthday reveal

1. Keep the repository private and use a test player account, not her student records.
2. Complete a green backend integration build **and** an Android Gradle build.
3. Test sign-in, course map, focus timer, session limits, quest rewards, mystery vault, claims, logout/login, and evidence staging on an emulator.
4. Deploy the API to a real HTTPS host, initialize a Master account privately, and configure the app's endpoint.
5. Make a private invitation and test the **entire** player signup path on a clean device/emulator.
6. Verify persisted account and coins by restarting the app and server.
7. Test airplane-mode failure, network interruption, token expiry, slow network, small screens, and screen reader labels.
8. Validate USCI import with redacted **test** evidence; do not imply official API sync.
9. Make a clean Android release build, verify signing and installation, test upgrades, and use internal distribution.
10. Preserve the concealed 'I love you, Tailer' interaction without putting its trigger in user-facing onboarding.

### Important limitations

This remains a development project, **not** yet a ready-to-gift app. Backend integration, Android debug build, and Android emulator smoke workflows have passed. A public HTTPS origin and debug APK distribution are configured, but full player onboarding, real-device use, production release signing, and post-deployment data persistence are not yet established. USCI has no confirmed supported synchronization API. Be careful with evidence and student data.

