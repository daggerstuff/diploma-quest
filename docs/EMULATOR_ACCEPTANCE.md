# Try Diploma Quest without an Android phone

The GCP emulator already runs automated native tests. Android Studio on your own computer is optional if you want to try the signed app interactively. An iPhone can open the web app, but cannot install the Android APK.

## Interactive Android emulator

1. Install Android Studio from https://developer.android.com/studio and complete its standard SDK/emulator setup.
2. In Device Manager, create a Pixel virtual phone with a stable Google APIs image. API 35 (Android 15) matches the production installer acceptance environment currently verified in CI. Choose an image compatible with your computer's CPU; Studio will identify compatible images.
3. Start the virtual phone.
4. Download the production-signed APK from https://quest.pixelthis.app/apk/diploma-quest-latest.apk and drag the APK file onto the emulator screen. Open Diploma Quest from the apps list after installation. This uses the actual published installer; no repository checkout, Android build, or signing-key setup is required.
5. The server is preconfigured to https://quest.pixelthis.app. Use your Game Master account for personal review. Save Tailer's first live invitation/onboarding for the intended reveal.

Google's APK installation instructions: https://developer.android.com/studio/run/emulator-install-add-files

## Useful checks

- [ ] Cold launch and reopen.
- [ ] Header Server control is touchable below the status bar.
- [ ] Navigate every tab, expand courses and scroll long screens.
- [ ] Check system font sizes at normal, 150% and 200%.
- [ ] Rotate and background/reopen; confirm navigation/settings persist.
- [ ] Try keyboard dismissal and Android Back.
- [ ] Turn connectivity off and back on; check errors and recovery.
- [ ] Try TalkBack if installed on the virtual device. Keep this distinct from real-phone TalkBack acceptance.

The APK connects to the real production server. Any account/progress/reward changes are real. Automated CI uses separate synthetic fixtures for destructive practice/reward scenarios.

Before November 16 in America/New_York, ordinary player use must not reveal the birthday event. Keep any explicit Game Master preview private.

## iPhone review

Open https://quest.pixelthis.app/?web=1 in Safari to review the web client. This checks the web experience on your iPhone, not the native Android application.

## Evidence boundaries

An emulator can establish installation, UI flows, persistence, error handling and simulated layout/font behavior. It cannot establish the intended Android phone's touch feel, OEM behavior, hardware performance or battery use. Keep those items unchecked in HANDOFF.md until someone tests actual Android hardware.
