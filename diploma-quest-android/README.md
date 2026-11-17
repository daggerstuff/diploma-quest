# Diploma Quest Android (native Kotlin + Jetpack Compose)

Native Android client for the shared Diploma Quest v3 server. **This is not a WebView.** It is geared toward the student/player on Android, while keeping Game Master functions for authorized admins.

## Implemented
- Dark game-themed Command Center with level, XP, wallet, academic credits, and a hidden seven-avatar-tap Easter egg.
- All 7 curriculum worlds, 28 course entries, and 170 companion modules fetched from the shared API.
- Focus quests, practice claims, weekly Mystery Vault and funded reward redemptions.
- Course completion record import using Android's native document picker, evidence upload (PNG/JPEG/PDF), and pending-review history.
- Game Master: invitation, funding, milestone requests, outstanding claims, and evidence rejection. For **acceptance** of student evidence, intentionally use the secured website to inspect the original document before granting academic credit.
- Session cookies are held by the Android networking stack **in memory**, and are not saved to preferences. Server URL is stored; no USCI credentials are collected.

## Build
1. Open `diploma-quest-android` in recent Android Studio with Android SDK Platform 37, build-tools 37.0.0 and JDK 25 installed.
2. Install dependencies through Gradle sync. Use compatible Gradle 9.9.1; `gradle/wrapper/gradle-wrapper.properties` documents the expected version but this source package **does not include a wrapper JAR or scripts**. Android Studio can use its configured Gradle installation or generate a wrapper.
3. Build and run on Android 8.0+ (API 26+). In Settings/Connect, set a valid `https://` API origin.
4. Run `diploma-quest-v3` behind the supplied Caddy HTTPS deployment template before testing on a physical device.
5. Configure the Game Master account, fund a week, and create a player invitation in the web or native app. Sign in on Android as the player.

## Constraints
- No APK or AAB is committed. The production installer is published to `https://quest.pixelthis.app/apk/diploma-quest-latest.apk` by the signed-release pipeline after the exact-commit instrumentation gate passes.
- Android **does not permit cleartext HTTP**. HTTPS is mandatory even in emulator builds.
- All progress is on the shared Node backend. Neither native client directly authenticates USCI. Claims are reviewed records, not independently verified school data.
- No production security audit, cloud deployment, Play Store publishing, or Play signing was performed. Production deployment needs encrypted backups, secret/configuration management, monitoring and privacy review.
- Verified build environment: Temurin JDK 25.0.5, Gradle 9.9.1, AGP 9.5.1 with built-in Kotlin, Kotlin 2.4.21, Compose BOM 2026.09.00, compile/target SDK 37, build-tools 37.0.0, instrumentation on an API 37 `google_apis` x86_64 emulator with KVM.

## Server contract
Use `/api/bootstrap`, `/api/login`, `/api/register`, `/api/focus`, `/api/practice`, `/api/weekly`, `/api/redeem`, `/api/import/preview`, `/api/import/stage`, `/api/evidence`, `/api/invite`, `/api/fund`, `/api/milestone`, `/api/fulfill` and `/api/evidence/review`.

All coin/XP accounting and credit verification remain server-authoritative. Missing school proof stays unverified.

## Android v0.2 additions (Nov 7, 2026)
- Fixes the CSV preview compile blocker (attempt to assign to private `toast` setter).
- Imports CSV on a worker dispatcher, capped at 120 KB, without `readNBytes` (unreliable on older Android API levels).
- Adds a native Pomodoro-style focus timer (15/25/45-minute presets, optional USCI course tag, pause/resume, and a 5-minute recharge break) based on `SystemClock.elapsedRealtime()`. Completion posts `/api/focus` with the selected preset; cancel/reset is always available. The timer survives rotation while the ViewModel remains alive, but resets after process termination. **This is client-side friction, not server-side proof of study time.** A direct API caller could still claim sessions without waiting. True anti-abuse requires a server-issued start/finish token and enforcement in the shared backend.
- Adds server settings access after initial configuration, preserves HTTPS-only networking, fixes JSON error handling, and prevents double-sending while a request is active.
- Adds `.github/workflows/android-debug.yml` for a reproducible cloud debug APK compilation/test workflow. This workflow has NOT been run in this environment; no APK is claimed.
- Adds `qa/check_android_sources.py` for static source checks and documents scope honestly.

### Producing the APK
Import the `diploma-quest-android` directory in Android Studio; install Android SDK Platform 37 and Gradle 9.9.1 as needed, then choose **Build > Build Bundle(s) / APK(s) > Build APK(s)**. Alternatively put this project at the root of a private GitHub repo, push to `main`, and run the *Android debug build* workflow. Download its `diploma-quest-android-debug` artifact after the workflow succeeds. There is no bundled Gradle wrapper JAR, so a local `./gradlew` command will not work until you generate one or install Gradle. Continuous integration builds with Gradle 9.9.1 on JDK 25 and runs the instrumentation suite on an API 37 emulator hosted by the `diploma-quest-android` self-hosted runner; that exact-commit suite is the gate for signed publication. Debug APKs are for testing, not Play Store release. Android signing, a real deployed HTTPS backend, physical device tests, and sensitive-record review are still outstanding.
