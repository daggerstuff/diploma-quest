# Diploma Quest

Private birthday-gift development project. Keep this repository **private** until after the surprise. Never publish student records, evidence attachments, credentials, reward budgets tied to an actual student, or screenshots with personal information.

## Project layout

- `diploma-quest-android/`: **primary** native Kotlin/Jetpack Compose client.
- `diploma-quest-v3/`: Node 22 backend, server-owned ledger, curriculum, and web client.
- `diploma-quest-ios/`: SwiftUI testing client.
- `deployment/`: HTTPS reverse-proxy template; not a deployed service.
- `.github/workflows/`: Android APK and backend integration build checks.

## Local test

```sh
cd diploma-quest-v3 && npm test
python3 diploma-quest-android/qa/check_android_sources.py
```

## Android APK (after pushing repository)

GitHub > Actions > **Android debug APK** > Run workflow. On a successful run, download the `diploma-quest-android-debug` workflow artifact, extract the APK, and install it on an Android test phone or emulator. GitHub Actions builds are not proof of physical-device usability. The Android SDK/Gradle compilation has not yet been verified in the current environment.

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

This is currently a development project, **not** yet a ready-to-gift app. The API has no confirmed publicly hosted origin, the Android APK has not been compiled or device-tested, and USCI has no confirmed supported synchronization API. Be careful with evidence and student data.
